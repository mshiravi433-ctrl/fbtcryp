/** One conversation contract for chat and workspace. Reads never start work. */
import { workTurnKind, referencedWorkIntent, workQuestionFacets } from '../src/lib/intent-ai/chat/workConversation.js';
import { classifyRequest } from '../src/lib/intent-ai/orchestrator/centralBrain.js';
import { redactSecrets, containsSensitiveKeyOrPhrase } from '../src/lib/intent-ai/orchestrator/redact.js';
import { planWork, workspaceAvailable } from './brainWorkPlan.js';
import { buildWorkInsights, renderInsightFacet } from './brainWorkInsights.js';
import { MissionError } from './missionControl/store.js';
const items = value => Array.isArray(value) ? value.slice(0, 8).map(v => clip(v, 400)) : [];
const clip = (value, limit = 1400) => redactSecrets(typeof value === 'string' ? value : JSON.stringify(value ?? null)).slice(0, limit);

export function savedWorkContext(detail, options = {}) {
  const m = detail.mission, insights = buildWorkInsights(detail, options);
  return {
    missionId: m.id, goal: clip(m.goal, 1200), symbol: m.input?.symbol || null, status: m.status,
    recordedAt: m.completed_at || m.updated_at || null,
    quality: { state: insights.state, assessedAt: insights.assessedAt, counts: insights.counts, coverage: insights.coverage, liveMarketVerified: false },
    summary: m.result?.summary ? clip(m.result.summary) : null,
    risk: (detail.tasks || []).filter(t => t?.agent_id === 'risk_manager' && t.status === 'completed').slice(0, 16).map(t => {
      const analysis = insights.analyses.find(a => a.taskId === t.id);
      const supported = analysis?.support === 'recorded_verified';
      return { level: supported ? t.output?.riskLevel || null : null, summary: supported ? clip(t.output?.summary || '') : null, support: analysis?.support || 'missing_receipt', freshness: analysis?.freshness || 'unknown' };
    }),
    limits: items(m.result?.limits), conflicts: items(m.result?.conflicts), dissent: items(m.result?.dissent),
    evidence: insights.receipts.slice(0, 12).map(e => ({ id: e.id, source: e.source, status: e.verification === 'recorded_verified' ? 'verified' : e.verification, producer: e.producer, receivedAt: e.receivedAt })),
    insights,
    provenance: 'owner-scoped stored task; not a fresh market observation', financialAuthority: false
  };
}
export function renderWorkAnswer(message, snapshot, locale = 'fa') {
  const fa = !locale.startsWith('en'), t = (a, b) => fa ? a : b;
  const recorded = Number(snapshot.recordedAt);
  const asOf = recorded > 0 && Number.isFinite(new Date(recorded).getTime()) ? new Date(recorded).toISOString() : t('زمان ثبت نامشخص', 'recorded time unknown');
  const head = `${asOf}\n${snapshot.symbol || ''} · ${snapshot.status}\n${t('این پاسخ از گزارش ذخیره‌شدهٔ همین پژوهش است، نه بررسی تازهٔ بازار.', 'This answers from this research task’s stored report, not a fresh market check.')}`;
  const requested = workQuestionFacets(message);
  const facets = requested.length ? requested : ['summary'];
  const title = { summary: t('خلاصه', 'Summary'), status: t('وضعیت و مراحل', 'Status and steps'), risk: t('ریسک', 'Risk'), sources: t('منابع و رسیدها', 'Sources and receipts'), limits: t('محدودیت‌ها', 'Limitations'), conflicts: t('اختلاف تحلیل‌ها', 'Disagreements'), freshness: t('تازگی و اتکاپذیری', 'Freshness and reliability'), coverage: t('پوشش و کمبودها', 'Coverage and gaps'), diagnosis: t('علت ثبت‌شدهٔ مشکل', 'Recorded failure diagnosis'), analyses: t('مقایسهٔ تحلیل‌های ثبت‌شده', 'Compare recorded analyses') };
  function answer(facet) {
    if (facet === 'sources') return [snapshot.evidence.length
      ? snapshot.evidence.map(e => `${e.source || e.producer || e.id} · ${e.status} · ${e.id}`).join('\n')
      : t('هنوز رسیدی ثبت نشده است.', 'No receipts have been recorded yet.'),
      snapshot.insights?.coverage?.unsupported?.length ? t('اتصال برخی رسیدها به همین مرحله تأیید نشده است؛ فهرست منابع به‌معنی تأیید نتیجه نیست.', 'Some receipts are not verified as belonging to their task; a source listing does not verify the conclusion.') : ''
    ].filter(Boolean).join('\n');
    if (facet === 'risk') return snapshot.risk.length
      ? snapshot.risk.map(r => r.support !== 'recorded_verified'
        ? t('خروجی ریسک بدون رسید معتبرِ متصل به همین کار است؛ نتیجهٔ ریسک را بازگو نمی‌کنم.', 'The risk output has no unambiguous verified receipt bound to this task; its risk conclusion is withheld.')
        : `${r.level || ''}: ${r.summary}${r.freshness === 'expired' ? t(' · رسید منقضی؛ فقط تاریخی', ' · Expired receipt; historical only') : r.freshness !== 'within_recorded_ttl' ? t(' · تازگی رسید تأیید نشده', ' · Receipt freshness not established') : ''}`).join('\n')
      : t('ارزیابی ریسک تکمیل‌شده‌ای ثبت نشده؛ ریسک را حدس نمی‌زنم.', 'No completed risk assessment is recorded; I will not guess the risk.');
    if (facet === 'limits') return snapshot.limits?.length ? clip(snapshot.limits) : t('محدودیت تفصیلی در نتیجه ثبت نشده؛ این به معنی نبود محدودیت نیست.', 'No detailed limits are recorded. That does not mean there are no limitations.');
    if (facet === 'conflicts') return [snapshot.conflicts?.length || snapshot.dissent?.length ? clip({ conflicts: snapshot.conflicts, dissent: snapshot.dissent }) : t('تضاد یا نظر مخالف در این نتیجه ثبت نشده؛ این تأیید مستقل صحت نیست.', 'No conflict or dissent is recorded. That is not independent verification.'), snapshot.insights?.opposingStances ? t('با این حال، موضع صعودی و نزولی در خروجی عوامل ثبت شده است؛ برای جزئیات مقایسهٔ تحلیل‌های همین گزارش را بخواه.', 'However, opposing bullish and bearish agent positions are recorded; ask to compare this report’s analyses for detail.') : ''].filter(Boolean).join('\n');
    if (facet === 'summary') return snapshot.summary || t('هنوز نتیجهٔ نهایی ثبت نشده؛ وضعیت و مراحل فعلی را در کارت می‌بینی.', 'No final result is recorded yet. The card shows the current task state.');
    return renderInsightFacet(facet, snapshot.insights, locale);
  }
  const body = facets.map(facet => `${title[facet]}\n${answer(facet)}`).join('\n\n');
  return `${head}\n\n${body}`;
}

