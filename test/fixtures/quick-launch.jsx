import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import i18n, { setLanguage } from '../../src/i18n/index.js';
import QuickAccess from '../../src/components/QuickAccess';
import DecisionOrb from '../../src/components/DecisionOrb';
import MarketTrenches from '../../src/components/market/MarketTrenches';
import LaunchExplorer from '../../src/components/launch/LaunchExplorer';
import '../../src/index.css';
import '../../src/styles/market-banners-studio.css';
import '../../src/styles/launch.css';
const SolanaSwap = lazy(() => import('../../src/pages/SolanaSwap'));
const params = new URLSearchParams(location.search);
await setLanguage(params.get('lang') || 'fa');
document.documentElement.dir = i18n.dir();
document.documentElement.dataset.theme = params.get('theme') || 'dark';
function Probe() { const l = useLocation(); return <output data-testid="fixture-route">{l.pathname}{l.search}</output>; }
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={['/launch']}><Probe /><Suspense fallback={<p>Loading…</p>}><Routes>
  <Route path="/launch" element={<main className="mx-market" style={{ maxWidth: 980, margin: '30px auto', padding: '0 16px 180px' }}><MarketTrenches /><LaunchExplorer /><DecisionOrb /><QuickAccess centered={params.get('side') !== 'true'} /></main>} />
  <Route path="/solana" element={<SolanaSwap />} />
  <Route path="*" element={<p>Navigation destination</p>} />
</Routes></Suspense></MemoryRouter>);
