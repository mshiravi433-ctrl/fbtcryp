import React, { useEffect, useRef, useState } from 'react';
import { workApi } from '../lib/brainWorkClient.js';
import '../styles/agent-workspace.css';

const text = value => typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value);
export function safeWorkUrl(value) {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null; } catch { return null; }
}
const messages = {
  WORK_ASSET_REQUIRED: ['نام یک دارایی مثل BTC را مشخص کن.', 'Specify one asset, such as BTC.'],
  WORK_SINGLE_ASSET_REQUIRED: ['فعلاً برای هر دارایی یک کار جدا بساز.', 'Create one task per asset for now.'],
  WORK_SCOPE_UNSUPPORTED: ['این هدف خارج از دامنهٔ پژوهشی فعلی است؛ هدف را محدودتر کن.', 'This goal is outside the current research scope. Please narrow it.'],
  WORK_FINANCIAL_ACTION_REQUIRES_WALLET_FLOW: ['عملیات مالی فقط در مسیر تأیید کیف پول انجام می‌شود.', 'Financial actions require the wallet confirmation flow.'],
  WORK_PLAN_CHANGED: ['طرح تغییر کرده است؛ دوباره پیش‌نمایش بگیر.', 'The plan changed. Preview it again.'],
  SECURE_TASK_STORAGE_REQUIRED: ['ذخیره‌سازی امن مرورگر برای جلوگیری از کار تکراری لازم است.', 'Secure browser storage is required to prevent duplicate tasks.']
};
export default function AgentWorkspace({ locale = 'fa', draft = '', onDraftChange = () => {}, onBack = () => {}, initialMissionId = null, onDiscuss, api = workApi }) {
  const fa = !locale.startsWith('en'), t = (a, b) => fa ? a : b;
  const statusLabel = value => fa ? ({ Pending: 'در صف', Planning: 'در حال برنامه‌ریزی', Running: 'در حال انجام', 'Waiting Approval': 'منتظر تأیید', Paused: 'متوقف‌شده', Completed: 'تکمیل‌شده', Failed: 'ناموفق', Cancelled: 'لغوشده', queued: 'در صف', running: 'در حال انجام', completed: 'انجام‌شده', failed: 'ناموفق', cancelled: 'لغوشده' }[value] || value) : value;
  const agentLabel = value => ({ market_analyst: t('خواندن دادهٔ بازار', 'Market analysis'), technical_analyst: t('تحلیل تکنیکال', 'Technical analysis'), news_analyst: t('بررسی اخبار', 'News analysis'), risk_manager: t('ارزیابی ریسک', 'Risk assessment'), smart_money: t('بررسی پول هوشمند', 'Smart money'), onchain_analyst: t('تحلیل زنجیره‌ای', 'On-chain analysis'), research_agent: t('پژوهش', 'Research'), final_judge: t('جمع‌بندی شواهد', 'Evidence review') }[value] || value);
  const [goal, setGoal] = useState(draft), [plan, setPlan] = useState(null), [list, setList] = useState([]);
  const [available, setAvailable] = useState(null), [selected, setSelected] = useState(initialMissionId), [detail, setDetail] = useState(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const operation = useRef(null), generation = useRef(0), active = useRef(true), selection = useRef(selected);
  selection.current = selected;
  useEffect(() => { if (initialMissionId) setSelected(initialMissionId); }, [initialMissionId]);
  useEffect(() => { active.current = true; return () => { active.current = false; operation.current?.abort(); }; }, []);
  useEffect(() => { setPlan(null); generation.current++; operation.current?.abort(); setBusy(false); }, [locale]);
  useEffect(() => {
    let live = true; const ctrl = new AbortController();
    api.list(ctrl.signal).then(out => { if (live) { setAvailable(out.available === true); setList(out.missions || []); } }).catch(e => {
      if (live && !ctrl.signal.aborted) { setAvailable(false); setError(e.message); }
    });
    return () => { live = false; ctrl.abort(); };
  }, [api, revision]);
  useEffect(() => {
    setDetail(null);
    if (!selected) return undefined;
    let live = true; const ctrl = new AbortController();
    api.detail(selected, ctrl.signal).then(out => { if (live) setDetail(out); }).catch(e => { if (live && !ctrl.signal.aborted) setError(e.message); });
    return () => { live = false; ctrl.abort(); };
  }, [api, selected, revision]);
  useEffect(() => {
    const refresh = () => { if (document.visibilityState !== 'hidden') setRevision(v => v + 1); };
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);
  async function run(fn, accept) {
    if (operation.current) return;
    const ctrl = new AbortController(), epoch = generation.current;
    operation.current = ctrl; setBusy(true); setError('');
    try { const out = await fn(ctrl.signal); if (active.current && !ctrl.signal.aborted && epoch === generation.current) accept(out); }
    catch (e) { if (active.current && !ctrl.signal.aborted && epoch === generation.current) { setError(e.message); if (e.message === 'WORK_PLAN_CHANGED') setPlan(null); } }
    finally { if (operation.current === ctrl) { operation.current = null; if (active.current) setBusy(false); } }
  }
  function edit(value) {
    generation.current++; operation.current?.abort(); operation.current = null;
    setBusy(false); setGoal(value); onDraftChange(value); setPlan(null); setError('');
  }
  const mission = detail?.mission, tasks = detail?.tasks || [], completed = tasks.filter(task => task.status === 'completed').length;
  const terminal = mission && ['Completed', 'Failed', 'Cancelled'].includes(mission.status);
  const displayError = messages[error]?.[fa ? 0 : 1] || t('درخواست انجام نشد؛ اتصال را بررسی و دوباره تلاش کن.', 'Request failed. Check the connection and retry.');
  return <section className="fbt-workspace" dir={fa ? 'rtl' : 'ltr'} data-testid="agent-workspace">
    <div className="fbt-work-head"><div><small>FBT AGENT · WORKSPACE</small><h2>{t('هدفت را بگو؛ مراحلش را دنبال کن.', 'Your goal. A traceable workflow.')}</h2></div><button onClick={onBack}>{t('بازگشت به چت', 'Back to chat')}</button></div>
    <p className="fbt-work-muted">{t('هدف پژوهشی تک‌دارایی را بنویس. ابتدا طرح را ببین، سپس شروع را تأیید کن. پیشرفت از سرور خوانده می‌شود، نه انیمیشن نمایشی.', 'Describe a single-asset research goal. Review the plan, then explicitly start. Progress comes from the server, not a simulated animation.')}</p>
    <p className="fbt-work-guard">{t('فقط پژوهش خواندنی · بودجهٔ مدل: صفر · بدون امضا و انتقال دارایی', 'Read-only research · Model budget: $0 · No signing or funds movement')}</p>
    {available !== true && <p role="status">{available === null ? t('در حال بررسی موتور کار…', 'Checking task engine…') : t('موتور پایدار در دسترس نیست؛ شروع غیرفعال است.', 'Durable worker unavailable; starting is disabled.')}</p>}
    {error && <div role="alert" className="fbt-work-error">{displayError}<small>{error}</small></div>}
    <form className="fbt-work-card" onSubmit={event => { event.preventDefault(); run(signal => api.preview(goal, locale, signal), out => setPlan(out.plan)); }}>
      <label htmlFor="fbt-work-goal">{t('چه چیزی را بررسی کنم؟', 'What would you like researched?')}</label>
      <textarea id="fbt-work-goal" maxLength={1200} value={goal} onChange={event => edit(event.target.value)} placeholder={t('مثلاً: تحلیل تکنیکال BTC همراه با اخبار و ریسک', 'For example: research BTC technicals, news and risk')} />
      <div className="fbt-work-foot"><small>{t('شروع، درخواست و نتیجه را روی سرور برای هویت این دستگاه ثبت می‌کند.', 'Starting records this request and result on the server under this device identity.')}</small><button disabled={busy || available !== true || goal.trim().length < 5}>{t('پیش‌نمایش طرح', 'Preview plan')}</button></div>
    </form>
    {plan && <section className="fbt-work-card" aria-label={t('طرح کار', 'Work plan')}><h3>{plan.goal}</h3><p className="fbt-work-muted">{t('طرح‌ریز فعلی محدود و قاعده‌محور است. هنوز کاری شروع نشده.', 'The current planner is bounded and rule-based. Nothing has started yet.')}</p><ol>{plan.steps.map(step => <li key={step.id}>{agentLabel(step.id)}<code>{step.toolId}</code></li>)}</ol>
      <button disabled={busy || available !== true} onClick={() => run(signal => api.start(plan, signal), out => { setSelected(out.mission.id); setPlan(null); setRevision(v => v + 1); })}>{t('تأیید و شروع پژوهش', 'Confirm and start research')}</button></section>}
    <div className="fbt-work-head"><h3>{t('کارها و گزارش‌ها', 'Tasks & reports')}</h3><button disabled={busy} onClick={() => { setError(''); setRevision(v => v + 1); }}>{t('تازه‌سازی وضعیت', 'Refresh status')}</button></div>
    <p className="fbt-work-muted">{t('وضعیت هر دقیقه و هنگام بازگشت به صفحه تازه می‌شود. خروج از صفحه کار ثبت‌شده را لغو نمی‌کند.', 'Refreshes every minute and on return. Leaving this page does not cancel registered work.')}</p>
    <div className="fbt-work-grid"><div className="fbt-work-list">{list.map(item => <button key={item.id} aria-pressed={item.id === selected} onClick={() => { setError(''); setSelected(item.id); }}><small>{statusLabel(item.status)}</small><strong>{item.goal}</strong></button>)}{!list.length && <p>{t('هنوز کاری ثبت نشده.', 'No registered work yet.')}</p>}</div>
      {mission && <article className="fbt-work-card fbt-work-report"><small>{statusLabel(mission.status)}</small><h3>{mission.goal}</h3><p>{t('مراحل انجام‌شده:', 'Completed steps:')} {completed}/{tasks.length}</p><progress max={tasks.length || 1} value={completed} aria-label={t('پیشرفت کار', 'Task progress')} />
        <ol className="fbt-work-timeline">{tasks.map(task => <li key={task.id}><strong>{agentLabel(task.agent_id)}</strong><span>{statusLabel(task.status)}</span>{task.error && <small>{text(task.error)}</small>}</li>)}</ol>
        {!terminal && <div className="fbt-work-actions">{(mission.status === 'Paused' ? ['resume', 'cancel'] : ['pause', 'cancel']).map(action => <button key={action} disabled={busy} onClick={() => {
          const id = mission.id;
          run(signal => api.command(id, action, mission.version, signal), () => { if (selection.current === id) setRevision(v => v + 1); });
        }}>{({ pause: t('توقف', 'Pause'), resume: t('ادامه', 'Resume'), cancel: t('لغو', 'Cancel') })[action]}</button>)}</div>}
        {mission.result && <div className="fbt-work-result"><h4>{t('نتیجهٔ ثبت‌شده', 'Recorded result')}</h4><p>{text(mission.result.summary || mission.result)}</p><small>{t('وضعیت متن مدل:', 'Model text status:')} {text(mission.result.modelStatus || 'not_requested')}</small></div>}
        {mission.error && <p role="status">{text(mission.error)}</p>}
        {onDiscuss && <button onClick={() => onDiscuss(mission)}>{t('ادامهٔ گفتگو دربارهٔ این گزارش', 'Discuss this report in chat')}</button>}
        <h4>{t('شواهد و رسید ابزارها', 'Evidence & tool receipts')}</h4>{(detail.evidence || []).map(row => <details key={row.id}><summary>{text(row.source || row.producer || row.id)} · {text(row.status)}</summary><p>{text(row.summary || row.normalized)}</p>{safeWorkUrl(row.source_url) && <a href={safeWorkUrl(row.source_url)} target="_blank" rel="noopener noreferrer">{t('منبع', 'Source')}</a>}<code>{text(row.raw_sha256)}</code></details>)}
      </article>}
    </div>
  </section>;
}
