/**
 * PERP REAL-TIME STREAM — WebSocket L2 Orderbook & Trade Tape with Automatic Poll Fallback
 * -----------------------------------------------------------------------------------------
 * Connects directly to the public dYdX v4 Indexer WebSocket (`wss://indexer.dydx.trade/v4/ws`)
 * or Hyperliquid WebSocket (`wss://api.hyperliquid.xyz/ws`) when the tab is visible and
 * WebSocket is available in the runtime.
 *
 * Design guarantees:
 *   • Zero `setInterval` — heartbeats / reconnects are driven strictly by WebSocket events
 *     and visibility transitions; `useTerminalFeed` retains its `pollWhileVisible` fallback
 *     whenever the socket is disconnected or running inside jsdom/SSR.
 *   • Automatically pauses on `visibilitychange` (`document.hidden`) and resumes on focus.
 *   • Normalises both dYdX (`v4_orderbook`, `v4_trades`) and Hyperliquid (`l2Book`, `trades`)
 *     into the exact `{ live: true, bids, asks, spread, mid }` and `{ live: true, trades }`
 *     shapes expected by `DepthChart` and `Tape`.
 */

const DYDX_WS_URL = 'wss://indexer.dydx.trade/v4/ws';
const HL_WS_URL = 'wss://api.hyperliquid.xyz/ws';

function canUseWebSocket() {
  if (typeof window === 'undefined' || typeof WebSocket !== 'function') return false;
  // Skip live WebSocket openings in jsdom unit tests so mocked HTTP feeds remain deterministic.
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) return false;
  return true;
}

function normaliseDydxBookLevels(rawLevels = [], side = 'bids') {
  const map = new Map();
  for (const row of rawLevels) {
    const price = Number(Array.isArray(row) ? row[0] : row?.price);
    const size = Number(Array.isArray(row) ? row[1] : row?.size);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size < 0) continue;
    if (size === 0) map.delete(price);
    else map.set(price, size);
  }
  const sorted = [...map.entries()].sort((a, b) => (side === 'bids' ? b[0] - a[0] : a[0] - b[0])).slice(0, 25);
  return sorted.map(([price, size]) => ({ price, size, usd: price * size }));
}

/*
 * ─── ONE BOOK SHAPE, TWO TRANSPORTS ────────────────────────────────────────
 *   «در فیوچرز ترمینال دفتر سفارش مثل قبل اطلاعات تب‌ها را نمی‌آورد و
 *    می‌زند «ونو دفتر سفارشی برای این بازار برنگرداند»»
 *
 * The streamed snapshot used to carry `{ bids, asks }` while every consumer of
 * a book — `DepthChart` via `depthLevels`, and the terminal's own
 * `lastGood.bidDepth?.length` guard — reads the POLL shape
 * (`getDydxOrderbook`): a `bidDepth`/`askDepth` ladder of
 * `{ price, size, usd, offsetPct, cumulativeUsd }` plus `mid`, `spreadBps`
 * and `imbalancePct`. A streamed book therefore failed the guard and was
 * thrown away in favour of a fallback, which is how a working live book
 * turned into «the venue did not return a book». The ladder is now built
 * here from the same arithmetic `lib/dydx.js` uses, so WebSocket frames and
 * polls are interchangeable and the mid comes from the book itself.
 */
function ladderRows(rows, mid, sign) {
  if (!(mid > 0) || !Array.isArray(rows)) return [];
  const out = [];
  for (const r of rows) {
    const price = Number(r?.price);
    const size = Number(r?.size);
    if (!Number.isFinite(price) || !Number.isFinite(size) || price <= 0 || size <= 0) continue;
    out.push({
      price,
      size,
      usd: price * size,
      /* distance from the mid, signed toward the side's own touch */
      offsetPct: ((price - mid) / mid) * 100 * sign
    });
  }
  /* Bids walk DOWN from the touch, asks UP — sort by distance so the
     cumulative run is monotonically outward on both sides. */
  out.sort((a, b) => (sign < 0 ? b.offsetPct - a.offsetPct : a.offsetPct - b.offsetPct));
  let run = 0;
  return out.map((r) => { run += r.usd; return { ...r, cumulativeUsd: run }; });
}

