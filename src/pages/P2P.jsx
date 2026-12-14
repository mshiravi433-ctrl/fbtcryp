import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import PageTransition, { riseIn } from '../components/PageTransition';
import InfoBox from '../components/InfoBox';
import AdBanner from '../components/AdBanner';
import { useTelegram } from '../context/TelegramContext';
import { useWallet, shortAddress } from '../context/WalletContext';
import SendSheet from '../components/SendSheet';
import TapToPay from '../components/TapToPay';
import P2PMarket from '../components/P2PMarket';
import P2PSafetyCenter from '../components/P2PSafetyCenter';
import '../styles/tab-rail.css';
import P2PHeroMark from '../components/P2PHeroMark';
import { AnimatedMarket, AnimatedSwap, AnimatedWallet, useStill } from '../components/AnimatedIcon';
import {
  IconArrowUpRight, IconCard, IconChevronLeft, IconCoins, IconShield, IconWallet
} from '../components/Icons';
import SegIndicator from '../components/SegIndicator';
import PayGatewayPanel from '../components/PayGatewayPanel';
import '../styles/pay-gateway.css';
import '../styles/p2p-modern.css';
import '../styles/p2p-studio.css';

const TAB_KEYS = ['market', 'otc', 'pay'];

/**
 * The tab's own animated glyph.
 *
 * A static icon inside a live tab strip looks switched off next to a moving
 * one, so each tab draws the same vocabulary as the bottom nav — geometry
 * that animates, not a glyph that scales. `active` gates it: only the tab you
 * are on is in motion, so three tabs never compete for the eye, and `still`
 * (OS reduced-motion OR the app's own toggle) renders the plain shape.
 */
const TAB_ANIMATED = { market: AnimatedMarket, otc: AnimatedSwap, pay: AnimatedWallet };

