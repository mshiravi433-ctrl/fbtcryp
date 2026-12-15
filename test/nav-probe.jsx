import { readFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { HashRouter } from 'react-router-dom';
import '../src/i18n/index.js';
import { TelegramProvider } from '../src/context/TelegramContext.jsx';
import BottomNav from '../src/components/BottomNav.jsx';

/**
 * THE BOTTOM NAV'S SHAPE
 * ---------------------------------------------------------------------------
 * Requested: four tabs with a fifth, raised control between them.
 *
 * Asserted in the DOM rather than by reading the source, because the centre
 * button's whole point is WHERE it sits. It is emitted from inside the
 * `.map()` as a sibling of the second tab, which is easy to break with an
 * innocent-looking refactor: move it outside the loop and it silently lands
 * at the end of the row, still rendering, still styled, just in the wrong
 * place. A source grep would not notice.
 */
export async function run(container) {
  const rows = [];
  const t = (n, ok) => rows.push([n, Boolean(ok)]);
  const root = createRoot(container);
  await act(async () => {
    root.render(<TelegramProvider><HashRouter><BottomNav /></HashRouter></TelegramProvider>);
  });
  const bar = container.querySelector('.bottom-nav');
  const tabs = container.querySelectorAll('.nav-item');
  const centre = container.querySelector('.nav-centre');
  const drop = container.querySelector('.nav-centre-drop');
  const gap = container.querySelector('.nav-notch-gap');

  t(`there are 4 tabs (got ${tabs.length})`, tabs.length === 4);
  t('the droplet button exists', Boolean(centre));
  t('the teardrop shape exists', Boolean(drop));
  t('the droplet is accessible', Boolean(centre?.getAttribute('aria-label')));

  /*
   * THE STRUCTURAL RULE THIS SCREEN DEPENDS ON.
   *
   * The bar masks a circular notch out of its own top edge, and a CSS mask
   * clips every descendant. So a droplet rendered INSIDE the bar would be
   * sliced in half by the very hollow meant to frame it — the exact "merged
   * into the menu" look that was reported.
   *
   * It must therefore be a sibling. This is easy to undo by accident while
   * tidying JSX, and the result would look subtly wrong rather than throw,
   * so it is asserted rather than trusted.
   */
  t('the droplet is NOT inside the masked bar', Boolean(centre) && !bar.contains(centre));

  /*
   * A zero-content spacer holds the horizontal room so the four tabs space
   * themselves around the hollow instead of sliding underneath it.
   */
  const kids = [...bar.children];
  t(`the notch gap sits between tab 2 and 3 (index ${kids.indexOf(gap)} of ${kids.length})`,
    kids.indexOf(gap) === 2 && kids.length === 5);
  /*
   * ─── THE GEOMETRY, CHECKED AS ARITHMETIC ────────────────────────────────
   * jsdom does no layout, so pixel positions cannot be measured here. What
   * CAN be checked is that the numbers in the stylesheet still satisfy the
   * relationship they were derived from — which is where the bug actually
   * was.
   *
   * The notch is cut at the bar's TOP EDGE. For the drop to rest centred in
   * that hollow rather than sink into the bar, its centre must land on the
   * same line:
   *
   *     bottom + diameter/2  ===  barOffset + barHeight
   *     56     + 44/2        ===  14        + 64          = 78  ✓
   *
   * The first version used bottom:48, putting the centre at 70 — eight
   * pixels low, so the drop sank into the bar. That is precisely the
   * "merged into the menu" look that was reported, reintroduced by
   * arithmetic rather than by styling, and it looked plausible in the CSS.
   *
   * Every breakpoint must satisfy it.
   *
   * ─── THE DESIGN INTENT CHANGED, SO THIS TEST CHANGED ────────────────────
   * It used to require a ring of at least 4px, because the button was meant
   * to FLOAT in the hollow like a drop above water. The owner has since asked
   * for the opposite:
   *
   *     «دایره وسط منو پایین صفحه به اندازه همون حفره باشد ... و حفره را
   *      پر کند»
   *
   * — the circle should be the size of the hollow and fill it. At 62px hollow
   * against a 42px circle there were ten pixels of empty bar visible all the
   * way round, which reads as a small button in an oversized hole rather than
   * one element.
   *
   * So the assertion is inverted: the ring must now be SMALL. It must not be
   * zero either — the mask's cut edge is feathered over 1.5px, and a circle
   * flush to the hollow would have its own antialiased edge overlapping that
   * feather and the seam would shimmer as the bar animates. 1 to 5px is the
   * band where it reads as filled and still renders cleanly.
   */
  const css = readFileSync('src/index.css', 'utf8');
  const jsx = readFileSync('src/components/BottomNav.jsx', 'utf8');

  /*
   * Slice a CSS rule to its ACTUAL closing brace.
   *
   * The first version of these checks took a fixed number of characters
   * after the selector, and the long explanatory comments inside these rules
   * pushed the declarations outside that window — so a correct stylesheet
   * reported a failure. Same brittle-window trap that bit the button-row
   * check earlier: guess a length and it silently stops matching. Find the
   * brace instead; there is nothing to outgrow.
   */
  const rule = (selector) => {
    const at = css.indexOf(selector);
    if (at < 0) return '';
    const close = css.indexOf('\n}', at);
    return close < 0 ? '' : css.slice(at, close + 2);
  };

  // Geometry is measured, not a guessed 64px bar: locale wrapping and
  // browser font metrics change its height. Real pixel alignment is covered
  // by launcher-sizes-browser.mjs; observer lifetime by nav-notch-measurement.
  const measured = rule('.nav-centre {');
  t('the circle uses the measured notch diameter', /width: var\(--nav-circle, 60px\)/.test(measured));
  t('the circle is centred on the measured bar edge', /bottom: calc\(var\(--nav-edge, 90px\) - var\(--nav-circle, 60px\) \/ 2\)/.test(measured));
  t('bar size changes update the shared geometry', /new ResizeObserver\(measure\)/.test(jsx));
  t('the real bar height and safe-area bottom determine the edge', /bar\.offsetHeight \+ parseFloat\(css\.bottom\)/.test(jsx));
  t('the circle leaves one pixel clearance inside the notch', /parseFloat\(css\.getPropertyValue\('--notch-r'\)\) \* 2 - 2/.test(jsx));

  // Preserve the existing quiet purple surface; the user requested sizing,
  // not replacement icons or a return to the older RGB/glow treatment.
  const dropRule = rule('.nav-centre-drop {');
  t('the drop is a plain circle', /border-radius: 50%;/.test(dropRule));
  t('the existing purple surface is preserved', /#d0c4ee/.test(dropRule) && /#191922/.test(dropRule));
  t('the surface does not add a busy RGB ramp', !/--rgb-3/.test(dropRule));
  const shadow = dropRule.match(/,\s*0 (\d+)px (\d+)px (-?\d+)px (#\w+)/);
  t('the drop retains its inset highlight and outer shadow', /box-shadow: inset/.test(dropRule) && Boolean(shadow));
  t('the outer shadow is neutral, not a coloured glow', shadow?.[4]?.startsWith('#000'));
  t('the shadow stays recessed with negative spread', Boolean(shadow) && Number(shadow[3]) <= -10);

  /*
   * ─── THE TRANSFORM CONFLICT THAT MADE IT JUMP ───────────────────────────
   * Reported: «دکمه پس از زدن به سمت راست میرود» — after tapping, the button
   * moved right and stayed there.
   *
   * The button is centred with `transform: translateX(-50%)`. Framer Motion
   * does not add to an existing transform, it writes the whole property. So
   * `whileTap={{ scale }}` on the BUTTON replaced the centring with
   * `scale(...)`, shoving it 21px right — and Framer kept owning the
   * property afterwards, so it never came back.
   *
   * The rule: nothing in JS or CSS may animate the transform of the element
   * that carries the centring. The press scales the inner `.nav-centre-drop`
   * instead, which has no centring of its own.
   */
  const centreFn = jsx.slice(jsx.indexOf('function CentreAction'), jsx.indexOf('export default function BottomNav'));
  t('the press does not animate the centred button itself',
    !/whileTap=\{still \? undefined : \{/.test(centreFn));
  t('the press scales the inner drop instead', /variants=\{\{ rest:/.test(centreFn));

  /*
   * RTL-SAFE CENTRING, NOT A PHYSICAL OFFSET.
   *
   * This pinned `transform: translateX(-50%)` — the technique the stylesheet
   * deliberately REPLACED, because a physical half-width offset pulls the drop
   * to the wrong side on RTL pages (the comment in src/index.css spells it
   * out). The rule is now `left: 0; right: 0; margin-inline: auto`, which
   * centres in both directions and still leaves `transform` free for the
   * press animation.
   *
   * What the check is actually for: the button must be centred by CSS the
   * button owns, and nothing may animate its transform. Both are asserted,
   * in whichever mechanism the stylesheet uses.
   */
  const centreRule = rule('.nav-centre {');
  const centredByCss = (/transform:\s*translateX\(-50%\)/.test(centreRule)
    || (/margin-inline:\s*auto/.test(centreRule) && (/inset-inline:\s*0/.test(centreRule) || (/left:\s*0/.test(centreRule) && /right:\s*0/.test(centreRule)))));
  t('the button keeps its CSS centring', centredByCss);
  t('...and it does not depend on a physical left/right pair (RTL-safe)',
    !/(?:^|[;{\s])left:\s*50%/.test(centreRule));
  /*
   * The active state must not use a transform either — it would be wiped by
   * the first tap and never reapplied, which is the same bug wearing a
   * different hat.
   */
  const activeRule = rule('.nav-centre.active .nav-centre-drop {');
  t('the active state does not fight Framer for the transform', !/transform:/.test(activeRule));

  /* The glyph must match where the button actually goes. Intent OS is now the
     control plane; Automatic Orders remains a specialised screen reached from
     the menu and from a compiled automation intent. */
  t('the centre button goes to Intent OS', /to: '\/intent'/.test(jsx));

  await act(async () => root.unmount());
  return rows;
}
