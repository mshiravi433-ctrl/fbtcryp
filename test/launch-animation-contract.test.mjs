import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
test('brand reveal is finite, transform/opacity-only, and reduced-motion safe', () => {
  const css = read('src/styles/launch-studio.css');
  const motion = css.slice(css.indexOf('/* A single quiet brand reveal'));
  assert.ok(motion.includes('@keyframes launch-brand-settle'));
  assert.doesNotMatch(motion, /infinite|setTimeout|filter\s*:|animation-delay/);
  assert.match(motion, /prefers-reduced-motion: reduce/);
  assert.match(motion, /\.launch-emblem--animated \.launch-emblem-core::after\s*\{\s*display: none/);
  assert.match(motion, /animation: none !important/);
  for (const [, duration] of motion.matchAll(/animation: launch-brand-[\w-]+ (\d+)ms/g)) assert.ok(Number(duration) <= 1100);
});
test('native animated vector is API-31 scoped with finite durations and safe fallback', () => {
  const avd = read('android/app/src/main/res/drawable-v31/fbt_launch_animated.xml');
  const modern = read('android/app/src/main/res/values-v31/styles.xml');
  const legacy = read('android/app/src/main/res/values/styles.xml');
  assert.match(avd, /<animated-vector/);
  assert.doesNotMatch(avd, /repeatCount|repeatMode/);
  const durations = [...avd.matchAll(/android:duration="(\d+)"/g)];
  assert.equal(durations.length, 2);
  for (const [, duration] of durations) assert.ok(Number(duration) <= 1000);
  assert.match(modern, /@drawable\/fbt_launch_animated/);
  assert.match(modern, /postSplashScreenTheme/);
  assert.match(legacy, /@drawable\/splash_icon/);
  assert.doesNotMatch(legacy, /fbt_launch_animated/);
  // OS launch animation is not a launcher alias/icon-switching mechanism.
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.doesNotMatch(manifest, /activity-alias/);
  assert.match(read('android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml'), /@mipmap\/ic_launcher_foreground/);
});
test('only the installed first-run Start opts into the web animation', () => {
  assert.match(read('src/pages/Splash.jsx'), /<LaunchEmblem animated\s*\/>/);
  assert.match(read('src/pages/Welcome.jsx'), /<LaunchEmblem small\s*\/>/);
  assert.doesNotMatch(read('src/index.css'), /\.splash-(?:mark|ring)\s*\{/);
  const entry = read('src/lib/webEntry.js');
  assert.match(entry, /return Boolean\(native \|\| standalone\)/);
  assert.doesNotMatch(read('src/components/LaunchEmblem.jsx'), /setTimeout|requestAnimationFrame|fetch\(/);
});
