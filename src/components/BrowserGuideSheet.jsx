import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import Guide from '../pages/Guide';
import { lockBodyScroll } from '../lib/scrollLock';
import '../styles/browser-guide-sheet.css';

/** The same safety lessons as the app, in a half-screen browser dialog.
 * Never mounts welcome, a wallet form or a promotional carousel. */
export default function BrowserGuideSheet() {
  const { t } = useTranslation();
  const ref = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    const unlock = lockBodyScroll();
    ref.current?.focus();
    return () => { unlock(); if (previous?.isConnected) previous.focus?.(); };
  }, []);
  const trapFocus = event => {
    if (event.key !== 'Tab') return;
    const nodes = [...ref.current.querySelectorAll('button:not(:disabled), a[href], select, input, [tabindex="0"]')]
      .filter(node => node.getClientRects().length);
    const first = nodes[0]; const last = nodes.at(-1);
    if (!first) { event.preventDefault(); return; }
    if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === ref.current)) {
      event.preventDefault(); first.focus();
    }
  };
  return createPortal(<div className="browser-guide-backdrop">
    <section className="browser-guide-dialog" ref={ref} role="dialog" aria-modal="true" aria-label={t('guide.title')} tabIndex={-1} onKeyDown={trapFocus}>
      <div className="browser-guide-handle" aria-hidden="true" />
      <Guide presentation="sheet" />
    </section>
  </div>, document.body);
}
