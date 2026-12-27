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
  STALE_VERSION: ['وضعیت کار تغییر کرده است؛ گزارش را تازه کن و دوباره فرمان بده.', 'Task state changed. Refresh the report before retrying the command.'],
  WORKER_UNAVAILABLE: ['پردازشگر پایدار در دسترس نیست؛ وضعیت اتصال موتور را بررسی کن.', 'The durable worker is unavailable. Check the engine connection status.'],
  RATE_LIMITED: ['درخواست‌ها زیاد است؛ کمی صبر کن و دوباره تلاش کن.', 'Too many requests. Wait briefly and retry.'],
  WORK_PLAN_CHANGED: ['طرح تغییر کرده است؛ دوباره پیش‌نمایش بگیر.', 'The plan changed. Preview it again.'],
  SECURE_TASK_STORAGE_REQUIRED: ['ذخیره‌سازی امن مرورگر برای جلوگیری از کار تکراری لازم است.', 'Secure browser storage is required to prevent duplicate tasks.']
};
export default function AgentWorkspace({ locale = 'fa', draft = '', onDraftChange = () => {}, onBack = () => {}, initialMissionId = null, onDiscuss, cortex = null, api = workApi }) {
  const fa = !locale.startsWith('en'), t = (a, b) => fa ? a : b;
  const statusLabel = value => fa ? ({ Pending: 'در صف', Planning: 'در حال برنامه‌ریزی', Running: 'در حال انجام', 'Waiting Approval': 'منتظر تأیید', Paused: 'متوقف‌شده', Completed: 'تکمیل‌شده', Failed: 'ناموفق', Cancelled: 'لغوشده', queued: 'در صف', running: 'در حال انجام', completed: 'انجام‌شده', failed: 'ناموفق', cancelled: 'لغوشده' }[value] || value) : value;
  const agentLabel = value => ({ market_analyst: t('خواندن دادهٔ بازار', 'Market analysis'), technical_analyst: t('تحلیل تکنیکال', 'Technical analysis'), news_analyst: t('بررسی اخبار', 'News analysis'), risk_manager: t('ارزیابی ریسک', 'Risk assessment'), smart_money: t('بررسی پول هوشمند', 'Smart money'), onchain_analyst: t('تحلیل زنجیره‌ای', 'On-chain analysis'), research_agent: t('پژوهش', 'Research'), final_judge: t('جمع‌بندی شواهد', 'Evidence review') }[value] || value);
  const [goal, setGoal] = useState(draft), [plan, setPlan] = useState(null), [list, setList] = useState([]);
  const [available, setAvailable] = useState(null), [selected, setSelected] = useState(initialMissionId), [detail, setDetail] = useState(null);
  const [health, setHealth] = useState(null), [checkedAt, setCheckedAt] = useState(null), [detailFresh, setDetailFresh] = useState(false);
  const [readError, setReadError] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [revision, setRevision] = useState(0);
  const operation = useRef(null), generation = useRef(0), active = useRef(true), selection = useRef(selected);
  selection.current = selected;
  useEffect(() => { if (initialMissionId) setSelected(initialMissionId); }, [initialMissionId]);
  useEffect(() => { active.current = true; return () => { active.current = false; operation.current?.abort(); }; }, []);
  useEffect(() => { setPlan(null); generation.current++; operation.current?.abort(); operation.current = null; setBusy(false); }, [locale]);
  // One serial polling loop: no overlapping list/detail reads or clearing progress
  // between refreshes. Abort when hidden/unmounted; poll running work faster.
  useEffect(() => {
    let live = true, timer, ctrl;
    const refresh = async () => {
      clearTimeout(timer);
      ctrl?.abort();
      if (!live || document.visibilityState === 'hidden') return;
      ctrl = new AbortController(); const signal = ctrl.signal;
      let delay = 60000;
      try {
        const out = await api.list(signal);
        if (!live || signal.aborted) return;
        setAvailable(out.available === true); setHealth(out.health || null);
        setList(out.missions || []); setCheckedAt(Date.now()); setReadError('');
        if ((out.missions || []).some(m => ['Pending', 'Planning', 'Running', 'Waiting Approval'].includes(m.status))) delay = 5000;
        if (selected) {
          try {
            const next = await api.detail(selected, signal);
            if (!live || signal.aborted) return;
            setDetail(next); setDetailFresh(true);
            if (['Pending', 'Planning', 'Running', 'Waiting Approval'].includes(next.mission?.status)) delay = 5000;
          } catch (e) {
            if (!live || signal.aborted) return;
            setDetailFresh(false); setReadError(e.message); delay = 15000;
          }
        }
      } catch (e) {
        if (!live || signal.aborted) return;
        setAvailable(false); setHealth(null); setDetailFresh(false); setReadError(e.message); delay = 15000;
      } finally {
        if (live && !signal.aborted) timer = setTimeout(refresh, delay);
      }
    };
    const visibility = () => {
      clearTimeout(timer); ctrl?.abort(); setDetailFresh(false);
      if (document.visibilityState !== 'hidden') void refresh();
    };
    void refresh(); document.addEventListener('visibilitychange', visibility);
    return () => { live = false; clearTimeout(timer); ctrl?.abort(); document.removeEventListener('visibilitychange', visibility); };
  }, [api, selected, revision]);
  useEffect(() => { setDetail(null); setDetailFresh(false); }, [selected]);
  async function run(fn, accept) {
    if (operation.current) return;
    const ctrl = new AbortController(), epoch = generation.current;
    operation.current = ctrl; setBusy(true); setError('');
    try { const out = await fn(ctrl.signal); if (active.current && !ctrl.signal.aborted && epoch === generation.current) accept(out); }
    catch (e) { if (active.current && !ctrl.signal.aborted && epoch === generation.current) { setError(e.message); if (e.message === 'WORK_PLAN_CHANGED') setPlan(null); if (e.message === 'STALE_VERSION') { setDetailFresh(false); setRevision(v => v + 1); } } }
    finally { if (operation.current === ctrl) { operation.current = null; if (active.current) setBusy(false); } }
  }
  function edit(value) {
    generation.current++; operation.current?.abort(); operation.current = null;
    setBusy(false); setGoal(value); onDraftChange(value); setPlan(null); setError('');
  }
  const mission = detail?.mission, tasks = detail?.tasks || [], completed = tasks.filter(task => task.status === 'completed').length;
  const terminal = mission && ['Completed', 'Failed', 'Cancelled'].includes(mission.status);
  const displayError = messages[error || readError]?.[fa ? 0 : 1] || t('درخواست انجام نشد؛ اتصال را بررسی و دوباره تلاش کن.', 'Request failed. Check the connection and retry.');
  return <section className="fbt-workspace" dir={fa ? 'rtl' : 'ltr'} data-testid="agent-workspace">
    <div className="fbt-work-head"><div><small>FBT AGENT · WORKSPACE</small><h2>{t('هدفت را بگو؛ مراحلش را دنبال کن.', 'Your goal. A traceable workflow.')}</h2></div><button onClick={onBack}>{t('بازگشت به چت', 'Back to chat')}</button></div>
    <p className="fbt-work-muted">{t('هدف پژوهشی تک‌دارایی را بنویس. ابتدا طرح را ببین، سپس شروع را تأیید کن. پیشرفت از سرور خوانده می‌شود، نه انیمیشن نمایشی.', 'Describe a single-asset research goal. Review the plan, then explicitly start. Progress comes from the server, not a simulated animation.')}</p>
    <p className="fbt-work-guard">{t('فقط پژوهش خواندنی · بودجهٔ مدل: صفر · بدون امضا و انتقال دارایی', 'Read-only research · Model budget: $0 · No signing or funds movement')}</p>
    {available !== true && <p role="status">{available === null ? t('در حال بررسی موتور کار…', 'Checking task engine…') : t('موتور پایدار در دسترس نیست؛ شروع غیرفعال است.', 'Durable worker unavailable; starting is disabled.')}</p>}
    {(error || readError) && <div role="alert" className="fbt-work-error">{displayError}</div>}
    <section className="fbt-work-connections" aria-label={t('وضعیت اتصال‌ها', 'Connection status')} data-testid="work-connections">
      <div><small>{t('موتور کار سرور', 'Server task engine')}</small><strong>{available === true ? t('پاسخ‌گو', 'Responding') : available === false ? t('ناموجود', 'Unavailable') : t('در حال بررسی', 'Checking')}</strong>{checkedAt && <time dateTime={new Date(checkedAt).toISOString()}>{t('آخرین پاسخ', 'Last response')}: {new Date(checkedAt).toLocaleTimeString(locale)}</time>}</div>
      <div><small>{t('مدل زبانی در این کار', 'Language model in this workflow')}</small><strong>{t('فراخوانی نشده · بودجه صفر', 'Not requested · $0 budget')}</strong></div>
      <div><small>{t('کورتکس محلی دستگاه', 'Device-local Cortex')}</small><strong>{cortex?.paused ? t('متوقف', 'Paused') : cortex?.lastError ? t('خطای موتور', 'Runtime error') : cortex?.ready ? t('آماده', 'Ready') : t('آماده نشده', 'Not initialized')}</strong><span>{t('حسگر عددی مستقل؛ نه مدل زبان و نه تأیید گزارش سرور', 'Separate numeric sensor; not a language model or verification of the server report')}</span></div>
      <div><small>{t('منابع زندهٔ بیرونی', 'Live external providers')}</small><strong>{t('با اتصال صف تأیید نمی‌شوند', 'Not verified by queue connectivity')}</strong></div>
      {health?.checks && <details><summary>{t('جزئیات اتصال موتور', 'Engine connection checks')}</summary><ul>{Object.entries(health.checks).map(([key, ok]) => <li key={key}>{({ enabled: t('فعال', 'Enabled'), durable: t('ذخیرهٔ پایدار', 'Durable storage'), worker: t('پردازشگر', 'Worker'), scheduler: t('زمان‌بند', 'Scheduler'), healthy: t('بدون خطای ثبت‌شده', 'No recorded worker error'), notStopped: t('بدون توقف اضطراری', 'No emergency stop') })[key] || key}: {ok === true ? '✓' : '—'}</li>)}</ul></details>}
    </section>
    <form className="fbt-work-card" onSubmit={event => { event.preventDefault(); run(signal => api.preview(goal, locale, signal), out => setPlan(out.plan)); }}>
      <label htmlFor="fbt-work-goal">{t('چه چیزی را بررسی کنم؟', 'What would you like researched?')}</label>
      <textarea id="fbt-work-goal" maxLength={1200} value={goal} onChange={event => edit(event.target.value)} placeholder={t('مثلاً: تحلیل تکنیکال BTC همراه با اخبار و ریسک', 'For example: research BTC technicals, news and risk')} />
      <div className="fbt-work-foot"><small>{t('شروع، درخواست و نتیجه را روی سرور برای هویت این دستگاه ثبت می‌کند.', 'Starting records this request and result on the server under this device identity.')}</small><button disabled={busy || available !== true || goal.trim().length < 5}>{t('پیش‌نمایش طرح', 'Preview plan')}</button></div>
    </form>
    {plan && <section className="fbt-work-card" aria-label={t('طرح کار', 'Work plan')}><h3>{plan.goal}</h3><p className="fbt-work-muted">{t('طرح‌ریز فعلی محدود و قاعده‌محور است. هنوز کاری شروع نشده.', 'The current planner is bounded and rule-based. Nothing has started yet.')}</p><ol>{plan.steps.map(step => <li key={step.id}>{agentLabel(step.id)}<code>{step.toolId}</code></li>)}</ol>
      <button disabled={busy || available !== true} onClick={() => run(signal => api.start(plan, signal), out => { setSelected(out.mission.id); setPlan(null); setRevision(v => v + 1); })}>{t('تأیید و شروع پژوهش', 'Confirm and start research')}</button></section>}
    <div className="fbt-work-head"><h3>{t('کارها و گزارش‌ها', 'Tasks & reports')}</h3><button disabled={busy} onClick={() => { setError(''); setRevision(v => v + 1); }}>{t('تازه‌سازی وضعیت', 'Refresh status')}</button></div>
    <p className="fbt-work-muted">{t('وضعیت کار فعال هر ۵ ثانیه، سایر کارها هر دقیقه و هنگام بازگشت تازه می‌شود. خروج از صفحه کار ثبت‌شده را لغو نمی‌کند.', 'Active work refreshes every 5 seconds; other work every minute and on return. Leaving this page does not cancel registered work.')}</p>
    <div className="fbt-work-grid"><div className="fbt-work-list">{list.map(item => <button key={item.id} aria-pressed={item.id === selected} onClick={() => { setError(''); setDetailFresh(false); if (item.id === selected) setRevision(v => v + 1); else setSelected(item.id); }}><small>{statusLabel(item.status)}</small><strong>{item.goal}</strong></button>)}{!list.length && <p>{t('هنوز کاری ثبت نشده.', 'No registered work yet.')}</p>}</div>
      {mission && <article className="fbt-work-card fbt-work-report"><small>{statusLabel(mission.status)}</small><h3>{mission.goal}</h3>{!detailFresh && <p role="status">{t('گزارش ذخیره‌شده؛ اتصال تازه تأیید نشده. فرمان‌ها تا تازه‌سازی غیرفعال‌اند.', 'Stored report; fresh connection not confirmed. Commands are disabled until refreshed.')}</p>}<p>{t('مراحل انجام‌شده:', 'Completed steps:')} {completed}/{tasks.length}</p><progress max={tasks.length || 1} value={completed} aria-label={t('پیشرفت کار', 'Task progress')} />
        <ol className="fbt-work-timeline">{tasks.map(task => <li key={task.id}><strong>{agentLabel(task.agent_id)}</strong><span>{statusLabel(task.status)}</span>{task.error && <small>{t('خطای مرحله ثبت شده؛ برای جزئیات، رسید امن سرور را بررسی کن.', 'A step error was recorded; inspect the safe server receipt for details.')}</small>}</li>)}</ol>
        {!terminal && <div className="fbt-work-actions">{(mission.status === 'Paused' ? ['resume', 'cancel'] : ['pause', 'cancel']).map(action => <button key={action} disabled={busy || !detailFresh || available !== true} onClick={() => {
          const id = mission.id;
          run(signal => api.command(id, action, mission.version, signal), () => { if (selection.current === id) setRevision(v => v + 1); });
        }}>{({ pause: t('توقف', 'Pause'), resume: t('ادامه', 'Resume'), cancel: t('لغو', 'Cancel') })[action]}</button>)}</div>}
        {detail.insights && <section className="fbt-work-result" data-testid="work-evidence-health"><h4>{t('بازبینی شواهد ثبت‌شده', 'Stored evidence review')}</h4><p>{t('رسیدهای با تأیید ثبت‌شده', 'Receipts with recorded verification')}: {detail.insights.counts.recordedVerified}/{detail.insights.counts.receipts} · {t('منقضی', 'Expired')}: {detail.insights.counts.expired} · {t('زمان نامشخص', 'Unknown time')}: {detail.insights.counts.unknownTime}</p><p>{t('مراحل با پوشش کامل', 'Covered steps')}: {detail.insights.coverage.completed}/{detail.insights.coverage.expected}</p>{detail.insights.opposingStances && <p>{t('بین تحلیل‌های ثبت‌شده تعارض صعودی/نزولی وجود دارد.', 'Stored analyses contain opposing bullish/bearish positions.')}</p>}<small>{t('این بازبینی از رسیدهای ذخیره‌شده است؛ بررسی تازهٔ بازار یا تضمین صحت نیست.', 'This review uses stored receipts, not a fresh market check or a correctness guarantee.')}</small></section>}
        {mission.result && <div className="fbt-work-result"><h4>{t('نتیجهٔ ثبت‌شده', 'Recorded result')}</h4><p>{text(mission.result.summary || mission.result)}</p><small>{t('وضعیت متن مدل:', 'Model text status:')} {text(mission.result.modelStatus || 'not_requested')}</small></div>}
        {mission.error && <p role="status">{t('کار با خطای ثبت‌شده مواجه شده است.', 'This task has a recorded error.')}</p>}
        {onDiscuss && <button onClick={() => onDiscuss(mission)}>{t('ادامهٔ گفتگو دربارهٔ این گزارش', 'Discuss this report in chat')}</button>}
        <h4>{t('شواهد و رسید ابزارها', 'Evidence & tool receipts')}</h4>{(detail.evidence || []).map(row => <details key={row.id}><summary>{text(row.source || row.producer || row.id)} · {text(row.status)}</summary><p>{text(row.summary || row.normalized)}</p>{safeWorkUrl(row.source_url) && <a href={safeWorkUrl(row.source_url)} target="_blank" rel="noopener noreferrer">{t('منبع', 'Source')}</a>}<code>{text(row.raw_sha256)}</code></details>)}
      </article>}
    </div>
  </section>;
}
