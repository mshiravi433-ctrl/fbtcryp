import { useRef } from 'react';
import { AI_TRADE_ENABLED } from '../../lib/features';
import { useModalFocus } from '../../hooks/useModalFocus.js';
import NeuralCore from './NeuralCore.jsx';
import AssistantConnectionStatus from './AssistantConnectionStatus.jsx';

/** Navigation only. Opening AI Trade never connects a key or places an order. */
export default function AssistantNavigation({ locale='en', t, aiTab, serverReachable, serverCheckedAt, onClose, onTab, onNavigate, onCortex, onActions }) {
  const dialogRef=useRef(null);
  useModalFocus(dialogRef,onClose);
  const copy=(key)=>t(`intentAIOS.navigation.${key}`);
  return (
          <div className="iaos-nav-overlay" onClick={() => onClose()}>
            <aside ref={dialogRef} tabIndex={-1} id="iaos-navigation" className="iaos-nav-drawer iaos-nav-fullscreen" dir={/^(fa|ar|ur)(-|$)/i.test(locale) ? 'rtl' : 'ltr'} role="dialog" aria-modal="true" aria-label={copy('menu')} onClick={(event) => event.stopPropagation()}>
              <div className="iaos-nav-head">
                <div className="iaos-nav-brand">
                  <NeuralCore state={serverReachable === false ? 'offline' : 'idle'} size={36} label={copy('core')} />
                  <div>
                    <strong>FBT AGENT</strong>
                    <small>{copy('command')}</small>
                  </div>
                </div>
                <div className="iaos-nav-head-actions">
                  {AI_TRADE_ENABLED && <button type="button" className="iaos-nav-back-app iaos-nav-ai-trade" data-testid="intent-ai-menu-trade"
                    onClick={() => { onClose(); onNavigate('/ai-trade'); }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 17l5-5 4 3 7-8M15 7h4v4" /></svg>
                    <span>{copy('trade')}</span>
                  </button>}
                  <button type="button" className="iaos-nav-close" onClick={() => onClose()} aria-label={t('common.close')}>✕</button>
                </div>
              </div>
              <nav className="iaos-nav-links" aria-label={copy('sections')}>
                {[
                  ['chat', copy('chat'), copy('chatDesc'), <svg key="i" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>],
                  ['work', copy('workspace'), copy('workspaceDesc'), <span key="i" aria-hidden="true">▤</span>],
                  ['agents', copy('agents'), copy('agentsDesc'), <svg key="i" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" /><circle cx="9.5" cy="10" r="1.2" fill="currentColor" /><circle cx="14.5" cy="10" r="1.2" fill="currentColor" /><path d="M9 15h6" /></svg>],
                  ['activity', copy('activity'), copy('activityDesc'), <svg key="i" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>],
                  ['more', t('nav.more'), copy('moreDesc'), <svg key="i" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.8" /><rect x="14" y="3" width="7" height="7" rx="1.8" /><rect x="3" y="14" width="7" height="7" rx="1.8" /><rect x="14" y="14" width="7" height="7" rx="1.8" /></svg>]
                ].map(([tab, label, desc, icon]) => (
                  <button type="button" key={tab} className="iaos-nav-card" aria-label={label} aria-description={desc} aria-current={aiTab === tab ? 'page' : undefined} onClick={() => { onTab(tab); onClose(); }}>
                    <span className="iaos-nav-card-icon">{icon}</span>
                    <span className="iaos-nav-card-copy">
                      <strong>{label}</strong>
                      <small>{desc}</small>
                    </span>
                  </button>
                ))}
                <button type="button" className="iaos-nav-card" aria-label={copy('cortex')} aria-description={copy('cortexDesc')} onClick={() => { onClose(); onCortex(); }}>
                  <span className="iaos-nav-card-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 3v4M12 17v4M3 12h4M17 12h4" /></svg></span>
                  <span className="iaos-nav-card-copy">
                    <strong>{copy('cortex')}</strong>
                    <small>{copy('cortexDesc')}</small>
                  </span>
                </button>
                <button type="button" className="iaos-nav-card" aria-label={copy('actions')} aria-description={copy('actionsDesc')} onClick={() => { onClose(); onActions(); }}>
                  <span className="iaos-nav-card-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg></span>
                  <span className="iaos-nav-card-copy">
                    <strong>{copy('actions')}</strong>
                    <small>{copy('actionsDesc')}</small>
                  </span>
                </button>
              </nav>
              <div className="iaos-nav-footer">
                <div className="iaos-nav-info">
                  <AssistantConnectionStatus reachable={serverReachable} checkedAt={serverCheckedAt} t={t} variant="menu" />
                  <span role="status" data-testid="neural-intelligence-chip">{copy('depth')}</span>
                </div>
                <button
                  type="button"
                  className="iaos-nav-back-footer"
                  onClick={() => { onClose(); onNavigate('/'); }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9.5 12 3l9 6.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1V9.5Z" /></svg>
                  <span>{copy('back')}</span>
                </button>
              </div>
            </aside>
          </div>
  );
}
