/**
 * REWARDS ARTWORK KEYER — one-shot build helper, not part of the app bundle.
 * ---------------------------------------------------------------------------
 * The tier animals ship as transparent 400×400 WebPs (see TierTotem.jsx). The
 * 2026-12-03 «حیوان مدرن» refresh was generated on a flat magenta plate
 * because image models do not guarantee a true alpha channel; this script is
 * the bridge:
 *
 *   1. measure each pixel's distance from the key colour (#FF00FF),
 *   2. turn that distance into an alpha ramp (hard background → 0,
 *      anti-aliased edge → partial),
 *   3. UNMIX the edge pixels against the key colour — fg = (c − (1−a)·key)/a —
 *      which is what removes the pink fringe a naive key leaves behind,
 *   4. trim to the figure's bounding box, re-centre on a transparent
 *      400×400 canvas with a 3% optical margin (the same convention the old
 *      artwork followed: figure at 86–94% of the canvas),
 *   5. write quality-82 WebP with alpha over public/images/rewards/<name>.webp.
 *
 * Run:  node scripts/key-rewards-art.mjs [sourceDir]
 * The generated PNGs live in art-src/ (untracked scratch); the outputs are the
 * only artefacts that enter the repo.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const SRC = process.argv[2] || 'art-src';
const OUT = 'public/images/rewards';
const KEY = [255, 0, 255];
const SIZE = 400;
const MARGIN = 0.03;          // optical margin around the figure
const ALPHA_IN = 46;          // distance below this → fully transparent
const ALPHA_OUT = 132;        // distance above this → fully opaque

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);

function distanceFromKey(r, g, b) {
  const dr = r - KEY[0];
  const dg = g - KEY[1];
  const db = b - KEY[2];
  // Weight the green channel heaviest: magenta's signature is "everything but
  // green". An orange phoenix pixel (255,90,40) is far in g AND b; a pink
  // fringe pixel (255,120,255) is close in r,b and only moderately off in g.
  return Math.sqrt(dr * dr * 0.7 + dg * dg * 2.2 + db * db * 0.7);
}

async function keyOne(srcPath, outPath) {
  const image = sharp(srcPath).ensureAlpha();
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const out = Buffer.alloc(width * height * 4);

  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels;
      const o = (y * width + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a0 = data[i + 3] / 255;
      const d = distanceFromKey(r, g, b);
      // Already-transparent source pixels stay transparent; otherwise the ramp.
      let a = a0 * clamp01((d - ALPHA_IN) / (ALPHA_OUT - ALPHA_IN));
      let rr = r, gg = g, bb = b;
      if (a > 0 && a < 1) {
        // Unmix against the key colour so edges carry the FIGURE's hue.
        rr = clamp255((r - (1 - a) * KEY[0]) / a);
        gg = clamp255((g - (1 - a) * KEY[1]) / a);
        bb = clamp255((b - (1 - a) * KEY[2]) / a);
      }
      out[o] = Math.round(rr);
      out[o + 1] = Math.round(gg);
      out[o + 2] = Math.round(bb);
      out[o + 3] = Math.round(a * 255);
      if (a > 0.05) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0) throw new Error(`${srcPath}: keying removed every pixel — the background is not the key colour`);

  // Bounding box + optical margin, clamped to the source.
  const padX = Math.round((maxX - minX) * MARGIN);
  const padY = Math.round((maxY - minY) * MARGIN);
  const left = Math.max(0, minX - padX);
  const top = Math.max(0, minY - padY);
  const cropW = Math.min(width - left, maxX - minX + padX * 2);
  const cropH = Math.min(height - top, maxY - minY + padY * 2);

  const cropped = await sharp(out, { raw: { width, height, channels: 4 } })
    .extract({ left, top, width: cropW, height: cropH })
    .png()
    .toBuffer();

  // Contain inside SIZE−2·margin, centred on a transparent canvas.
  const inner = Math.round(SIZE * (1 - MARGIN * 2));
  const scaled = await sharp(cropped)
    .resize(inner, inner, { fit: 'inside', withoutEnlargement: false })
    .toBuffer();
  const meta = await sharp(scaled).metadata();
  const dx = Math.round((SIZE - meta.width) / 2);
  const dy = Math.round((SIZE - meta.height) / 2);

  await sharp({
    create: { width: SIZE, height: SIZE, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
  })
    .composite([{ input: scaled, left: dx, top: dy }])
    .webp({ quality: 82, alphaQuality: 92, effort: 6 })
    .toFile(outPath);

  const kept = await sharp(outPath).metadata();
  console.log(`${path.basename(outPath)}: ${kept.width}×${kept.height} webp, figure ${maxX - minX + 1}×${maxY - minY + 1}px keyed`);
}

const files = (await readdir(SRC)).filter((f) => f.endsWith('.png')).sort();
if (!files.length) throw new Error(`no PNG sources in ${SRC}`);
for (const file of files) {
  const name = path.basename(file, '.png');
  await keyOne(path.join(SRC, file), path.join(OUT, `${name}.webp`));
}
console.log('done');