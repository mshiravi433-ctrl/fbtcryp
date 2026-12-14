import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import i18n, { setLanguage } from '../../src/i18n';
import FbtRadioBox from '../../src/components/FbtRadioBox';
import RadioPanel from '../../src/components/RadioPanel';
import QuickAccess from '../../src/components/QuickAccess';
import MoreSheet from '../../src/components/MoreSheet';
import { CentreAction } from '../../src/components/BottomNav';
import SwapDirectionButton from '../../src/components/SwapDirectionButton';
import '../../src/index.css';
import '../../src/styles/news-modern.css';
const params = new URLSearchParams(location.search);
await setLanguage(params.get('lang') || 'fa');
document.documentElement.dir = i18n.dir();
document.documentElement.dataset.theme = params.get('theme') || 'dark';
function Fixture() {
  const route = useLocation();
  const [more, setMore] = useState(false);
  const [flips, setFlips] = useState(0);
  return <><output data-testid="fixture-route">{route.pathname}</output><main className="page news-page">
    <FbtRadioBox /><RadioPanel />
    <div className="swap-direction-row"><SwapDirectionButton label="Flip test assets" onClick={() => setFlips(value => value + 1)} /></div>
    <output data-testid="flips">{flips}</output>
    <button type="button" onClick={() => setMore(true)}>Open directory</button>
  </main><QuickAccess footer /><MoreSheet open={more} onClose={() => setMore(false)} />
  <div style={{ display: 'none' }}><CentreAction label="AI" still /></div></>;
}
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/news']}><Fixture /></MemoryRouter>);
