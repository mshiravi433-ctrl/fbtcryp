import { useState } from 'react';
import { useStill } from './AnimatedIcon';
import '../styles/swap-direction.css';

/** One click, one asset reversal. Rotation is feedback only, never a loop. */
export default function SwapDirectionButton({ onClick, label, turns, disabled = false }) {
  const [localTurns, setLocalTurns] = useState(0);
  const still = useStill();
  return (
    <button type="button" className="asset-direction-button" aria-label={label} title={label} disabled={disabled}
      onClick={() => { setLocalTurns(value => value + 1); onClick?.(); }}>
      <span className="asset-direction-glyph" style={{ transform: `rotate(${(turns ?? localTurns) * 180}deg)`, transition: still ? 'none' : undefined }}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 5v14m-3-3 3 3 3-3M16 19V5m-3 3 3-3 3 3" />
        </svg>
      </span>
    </button>
  );
}