const readOnlyKinds = new Set(['market_analysis', 'smart_money_scan', 'daily_report', 'research']);
/** Rebuild only supported research facets from SERVER steps, never browser text. */
export function similarWorkGoal(mission, symbol) {
  if (!readOnlyKinds.has(mission.kind) || !Array.isArray(mission.plan) || !mission.plan.length) throw new MissionError('WORK_REVISION_UNSUPPORTED');
  const terms = { market_analyst: 'market', technical_analyst: 'technical', news_analyst: 'news', risk_manager: 'risk', smart_money: 'smart money', onchain_analyst: 'on-chain', research_agent: 'research', final_judge: '' };
  if (mission.plan.some(step => !Object.hasOwn(terms, step.id))) throw new MissionError('WORK_REVISION_UNSUPPORTED');
  // A new, explicit research scope, not a claim to copy every old assumption,
  // horizon or conditional instruction. The plan is previewed again before start.
  return `Analyze ${symbol} ${mission.plan.map(step => terms[step.id]).filter(Boolean).join(', ')}`;
}
function referencedTurn({ owner, message, locale, engine, detail, intent }) {
  const fa = !locale.startsWith('en'), t = (a, b) => fa ? a : b, m = detail.mission;
  const ref = { kind: 'reference', missionId: m.id, symbol: m.input?.symbol, goal: m.goal };
  const reply = content => ({ ok: true, handled: true, content, agentWork: ref });
  if (!readOnlyKinds.has(m.kind)) return reply(t('این مسیر فقط پژوهش خواندنی را پیگیری می‌کند؛ کار مالی را از مسیر مجوز خودش مدیریت کن.', 'This conversation path only manages read-only research; manage financial work through its permission flow.'));
  if (intent.kind === 'control') {
    const allowed = { pause: ['Pending', 'Planning', 'Running', 'Waiting Approval'], resume: ['Paused'], cancel: ['Pending', 'Planning', 'Running', 'Waiting Approval', 'Paused', 'Failed'] };
    if (!allowed[intent.action]?.includes(m.status)) return reply(t(`وضعیت فعلی «${m.status}» است؛ این فرمان در این وضعیت قابل تأیید نیست.`, `The task is ${m.status}; this command cannot be confirmed in its current state.`));
    if (intent.action === 'resume') {
      const state = engine.status(owner);
      if (state.emergencyStop || state.globalStop) return reply(t('توقف اضطراری فعال است؛ ادامهٔ پژوهش تا رفع آن مجاز نیست.', 'Emergency stop is active; research cannot resume until it is released.'));
    }
    if (!Number.isInteger(m.version)) throw new MissionError('VERSION_REQUIRED');
    return { ok: true, handled: true, content: t('فرمان برای همین پژوهش آمادهٔ بررسی است؛ هنوز تغییری انجام نشده. دکمهٔ تأیید فرمان را بزن.', 'A command for this research is ready for review. Nothing changed yet; use the command confirmation button.'), agentWork: { ...ref, kind: 'control', action: intent.action, version: m.version, request: message } };
  }
  const assets = intent.assets || [];
  if (assets.length > 1 || (intent.kind === 'revise' && assets.length !== 1) || (!assets.length && /برای|\bfor\b/i.test(message))) return reply(t('برای پژوهش مشابه، فقط نام یک دارایی پشتیبانی‌شده مثل BTC، ETH یا SOL را مشخص کن؛ گزارش قبلی تغییر نکرد.', 'Specify one supported asset such as BTC, ETH or SOL for similar research. The previous report has not changed.'));
  const symbol = assets[0] || m.input?.symbol;
  if (!symbol) throw new MissionError('WORK_ASSET_REQUIRED');
  let goal;
  try { goal = similarWorkGoal(m, symbol); }
  catch (error) { if (error.code !== 'WORK_REVISION_UNSUPPORTED') throw error; return reply(t('دامنهٔ این گزارش را نمی‌توانم با اطمینان به طرح تازه تبدیل کنم؛ هدف جدید را کامل بنویس.', 'This report cannot be safely converted to a new plan. Write the new goal explicitly.')); }
  if (!workspaceAvailable(engine, owner)) return { ok: true, handled: true, content: t('موتور در دسترس نیست؛ پژوهش تازه‌ای شروع نشده. پیش‌نمایش را دوباره امتحان کن.', 'The worker is unavailable. No fresh research started; retry the preview.'), agentWork: { kind: 'unavailable', goal } };
  const { plan } = planWork({ owner, goal, locale, engine });
  return { ok: true, handled: true, content: t('این طرحِ یک پژوهش تازه با حوزه‌های بررسی مشابه است، نه کپی همهٔ فرضیات گزارش قبلی. گزارش قبلی تغییر نکرده؛ برای خواندن دادهٔ تازه باید طرح را تأیید و شروع کنی.', 'This is a NEW research plan with similar analysis facets, not a copy of every prior assumption. The previous report is unchanged; confirm and start the plan to read fresh data.'), agentWork: { kind: 'plan', goal, symbol: plan.symbol, plan, sourceMissionId: m.id, change: intent.kind } };
}
export function workConversationTurn({ owner, message, locale = 'fa', context = null, engine }) {
  locale = typeof locale === 'string' && locale.startsWith('en') ? 'en' : 'fa';
  if (typeof message !== 'string' || !message.trim() || message.length > 1200) throw new MissionError('WORK_GOAL_REQUIRED');
  if (containsSensitiveKeyOrPhrase(message) || (typeof context?.pendingGoal === 'string' && containsSensitiveKeyOrPhrase(context.pendingGoal))) return { ok: true, handled: true, content: locale.startsWith('en') ? 'Do not share credentials. Rewrite the request without confidential information.' : 'اطلاعات محرمانه نفرست. درخواست را بدون کلید یا عبارت بازیابی بنویس.', agentWork: { kind: 'refused', code: 'SECRET_INPUT_REFUSED' } };
  // Client context contains references only, never trusted summaries/permissions.
  let detail = null;
  if (context?.missionId) {
    if (!engine?.enabled) throw new MissionError('WORKER_UNAVAILABLE', 503);
    detail = engine.get(owner, String(context.missionId).slice(0, 100)); // owner checked by the store
  }
  const reference = detail ? { missionId: detail.mission.id, symbol: detail.mission.input?.symbol } : { pendingGoal: typeof context?.pendingGoal === 'string' ? context.pendingGoal.slice(0, 1200) : null };
  const kind = workTurnKind(message, reference);
  if (!kind) return { ok: true, handled: false };
  if (['control', 'revise', 'refresh'].includes(kind)) return referencedTurn({ owner, message, locale, engine, detail, intent: referencedWorkIntent(message, reference) });
  if (kind === 'question') {
    const snapshot = savedWorkContext(detail);
    return { ok: true, handled: true, content: renderWorkAnswer(message, snapshot, locale), agentWork: { kind: 'reference', missionId: snapshot.missionId, symbol: snapshot.symbol, goal: snapshot.goal }, snapshot };
  }
  const goal = kind === 'clarify' ? `${reference.pendingGoal}\n${message.trim()}` : message.trim();
  const fa = !locale.startsWith('en'), t = (a, b) => fa ? a : b;
  const assets = classifyRequest(goal).entities.assets;
  if (!assets.length) return { ok: true, handled: true, content: t('این پژوهش را برای کدام دارایی انجام بدهم؟ مثلاً BTC یا ETH. هنوز کاری شروع نشده.', 'Which asset should this research cover? For example, BTC or ETH. Nothing has started.'), agentWork: { kind: 'clarify', pendingGoal: goal.slice(0, 1160) } };
  if (!workspaceAvailable(engine, owner)) return { ok: true, handled: true, content: t('موتور پایدار پژوهش در دسترس نیست؛ کاری شروع نشده. می‌توانی دوباره پیش‌نمایش بگیری.', 'The durable research worker is unavailable. Nothing has started; you can retry the preview.'), agentWork: { kind: 'unavailable', goal } };
  try {
    const { plan } = planWork({ owner, goal, locale, engine });
    return { ok: true, handled: true, content: t('طرح پژوهش آماده است. مراحل را بررسی کن و اگر مناسب بود شروع را تأیید کن؛ هنوز اجرایی انجام نشده.', 'The research plan is ready. Review the steps and explicitly confirm starting. Nothing has executed yet.'), agentWork: { kind: 'plan', goal, symbol: plan.symbol, plan } };
  } catch (e) {
    if (!['WORK_SINGLE_ASSET_REQUIRED', 'WORK_SCOPE_UNSUPPORTED', 'SECRET_INPUT_REFUSED'].includes(e.code)) throw e;
    return { ok: true, handled: true, content: e.code === 'WORK_SINGLE_ASSET_REQUIRED' ? t('فعلاً برای هر دارایی یک پژوهش جدا می‌سازم؛ نام یک دارایی را در درخواست مشخص کن.', 'For now each asset needs a separate research task; specify one asset in your request.') : t('این درخواست در دامنهٔ پژوهشی امن فعلی قابل اجرا نیست. آن را محدودتر و بدون اطلاعات محرمانه بنویس.', 'This request is outside the current safe research scope. Narrow it and omit any confidential information.'), agentWork: { kind: 'refused', code: e.code } };
  }
}

export function asWorkChatReply(turn) {
  return { ok: true, schema: 'fbt.ai-chat.v1', reply: { text: turn.content, message: turn.content, agentWork: turn.agentWork, ui: { type: 'TEXT' }, actions: [], suggestions: [], executed: false, broadcasts: false, requiresUserSignature: false, financialAuthority: false } };
}
