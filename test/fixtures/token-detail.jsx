import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { MotionConfig } from 'framer-motion';
import i18n, { setLanguage } from '../../src/i18n/index.js';
import CoinDetail from '../../src/pages/CoinDetail.jsx';
import '../../src/index.css';
import '../../src/styles/smart-money.css';

// Real page/components/hooks; the browser runner supplies offline API responses.
const params = new URLSearchParams(location.search);
await setLanguage(params.get('lang') || 'fa');
document.documentElement.lang = i18n.language;
document.documentElement.dir = i18n.dir();
document.documentElement.dataset.theme = params.get('theme') || 'dark';
function FixtureNav() {
  const navigate = useNavigate();
  return <nav style={{ padding: 8 }} aria-label="Test navigation"><button id="fixture-bitcoin" onClick={() => navigate('/coin/bitcoin')}>BTC</button><button id="fixture-ethereum" onClick={() => navigate('/coin/ethereum')}>ETH</button></nav>;
}
createRoot(document.getElementById('root')).render(
  <MotionConfig reducedMotion="user"><MemoryRouter initialEntries={['/coin/ethereum']}><div className="app-shell"><FixtureNav /><Routes><Route path="/coin/:id" element={<CoinDetail />} /></Routes></div></MemoryRouter></MotionConfig>
);