function buildBookSnapshot(bids, asks, ticker = null) {
  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;
  const mid = bestBid && bestAsk ? (bestBid + bestAsk) / 2 : bestBid || bestAsk || null;
  const spread = bestBid && bestAsk && bestAsk >= bestBid ? bestAsk - bestBid : null;
  const bidDepth = ladderRows(bids, mid, -1);
  const askDepth = ladderRows(asks, mid, 1);
  const bidUsd1Pct = bidDepth.filter((r) => Math.abs(r.offsetPct) <= 1).reduce((n, r) => n + r.usd, 0);
  const askUsd1Pct = askDepth.filter((r) => Math.abs(r.offsetPct) <= 1).reduce((n, r) => n + r.usd, 0);
  const total1Pct = bidUsd1Pct + askUsd1Pct;
  return {
    live: Boolean(bids.length || asks.length),
    streamed: true,
    /* the raw sides, kept for any consumer that reads them directly … */
    bids,
    asks,
    /* … and the SAME ladder the poll delivers, so one consumer shape rules. */
    bidDepth,
    askDepth,
    bestBid,
    bestAsk,
    mid: Number.isFinite(mid) && mid > 0 ? mid : null,
    spread,
    spreadBps: mid > 0 && spread != null ? (spread / mid) * 10_000 : null,
    bidDepth1Pct: bidUsd1Pct,
    askDepth1Pct: askUsd1Pct,
    imbalancePct: total1Pct > 0 ? (bidUsd1Pct / total1Pct) * 100 : null,
    ticker: ticker ? String(ticker).toUpperCase() : null,
    updatedAt: Date.now()
  };
}

/**
 * Subscribe to real-time orderbook updates for `ticker` (e.g. `BTC-USD` on dYdX or `BTC` on HL).
 * Calls `onSnapshot(book)` on initial channel contents and incremental updates.
 * Returns an `unsubscribe()` cleanup function.
 */
export function subscribePerpOrderbook(ticker, onSnapshot, { venue = 'dydx' } = {}) {
  if (!ticker || typeof onSnapshot !== 'function' || !canUseWebSocket()) return () => {};

  let closed = false;
  let ws = null;
  let reconnectTimer = null;
  const bidMap = new Map();
  const askMap = new Map();

  const emitMap = () => {
    const bids = [...bidMap.entries()]
      .filter(([, sz]) => sz > 0)
      .sort((a, b) => b[0] - a[0])
      .slice(0, 25)
      .map(([price, size]) => ({ price, size, usd: price * size }));
    const asks = [...askMap.entries()]
      .filter(([, sz]) => sz > 0)
      .sort((a, b) => a[0] - b[0])
      .slice(0, 25)
      .map(([price, size]) => ({ price, size, usd: price * size }));
    if (bids.length || asks.length) onSnapshot(buildBookSnapshot(bids, asks, ticker));
  };

  const applySide = (target, rows) => {
    if (!Array.isArray(rows)) return;
    for (const r of rows) {
      const p = Number(Array.isArray(r) ? r[0] : (r?.px ?? r?.price));
      const s = Number(Array.isArray(r) ? r[1] : (r?.sz ?? r?.size));
      if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(s) || s < 0) continue;
      if (s === 0) target.delete(p);
      else target.set(p, s);
    }
  };

  const cleanupSocket = () => {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (ws) {
      try { ws.onopen = null; ws.onmessage = null; ws.onerror = null; ws.onclose = null; ws.close(); } catch { /* ignore */ }
      ws = null;
    }
  };

  const connect = () => {
    if (closed || (typeof document !== 'undefined' && document.hidden)) return;
    cleanupSocket();
    try {
      const url = venue === 'hyperliquid' ? HL_WS_URL : DYDX_WS_URL;
      ws = new WebSocket(url);
      ws.onopen = () => {
        if (closed || !ws) return;
        if (venue === 'hyperliquid') {
          const coin = String(ticker).split('-')[0].toUpperCase();
          ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'l2Book', coin } }));
        } else {
          ws.send(JSON.stringify({ type: 'subscribe', channel: 'v4_orderbook', id: ticker }));
        }
      };
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const msg = JSON.parse(ev.data);
          if (venue === 'hyperliquid' && msg?.channel === 'l2Book' && Array.isArray(msg?.data?.levels)) {
            bidMap.clear();
            askMap.clear();
            applySide(bidMap, msg.data.levels[0]);
            applySide(askMap, msg.data.levels[1]);
            emitMap();
            return;
          }
          if (msg?.channel === 'v4_orderbook' && msg?.id === ticker) {
            if (msg.type === 'subscribed') {
              bidMap.clear();
              askMap.clear();
              applySide(bidMap, msg.contents?.bids);
              applySide(askMap, msg.contents?.asks);
              emitMap();
            } else if (msg.type === 'channel_data' || msg.type === 'channel_batch_data') {
              const payloads = Array.isArray(msg.contents) ? msg.contents : [msg.contents];
              for (const c of payloads) {
                applySide(bidMap, c?.bids);
                applySide(askMap, c?.asks);
              }
              emitMap();
            }
          }
        } catch { /* ignore malformed frame */ }
      };
      ws.onclose = () => {
        if (closed) return;
        reconnectTimer = setTimeout(connect, 4000);
      };
      ws.onerror = () => {
        try { ws?.close(); } catch { /* ignore */ }
      };
    } catch { /* fallback poll handles offline */ }
  };

  const onVis = () => {
    if (closed) return;
    if (typeof document !== 'undefined' && document.hidden) cleanupSocket();
    else connect();
  };

  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
  connect();

  return () => {
    closed = true;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    cleanupSocket();
  };
}

