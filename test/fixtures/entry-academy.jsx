import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import i18n, { setLanguage } from '../../src/i18n';
import { WalletProvider } from '../../src/context/WalletContext';
import Rewards from '../../src/pages/Rewards';
import Learn from '../../src/pages/Learn';
import Splash from '../../src/pages/Splash';
import Welcome from '../../src/pages/Welcome';
import '../../src/index.css';
const params = new URLSearchParams(location.search);
await setLanguage(params.get('lang') || 'fa');
document.documentElement.dir = i18n.dir();
document.documentElement.dataset.theme = params.get('theme') || 'dark';
const mode = params.get('mode') || 'rewards';
const routes = { rewards: '/rewards?tab=rewards&section=wheel', learn: '/learn' };
const content = mode === 'splash' ? <Splash hideGalaxy onStart={() => { document.body.dataset.started = 'true'; }} />
  : mode === 'welcome' ? <Welcome onDone={() => { document.body.dataset.continued = 'true'; }} />
  : mode === 'learn' ? <Learn /> : <Rewards />;
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[routes[mode] || '/']}><WalletProvider><div className="app-shell">{content}</div></WalletProvider></MemoryRouter>);
