import { useId } from 'react';

/** Decorative minting machine; labels describe the workflow, not live execution. */
export default function LaunchStudioArtwork() {
  const id = `forge-${useId().replace(/:/g, '')}`;
  return <div className="mb-art mb-art-launch launch-forge" data-testid="banner-art-launch" aria-hidden="true">
    <svg viewBox="0 0 500 370" fill="none" focusable="false">
      <defs>
        <linearGradient id={`${id}-coin`} x1="195" y1="84" x2="308" y2="230" gradientUnits="userSpaceOnUse"><stop stopColor="#e9e1ff" /><stop offset=".4" stopColor="#b79aff" /><stop offset="1" stopColor="#6244bc" /></linearGradient>
        <linearGradient id={`${id}-glass`} x1="130" y1="100" x2="380" y2="300" gradientUnits="userSpaceOnUse"><stop stopColor="var(--forge-face, #362e58)" /><stop offset="1" stopColor="var(--forge-base, #14152b)" /></linearGradient>
        <linearGradient id={`${id}-beam`} x1="250" y1="120" x2="250" y2="295" gradientUnits="userSpaceOnUse"><stop stopColor="#b79aff" stopOpacity="0" /><stop offset="1" stopColor="#b79aff" stopOpacity=".18" /></linearGradient>
      </defs>
      <g stroke="#bfa4ff" strokeOpacity=".12"><path d="m40 274 210-120 210 120-210 120zM90 246l210 120M140 218l210 120M190 189l210 120M90 303l210-120M140 332l210-120M190 361l210-120" /></g>
      <ellipse cx="250" cy="273" rx="139" ry="57" stroke="#bfa4ff" strokeOpacity=".14" />
      <path d="m112 260 138-79 138 79v19l-138 80-138-80z" fill={`url(#${id}-glass)`} stroke="#b79aff" strokeOpacity=".2" />
      <path d="m112 260 138 79 138-79M250 339v20" stroke="#b79aff" strokeOpacity=".35" />
      <path d="m130 242 120-69 120 69-120 69z" fill={`url(#${id}-glass)`} stroke="#d2bcff" strokeOpacity=".45" />
      <ellipse cx="250" cy="243" rx="66" ry="31" fill="#b79aff" fillOpacity=".07" stroke="#b79aff" strokeOpacity=".5" />
      <path d="m186 241 16-130h96l16 130c-34 29-94 29-128 0Z" fill={`url(#${id}-beam)`} />
      <g className="forge-coin">
        <path d="M250 64 311 99v71l-61 36-61-36V99z" fill={`url(#${id}-coin)`} stroke="#f3eaff" strokeWidth="1.4" />
        <path d="m250 76 50 29v59l-50 29-50-29v-59z" fill="#57428c" fillOpacity=".27" stroke="#f3eaff" strokeOpacity=".6" />
        <path d="m232 159 18-46 18 46m-30-14h24M250 96v8M250 169v9" stroke="#fff1ff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <path d="m189 99 61 36 61-36M250 135v71" stroke="#f3eaff" strokeOpacity=".12" />
      </g>
      <g className="forge-orbit" stroke="#c9afff" strokeOpacity=".4"><ellipse cx="250" cy="155" rx="148" ry="53" transform="rotate(-26 250 155)" strokeDasharray="3 8" /><circle cx="383" cy="89" r="5" fill="#b4f4e4" stroke="none" /><circle cx="118" cy="221" r="3" fill="#c9afff" stroke="none" /></g>
      <g className="forge-chip"><rect x="330" y="204" width="111" height="52" rx="12" fill="var(--forge-base, #14152b)" stroke="#b79aff" strokeOpacity=".35" /><path d="m344 220 8 5-8 5m14 0h10" stroke="#c9afff" strokeWidth="1.8" strokeLinecap="round" /><text x="344" y="245" fill="#b7a4d5" fontSize="8" fontFamily="monospace" letterSpacing="1.5">YOUR TOKEN</text><rect x="381" y="219" width="43" height="4" rx="2" fill="#b79aff" fillOpacity=".4" /></g>
      <g className="forge-spark" fill="#d3baff"><path d="m124 88 3 9 9 3-9 3-3 9-3-9-9-3 9-3z" /><circle cx="352" cy="48" r="2.5" /><circle cx="158" cy="176" r="2" /></g>
    </svg>
  </div>;
}
