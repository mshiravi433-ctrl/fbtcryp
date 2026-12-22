import React, { useEffect, useRef, useState } from 'react';
import { workApi } from '../lib/brainWorkClient.js';
import { safeWorkUrl } from './AgentWorkspace.jsx';
import '../styles/agent-work-chat.css';

/** In-chat consumer of the SAME plans, durable tasks and versioned commands. */
export default function AgentWorkCard({ value, locale = 'fa', onChange, onPrompt, onOpenWorkspace, api = workApi }) {
  const fa = !locale.startsWith('en'), t = (a, b) => fa ? a : b;
  const [work, setWork] = useState(value), [detail, setDetail] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [refresh, setRefresh] = useState(0), [reviewRequired, setReviewRequired] = useState(false);
  const operation = useRef(null), live = useRef(true);
  useEffect(() => { setWork(value); }, [value]);
  useEffect(() => { live.current = true; return () => { live.current = false; operation.current?.abort(); }; }, []);
  useEffect(() => {
    setDetail(null);
    if (!work.missionId) return undefined;
    let mounted = true, loading = false; const ctrl = new AbortController();
    const load = async () => {
      if (loading || document.visibilityState === 'hidden') return;
      loading = true;
      try { const out = await api.detail(work.missionId, ctrl.signal); if (mounted) { setDetail(out); setError(''); } }
      catch (e) { if (mounted && !ctrl.signal.aborted) setError(e.message); }
      finally { loading = false; }
    };
    void load(); const timer = setInterval(load, 15000);
    document.addEventListener('visibilitychange', load);
    return () => { mounted = false; ctrl.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [api, work.missionId, work.version, work.revision, refresh]);
  async function run(fn, accept) {
    if (operation.current) return;
    const ctrl = new AbortController(); operation.current = ctrl; setBusy(true); setError('');
    try { const out = await fn(ctrl.signal); if (live.current && !ctrl.signal.aborted) accept(out); }
    catch (e) { if (live.current && !ctrl.signal.aborted) { setError(e.message); if (e.message === 'STALE_VERSION') setReviewRequired(true); if (e.message === 'WORK_PLAN_CHANGED') update({ kind: 'unavailable', goal: work.goal, symbol: work.symbol }, t('طرح تغییر کرده؛ دوباره پیش‌نمایش بگیر.', 'The plan changed; preview it again.')); } }
    finally { if (operation.current === ctrl) { operation.current = null; if (live.current) setBusy(false); } }
  }
  function update(next, content) { setReviewRequired(false); setWork(next); onChange?.(next, content); }
  const m = detail?.mission, tasks = detail?.tasks || [], completed = tasks.filter(task => task.status === 'completed').length;
  const status = value => fa ? ({ Pending: 'در صف', Planning: 'در حال برنامه‌ریزی', Running: 'در حال انجام', Paused: 'متوقف‌شده', Completed: 'تکمیل‌شده', Failed: 'ناموفق', Cancelled: 'لغوشده', queued: 'در صف', running: 'در حال انجام', completed: 'انجام‌شده', failed: 'ناموفق', cancelled: 'لغوشده' }[value] || value) : value;
  if (['clarify', 'refused', 'reference'].includes(work.kind)) return null;
  if (work.kind === 'control') {
    const actionLabel = { pause: t('توقف', 'pause'), resume: t('ادامه', 'resume'), cancel: t('لغو', 'cancel') }[work.action];
    const stale = reviewRequired || Boolean(m && m.version !== work.version);
    return <section className="fbt-chat-work" data-testid="chat-work-control" aria-label={t('تأیید فرمان پژوهش', 'Research command confirmation')}>
      <strong>{t('فرمان فقط برای همین پژوهش', 'Command for this research only')}</strong>
      <p>{m?.goal || work.goal}</p>
      <p>{t('درخواست:', 'Requested:')} {actionLabel || '—'} · {m ? status(m.status) : t('خواندن وضعیت…', 'Reading status…')}</p>
      <small>{t('تا زدن تأیید، هیچ وضعیتی تغییر نمی‌کند.', 'Nothing changes until you confirm.')}</small>
      {error && <p role="alert">{t('فرمان تأیید نشد؛ وضعیت را دوباره بررسی کن.', 'Command not confirmed. Review the current state again.')} <code>{error}</code></p>}
      {stale && <p role="status">{t('نسخهٔ کار تغییر کرده است؛ پیش از تأیید، فرمان را دوباره بررسی کن.', 'The task version changed. Review the command again before confirming.')}</p>}
      <div className="fbt-chat-work-actions">
        <button disabled={busy || !m || !actionLabel || stale || !Number.isInteger(work.version)} onClick={() => run(signal => api.command(work.missionId, work.action, work.version, signal), out => {
          if (!out.mission || out.mission.id !== work.missionId || typeof out.mission.status !== 'string') throw new Error('COMMAND_RECEIPT_REQUIRED');
          update({ kind: 'reference', missionId: work.missionId, symbol: work.symbol, goal: work.goal }, t(`وضعیت ثبت‌شدهٔ پژوهش: ${status(out.mission.status)}.`, `Registered research state: ${out.mission.status}.`));
        })}>{t(`تأیید ${actionLabel || ''} پژوهش`, `Confirm ${actionLabel || ''} research`)}</button>
        <button disabled={busy} onClick={() => run(signal => api.turn(work.request, locale, { missionId: work.missionId }, signal), out => {
          if (!out.handled || !out.agentWork) throw new Error('COMMAND_REVIEW_REQUIRED');
          update(out.agentWork, out.content);
        })}>{t('بررسی دوبارهٔ فرمان', 'Review command again')}</button>
        <button disabled={busy} onClick={() => update({ kind: 'reference', missionId: work.missionId, symbol: work.symbol, goal: work.goal }, t('از تأیید این فرمان صرف‌نظر شد؛ وضعیت کار تغییر نکرد.', 'This command was dismissed; task state was not changed.'))}>{t('صرف‌نظر از فرمان', 'Dismiss command')}</button>
      </div>
    </section>;
  }
  return <section className="fbt-chat-work" aria-label={t('پژوهش همین گفتگو', 'Research in this conversation')} data-testid="chat-work-card">
    <div className="fbt-chat-work-head"><strong>{m ? status(m.status) : t('طرح پژوهش', 'Research plan')}</strong><small>{t('فقط خواندنی · بدون اختیار مالی', 'Read-only · No financial authority')}</small></div>
    {error && <p role="alert">{t('درخواست انجام نشد؛ تازه‌سازی یا دوباره تلاش کن.', 'Request failed. Refresh or retry.')} <code>{error}</code></p>}
    {!work.missionId && work.plan && <><ol>{work.plan.steps.map(step => <li key={step.id}>{step.label}<code>{step.toolId}</code></li>)}</ol><p>{t('بودجهٔ مدل صفر است. فقط همین طرح اجرا می‌شود؛ تأیید در چت یا سکوت، شروع محسوب نمی‌شود.', 'Model budget is zero. Only this plan will run; chat text or silence is not approval to start.')}</p><button disabled={busy} onClick={() => run(signal => api.start(work.plan, signal), out => update({ kind: 'task', missionId: out.mission.id, goal: out.mission.goal || work.goal, symbol: work.symbol }, t('پژوهش در موتور ثبت شد؛ وضعیت از سرور خوانده می‌شود.', 'Research registered in the task engine; status is read from the server.')))}>{t('تأیید و شروع پژوهش', 'Confirm and start research')}</button></>}
    {!work.missionId && !work.plan && work.goal && <button disabled={busy} onClick={() => run(signal => api.preview(work.goal, locale, signal), out => update({ ...work, kind: 'plan', plan: out.plan }, t('طرح آماده است؛ هنوز شروع نشده.', 'Plan ready; not started.')))}>{t('دوباره پیش‌نمایش بگیر', 'Retry preview')}</button>}
    {work.missionId && !m && <p role="status">{t('در حال خواندن وضعیت ثبت‌شده…', 'Reading registered task status…')}</p>}
    {m && <><p>{m.goal}</p><progress aria-label={t('پیشرفت پژوهش', 'Research progress')} max={tasks.length || 1} value={completed} /><small>{completed}/{tasks.length} {t('مرحله انجام‌شده', 'steps completed')}</small><ol>{tasks.map(task => <li key={task.id}><span>{task.agent_id}</span><span>{status(task.status)}</span></li>)}</ol>
      {!['Completed', 'Failed', 'Cancelled'].includes(m.status) && <div className="fbt-chat-work-actions">{(m.status === 'Paused' ? ['resume', 'cancel'] : ['pause', 'cancel']).map(action => <button key={action} disabled={busy} onClick={() => run(signal => api.command(m.id, action, m.version, signal), () => setRefresh(n => n + 1))}>{({ pause: t('توقف', 'Pause'), resume: t('ادامه', 'Resume'), cancel: t('لغو', 'Cancel') })[action]}</button>)}</div>}
      {m.result && <div className="fbt-chat-work-result"><strong>{t('نتیجهٔ ثبت‌شده؛ نه قیمت زندهٔ جدید', 'Recorded result; not a new live price')}</strong><p>{typeof m.result.summary === 'string' ? m.result.summary : t('خلاصهٔ متنی ثبت نشده؛ گزارش کامل را در فضای کار ببین.', 'No text summary recorded; open the full workspace report.')}</p></div>}
      {m.error && <p role="status">{typeof m.error === 'string' ? m.error : m.error.code || 'TASK_FAILED'}</p>}
      {(detail.evidence || []).slice(0, 12).map(row => <details key={row.id}><summary>{row.source || row.producer || row.id} · {row.status}</summary><code>{row.id}</code>{safeWorkUrl(row.source_url) && <a href={safeWorkUrl(row.source_url)} rel="noopener noreferrer" target="_blank">{t('منبع', 'Source')}</a>}</details>)}
      <div className="fbt-chat-work-actions"><button disabled={busy} onClick={() => setRefresh(n => n + 1)}>{t('تازه‌سازی', 'Refresh')}</button><button disabled={busy} onClick={() => onPrompt?.(fa ? 'ریسک همین پژوهش چی بود؟' : 'What was the risk in this research?')}>{t('دربارهٔ ریسک توضیح بده', 'Explain the risk')}</button><button disabled={busy} onClick={() => onPrompt?.(fa ? 'خلاصه، ریسک و منابع همین پژوهش را بگو' : 'Summarize this report, its risk and sources')}>{t('خلاصه و شواهد', 'Summary and evidence')}</button><button disabled={busy} onClick={() => onPrompt?.(fa ? 'چه چیزی در همین پژوهش ناقص مانده و آیا این گزارش هنوز قابل اتکاست؟' : 'What is missing and how reliable is this report?')}>{t('کمبودها و اتکاپذیری', 'Gaps and reliability')}</button><button onClick={() => onOpenWorkspace?.(work.missionId)}>{t('گزارش کامل', 'Full report')}</button></div>
    </>}
  </section>;
}
