import LaunchEmblem from '../components/LaunchEmblem';
import '../styles/launch-studio.css';
import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { openUrl, isSafeUrl } from '../lib/browser';
import { IconInstagram, IconLinkedin, IconBriefcase, IconMail, IconXLogo, IconSwap, IconShield, IconWallet, IconChevronRight } from '../components/Icons';
import { SOCIAL_CHANNELS, isMailChannel } from '../lib/socials';
import GalaxyBackdrop from '../components/GalaxyBackdrop';
import { fluidSupported } from '../lib/fluidSupported';

/*
 * The same accounts Contact links to — imported, not copied. The copy had
 * already drifted (no Crunchbase, and English `label` strings on a screen that
 * renders in twelve languages), which is exactly how a duplicated list rots.
 */
const SOCIALS = SOCIAL_CHANNELS;

/* The glyph lives with the screen, the channel list does not: lib/socials.js is
 * plain data so a server-side render or a test can import it without React. */
const SOCIAL_MARKS = {
  x: IconXLogo,
  linkedin: IconLinkedin,
  instagram: IconInstagram,
  crunchbase: IconBriefcase,
  email: IconMail
};

/**
 * SPLASH — the first thing anyone sees.
 *
 * ─── WHY THIS EXISTS ────────────────────────────────────────────────────────
 * The old first-run flow asked for a language twice: once on Welcome, then
 * again as step 0 of Onboarding. Two consecutive screens asking the same
 * question reads as a bug, and it is the worst possible first impression —
 * before the user has seen anything the product does, they have already been
 * made to repeat themselves.
 *
 * So the duplicate is gone and this takes its place: one branded moment, then
 * straight into the app. Language and name stay together on Welcome, which is
 * where they belong — the name field's own label is unreadable until the
 * language is right.
 *
 * ─── THE BACKDROP ───────────────────────────────────────────────────────────
 * Requested: the starfield behind this screen should become an interactive
 * fluid — colours that swirl and change as the hand moves across the screen —
 * with no foreign branding, and without slowing the app down.
 *
 * So the backdrop is a WebGL2 fluid (FluidBackdrop.jsx) whenever the device
 * can run one, and the galaxy starfield otherwise. The fluid is shown ONLY
 * here, never behind Welcome/Onboarding/the Guide, and it is destroyed the
 * moment the user taps Start — the whole engine (context, loop, listeners)
 * unmounts with the screen, so the seconds it costs are the seconds the user
 * is actually looking at it. Devices without WebGL2 float targets, or with
 * reduced motion requested (Android battery saver forces it), get the galaxy
 * — which renders static in that case.
 *
 * Everything else here is a one-shot entrance: the only looping DOM element
 * is the slow ring rotation, and it stops mattering when the screen unmounts.
 * `useReducedMotion` is honoured for the same reason it always was — a
 * spinning, pulsing first screen is a genuine accessibility problem, and this
 * is the one screen nobody can skip.
 */
export default function Splash({ onStart, hideGalaxy }) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();

  // The optional GPU engine is not part of the first-paint graph. Keep the
  // galaxy and Start button usable while it loads, or if the chunk is offline.
  // No GPU context/animation is mounted if the splash has already closed.
  const [fluid] = useState(() => fluidSupported());
  const [FluidEngine, setFluidEngine] = useState(null);
  useEffect(() => {
    if (!fluid || hideGalaxy) return;
    let active = true;
    import('../components/FluidBackdrop').then((mod) => {
      if (active) setFluidEngine(() => mod.default);
    }).catch(() => { /* The galaxy remains visible on a failed optional load. */ });
    return () => { active = false; };
  }, [fluid, hideGalaxy]);


  return (
    <div className="splash">
      {/* The backdrop: an interactive WebGL fluid when the device can run one,
          the drawn galaxy otherwise (see FluidBackdrop.jsx for why a video was
          the wrong build — the same reasoning that originally kept the galaxy
          drawn still holds). */}
      {!hideGalaxy && (FluidEngine ? <FluidEngine /> : <GalaxyBackdrop />)}

      {/* Soft colour wash over the backdrop, tying it to the brand hues. */}
      <div className="splash-glow" aria-hidden="true" />

      <div className="splash-center">
        <div className="launch-edition">FBT / YOUR ONCHAIN SPACE</div>
        <LaunchEmblem animated />

        <motion.h1
          className="splash-name"
          initial={reduced ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduced ? { duration: 0 } : { delay: 0.45, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
          FBT&nbsp;Swap
        </motion.h1>

        <motion.p
          className="splash-tag"
          initial={reduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduced ? { duration: 0 } : { delay: 0.58, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
          {t('splash.tagline')}
        </motion.p>
      </div>

      <div className="launch-capabilities">
        {[[IconSwap, 'swap'], [IconWallet, 'wallet'], [IconShield, 'security']].map(([Icon, key]) =>
          <span key={key}><Icon width={18} height={18} aria-hidden="true" /><span>{t(`guide.rail.${key}`)}</span></span>)}
      </div>
      <motion.div
        className="splash-foot"
        initial={reduced ? false : { opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduced ? { duration: 0 } : { delay: 0.75, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <motion.button
          type="button"
          className="btn btn-primary splash-btn"
          whileTap={reduced ? undefined : { scale: 0.97 }}
          onClick={onStart}
          autoFocus
        >
          <span>{t('splash.start')}</span><IconChevronRight width={19} height={19} aria-hidden="true" />
        </motion.button>

        {/*
          Social links under Start.
          
          openUrl (Custom Tabs) rather than window.open: inside the packaged
          app a bare WebView hides the address bar, so the user cannot see
          which domain they landed on — and a wallet vouching for an
          unverifiable page is a phishing surface. mailto: falls through to the
          OS handler, which openUrl already accounts for.
        */}
        <div className="splash-socials">
          {SOCIALS.map(({ id, url, mark }) => {
            const Icon = SOCIAL_MARKS[id] ?? IconMail;
            return (
              /*
               * An <a href>, not a button with an onClick: on the launch screen
               * there is no page to come back to, so a refused opener used to
               * leave the user on a screen with a dead icon. The href is the
               * floor; openUrl is the improvement that puts the link in a Custom
               * Tab (visible address bar) when the shell can provide one.
               *
               * openUrl only accepts https - by design, so no caller can
               * introduce a javascript: or data: link. mailto: is REJECTED by
               * it, so mail is left to the anchor itself.
               */
              <a
                key={id}
                href={url}
                className="splash-social"
                {...(isMailChannel({ url }) || !isSafeUrl(url) ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
                aria-label={t(`contact.social.${id}`)}
                title={t(`contact.social.${id}`)}
                onClick={(event) => {
                  if (isMailChannel({ url })) return;
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                  if (!isSafeUrl(url)) return;
                  event.preventDefault();
                  openUrl(url);
                }}
              >
                <Icon width={18} height={18} />
              </a>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}
