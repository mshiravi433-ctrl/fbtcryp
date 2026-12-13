import { memo, useId } from 'react';

/** Hand-drawn product sculptures, not a price chart or a simulated live feed. */
function MarketBannerArtwork({ kind = 'ai' }) {
  const uid = `mb-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const globe = kind === 'global';
  return <div className={`mb-art mb-art-${kind}`} data-testid={`banner-art-${kind}`} aria-hidden="true">
    <svg viewBox="0 0 500 340" fill="none" focusable="false">
      <defs>
        <linearGradient id={`${uid}-metal`} x1="100" y1="30" x2="380" y2="300" gradientUnits="userSpaceOnUse"><stop stopColor="var(--mb-second)" stopOpacity=".9" /><stop offset=".4" stopColor="var(--mb-accent)" stopOpacity=".32" /><stop offset="1" stopColor="var(--mb-accent)" stopOpacity=".04" /></linearGradient>
        <linearGradient id={`${uid}-glass`} x1="120" y1="70" x2="360" y2="270" gradientUnits="userSpaceOnUse"><stop stopColor="var(--mb-art-face, #25354b)" /><stop offset="1" stopColor="var(--mb-art-base, #0b1424)" /></linearGradient>
        <radialGradient id={`${uid}-halo`}><stop stopColor="var(--mb-accent)" stopOpacity=".2" /><stop offset="1" stopColor="var(--mb-accent)" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="260" cy="180" rx="235" ry="156" fill={`url(#${uid}-halo)`} />
      <g className="mb-art-grid" stroke="var(--mb-accent)" strokeOpacity=".1">
        {[0,1,2,3,4,5].map(i => <path key={i} d={`M${40+i*66} 300l155-105M${60+i*66} 195l155 105`} />)}
      </g>
      {globe ? <>
        <g className="mb-globe-turn" stroke={`url(#${uid}-metal)`}>
          <circle cx="263" cy="163" r="116" fill={`url(#${uid}-glass)`} />
          <ellipse cx="263" cy="163" rx="55" ry="116" /><ellipse cx="263" cy="163" rx="95" ry="116" />
          <ellipse cx="263" cy="163" rx="116" ry="42" /><path d="M151 130h224M151 196h224M263 47v232" strokeOpacity=".5" />
          <path d="M193 91l31-13 23 14-5 23 28 17-15 30-26-9-15 20-21-20-18-27zM279 180l23-17 30 7 13 26-22 19-12 42-20-24-2-30zM322 91l32 26-9 31-37-12-18-26z" fill="var(--mb-accent)" fillOpacity=".16" strokeWidth="1.3" />
        </g>
        <g className="mb-satellite" stroke="var(--mb-second)"><ellipse cx="263" cy="163" rx="172" ry="48" transform="rotate(-27 263 163)" strokeDasharray="3 8" strokeOpacity=".5" /><circle cx="416" cy="88" r="5" fill="var(--mb-second)" /></g>
        <g fill="var(--mb-second)">{[[202,114],[237,157],[314,194],[347,124]].map(([cx,cy],i) => <circle key={i} className="mb-node" style={{'--n':i}} cx={cx} cy={cy} r="3.5" />)}</g>
      </> : <>
        <g stroke={`url(#${uid}-metal)`} strokeLinejoin="round">
          <path d="M250 122l155 89-155 90-155-90z" fill="var(--mb-accent)" fillOpacity=".03" />
          <path className="mb-platform-back" d="M250 100l155 89-155 90-155-90z" fill={`url(#${uid}-glass)`} />
          <g className="mb-platform"><path d="M250 71l155 89v17l-155 90-155-90v-17z" fill={`url(#${uid}-glass)`} /><path d="M95 160l155 90 155-90M250 250v17" /><path d="M250 71l155 89-155 90-155-90z" fill={`url(#${uid}-metal)`} fillOpacity=".25" /></g>
        </g>
        <g className="mb-sculpture" stroke="var(--mb-second)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
          {kind === 'ai' && <><path d="M250 65l70 40v68l-70 40-70-40v-68z" fill={`url(#${uid}-glass)`} /><path d="M250 65v148M180 105l70 40 70-40M250 145v68" strokeOpacity=".4" /><path d="M211 115v38l39 23 39-23v-38l-39-22z" fill="var(--mb-accent)" fillOpacity=".2" /><path className="mb-signal" d="M211 134l39 23 39-23M250 93v43" />{[[250,65],[180,105],[320,105],[180,173],[320,173],[250,213]].map(([cx,cy],i) => <circle key={i} cx={cx} cy={cy} r="4" fill="var(--mb-second)" />)}</>}
          {kind === 'whales' && <><path d="M160 146c24-42 85-66 137-30 9 7 20 15 31 16l19-24 12 27-12 21c-22 39-83 61-124 33-24-16-33-28-63-43z" fill={`url(#${uid}-glass)`} /><path className="mb-signal" d="M161 200c36-20 63 24 100 0s64 24 104-4M185 218c30-14 51 16 80-1" strokeOpacity=".7" /><circle cx="206" cy="143" r="3" fill="var(--mb-second)" /><path d="M246 112l-8-27 28 22M295 169l-15 21" /></>}
          {kind === 'farm' && <><path d="M250 210v-94" /><path className="mb-leaf" d="M248 157c-47 1-72-28-71-68 45-3 78 22 71 68z" fill={`url(#${uid}-metal)`} /><path className="mb-leaf mb-offset" d="M252 133c1-39 30-66 72-64 3 41-27 71-72 64z" fill={`url(#${uid}-metal)`} /><path d="M192 104l55 50M307 85l-54 45" strokeOpacity=".5" /><ellipse cx="250" cy="213" rx="43" ry="18" fill={`url(#${uid}-glass)`} /></>}
          {kind === 'loan' && <><path d="M250 61l66 28v62c0 34-36 60-66 75-30-15-66-41-66-75V89z" fill={`url(#${uid}-glass)`} /><path d="M250 77l51 22v51c0 25-27 46-51 59-24-13-51-34-51-59V99z" strokeOpacity=".35" /><rect x="226" y="121" width="48" height="43" rx="9" fill="var(--mb-accent)" fillOpacity=".16" /><path d="M236 120v-12a14 14 0 0 1 28 0v12M250 139v9" /></>}
          {kind === 'launch' && <><g className="mb-rocket"><path d="M247 56c36 16 59 53 55 96l-40 39-49-8-21-50c9-40 26-65 55-77z" fill={`url(#${uid}-glass)`} /><path d="M214 183l-25 18-4-45 15-13M262 191l-2 30 35-29-2-26" fill="var(--mb-accent)" fillOpacity=".25" /><circle cx="250" cy="120" r="19" fill="var(--mb-accent)" fillOpacity=".2" /><circle cx="250" cy="120" r="10" strokeOpacity=".4" /><path className="mb-signal" d="M218 204l-16 28M239 210l-9 25" /></g><g className="mb-token"><ellipse cx="351" cy="205" rx="26" ry="32" fill={`url(#${uid}-glass)`} /><path d="M343 190h17m-17 14h13m-13-14v30" strokeWidth="3" /></g></>}
        </g>
      </>}
      <path d="M65 103V79h24M435 237v24h-24" stroke="var(--mb-accent)" strokeOpacity=".5" strokeWidth="1.5" />
      <g className="mb-shards" fill={`url(#${uid}-metal)`} stroke="var(--mb-second)" strokeOpacity=".3"><path d="M105 92l13-8 13 8v15l-13 8-13-8z" /><path d="M392 210l10-6 10 6v12l-10 6-10-6z" /></g>
    </svg>
  </div>;
}
export default memo(MarketBannerArtwork);

export function BannerArrow() {
  return <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 15 15 5M5 5h10v10" /></svg>;
}
