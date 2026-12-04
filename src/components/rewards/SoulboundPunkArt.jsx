import { useId } from 'react';

/**
 * SOULBOUND CRYPTOPUNK + ANIMAL MEDALS
 * ---------------------------------------------------------------------------
 * Deterministic 16x16 pixel-art CryptoPunk-meets-Totem-Animal SVG portraits
 * framed inside holographic hexagonal/circular soulbound medallions.
 * Every tier and every one of the 28 achievement IDs gets its own unique
 * animal + punk trait combo (laser shades, neon mohawk, cyber visor, gold
 * crown, hoodie, flame crest, horn halo) rendered crisp with shapeRendering="crispEdges".
 */

const TIER_PALETTE = {
  bronze:   { bg1: '#23160f', bg2: '#3f2213', rim: '#cd7f32', glow: '#f59e0b', fur: '#a16207', shade: '#6b3f10', hi: '#fbbf24', eye: '#38bdf8' },
  silver:   { bg1: '#151e2e', bg2: '#24344d', rim: '#cbd5e1', glow: '#94a3b8', fur: '#94a3b8', shade: '#475569', hi: '#f1f5f9', eye: '#00e5ff' },
  gold:     { bg1: '#261d09', bg2: '#423008', rim: '#fbbf24', glow: '#fde047', fur: '#f59e0b', shade: '#b45309', hi: '#fef08a', eye: '#10b981' },
  platinum: { bg1: '#0f252e', bg2: '#163c4c', rim: '#67e8f9', glow: '#22d3ee', fur: '#e2e8f0', shade: '#64748b', hi: '#ffffff', eye: '#f43f5e' },
  diamond:  { bg1: '#1b1236', bg2: '#311b63', rim: '#a78bfa', glow: '#38bdf8', fur: '#8b5cf6', shade: '#4c1d95', hi: '#c4b5fd', eye: '#00ff9d' },
  legend:   { bg1: '#2c0f24', bg2: '#4e1339', rim: '#fb7185', glow: '#f43f5e', fur: '#f43f5e', shade: '#9f1239', hi: '#fda4af', eye: '#fde047' }
};

function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const ANIMAL_SPECIES = ['turtle', 'wolf', 'lion', 'eagle', 'dragon', 'phoenix', 'fox', 'panda', 'cat', 'owl'];

const TIER_SPECIES = {
  bronze: 'turtle',
  silver: 'wolf',
  gold: 'lion',
  platinum: 'eagle',
  diamond: 'dragon',
  legend: 'phoenix'
};