export default function P2P() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const still = useStill();
  const { haptic } = useTelegram();
  const wallet = useWallet();
  const [tab, setTab] = useState('market');
  const [sendOpen, setSendOpen] = useState(false);
  const tabRefs = useRef({});

  const selectTab = (next, moveFocus = false) => {
    setTab(next);
    setSendOpen(false);
    haptic?.('select');
    if (moveFocus) requestAnimationFrame(() => tabRefs.current[next]?.focus());
  };

  const handleTabKeyDown = (event, current) => {
    const rtl = document.documentElement.dir === 'rtl';
    const step = (event.key === 'ArrowRight' ? (rtl ? -1 : 1) : event.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0);
    let next = null;
    if (step) {
      const index = TAB_KEYS.indexOf(current);
      next = TAB_KEYS[(index + step + TAB_KEYS.length) % TAB_KEYS.length];
    } else if (event.key === 'Home') next = TAB_KEYS[0];
    else if (event.key === 'End') next = TAB_KEYS[TAB_KEYS.length - 1];
    if (!next) return;
    event.preventDefault();
    selectTab(next, true);
  };

  return (
    <PageTransition>
      <div className={`p2p-page p2p-studio${still ? ' is-still' : ''}`}>
        <motion.header className="p2p-hero" variants={riseIn} initial="hidden" animate="show">
          <span className="p2p-hero-grid" aria-hidden="true" />
          <span className="p2p-hero-bloom p2p-hero-bloom-a" aria-hidden="true" />
          <span className="p2p-hero-bloom p2p-hero-bloom-b" aria-hidden="true" />

          <div className="p2p-hero-content">
            <div className="p2p-hero-topline">
              <button className="icon-btn p2p-back" type="button" onClick={() => navigate(-1)} aria-label={t('common.back')}>
                <IconChevronLeft width={18} height={18} />
              </button>
              <span className="p2p-eyebrow"><span className="p2p-eyebrow-dot" />{t('p2p.eyebrow')}</span>
              <span className="p2p-hero-live" aria-hidden="true"><i /><i /><i /></span>
            </div>

            <h1 className="p2p-title">{t('p2p.title')}</h1>
            <p className="p2p-subtitle">{t('p2p.subtitle')}</p>

          </div>

          <P2PHeroMark still={still} />
        </motion.header>

        <nav className="segmented seg-lg p2p-main-tabs" role="tablist" aria-label={t('p2p.tabListLabel')}>
          {TAB_KEYS.map((key) => {
            const Glyph = TAB_ANIMATED[key];
            const active = tab === key;
            return (
              <button
                key={key}
                ref={(node) => { tabRefs.current[key] = node; }}
                type="button"
                role="tab"
                id={`p2p-tab-${key}`}
                aria-controls="p2p-active-panel"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={active ? 'active' : ''}
                onClick={() => selectTab(key)}
                onKeyDown={(event) => handleTabKeyDown(event, key)}
                style={{ isolation: 'isolate' }}
              >
                {active && <SegIndicator id="p2p-main-tabs" className="seg-indicator p2p-tab-indicator" />}
                <span className="p2p-tab-icon">
                  <Glyph active={active} still={still} width={16} height={16} />
                </span>
                <span className="p2p-tab-copy">
                  <span className="p2p-tab-label">{t(`p2p.tab.${key}`)}</span>
                  <span className="p2p-tab-hint">{t(`p2p.tabHint.${key}`)}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <motion.div
          key={tab}
          id="p2p-active-panel"
          className={`p2p-tab-panel p2p-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`p2p-tab-${tab}`}
          tabIndex={0}
          variants={riseIn}
          initial="hidden"
          animate="show"
        >
          {tab === 'market' ? (
            <>
              <div className="p2p-desk-heading">
                <div><span className="p2p-section-kicker">{t('p2p.marketKicker')}</span><h2>{t('p2p.marketHeading')}</h2></div>
                <span className="p2p-desk-symbol" aria-hidden="true"><IconCoins width={21} height={21} /></span>
              </div>

              <P2PMarket showFeedStatus />

            </>
          ) : tab === 'otc' ? (
            <>
              <motion.section className="p2p-otc-hero" variants={riseIn} initial="hidden" animate="show">
                <div className="p2p-otc-hero-top">
                  <span className="p2p-otc-icon"><IconSwapGlyph still={still} /></span>
                  <span className="p2p-otc-badge"><span className="p2p-otc-badge-dot" />{t('p2p.otcBadge')}</span>
                </div>
                <h2>{t('p2p.otcTitle')}</h2>
                <p>{t('p2p.otcBody')}</p>
              </motion.section>

              <div className="p2p-otc-grid">
                <motion.section className="p2p-send-card" variants={riseIn} initial="hidden" animate="show">
                  <div className="p2p-send-card-head">
                    <span className="p2p-send-icon"><IconArrowUpRight width={19} height={19} /></span>
                    <div className="p2p-send-title-wrap">
                      <span className="p2p-section-kicker">{t('p2p.sendKicker')}</span>
                      <h3>{t('p2p.sendDirect')}</h3>
                    </div>
                    <span className={`p2p-wallet-status ${wallet.isConnected ? 'is-connected' : 'is-disconnected'}`}>
                      <span />{wallet.isConnected ? t('p2p.walletReady') : t('p2p.walletNeeded')}
                    </span>
                  </div>

                  {wallet.isConnected ? (
                    <>
                      <div className="p2p-wallet-preview">
                        <div className="p2p-wallet-network">
                          <span className="p2p-network-mark"><IconWallet width={14} height={14} /></span>
                          <div>
                            <span className="p2p-wallet-label">{t('p2p.networkLabel')}</span>
                            <strong>{wallet.chainOk ? (wallet.chain?.name || String(wallet.chainId)) : t('p2p.chainId', { id: wallet.chainId })}</strong>
                          </div>
                        </div>
                        <div className="p2p-wallet-address">
                          <span className="p2p-wallet-label">{t('p2p.yourAddress')}</span>
                          <strong className="mono" dir="ltr">{shortAddress(wallet.address, 5)}</strong>
                        </div>
                      </div>
                      <button className="btn btn-primary p2p-send-button" type="button" onClick={() => setSendOpen(true)}>
                        <IconArrowUpRight width={16} height={16} />
                        {t('p2p.openSend')}
                      </button>
                    </>
                  ) : (
                    <div className="p2p-wallet-empty">
                      <p>{t('p2p.connectFirst')}</p>
                      <button className="btn btn-primary p2p-send-button" type="button" onClick={() => navigate('/wallet')}>
                        <IconWallet width={16} height={16} />
                        {t('wallet.connect')}
                      </button>
                    </div>
                  )}

                  <div className="p2p-irreversible-note" role="note">
                    <IconShield width={15} height={15} aria-hidden="true" />
                    <p>{t('p2p.otcNotice')}</p>
                  </div>
                </motion.section>

              </div>

              <InfoBox title={t('tap.title')} tone="info" id="tap-to-pay" icon={<IconCard width={16} height={16} />}>
                <TapToPay onAddress={() => setSendOpen(true)} />
              </InfoBox>

              <AdBanner slot="swap" />
              <SendSheet open={sendOpen} onClose={() => setSendOpen(false)} />
            </>
          ) : (
            <div className="p2p-pay-shell">
              <PayGatewayPanel />
            </div>
          )}
        </motion.div>
        {tab !== 'pay' && <P2PSafetyCenter key={`safety-${tab}`} mode={tab} />}
      </div>
    </PageTransition>
  );
}

/** The OTC hero's own glyph — the animated swap, sized for a 40px tile. */
function IconSwapGlyph({ still }) {
  return <AnimatedSwap active still={still} width={21} height={21} />;
}
