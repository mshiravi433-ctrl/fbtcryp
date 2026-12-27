/**
 * FBT NEUROMORPHIC 2050 — EMBEDDED CHAT ROOM STRIP
 * ===========================================================================
 * Feeds the live candles or market pulse ALREADY fetched by `ChatMarketRoom` /
 * `ChatTokenRoom` into the user's on-device WebGPU/CPU Neuromorphic Cortex —
 * zero extra HTTP market requests — and renders a live 2050 synaptic strip,
 * including the Phase-6 brain-inspired decision (action + measured free energy)
 * when the circuits have produced one.
 */

import { memo, useEffect, useRef, useState } from 'react';
import { useNeuromorphicCortex } from '../../lib/neuromorphic/useNeuromorphicCortex.js';
import './neuromorphic-cortex.css';
import { observationIdentity } from '../../lib/neuromorphic/observationIdentity.js';

const REGIME_SHORT = Object.freeze({
  trendUp: { fa: 'روند صعودی', en: 'Trend Up' },
  trendDown: { fa: 'روند نزولی', en: 'Trend Down' },
  meanRevert: { fa: 'تعادل / نوسانی', en: 'Mean Revert' },
  shock: { fa: 'شوک نوسان', en: 'Shock' }
});

const NeuromorphicRoomStrip = memo(function NeuromorphicRoomStrip({
  candles = null,
  markets = null,
  pulse = null,
  symbol = null,
  locale = 'fa'
}) {
  const isFa = String(locale || 'fa').toLowerCase().startsWith('fa');
  const nm = useNeuromorphicCortex({ autoSync: false });
  const lastFeedSig = useRef('');
  const [feedRevision, retryFeed] = useState(0);
  const hasCandles = Array.isArray(candles) && candles.length >= 3;
  const hasMarket = (Array.isArray(markets) && markets.length >= 3) || pulse?.breadth?.counted >= 3;

  useEffect(() => {
    if (nm.paused) return;
    const sig = observationIdentity({ candles, markets, pulse, symbol });
    if (!sig || sig === lastFeedSig.current) return;
    lastFeedSig.current = sig;
    let live = true, timer;
    const work = hasCandles ? nm.tickWithCandles(candles, { symbol }) : nm.tickWithMarketPulse({ markets: markets || [], pulse });
    Promise.resolve(work).then(out => {
      if (out?.ok !== true && lastFeedSig.current === sig) {
        lastFeedSig.current = '';
        if (live) timer = setTimeout(() => retryFeed(v => v + 1), 15000);
      }
    }).catch(() => {
      if (lastFeedSig.current === sig) lastFeedSig.current = '';
      if (live) timer = setTimeout(() => retryFeed(v => v + 1), 15000);
    });
    return () => { live = false; clearTimeout(timer); };
  }, [candles, markets, pulse, symbol, nm.paused, feedRevision]);

  const r = nm.readout;
  // The singleton can still hold another room's last observation. Never label
  // BTC telemetry as ETH, nor market breadth as a token-specific reading.
  const scope = hasCandles ? symbol : hasMarket ? 'MARKET' : null;
  if (!r || !scope || nm.lastSymbol !== scope || nm.paused || nm.lastError) return null;

  const reg = isFa
    ? REGIME_SHORT[r.dominantRegime]?.fa || r.dominantRegime
    : REGIME_SHORT[r.dominantRegime]?.en || r.dominantRegime;

  const backendTag = nm.backend === 'webgpu' ? 'WebGPU' : 'CPU';
  const gen = nm.globalGeneration ?? nm.localGeneration ?? 0;
  const driveStr = `${r.directionalDrive >= 0 ? '+' : ''}${r.directionalDrive.toFixed(2)}`;
  const brain = r.brain || null;
  const feStr = brain && Number.isFinite(brain.prediction?.freeEnergy)
    ? brain.prediction.freeEnergy.toFixed(3)
    : null;

  return (
    <div className="nmc-strip" data-testid="neuromorphic-room-strip" dir={isFa ? 'rtl' : 'ltr'}>
      <div className="nmc-strip-metrics">
        <span className="nmc-strip-kv">
          ⚡ <strong>{isFa ? 'کورتکس ۲۰۵۰ دستگاه شما' : 'On-Device Cortex 2050'}</strong>
          <small dir="ltr">({backendTag} · {isFa ? 'نسل' : 'Gen'} #{gen})</small>
        </span>
        <span className="nmc-strip-kv">
          {isFa ? 'رژیم مایع:' : 'Regime:'} <b>{reg}</b>
        </span>
        <span className="nmc-strip-kv">
          {isFa ? 'کشش سیناپسی:' : 'Drive:'} <b dir="ltr">{driveStr}</b>
        </span>
        <span className="nmc-strip-kv">
          {isFa ? 'شلیک:' : 'Spikes:'} <b dir="ltr">{r.spikes.firingRateHz} Hz</b>
        </span>
        <span className="nmc-strip-kv">
          {isFa ? 'نورون:' : 'Neurons:'} <b dir="ltr">{r.topology.reservoirNeurons}</b>
        </span>
        {brain ? (
          <span className="nmc-strip-kv" data-testid="nmc-strip-brain">
            {isFa ? 'تصمیم مغزمحور:' : 'Brain action:'} <b dir="ltr">{brain.basalGanglia.action}</b>
            {feStr ? <small dir="ltr"> · F={feStr}</small> : null}
          </span>
        ) : null}
      </div>
      <small className="nmc-strip-latency" dir="ltr">{r.latencyMs} ms</small>
    </div>
  );
});

export default NeuromorphicRoomStrip;
