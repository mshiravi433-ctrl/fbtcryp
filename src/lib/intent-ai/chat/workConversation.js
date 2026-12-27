/** Shared, conservative conversational routing. Selection is not execution authority. */
const financial = /بخر|بفروش|خرید|فروش|انتقال|امضا|سواپ|وام|استیک|\b(buy|sell|swap|transfer|send|sign|stake|borrow|lend|withdraw|execute)\b/i;
const assetNames = { BTC: /\bBTC\b|بیت.?کوین/ig, ETH: /\bETH\b|اتریوم/ig, SOL: /\bSOL\b|سولانا/ig, BNB: /\bBNB\b/ig, XRP: /\bXRP\b|ریپل/ig, AVAX: /\bAVAX\b/ig, LINK: /\bLINK\b/ig, ARB: /\bARB\b/ig, OP: /\bOP\b/ig, SUI: /\bSUI\b/ig, DOGE: /\bDOGE\b|دوج/ig };
export const workMentionedAssets = text => Object.entries(assetNames).filter(([, re]) => { re.lastIndex = 0; return re.test(text); }).map(([symbol]) => symbol);
const reportReference = /(?:همین|این|همون|قبلی).{0,8}(?:پژوهش|بررسی|تحلیل|کار|گزارش)|(?:پژوهش|گزارش).{0,8}قبلی|\b(?:this|that|the)\s+(?:report|research|analysis|task)\b/i;
const asset = /\b(BTC|ETH|SOL|BNB|XRP|AVAX|LINK|ARB|OP|SUI|DOGE)\b|بیت.?کوین|اتریوم|سولانا|دوج/i;
/** Read-only question facets; shared by routing and server answers. */
export function workQuestionFacets(message) {
  const text = String(message || '').slice(0, 1200);
  return [
    ['summary', /خلاصه|جمع.?بندی|\b(summary|summarize|summarise|bottom line)\b/i],
    ['status', /وضعیت|پیشرفت|\b(status|progress)\b/i],
    ['risk', /ریسک|\brisk\b/i],
    ['sources', /منابع|شواهد|رسید|\b(sources?|evidence|receipts?)\b/i],
    ['limits', /محدودیت|\blimits?\b|limitations?/i],
    ['conflicts', /تضاد|اختلاف|\b(conflicts?|disagree\w*|dissent)\b/i],
    ['freshness', /قدیمی|تازگی|تازه|منقضی|قابل اتکا|قابل اعتماد|به.?روز.*(?:است|هست|بود|؟)|هنوز.*تازه|\b(freshness|fresh|outdated|stale|expired|reliable|reliability|trustworthy)\b|\bhow old\b|\bstill valid\b|\bup.to.date\b/i],
    ['coverage', /ناقص|کمبود|چه.{0,18}(?:مانده|کم است)|کدام.{0,18}(?:کم|ناقص)|\b(missing|coverage|gaps?|incomplete)\b/i],
    ['diagnosis', /شکست|ناموفق|خطا|\b(fail|failed|failure|errors?|diagnos\w*)\b|went wrong|چرا.{0,30}(?:متوقف|لغو)|\bwhy\b.{0,40}\b(paused|stopped|cancelled|canceled)\b/i],
    ['analyses', /تکنیکال|اخبار|آنچین|پول هوشمند|\b(technical|news|on.chain|smart.money|analyses)\b/i],
  ].filter(([, re]) => re.test(text)).map(([name]) => name);
}
export function workContextFromMessages(messages = []) {
  for (const row of messages.slice(-12).reverse()) {
    const work = row?.agentWork;
    if (work && !work.missionId && !work.pendingGoal) return null;
    if (work && (typeof work.missionId === 'string' || typeof work.pendingGoal === 'string')) return {
      ...(work.missionId ? { missionId: work.missionId, symbol: work.symbol || null } : {}),
      ...(work.pendingGoal ? { pendingGoal: work.pendingGoal.slice(0, 1200) } : {})
    };
  }
  return null;
}
/** Preserve a reference across a transient transport failure, never a report or authority. */
export function workRetryReference(context) {
  if (typeof context?.missionId === 'string' && context.missionId.length > 0 && context.missionId.length <= 100) {
    return { kind: 'reference', missionId: context.missionId, symbol: typeof context.symbol === 'string' ? context.symbol.slice(0, 12) : null };
  }
  if (typeof context?.pendingGoal === 'string' && context.pendingGoal.trim()) return { kind: 'clarify', pendingGoal: context.pendingGoal.slice(0, 1200) };
  return { kind: 'refused' };
}
/** References alone do not authorize a command or a fresh research run. */
export function referencedWorkIntent(message, context = null) {
  const text = String(message || '').trim();
  if (!context?.missionId || !text || text.length > 220 || financial.test(text) || /اگر|وقتی|زمانی|\b(if|when|unless)\b/i.test(text) || /نکن|نمی.?خوا|\b(don't|do not|never|not)\b/i.test(text)) return null;
  if (/^(?:what|which|why|how|show|explain|sources?|evidence|status|result)\b|^(?:منابع|شواهد|نتیجه|وضعیت|ریسک|چرا|چگونه)/i.test(text)) return null;
  const assets = workMentionedAssets(text);
  const ref = /(?:همین|این|همون|قبلی).{0,8}(?:پژوهش|بررسی|تحلیل|کار|گزارش)|(?:پژوهش|بررسی|تحلیل|گزارش).{0,8}(?:قبلی|همین)|\b(?:this|that|same)\s+(?:research|analysis|report|task|work)\b/i.test(text);
  const imperative = /بکن|کن|بده|بساز|بگیر|\b(pause|stop|resume|continue|cancel|refresh|update|rerun|repeat|run|do)\b/i.test(text);
  const fresh = /به.?روز|تازه|مجدد|دوباره|\b(refresh|update|rerun)\b|\b(?:run|check)\b.{0,20}\bagain\b/i.test(text);
  const same = /همین|همون|مشابه|حالا برای|\b(?:do the same|same for|now for)\b|\bsame\b.{0,30}\b(?:research|analysis|report)\b/i.test(text);
  if (ref && imperative && !fresh && (!assets.length || assets.every(s => s === context.symbol))) {
    const actions = [
      ['cancel', /لغو|کنسل|\bcancel\b/i],
      ['pause', /متوقف|توقف|\b(pause|stop)\b/i],
      ['resume', /ادامه|از سر|\b(resume|continue)\b/i]
    ].filter(([, re]) => re.test(text));
    if (actions.length === 1) return { kind: 'control', action: actions[0][0] };
  }
  const revise = same && (assets.length || /برای|\bfor\b/i.test(text)) && /انجام|بساز|برای|\b(?:do|run|create|for)\b/i.test(text);
  if (revise && !(assets.length === 1 && assets[0] === context.symbol && fresh)) return { kind: 'revise', assets };
  if (fresh && imperative && (ref || (assets.length === 1 && assets[0] === context.symbol && /بررسی|تحلیل|\b(check|analy)/i.test(text)))) return { kind: 'refresh', assets };
  return null;
}
export function workTurnKind(message, context = null) {
  const text = String(message || '').trim();
  if (!text || text.length > 1200 || financial.test(text)) return null;
  if (context?.pendingGoal && text.length < 40 && asset.test(text) && !/\?|؟|تحلیل|بررسی|اخبار|news|research|analy/i.test(text)) return 'clarify';
  // A question about a saved report is not a refresh or a new multi-facet plan.
  // Asset changes and explicit new-work requests must still take their own path.
  const refersToReport = reportReference.test(text);
  const readCue = /خلاصه|جمع.?بندی|منابع|شواهد|ریسک|محدودیت|چرا|چگونه|چیست|چیه|چی بود|آیا|مقایسه|چه.{0,18}مانده|\b(what|which|why|how|show|explain|compare|summarize|summarise|is|are|was)\b|[؟?]/i.test(text);
  const explicitNew = /پژوهش جدید|تحقیق جدید|طرح جدید|\b(create|build|prepare|run|start)\b/i.test(text);
  if (context?.missionId && text.length <= 600 && refersToReport && readCue && workQuestionFacets(text).length && !explicitNew && !workMentionedAssets(text).some(s => s !== context.symbol)) return 'question';
  const referenced = referencedWorkIntent(text, context);
  if (referenced) return referenced.kind;
  const facets = [/تکنیکال|technical|rsi/i, /اخبار|خبر|news/i, /ریسک|risk/i, /نهنگ|پول هوشمند|smart.?money|whale/i].filter(re => re.test(text)).length;
  if (context?.missionId && /^(?:منابع|شواهد|نتیجه|وضعیت|ریسک|what|which|how|why|show|explain|sources|evidence|status|result)\b|^(?:منابع|شواهد|نتیجه|وضعیت|ریسک)/i.test(text) && /همین پژوهش|این گزارش|پژوهش قبلی|\b(this|that)\b/i.test(text) && !workMentionedAssets(text).some(s => s !== context.symbol)) return 'question';
  const domain = asset.test(text) || /رمز.?ارز|ارز دیجیتال|کریپتو|crypto/i.test(text);
  if ((domain && /پژوهش|تحقیق|گزارش.*(بساز|بده|تهیه)|بررسی.*(کامل|مرحله)|\b(research|investigate)\b|\b(build|prepare|create|run)\b.{0,40}\b(report|analysis)\b/i.test(text)) ||
      (facets >= 2 && /تحلیل|بررسی|گزارش|analy|research|report/i.test(text))) return 'research';
  if (!context?.missionId || text.length > 220) return null;
  const explicit = workMentionedAssets(text);
  if (context.symbol && explicit.some(s => s !== context.symbol)) return null;
  const topic = /وضعیت|نتیجه|گزارش|پژوهش|ریسک|منابع|شواهد|محدودیت|تضاد|اختلاف|\b(status|result|report|research|risk|sources?|evidence|limits?|disagree|conflict)\b/i.test(text);
  const refers = /ریسکش|منابعش|نتیجه.?اش|محدودیت.?هاش|همین پژوهش|این گزارش|این تحلیل|این کار|پژوهش قبلی|\b(this|that|its|the (?:report|result|research|task))\b/i.test(text);
  if (topic && (refers || explicit.includes(context.symbol) || /^(?:وضعیت|نتیجه|منابع|شواهد|status|sources?|evidence)[؟?!.\s]*$/i.test(text))) return 'question';
  return null;
}
