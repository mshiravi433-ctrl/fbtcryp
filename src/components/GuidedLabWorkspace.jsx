import './GuidedDomainReport.css';
import { Component, lazy, Suspense, useEffect, useState } from 'react';
import '../styles/lab-v2.css';
import '../styles/lab-modern.css';
import '../styles/lab-polish.css';
// Same components and device-only store as /lab, not copies or text summaries.
export const LAB_WORKSPACE_ACTIONS = ['predict', 'paper', 'invest', 'guide', 'challenges', 'lessons', 'risk', 'glossary', 'strategy', 'defi', 'whatif', 'compare', 'level', 'leaderboard'];
const tools = Object.fromEntries(LAB_WORKSPACE_ACTIONS.map(action => [action, lazy(() => import('./GuidedLabTools.jsx').then(module => ({ default: module.labTools[action] })))]));

class LabToolBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p role="alert">{this.props.locale.startsWith('fa') ? 'ابزار آزمایشگاه بارگذاری نشد؛ ابزار را ببند و دوباره باز کن. چت و حساب واقعی تغییر نکرده‌اند.' : 'The Lab tool could not load. Close and reopen it; chat and real accounts are unchanged.'}</p> : this.props.children; }
}
export default function GuidedLabWorkspace({ action, locale = 'en', disabled = false }) {
  const [open, setOpen] = useState(false), fa = locale.startsWith('fa'), Tool = tools[action];
  useEffect(() => setOpen(false), [action]);
  if (!Tool) return null;
  return <section className="gfc-engine" data-testid="guided-lab-workspace">
    <h4>{fa ? 'ابزار واقعی آزمایشگاه، همین‌جا در چت' : 'The actual Lab tool, here in chat'}</h4>
    <p>{fa ? 'محیط آموزشی و مجازی؛ تغییر تمرین در حافظهٔ محلی همین دستگاه ثبت می‌شود. موجودی و نمودار تمرینی پول یا پیش‌بینی واقعی نیست؛ اطلاعات تمرین به مدل بیرونی ارسال نمی‌شود.' : 'Virtual educational workspace. Exercise changes persist only in this device’s Lab store. Practice balances/charts are not money or forecasts; exercise state is not sent to external models.'}</p>
    {!open ? <button type="button" disabled={disabled} onClick={() => setOpen(true)}>{fa ? 'بازکردن تمرین در همین چت' : 'Open this exercise in chat'}</button> : <>
      <button type="button" onClick={() => setOpen(false)}>{fa ? 'بستن ابزار آزمایشگاه' : 'Close Lab tool'}</button>
      <fieldset disabled={disabled} style={{ minWidth: 0, border: 0, padding: 0 }}><div className="lab2" inert={disabled ? '' : undefined}><LabToolBoundary key={action} locale={locale}><Suspense fallback={<p>{fa ? 'بارگذاری ابزار…' : 'Loading tool…'}</p>}><Tool onBack={() => setOpen(false)} /></Suspense></LabToolBoundary></div></fieldset>
    </>}
  </section>;
}
