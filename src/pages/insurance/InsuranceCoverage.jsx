import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { insuranceApi, usd } from '../../lib/insuranceClient.js';
import { statusLabel, typeLabel, settlementLabel } from './insStatus.js';
import { insuranceError } from './insErrors.js';
import InsAlert from './InsAlert.jsx';
import {
  InsIconCoverage, InsIconShield, InsIconWallet, InsIconChevronEnd, InsIconInfo, InsIconRetry, InsIconClaim, InsIconLock,
  INS_TYPE_ICONS, INS_TYPE_TONES
} from './InsuranceIcons.jsx';

export default function InsuranceCoverageList() {
  const { t } = useTranslation();
  const { wallet } = useOutletContext();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const nav = useNavigate();
  useEffect(() => {
    if (!wallet) return;
    insuranceApi.coverage(wallet).then(setData).catch((e) => setErr(insuranceError(e, t)));
  }, [wallet]);

  if (!wallet) return (
    <div className="ins-state-card ins-state-card--sm ins-tone-magenta">
      <div className="ins-ico lg"><InsIconWallet /></div>
      <h2>{t('insurance.shell.walletRequiredTitle')}</h2>
      <p>{t('insurance.shell.walletRequiredBody')}</p>
      <div className="ins-state-actions"><Link className="ins-btn" to="/wallet">{t('insurance.shell.goWallet')} <InsIconChevronEnd /></Link></div>
    </div>
  );
  if (err) return <InsAlert error={err} />;

  const active = (data?.coverages || []).filter((c) => c.status === 'ACTIVE');
  const total = data?.summary?.totalProtectedUsd || '0';

  return (
    <div className="ins-tone-mint">
      <div className="ins-hero">
        <div className="ins-ico lg"><InsIconCoverage /></div>
        <div className="ins-hero-body">
          <h1>{t('insurance.coverage.title')}</h1>
          <p>{t('insurance.coverage.subtitle', { count: active.length, total: `$${usd(total)}` })}</p>
          <div className="ins-hero-actions">
            <button className="ins-btn ghost small" onClick={() => nav('/insurance/risk')}>{t('insurance.coverage.protectGap')}</button>
            <Link className="ins-btn ghost small" to="/insurance/marketplace">{t('insurance.coverage.goMarket')} <InsIconChevronEnd /></Link>
          </div>
        </div>
      </div>

      {(data?.coverages || []).length === 0 && (
        <div className="ins-ok neutral"><InsIconInfo /><span>{t('insurance.coverage.empty')}</span></div>
      )}

      {(data?.coverages || []).map((c) => {
        const Glyph = INS_TYPE_ICONS[c.protectionType] || InsIconShield;
        return (
          <Link key={c.coverageId} to={`/insurance/coverage/${c.coverageId}`} style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className={`ins-card ins-cover-row ins-tone-${INS_TYPE_TONES[c.protectionType] || 'cyan'}`}>
              <div className="ins-ico"><Glyph /></div>
              <div className="ins-cover-main">
                <div className="ins-cover-name"><b>{typeLabel(t, c.protectionType)}</b> · {c.providerName}</div>
                <div className="ins-muted">{t('insurance.coverage.protected')} <b>${usd(c.coverageAmountMicro)}</b> · {t('insurance.coverage.premium')} ${c.premiumUsd}</div>
                <div className="ins-muted">{t('insurance.coverage.expires')} {c.expiresAt ? new Date(c.expiresAt).toLocaleDateString() : '—'}</div>
              </div>
              <span className={'ins-chip ' + c.status}>{statusLabel(t, c.status)}</span>
              <span className="ins-next"><InsIconChevronEnd /></span>
            </div>
          </Link>
        );
      })}
    </div>
  );
}