/** Pixel rects on a 16x16 grid: [x, y, w, h, colorKey] */
function buildPixelSprite(species, variant, pal) {
  const rects = [];
  const push = (x, y, w, h, fill) => rects.push({ x, y, w, h, fill });

  // Head silhouette base by animal species
  if (species === 'turtle') {
    // Cute armored cyber-turtle with rounded shell-cap + cheeks
    push(4, 4, 8, 8, pal.fur);
    push(3, 6, 10, 5, pal.fur);
    push(4, 3, 8, 2, pal.shade); // shell cap
    push(5, 11, 6, 2, pal.hi);   // chin/jaw
    push(3, 9, 2, 2, pal.hi);
    push(11, 9, 2, 2, pal.hi);
  } else if (species === 'wolf' || species === 'fox') {
    // Pointed ears + sleek snout
    push(3, 2, 2, 4, pal.shade);
    push(11, 2, 2, 4, pal.shade);
    push(4, 3, 1, 2, pal.hi);
    push(11, 3, 1, 2, pal.hi);
    push(4, 5, 8, 7, pal.fur);
    push(3, 7, 10, 4, pal.fur);
    push(6, 9, 4, 3, pal.hi);
    push(7, 10, 2, 1, '#0f172a');
  } else if (species === 'lion') {
    // Fluffy royal mane + muzzle
    push(3, 3, 10, 10, pal.shade);
    push(2, 5, 12, 6, pal.shade);
    push(4, 5, 8, 7, pal.fur);
    push(6, 9, 4, 3, pal.hi);
    push(7, 10, 2, 1, '#1e1b4b');
  } else if (species === 'eagle' || species === 'owl') {
    // Feathered brow + hooked beak
    push(4, 3, 8, 9, pal.fur);
    push(3, 5, 10, 6, pal.fur);
    push(4, 3, 8, 3, pal.hi); // white eagle crest
    push(7, 8, 2, 3, '#f59e0b'); // beak
    push(6, 8, 4, 2, '#fbbf24');
  } else if (species === 'dragon') {
    // Twin horns + armored scales + snout
    push(3, 1, 2, 4, pal.hi);
    push(11, 1, 2, 4, pal.hi);
    push(4, 4, 8, 8, pal.fur);
    push(3, 6, 10, 5, pal.shade);
    push(5, 9, 6, 3, pal.hi);
    push(6, 10, 1, 1, '#0f172a');
    push(9, 10, 1, 1, '#0f172a');
  } else if (species === 'phoenix') {
    // Flame crest + radiant eyes + beak
    push(7, 1, 2, 3, '#fde047');
    push(5, 2, 2, 3, '#fb7185');
    push(9, 2, 2, 3, '#fb7185');
    push(4, 4, 8, 8, pal.fur);
    push(3, 6, 10, 5, pal.shade);
    push(7, 8, 2, 3, '#fbbf24');
  } else if (species === 'panda') {
    push(3, 2, 3, 3, '#0f172a');
    push(10, 2, 3, 3, '#0f172a');
    push(4, 4, 8, 8, '#f8fafc');
    push(3, 6, 10, 5, '#f8fafc');
    push(4, 6, 3, 3, '#1e293b');
    push(9, 6, 3, 3, '#1e293b');
    push(7, 9, 2, 1, '#0f172a');
  } else {
    // Cat
    push(3, 2, 2, 3, pal.fur);
    push(11, 2, 2, 3, pal.fur);
    push(4, 4, 8, 8, pal.fur);
    push(3, 6, 10, 5, pal.fur);
    push(6, 9, 4, 2, pal.hi);
    push(7, 9, 2, 1, '#fb7185');
  }

  // Punk Accessory Layer 1: Headgear (Mohawk, Crown, Cap, Headphones, Halo)
  const hat = variant % 5;
  if (hat === 0) {
    // CryptoPunk neon mohawk
    push(7, 1, 2, 3, '#ff2d95');
    push(6, 2, 4, 2, '#f43f5e');
  } else if (hat === 1) {
    // Royal pixel crown
    push(5, 1, 1, 2, '#fde047');
    push(7, 1, 2, 2, '#fde047');
    push(10, 1, 1, 2, '#fde047');
    push(5, 2, 6, 2, '#f59e0b');
  } else if (hat === 2) {
    // Cyber hoodie / cap visor
    push(3, 3, 10, 2, '#2563eb');
    push(4, 2, 8, 1, '#38bdf8');
  } else if (hat === 3) {
    // Neon headset
    push(2, 6, 1, 4, '#22d3ee');
    push(13, 6, 1, 4, '#22d3ee');
    push(3, 3, 10, 1, '#22d3ee');
  } else {
    // Cyber halo ring
    push(5, 1, 6, 1, pal.glow);
  }

  // Punk Accessory Layer 2: Eyes / Shades / Laser Visor
  const eyes = (variant >> 2) % 4;
  if (eyes === 0) {
    // Classic CryptoPunk 3D / Deal-With-It pixel shades
    push(4, 6, 4, 2, '#020617');
    push(8, 6, 4, 2, '#020617');
    push(7, 6, 2, 1, '#94a3b8');
    push(5, 6, 1, 1, '#ffffff');
    push(9, 6, 1, 1, '#ffffff');
  } else if (eyes === 1) {
    // Cyclops neon cyber visor
    push(4, 6, 8, 2, '#0f172a');
    push(4, 6, 8, 1, pal.eye);
    push(10, 6, 2, 1, '#ffffff');
  } else if (eyes === 2) {
    // Laser eyes!
    push(5, 6, 2, 2, '#f43f5e');
    push(9, 6, 2, 2, '#f43f5e');
    push(0, 7, 5, 1, '#fb7185');
    push(11, 7, 5, 1, '#fb7185');
  } else {
    // Expressive glowing pixel eyes
    push(5, 6, 2, 2, '#0f172a');
    push(9, 6, 2, 2, '#0f172a');
    push(5, 6, 1, 1, pal.eye);
    push(9, 6, 1, 1, pal.eye);
  }

  // Shoulder / collar jacket
  push(3, 13, 10, 3, pal.shade);
  push(5, 13, 6, 3, '#0f172a');
  push(6, 14, 4, 2, pal.rim);

  return rects;
}

