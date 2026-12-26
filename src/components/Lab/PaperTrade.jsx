/**
 * Paper Trading — open and close a virtual position with full
 * stop-loss / take-profit / risk discipline.
 *
 * VISUAL PASS: the ticket reads top-to-bottom like a real order pad — live
 * price with a drawing chart, asset chips, direction, size, then the maths.
 * Every number that matters (risk, reward, R:R, unrealised P&L) is coloured by
 * the same `--up`/`--down` tokens the rest of the app uses, so the screen never
 * has to explain what green means.
 */

import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AICoach,
  AnimatedNumber,
  DirGlyph,
  LabBack,
  LabChips,
  Meter,
  Panel,
  PriceBlock,
  ResultCard,
  Row,
  Sparkline
} from './Shared';
import { SimulationNotice } from './LabOverview';
import { validatePaperTicket } from '../../lib/lab/paperTrading';
import { LabIcon } from './LabIcons';
import { COINS, getPrices, tickPrice } from '../../lib/lab/marketData';
import { useLabStore } from '../../store/useLabStore';
import { useTelegram } from '../../context/TelegramContext';
import { pollWhileVisible } from '../../lib/visibilityPoll';

export default function PaperTrade({ onBack }) {
  const { t, i18n } = useTranslation();
  const fa = (i18n.resolvedLanguage || i18n.language || '').startsWith('fa');
  const { haptic } = useTelegram();
  const balance = useLabStore((s) => s.balance);
  const openTrade = useLabStore((s) => s.openPaperTrade);
  const closeTrade = useLabStore((s) => s.closePaperTrade);
  const trades = useLabStore((s) => s.paperTrades);
  const winRateFn = useLabStore((s) => s.winRate);

  const open = trades.find(x => !x.closed);
  const [coinId, setCoinId] = useState(() => open?.symbol || 'bitcoin');
  const activeCoin = open?.symbol || coinId;
  const [quoteCoin, setQuoteCoin] = useState(null);
  const [side, setSide] = useState('buy');
  const [leverage, setLeverage] = useState(1);
  const [entry, setEntry] = useState(null);
  const [qty, setQty] = useState(0.05);
  const [stop, setStop] = useState('');
  const [tp, setTp] = useState('');
  const [livePrice, setLivePrice] = useState(null);
  const [history, setHistory] = useState([]);
  const [result, setResult] = useState(null); // last closed trade

  // Fetch + tick
  useEffect(() => {
    let alive = true;
    setLivePrice(null); setEntry(null); setQuoteCoin(null);
    (async () => {
      const p = await getPrices([activeCoin]);
      if (!alive) return;
      const px = p[activeCoin];
      setQuoteCoin(activeCoin);
      setLivePrice(px);
      setEntry(px);
      // Default stop/tp around entry
      const h = [];
      for (let i = 0; i < 30; i++) h.push(tickPrice(activeCoin, px, -i));
      setHistory(h.reverse());
    })();
    return () => { alive = false; };
  }, [activeCoin]);

  useEffect(() => {
    /* A paper position's mark moves on a hidden tab too — but there is nobody
       watching it and the stop/TP checks below run on the same tick, so the
       interval is gated exactly like a live one. */
    const off = pollWhileVisible(() => {
      setLivePrice((prev) => (prev ? tickPrice(activeCoin, prev, 0) : prev));
    }, 3000);
    return () => off();
  }, [activeCoin]);

  useEffect(() => {
    if (!livePrice) return;
    if (!open) setEntry(livePrice);
    setHistory(rows => [...rows.slice(-29), livePrice]);
  }, [livePrice, open]);
  useEffect(() => {
    if (!livePrice || quoteCoin !== activeCoin || open) return;
    setStop((livePrice * (side === 'buy' ? .97 : 1.03)).toFixed(livePrice < 1 ? 5 : 2));
    setTp((livePrice * (side === 'buy' ? 1.08 : .92)).toFixed(livePrice < 1 ? 5 : 2));
    // Defaults reset only on asset/direction, never while editing or on ticks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [side, quoteCoin, activeCoin]);
  const closed = trades.filter((x) => x.closed).slice(0, 5);

  // Auto-close when SL/TP/Liquidation hit (paper-trade simulator)
  useEffect(() => {
    if (!open || !livePrice || quoteCoin !== open.symbol) return;
    if (open.liqPrice && ((open.side === 'buy' && livePrice <= open.liqPrice) || (open.side === 'sell' && livePrice >= open.liqPrice))) {
      closeTrade(open.id, open.liqPrice, { symbol: quoteCoin });
      setResult({ reason: 'stop' });
      haptic?.('warning');
    } else if (open.stop && ((open.side === 'buy' && livePrice <= open.stop) || (open.side === 'sell' && livePrice >= open.stop))) {
      closeTrade(open.id, livePrice, { symbol: quoteCoin });
      setResult({ reason: 'stop' });
      haptic?.('warning');
    } else if (open.tp && ((open.side === 'buy' && livePrice >= open.tp) || (open.side === 'sell' && livePrice <= open.tp))) {
      closeTrade(open.id, livePrice, { symbol: quoteCoin });
      setResult({ reason: 'tp' });
      haptic?.('success');
    }
  }, [livePrice, quoteCoin, open, closeTrade, haptic]);

  const submit = () => {
    if (!livePrice || quoteCoin !== activeCoin) return;
    if (open) {
      // Close at current
      closeTrade(open.id, livePrice, { symbol: quoteCoin });
      setResult({ reason: 'manual' });
      haptic?.('select');
      return;
    }
    const stopN = Number(stop) || 0;
    const tpN = Number(tp) || 0;
    const lev = Math.max(1, Math.min(50, Number(leverage) || 1));
    const entryN = Number(livePrice);
    const liqN = lev > 1
      ? +(side === 'buy' ? entryN * (1 - 0.9 / lev) : entryN * (1 + 0.9 / lev)).toFixed(entryN < 1 ? 5 : 2)
      : null;
    const id = openTrade({
      symbol: activeCoin,
      side,
      qty: (Number(qty) || 0) * lev,
      leverage: lev,
      liqPrice: liqN,
      entry: entryN,
      stop: stopN || null,
      tp: tpN || null
    });
    if (id) { setResult(null); haptic?.('success'); }
  };

  const riskPctEntry = useMemo(() => {
    if (!entry || !Number(stop)) return 0;
    return Math.abs((Number(stop) - entry) / entry) * 100;
  }, [entry, stop]);

  const rewardPctEntry = useMemo(() => {
    if (!entry || !Number(tp)) return 0;
    return Math.abs((Number(tp) - entry) / entry) * 100;
  }, [entry, tp]);

  const rr = riskPctEntry > 0 ? rewardPctEntry / riskPctEntry : 0;
  const levNum = Math.max(1, Math.min(50, Number(leverage) || 1));
  const marginValue = (Number(qty) || 0) * (entry || 0);
  const positionValue = marginValue * levNum;
  const checked = validatePaperTicket({ symbol: activeCoin, side, entry: Number(livePrice), qty: Number(qty) * levNum, leverage: levNum, stop: stop === '' ? null : Number(stop), tp: tp === '' ? null : Number(tp) }, balance, trades);
  const ticketError = checked.code === 'STOP_AFTER_LIQUIDATION'
    ? (fa ? 'حد ضرر باید پیش از قیمت لیکوییدشدن تخمینی باشد؛ اهرم یا فاصلهٔ حد را کم کنید.' : 'The stop must precede estimated liquidation. Reduce leverage or tighten the stop.')
    : checked.code === 'INSUFFICIENT_BALANCE'
    ? (fa ? 'حجم معامله از اعتبار مجازی آزاد بیشتر است یا بسیار کوچک است.' : 'Trade size exceeds available virtual credits or is too small.')
    : (fa ? 'مقدار مثبت و حدهای درست برای جهت خرید/فروش وارد کنید.' : 'Enter a positive size and valid stop/target levels for this direction.');
  const estLiqPrice = entry && levNum > 1
    ? (side === 'buy' ? entry * (1 - 0.9 / levNum) : entry * (1 + 0.9 / levNum))
    : null;
  const sizePct = balance > 0 ? (marginValue / balance) * 100 : 0;
  const potentialLoss = positionValue * (riskPctEntry / 100);
  const potentialProfit = positionValue * (rewardPctEntry / 100);

  // Coach triggers — the verdict carries its numbers now («مربی هوش مصنوعی
  // واقعا خوب کار بده»): «cut the size» names the size, «R:R is low» names
  // the ratio, and the chips below the sentence print the full ticket maths.
  const [tipIdx, setTipIdx] = useState(0);
  const coachTone = open
    ? 'neutral'
    : !Number(stop) || !Number(tp) || sizePct > 10 || rr < 1.5
    ? 'warn'
    : 'good';

  /* When the verdict is «green light» there is nothing left to fix, so the
     coach spends its attention on the discipline instead: one rotating
     principle every few seconds. A static "looks good, execute" forever is
     exactly the dead label this component stopped being. */
  const rotating = !open && coachTone === 'good';
  useEffect(() => {
    if (!rotating) return undefined;
    const off = pollWhileVisible(() => setTipIdx((v) => (v + 1) % 4), 8000);
    return () => off();
  }, [rotating]);

  const TIP_KEYS = ['coachGood', 'coachTip1', 'coachTip2', 'coachTip3'];
  const coachMsg = open
    ? t('lab2.paper.coachLive')
    : !Number(stop)
    ? t('lab2.paper.coachNoStop')
    : !Number(tp)
    ? t('lab2.paper.coachNoTp')
    : sizePct > 10
    ? t('lab2.paper.coachOverSize', { size: sizePct.toFixed(1) })
    : rr < 1.5
    ? t('lab2.paper.coachBadRr', { rr: rr.toFixed(2) })
    : t(`lab2.paper.${TIP_KEYS[rotating ? tipIdx : 0]}`);

  /* The ticket's own numbers, pinned under the sentence. */
  const coachChips = open
    ? null
    : [
        { label: t('lab2.paper.rr'), value: rr > 0 ? `1 : ${rr.toFixed(2)}` : '—', tone: rr >= 1.5 ? 'up' : rr > 0 ? 'down' : undefined },
        { label: t('lab2.paper.size'), value: `${sizePct.toFixed(1)}%`, tone: sizePct > 10 ? 'down' : 'up' },
        { label: t('lab2.paper.risk'), value: `$${potentialLoss.toFixed(2)}`, tone: potentialLoss > 0 ? 'down' : undefined },
        { label: t('lab2.paper.reward'), value: `$${potentialProfit.toFixed(2)}`, tone: potentialProfit > 0 ? 'up' : undefined }
      ];

  const closedResult = result && !open ? trades.find(x => x.closed) : null;

  const reasonLabel = result?.reason === 'stop'
    ? t('lab2.paper.stopLossHit')
    : result?.reason === 'tp'
    ? t('lab2.paper.takeProfitHit')
    : t('lab2.paper.closedManually');

  const symbol = COINS.find((c) => c.id === activeCoin)?.symbol;
  const coinChips = COINS.slice(0, 6).map((c) => ({
    id: c.id,
    label: c.symbol,
    color: c.color,
    initials: c.symbol.slice(0, 3)
  }));

  return (
    <div className="lab2-screen">
      <LabBack
        onBack={onBack}
        icon="trend"
        accent="cyan"
        title={t('lab2.screens.paper.title')}
        sub={t('lab2.screens.paper.sub')}
      />

      <SimulationNotice>{fa ? 'قیمت نشان‌داده‌شده یک مسیر تمرینی شبیه‌سازی‌شده است، حتی اگر قیمت شروع از بازار دریافت شود. حدها فقط هنگام باز بودن صفحه بررسی می‌شوند؛ کارمزد و فاندینگ لحاظ نشده‌اند.' : 'The displayed mark follows a simulated training path, even when seeded from a market quote. Triggers run only while this view is active; fees and funding are excluded.'}</SimulationNotice>
      <Panel title={`${symbol} · ${fa ? 'قیمت تمرینی' : 'Simulated mark'}`} icon="activity" accent="cyan">
        <PriceBlock price={livePrice} loading={livePrice == null} />
        <Sparkline data={history} />
      </Panel>

      {!open && <Panel title={t('lab2.paper.coin')} icon="coins" accent="amber">
        <LabChips items={coinChips} value={coinId} layoutId="paper-coin" accent="amber" onChange={setCoinId} />
      </Panel>}

      {!open ? (
        <>
          <Panel title={t('lab2.paper.side')} icon="layers" accent={side === 'buy' ? 'mint' : 'rose'}>
            <div className="lab2-choices">
              <button
                type="button"
                className={`lab2-btn full ${side === 'buy' ? 'buy' : 'ghost'}`}
                onClick={() => setSide('buy')}
                aria-pressed={side === 'buy'}
              >
                <DirGlyph dir="up" size={17} />
                {t('lab2.paper.buyLong')}
              </button>
              <button
                type="button"
                className={`lab2-btn full ${side === 'sell' ? 'sell' : 'ghost'}`}
                onClick={() => setSide('sell')}
                aria-pressed={side === 'sell'}
              >
                <DirGlyph dir="down" size={17} />
                {t('lab2.paper.sellShort')}
              </button>
            </div>
          </Panel>

          <Panel title={t('lab2.paper.order')} icon="wallet" accent="violet">
            <div className="lab2-stack">
              <div>
                <div className="lab2-row" style={{ marginBottom: 6 }}>
                  <span className="lab2-input-label" style={{ margin: 0 }}>
                    {t('lab2.paper.leverage', { defaultValue: 'Perp Leverage' })}
                  </span>
                  <strong className="lab2-num">{levNum}x</strong>
                </div>
                <div className="lab2-chips" data-testid="paper-leverage-chips">
                  {[1, 5, 10, 20, 50].map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      className={`lab2-chip ${levNum === lv ? 'active' : ''}`}
                      aria-pressed={levNum === lv}
                      onClick={() => setLeverage(lv)}
                    >
                      <span className="lab2-num">{lv}x</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="lab2-input-label" htmlFor="paper-qty">{t('lab2.paper.quantity')}</label>
                <input
                  id="paper-qty"
                  className="lab2-input lab2-num"
                  type="number"
                  step="0.001"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </div>
              <div>
                <label className="lab2-input-label" htmlFor="paper-stop">{t('lab2.paper.stopLossPrice')}</label>
                <input
                  id="paper-stop"
                  className="lab2-input lab2-num"
                  type="number"
                  step="0.01"
                  value={stop}
                  onChange={(e) => setStop(e.target.value)}
                  placeholder="—"
                />
              </div>
              <div>
                <label className="lab2-input-label" htmlFor="paper-tp">{t('lab2.paper.takeProfitPrice')}</label>
                <input
                  id="paper-tp"
                  className="lab2-input lab2-num"
                  type="number"
                  step="0.01"
                  value={tp}
                  onChange={(e) => setTp(e.target.value)}
                  placeholder="—"
                />
              </div>
            </div>
          </Panel>

          <Panel title={t('lab2.paper.tradeMath')} icon="gauge" accent="magenta">
            <Row label={t('lab2.paper.positionValue')} value={<span className="lab2-num">${positionValue.toFixed(2)}{levNum > 1 ? ` (${levNum}x)` : ''}</span>} />
            {estLiqPrice != null && (
              <Row
                label={t('lab2.paper.estLiq', { defaultValue: 'Est. Liquidation' })}
                value={<span className="lab2-num">${estLiqPrice.toFixed(estLiqPrice < 1 ? 5 : 2)}</span>}
                valueClass="neg"
              />
            )}
            <Row
              label={t('lab2.paper.size')}
              value={t('lab2.paper.ofBalance', { pct: sizePct.toFixed(1) })}
              valueClass={sizePct > 10 ? 'neg' : sizePct > 5 ? '' : 'pos'}
            />
            {/* How much of the balance this trade occupies — the number the
                coach complains about, so it gets a bar as well as a digit. */}
            <Meter value={Math.min(100, sizePct * 2)} accent={sizePct > 10 ? 'rose' : sizePct > 5 ? 'amber' : 'mint'} animate={false} />
            <Row label={t('lab2.paper.risk')} value={<span className="lab2-num">{riskPctEntry.toFixed(2)}% · ${potentialLoss.toFixed(2)}</span>} valueClass="neg" />
            <Row label={t('lab2.paper.reward')} value={<span className="lab2-num">{rewardPctEntry.toFixed(2)}% · ${potentialProfit.toFixed(2)}</span>} valueClass="pos" />
            <Row label={t('lab2.paper.rr')} value={<span className="lab2-num">1 : {rr.toFixed(2)}</span>} valueClass={rr >= 3 ? 'pos' : rr >= 1.5 ? '' : 'neg'} />
          </Panel>

          {!checked.ok && livePrice && <div role="status" className="lab-upgrade-notice">{ticketError}</div>}
          <button disabled={!checked.ok || quoteCoin !== activeCoin} type="button" className={`lab2-btn ${side === 'buy' ? 'buy' : 'sell'} full`} onClick={submit}>
            <LabIcon name="play" width={15} height={15} />
            {t('lab2.paper.execute', { action: side === 'buy' ? t('lab2.paper.buy') : t('lab2.paper.sell') })}
          </button>
        </>
      ) : (
        <OpenPosition open={open} livePrice={quoteCoin === open.symbol ? livePrice : null} onClose={submit} />
      )}

      <AICoach tone={coachTone} message={coachMsg} chips={coachChips} />

      {result && !open && closedResult && (
        <ResultCard
          kind={closedResult.pnl >= 0 ? 'win' : 'loss'}
          icon={closedResult.pnl >= 0 ? 'trophy' : 'shield'}
          title={`${t('lab2.paper.positionClosed')} · ${reasonLabel}`}
          sub={closedResult.pnl >= 0 ? t('lab2.paper.disciplinePays') : t('lab2.paper.lossGoodTrade')}
        >
          <div className="lab2-stack" style={{ width: '100%', marginTop: 8 }}>
            <Row label={t('lab2.paper.entry')} value={<span className="lab2-num">${closedResult.entry.toFixed(2)}</span>} />
            <Row label={t('lab2.paper.exit')} value={<span className="lab2-num">${closedResult.exit.toFixed(2)}</span>} />
            <Row
              label={t('lab2.paper.pnl')}
              value={<span className="lab2-num">{closedResult.pnl >= 0 ? '+' : ''}${closedResult.pnl.toFixed(2)} ({closedResult.pnlPct.toFixed(2)}%)</span>}
              valueClass={closedResult.pnl >= 0 ? 'pos' : 'neg'}
            />
            <Row
              label={t('lab2.paper.riskMgmtScore')}
              value={<span className="lab2-num">{closedResult.riskScore}/100</span>}
              valueClass={closedResult.riskScore >= 80 ? 'pos' : closedResult.riskScore >= 50 ? '' : 'neg'}
            />
            <Meter value={closedResult.riskScore} accent={closedResult.riskScore >= 80 ? 'mint' : closedResult.riskScore >= 50 ? 'amber' : 'rose'} />
          </div>
        </ResultCard>
      )}

      {closed.length > 0 && (
        <Panel title={t('lab2.paper.recentTrades')} icon="layers" accent="cyan">
          {closed.map((tr) => (
            <div key={tr.id} className="lab2-row">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                <DirGlyph dir={tr.side === 'buy' ? 'up' : 'down'} size={13} />
                {COINS.find((c) => c.id === tr.symbol)?.symbol ?? tr.symbol} · {tr.side === 'buy' ? t('lab2.long') : t('lab2.short')}
              </span>
              <strong className={tr.pnl >= 0 ? 'pos' : 'neg'}>
                <span className="lab2-num">{tr.pnl >= 0 ? '+' : ''}${tr.pnl.toFixed(2)} · {tr.riskScore}/100</span>
              </strong>
            </div>
          ))}
        </Panel>
      )}

      <Panel title={t('lab2.paper.stats')} icon="pie" accent="amber">
        <Row label={t('lab2.paper.totalTrades')} value={<span className="lab2-num">{trades.filter((x) => x.closed).length}</span>} />
        <Row label={t('lab2.paper.winRate')} value={<span className="lab2-num">{winRateFn()}%</span>} />
        <Row
          label={fa ? 'اعتبار مجازی آزاد' : 'Available virtual credits'}
          value={<AnimatedNumber value={balance} prefix="$" />}
        />
      </Panel>
    </div>
  );
}

function OpenPosition({ open, livePrice, onClose }) {
  const { t } = useTranslation();
  const pnl = !(livePrice > 0) ? NaN : open.side === 'buy' ? (livePrice - open.entry) * open.qty : (open.entry - livePrice) * open.qty;
  const pnlPct = (pnl / (open.entry * open.qty)) * 100;
  const winning = Number.isFinite(pnl) && pnl >= 0;

  return (
    <Panel title={t('lab2.paper.openPosition')} icon="activity" accent={winning ? 'mint' : 'rose'}>
      <div className="lab2-result-figure lab2-num" style={{ textAlign: 'center' }}>
        {Number.isFinite(pnl) ? `${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)}` : '—'}
      </div>
      <Row label={t('lab2.paper.symbol')} value={COINS.find((c) => c.id === open.symbol)?.symbol ?? open.symbol} />
      <Row
        label={t('lab2.paper.side')}
        value={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <DirGlyph dir={open.side === 'buy' ? 'up' : 'down'} size={14} />
            {open.side === 'buy' ? t('lab2.long') : t('lab2.short')}
          </span>
        }
      />
      {open.reservedMargin != null && <Row label={t('lab2.paper.margin', { defaultValue: 'Reserved virtual margin' })} value={<span className="lab2-num">${open.reservedMargin.toFixed(2)}</span>} />}
      <Row label={t('lab2.paper.entry')} value={<span className="lab2-num">${open.entry.toFixed(2)}</span>} />
      <Row label={t('lab2.paper.quantity')} value={<span className="lab2-num">{open.qty}{open.leverage > 1 ? ` (${open.leverage}x)` : ''}</span>} />
      {open.liqPrice != null && (
        <Row label={t('lab2.paper.estLiq', { defaultValue: 'Est. Liquidation' })} value={<span className="lab2-num">${open.liqPrice.toFixed(2)}</span>} valueClass="neg" />
      )}
      <Row label={t('lab2.paper.current')} value={<span className="lab2-num">${livePrice?.toFixed(2) ?? '—'}</span>} />
      <Row label={t('lab2.paper.stopLoss')} value={open.stop ? <span className="lab2-num">${open.stop.toFixed(2)}</span> : '—'} valueClass={open.stop ? 'neg' : ''} />
      <Row label={t('lab2.paper.takeProfit')} value={open.tp ? <span className="lab2-num">${open.tp.toFixed(2)}</span> : '—'} valueClass={open.tp ? 'pos' : ''} />
      <Row
        label={t('lab2.paper.unrealizedPnl')}
        value={<span className="lab2-num">{Number.isFinite(pnlPct) ? `${pnl >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%` : '—'}</span>}
        valueClass={winning ? 'pos' : 'neg'}
      />
      <button type="button" className="lab2-btn ghost full" onClick={onClose}>
        <LabIcon name="close" width={15} height={15} />
        {t('lab2.paper.closeAtMarket')}
      </button>
    </Panel>
  );
}