export function InsuranceCoverageDetail() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { wallet, notify, confirm } = useOutletContext();
  const [cov, setCov] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [recoveryHash, setRecoveryHash] = useState('');
  const recoveryLock = useRef(false);
  const scope = `${id}:${wallet}`;
  const currentScope = useRef(scope); currentScope.current = scope;
  const nav = useNavigate();

  const load = () => {
    if (!id) return;
    const requested = scope;
    insuranceApi.coverageById(id, wallet).then((r) => { if (currentScope.current === requested) setCov(r.coverage); }).catch((e) => { if (currentScope.current === requested) setErr(insuranceError(e, t)); });
  };
  useEffect(() => { currentScope.current = scope; setCov(null); setErr(''); setRecoveryHash(''); load(); return () => { currentScope.current = null; }; }, [id, wallet]);

  async function verifyExisting() {
    if (recoveryLock.current || !/^0x[0-9a-f]{64}$/i.test(recoveryHash)) return;
    recoveryLock.current = true; setBusy('verify'); setErr('');
    const requested = scope;
    try {
      const response = await insuranceApi.activate({ coverageId: id, owner: wallet, txHash: recoveryHash, chainId: cov.chainId });
      if (currentScope.current !== requested) return;
      if (!response.ok || !response.data?.coverage) throw Object.assign(new Error('COVERAGE_NOT_VERIFIED'), { code: response.errors?.[0]?.code || 'COVERAGE_NOT_VERIFIED' });
      setCov(response.data.coverage);
    } catch (e) { if (currentScope.current === requested) setErr(insuranceError(e, t)); }
    finally { recoveryLock.current = false; if (currentScope.current === requested) setBusy(''); }
  }

  async function renew() {
    setBusy('renew');
    try {
      const response = await insuranceApi.renew({ coverageId: id, walletAddress: wallet, durationDays: cov.durationDays });
      const renewal = response.data || response;
      if (!renewal.requiresPurchase || !renewal.reviewPath?.startsWith('/insurance/marketplace?')) throw new Error('RENEW_FAILED');
      notify(t('insurance.coverage.renewReview'), 'info');
      nav(renewal.reviewPath);
    }
    catch (e) { const m = insuranceError(e, t); setErr(m); notify(m.text || t('insurance.coverage.renewFailed'), 'error'); }
    setBusy('');
  }
  async function cancel() {
    const ok2 = await confirm({ title: t('insurance.coverage.cancelTitle'), message: t('insurance.coverage.cancelBody'), confirmLabel: t('insurance.coverage.cancelConfirm'), danger: true });
    if (!ok2) return;
    setBusy('cancel');
    try { await insuranceApi.cancel({ coverageId: id, walletAddress: wallet }); load(); notify(t('insurance.coverage.cancelled'), 'success'); }
    catch (e) { const m = insuranceError(e, t); setErr(m); notify(m.text || t('insurance.coverage.cancelFailed'), 'error'); }
    setBusy('');
  }

  if (err && !cov) return <InsAlert error={err} />;
  if (!cov) return <div className="ins-skel" aria-busy="true">{t('insurance.quote.loading')}</div>;

  const Glyph = INS_TYPE_ICONS[cov.protectionType] || InsIconShield;
  const exclusions = (cov.exclusions || []).map((x) => (typeof x === 'string' ? x : x?.source || x?.url || JSON.stringify(x)));

  return (
    <div className={`ins-tone-${INS_TYPE_TONES[cov.protectionType] || 'mint'}`}>
      <button className="ins-btn ghost small" onClick={() => nav('/insurance/coverage')}><InsIconChevronEnd className="ins-chev-back" /> {t('insurance.coverage.backToList')}</button>

      <div className="ins-hero" style={{ marginTop: 12 }}>
        <div className="ins-ico lg"><Glyph /></div>
        <div className="ins-hero-body">
          <span className={'ins-chip ' + cov.status} style={{ marginBottom: 8 }}>{statusLabel(t, cov.status)}</span>
          <h1>{typeLabel(t, cov.protectionType)} — {t('insurance.coverage.titleSingle')}</h1>
          <p>{cov.providerName} · {t('insurance.coverage.amountRow')} ${usd(cov.coverageAmountMicro)}</p>
        </div>
      </div>

      <div className="ins-card">
        <div className="ins-card-title"><span className="ins-ico"><InsIconInfo /></span>{t('insurance.coverage.titleSingle')}</div>
        <div className="ins-row"><span>{t('insurance.coverage.statusRow')}</span><span className={'ins-chip ' + cov.status}>{statusLabel(t, cov.status)}</span></div>
        <div className="ins-row"><span>{t('insurance.coverage.providerRow')}</span><span>{cov.providerName}</span></div>
        <div className="ins-row"><span>{t('insurance.coverage.amountRow')}</span><b>${usd(cov.coverageAmountMicro)}</b></div>
        <div className="ins-row"><span>{t('insurance.coverage.premiumPaid')}</span><span>${cov.premiumUsd}</span></div>
        <div className="ins-row"><span>{t('insurance.coverage.totalCost')}</span><span>${cov.totalCostUsd}</span></div>
        <div className="ins-row"><span>{t('insurance.coverage.duration')}</span><span>{t('insurance.quote.days', { count: cov.durationDays })}</span></div>
        <div className="ins-row"><span>{t('insurance.coverage.started')}</span><span>{cov.startedAt ? new Date(cov.startedAt).toLocaleDateString() : '—'}</span></div>
        <div className="ins-row"><span>{t('insurance.coverage.expires')}</span><span>{cov.expiresAt ? new Date(cov.expiresAt).toLocaleDateString() : '—'}</span></div>
        <div className="ins-row"><span>{t('insurance.coverage.chainRow')}</span><span>{cov.chainId}</span></div>
        <div className="ins-row"><span>{t('insurance.coverage.termsHash')}</span><code>{cov.termsHash?.slice(0, 24)}…</code></div>
        <div className="ins-row"><span>{t('insurance.coverage.settlement')}</span><span>{settlementLabel(t, cov.settlementModel)}</span></div>
      </div>

      {err && <InsAlert error={err} />}
      {cov.status === 'PENDING' && <div className="ins-card">
        <p>{t('insurance.quote.verificationRetryNote')}</p>
        <label className="ins-field"><span>{t('insurance.quote.recoveryHash')}</span>
          <input dir="ltr" value={recoveryHash} onChange={(e) => setRecoveryHash(e.target.value.trim())} placeholder="0x…" autoComplete="off" />
        </label>
        <button className="ins-btn" disabled={!!busy || !/^0x[0-9a-f]{64}$/i.test(recoveryHash)} onClick={verifyExisting}>{t('insurance.quote.verifyExisting')}</button>
      </div>}

      {['ACTIVE', 'EXPIRED'].includes(cov.status) && (
        <div className="ins-card">
          <div className="ins-card-title"><span className="ins-ico"><InsIconLock /></span>{t('insurance.coverage.manage')}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="ins-btn small" disabled={!!busy} onClick={renew}><InsIconRetry /> {t('insurance.coverage.renew')}</button>
            {cov.status === 'ACTIVE' && <>
              <button className="ins-btn ghost small" onClick={() => nav('/insurance/claims', { state: { coverageId: id } })}><InsIconClaim /> {t('insurance.coverage.fileClaim')}</button>
              <button className="ins-btn warn small" disabled={!!busy} onClick={cancel}>{t('insurance.coverage.cancelCoverage')}</button>
            </>}
          </div>
        </div>
      )}

      {exclusions.length > 0 && (
        <div className="ins-excl">
          <b>{t('insurance.coverage.exclusionsTitle')}</b>
          <ul>{exclusions.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
