import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import MarketFbtNetworks from './MarketFbtNetworks';
import MarketDefiIntel from './MarketDefiIntel';
import MarketCapitalPulse from './MarketCapitalPulse';

const INTEL_TABS = [
  { id: 'pulse', labelKey: 'marketPhase2.pulseTitle', accent: '#22e5f8' },
  { id: 'defi', labelKey: 'marketPhase2.defiTitle', accent: '#b18cfe' },
  { id: 'networks', labelKey: 'marketPhase2.netTitle', accent: '#19ec9f' }
];

function IntelTabGlyph({ id }) {
  const common = {
    width: 14,
    height: 14,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true
  };
  if (id === 'pulse') {
    return (
      <svg {...common}>
        <path d="M3 12h4l3-7 4 14 3-7h4" />
      </svg>
    );
  }
  if (id === 'defi') {
    return (
      <svg {...common}>
        <polygon points="12 2 2 7 12 12 22 7 12 2" />
        <polyline points="2 17 12 22 22 17" />
        <polyline points="2 12 12 17 22 12" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="12" r="3" />
      <circle cx="5" cy="6" r="2" />
      <circle cx="19" cy="6" r="2" />
      <circle cx="5" cy="18" r="2" />
      <circle cx="19" cy="18" r="2" />
      <path d="m7 7.5 3 2.5m4-2.5-3 2.5m-4 6.5 3-2.5m4 2.5-3-2.5" />
    </svg>
  );
}

function MarketIntelRail({ coins, global, vs, overviewIntel }) {
  const { t } = useTranslation();
  const [active, setActive] = useState('pulse');

  return (
    <section className="mx-intel-rail" aria-label={t('marketIntel.overviewAria')}>
      <div className="mx-intel-rail-bar" role="group" aria-label={t('marketIntel.overviewAria')}>
        {INTEL_TABS.map((tab) => {
          const selected = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={selected}
              className={`mx-intel-rail-tab${selected ? ' is-active' : ''}`}
              data-tab-id={tab.id}
              style={{ '--intel-acc': tab.accent }}
              onClick={() => setActive(tab.id)}
            >
              <span className="mx-intel-rail-ico" aria-hidden="true">
                <IntelTabGlyph id={tab.id} />
              </span>
              <span>{t(tab.labelKey)}</span>
              <span className="mx-intel-rail-dot" aria-hidden="true" />
            </button>
          );
        })}
      </div>

      <div className="mx-intel-rail-panel">
        <div className="mx-intel-rail-pane" hidden={active !== 'pulse'}>
          <MarketCapitalPulse coins={coins} global={global} vs={vs} />
        </div>
        <div className="mx-intel-rail-pane" hidden={active !== 'defi'}>
          <MarketDefiIntel
            defi={overviewIntel.defi}
            global={global}
            loading={overviewIntel.loading}
            offline={overviewIntel.offline}
            onRefresh={overviewIntel.refresh}
          />
        </div>
        <div className="mx-intel-rail-pane" hidden={active !== 'networks'}>
          <MarketFbtNetworks swapNetworks={overviewIntel.swapNetworks} />
        </div>
      </div>
    </section>
  );
}

export default memo(MarketIntelRail);
