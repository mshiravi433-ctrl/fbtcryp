import { useId } from 'react';

/** Dimensional brand mark, drawn locally: no network or WebGL requirement. */
export default function LaunchEmblem({ small = false, animated = false }) {
  const id = useId().replace(/:/g, '');
  return <span className={`launch-emblem${small ? ' launch-emblem--small' : ''}${animated ? ' launch-emblem--animated' : ''}`} aria-hidden="true">
    <span className="launch-emblem-plane back" /><span className="launch-emblem-plane mid" />
    <span className="launch-emblem-core">
      <svg className="launch-emblem-glyph" width="70" height="70" viewBox="0 0 64 64" fill="none">
        <defs><linearGradient id={id} x1="8" y1="4" x2="54" y2="60" gradientUnits="userSpaceOnUse"><stop stopColor="#adfff1" /><stop offset=".5" stopColor="#b5b5ff" /><stop offset="1" stopColor="#efb3ff" /></linearGradient></defs>
        <path d="m32 5 23 13v28L32 59 9 46V18L32 5Z" stroke={`url(#${id})`} strokeWidth="1.3" />
        <path d="M24 44V21h20M24 32h15" stroke={`url(#${id})`} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        <path d="m10 18 22 13 22-13M32 59V45" stroke={`url(#${id})`} opacity=".35" />
      </svg>
    </span><i className="launch-emblem-node a" /><i className="launch-emblem-node b" />
  </span>;
}