export default function SoulboundPunkArt({
  tier = 'bronze',
  seed = '',
  size = 56,
  locked = false,
  badgeMode = 'medal'
}) {
  const uid = useId().replace(/:/g, '');
  const pal = TIER_PALETTE[tier] || TIER_PALETTE.bronze;
  const h = hashStr(`${tier}:${seed || tier}`);
  const species = seed ? ANIMAL_SPECIES[h % ANIMAL_SPECIES.length] : (TIER_SPECIES[tier] || 'turtle');
  const sprite = buildPixelSprite(species, seed ? h : TIER_SPECIES[tier]?.length || 0, pal);

  return (
    <span
      className={`rwd-punk-badge${locked ? ' is-locked' : ''}${badgeMode === 'medal' ? ' is-medal' : ' is-ach'}`}
      style={{
        width: size,
        height: size,
        '--punk-rim': pal.rim,
        '--punk-glow': pal.glow
      }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" width={size} height={size} className="rwd-punk-svg">
        <defs>
          <linearGradient id={`pg-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={pal.bg1} />
            <stop offset="100%" stopColor={pal.bg2} />
          </linearGradient>
          <linearGradient id={`rm-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={pal.rim} />
            <stop offset="50%" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="100%" stopColor={pal.glow} />
          </linearGradient>
          <clipPath id={`cp-${uid}`}>
            <rect x="6" y="6" width="52" height="52" rx="14" />
          </clipPath>
        </defs>

        {/* Outer holographic rim */}
        <rect x="2" y="2" width="60" height="60" rx="17" fill={`url(#rm-${uid})`} opacity={locked ? 0.35 : 0.92} />
        <rect x="5" y="5" width="54" height="54" rx="14.5" fill={`url(#pg-${uid})`} />

        {/* Subtle pixel grid inside frame */}
        <g clipPath={`url(#cp-${uid})`} opacity="0.16">
          <path d="M16 6V58 M28 6V58 M40 6V58 M52 6V58 M6 16H58 M6 28H58 M6 40H58 M6 52H58" stroke={pal.glow} strokeWidth="0.6" />
        </g>

        {/* 16x16 Pixel-Art Animal CryptoPunk scaled to 48x48 inside [8..56] */}
        <g transform="translate(8,8) scale(3)" shapeRendering="crispEdges" clipPath={`url(#cp-${uid})`}>
          {sprite.map((r, idx) => (
            <rect key={idx} x={r.x} y={r.y} width={r.w} height={r.h} fill={r.fill} />
          ))}
        </g>

        {/* Corner sparkle & sheen */}
        <path d="M8 14 C8 9 11 7 16 7 H46" fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1.2" strokeLinecap="round" />
        {!locked && (
          <circle cx="51" cy="13" r="2.2" fill={pal.glow} />
        )}
      </svg>
    </span>
  );
}