/**
 * Subscribe to real-time trade tape updates for `ticker`.
 */
export function subscribePerpTrades(ticker, onTrades, { venue = 'dydx', maxRows = 40 } = {}) {
  if (!ticker || typeof onTrades !== 'function' || !canUseWebSocket()) return () => {};

  let closed = false;
  let ws = null;
  let reconnectTimer = null;
  let buffer = [];

  const pushTrades = (incoming, replace = false) => {
    const norm = [];
    for (const t of incoming || []) {
      const price = Number(t?.price ?? t?.px);
      const size = Number(t?.size ?? t?.sz);
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(size) || size <= 0) continue;
      /* ONE TRADE SHAPE FOR BOTH TRANSPORTS. `getDydxTrades` (poll) delivers
         `side: 'buy'|'sell'` lowercase and `atMs`; `tapeRows`/`Tape` read
         exactly those. The stream used to emit 'BUY'/'SELL' + `createdAt`
         only, so every live print fell to side 'unknown' — grey, arrow-less,
         with «—» for the time — the same disease the book just lost. */
      const rawSide = String(t?.side ?? '');
      const side = rawSide.toUpperCase().startsWith('S') || rawSide === 'A'
        ? 'sell'
        : rawSide.toUpperCase().startsWith('B') ? 'buy' : 'unknown';
      const createdAt = t?.createdAt || (t?.time ? new Date(Number(t.time)).toISOString() : new Date().toISOString());
      norm.push({
        id: String(t?.id || `${createdAt}-${price}-${size}-${norm.length}`),
        price,
        size,
        usd: price * size,
        side,
        at: createdAt,
        atMs: Date.parse(createdAt) || null,
        type: t?.type || null
      });
    }
    if (!norm.length && !replace) return;
    buffer = (replace ? norm : [...norm, ...buffer]).slice(0, maxRows);
    if (buffer.length) onTrades({ live: true, streamed: true, trades: buffer, ticker: String(ticker || '').toUpperCase() || null });
  };

  const cleanupSocket = () => {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (ws) {
      try { ws.onopen = null; ws.onmessage = null; ws.onerror = null; ws.onclose = null; ws.close(); } catch { /* ignore */ }
      ws = null;
    }
  };

  const connect = () => {
    if (closed || (typeof document !== 'undefined' && document.hidden)) return;
    cleanupSocket();
    try {
      const url = venue === 'hyperliquid' ? HL_WS_URL : DYDX_WS_URL;
      ws = new WebSocket(url);
      ws.onopen = () => {
        if (closed || !ws) return;
        if (venue === 'hyperliquid') {
          const coin = String(ticker).split('-')[0].toUpperCase();
          ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin } }));
        } else {
          ws.send(JSON.stringify({ type: 'subscribe', channel: 'v4_trades', id: ticker }));
        }
      };
      ws.onmessage = (ev) => {
        if (closed) return;
        try {
          const msg = JSON.parse(ev.data);
          if (venue === 'hyperliquid' && msg?.channel === 'trades' && Array.isArray(msg?.data)) {
            pushTrades(msg.data, false);
            return;
          }
          if (msg?.channel === 'v4_trades' && msg?.id === ticker) {
            if (msg.type === 'subscribed') pushTrades(msg.contents?.trades, true);
            else if (msg.type === 'channel_data') pushTrades(msg.contents?.trades, false);
          }
        } catch { /* ignore */ }
      };
      ws.onclose = () => {
        if (closed) return;
        reconnectTimer = setTimeout(connect, 4000);
      };
      ws.onerror = () => {
        try { ws?.close(); } catch { /* ignore */ }
      };
    } catch { /* poll fallback */ }
  };

  const onVis = () => {
    if (closed) return;
    if (typeof document !== 'undefined' && document.hidden) cleanupSocket();
    else connect();
  };

  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
  connect();

  return () => {
    closed = true;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    cleanupSocket();
  };
}

export { normaliseDydxBookLevels };
