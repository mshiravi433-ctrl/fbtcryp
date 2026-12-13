/** Decorative editorial artwork: no simulated prices, returns, or live status. */
export default function StoryScene({ item, gid, still, children }) {
  const { id, badge } = item;
  return <div className={`market-story-stage-wrap story-scene scene-${id}`} data-testid="story-stage" data-scene={id} data-still={still ? 'true' : 'false'} aria-hidden="true">
    <div className="story-scene-grid" />
    <span className="story-scene-caption mono">FBT / {badge}</span>
    <span className="story-scene-coordinate mono">{String(['stocks', 'aparat', 'swap', 'intent', 'defi', 'radio', 'orders', 'ecosystem'].indexOf(id) + 1).padStart(2, '0')}</span>
    <svg className="story-scene-art" viewBox="0 0 640 320" fill="none" focusable="false">
      <defs>
        <linearGradient id={`${gid}-alloy`} x1="130" y1="45" x2="500" y2="300" gradientUnits="userSpaceOnUse">
          <stop stopColor="var(--story-accent)" stopOpacity=".12" />
          <stop offset=".46" stopColor="var(--story-accent2)" stopOpacity=".9" />
          <stop offset="1" stopColor="var(--story-accent)" stopOpacity=".2" />
        </linearGradient>
      </defs>
      <g className="scene-orbits" stroke={`url(#${gid}-alloy)`}>
        <ellipse cx="320" cy="166" rx="224" ry="90" transform="rotate(-22 320 166)" />
        <ellipse cx="320" cy="166" rx="184" ry="122" transform="rotate(28 320 166)" strokeDasharray="2 9" />
        <circle cx="320" cy="166" r="112" strokeOpacity=".35" />
      </g>
      <g className="scene-sweep" stroke="var(--story-accent)" strokeWidth="2" strokeLinecap="round">
        <path d="M320 40a126 126 0 0 1 126 126" />
        <circle cx="446" cy="166" r="4" fill="var(--story-accent)" stroke="none" />
      </g>
      {id === 'stocks' && <g className="scene-prisms" stroke="var(--story-accent)">
        {[0, 1, 2, 3].map(n => <g key={n} className="scene-rise" style={{ '--i': n }}>
          <path d={`M${105+n*40} ${214-n*20}l18-10 18 10-18 10z`} fill="var(--story-accent2)" fillOpacity=".55" />
          <path d={`M${105+n*40} ${214-n*20}v40l18 10v-40z`} fill="var(--story-accent)" fillOpacity=".1" />
          <path d={`M${123+n*40} ${224-n*20}l18-10v40l-18 10z`} fill="var(--story-accent)" fillOpacity=".3" />
        </g>)}
        <path className="scene-trace" d="M408 209l26-28 23 9 42-52 39 7" strokeWidth="2" />
      </g>}
      {id === 'swap' && <g className="scene-exchange" stroke="var(--story-accent2)" strokeWidth="2">
        <path className="scene-trace" d="M132 129c42-68 92-72 148-57m-13-11 13 11-15 8M508 202c-42 68-92 72-148 57m13 11-13-11 15-8" />
        <g className="scene-float"><circle cx="142" cy="164" r="30" fill="var(--story-accent)" fillOpacity=".12" /><path d="M131 164h22m-11-11v22" /></g>
        <g className="scene-float scene-offset"><circle cx="498" cy="164" r="30" fill="var(--story-accent2)" fillOpacity=".12" /><path d="M486 164h24" /></g>
      </g>}
      {['intent', 'ecosystem'].includes(id) && <g stroke="var(--story-accent2)">
        <path className="scene-trace" d="M320 72L153 115l-33 104 132 49 68-102 144 87 60-107-137-70-67 90-167-51M120 219l200-53 204-20M252 268l135-192" strokeOpacity=".45" />
        {[[153,115],[120,219],[252,268],[464,253],[524,146],[387,76]].map(([cx,cy], n) => <g key={n} className="scene-node" style={{ '--i': n }}><circle cx={cx} cy={cy} r="13" fill="var(--story-accent)" fillOpacity=".07" /><circle cx={cx} cy={cy} r="3" fill="var(--story-accent2)" /></g>)}
      </g>}
      {id === 'defi' && <g className="scene-vault" stroke="var(--story-accent2)" strokeLinejoin="round">
        <path className="scene-float" d="M320 35l175 108-175 142L145 143z" fill="var(--story-accent)" fillOpacity=".03" />
        <path d="M145 143l175 53 175-53M320 196v89M320 35v64" strokeOpacity=".35" />
        <path className="scene-trace" d="M167 176v41l51 32m255-73v41l-51 32" strokeWidth="3" />
      </g>}
      {id === 'radio' && <g stroke="var(--story-accent2)" strokeWidth="5" strokeLinecap="round">
        {Array.from({ length: 22 }, (_, n) => { const x = 72+n*23.6; const height = 14+(n*29%62); return <path key={n} className="scene-wave" style={{ '--i': n }} d={`M${x} ${166-height/2}v${height}`} opacity={n > 6 && n < 15 ? .15 : .75} />; })}
      </g>}
      {id === 'orders' && <g stroke="var(--story-accent2)">
        {[0,1,2].map(n => <g key={n} className="scene-float" style={{ '--i': n }}><rect x={94+n*10} y={100+n*45} width={100-n*16} height="23" rx="6" fill="var(--story-accent)" fillOpacity=".08" /><path d={`M${106+n*10} ${111+n*45}h${64-n*16}`} strokeOpacity=".5" /></g>)}
        <path className="scene-trace" d="M422 235v-40h38v-44h35v-40h45" strokeWidth="3" strokeLinejoin="round" />
        <path d="M410 151h142M410 195h142" strokeDasharray="3 7" strokeOpacity=".3" />
      </g>}
      {id === 'aparat' && <g stroke="var(--story-accent2)">
        <g className="scene-film"><rect x="139" y="69" width="362" height="190" rx="25" fill="var(--story-accent)" fillOpacity=".04" /><rect x="157" y="87" width="326" height="154" rx="16" strokeOpacity=".25" /></g>
        <path className="scene-trace" d="M115 110V65h55m355 154v45h-55" strokeWidth="3" />
      </g>}
      <ellipse cx="320" cy="287" rx="91" ry="7" fill="var(--story-accent)" opacity=".08" />
    </svg>
    <div className="story-scene-core"><span className="story-scene-core-shine" />{children}</div>
    <span className="story-scene-baseline" />
  </div>;
}
