/**
 * THE ACTIVE EXTERNAL AGENT — inside the chat.
 * ---------------------------------------------------------------------------
 * An agent that can only be used inside its own panel is a demo. Once a user
 * activates one, three things have to be true in the CHAT:
 *
 *   1. the chat says WHICH agent is listening (name, provider, and whether it
 *      runs inside FBT or at a third party);
 *   2. the suggestion chips come from THAT agent's declared examples, not from
 *      the generic intent catalogue;
 *   3. the answer arrives in the conversation, attributed, with the same
 *      consent boundary the hub panel enforces — the run still goes through
 *      `/api/ai/agent-hub`, the same broker, the same kill switches.
 *
 * What this dock deliberately does NOT do: keep a copy of the result on the
 * server, send anything the user did not type, or offer a wallet action. It is
 * a runner, not a second agent runtime.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  clearActiveAgent,
  consumeAgentPrompt,
  subscribeAgentPrompt,
  useActiveAgent
} from '../../lib/intent-ai/agentHub/activeAgent.js';
import { composeConsentMessage } from '../../lib/intent-ai/agentHub/consent.js';
import { createTask, getTask, newIdempotencyKey } from '../../lib/intent-ai/agentHub/client.js';
import { internalHash, ResultView } from './AgentHubPanel.jsx';
import NativeDataDisclosure from './NativeDataDisclosure.jsx';
import CrossChainDesk from '../crosschain/CrossChainDesk.jsx';
import '../../styles/agent-hub.css';
import '../../styles/agent-hub-ai-trade.css';
/* Clearing the agent in the browser must also clear the OWNER's attachment, or a
   turn from Telegram would keep talking to a plugin the user just dismissed. */
import { armPluginWatch, detachPlugin, stopPluginWatch } from '../../lib/central/client.js';
import {
  queueTradeResearchForAiTrade,
  tradeResearchFromTask
} from '../../lib/hyperliquid/tradeResearch.js';

/* Results live for this tab only. Not localStorage: a provider answer is
   session content, not a preference, and it can be long. */
const sessionResults = new Map();

const ERROR_COPY = Object.freeze({
  AGENT_UNAVAILABLE: {
    fa: 'این ایجنت در این لحظه در دسترس نیست. وضعیت ارائه‌دهنده را در تب ایجنت‌های خارجی ببینید.',
    en: 'This agent is not available right now. Check the provider status in the external agents tab.'
  },
  RATE_LIMITED: {
    fa: 'درخواست‌ها پشت‌سرهم بود؛ یک دقیقه بعد دوباره بفرستید.',
    en: 'Too many requests in a row. Try again in a minute.'
  },
  TASK_TEXT_REQUIRED: {
    fa: 'متن درخواست خیلی کوتاه است؛ کمی بیشتر توضیح بدهید.',
    en: 'The request is too short. Add a little more detail.'
  },
  CONSENT_REQUIRED: {
    fa: 'درخواست نگه داشته شد؛ ابتدا مجوز منابع یا ارسال را تأیید کنید و سپس ارسال را بزنید.',
    en: 'Request kept. Approve the disclosed data access or sharing, then press Send.'
  },
  NATIVE_DATA_UNAVAILABLE: {
    fa: 'خواندن منابع داده ناموفق بود؛ علت هر منبع را در گزارش ببینید. خطای دائمی شبکه یا دسترسی نیاز به اصلاح سرور دارد.',
    en: 'Market data could not be read. See the source diagnostics; persistent network/access failures require a server fix.'
  },
  NATIVE_DATA_CONSENT_REQUIRED: {
    fa: 'رضایت منابع داده ناقص یا قدیمی است؛ افشای فعلی را دوباره بررسی و تأیید کنید.',
    en: 'Data-source consent is missing or out of date. Review the current disclosure and approve it again.'
  },
  PAYMENT_REQUIRED: {
    fa: 'این ایجنت پرداخت مستقیم می‌خواهد و در این نسخه پرداخت فعال نیست؛ چیزی از شما کم نشد.',
    en: 'This agent requires a direct payment, which is not enabled in this build. Nothing was charged.'
  },
  AUTH_REQUIRED: {
    fa: 'این ایجنت به حساب ارائه‌دهندهٔ خودتان نیاز دارد؛ در تب «متصل‌ها» وصل کنید.',
    en: 'This agent needs your own provider account. Connect it in the Connected tab.'
  },
  AGENT_NOT_FOUND: {
    fa: 'این ایجنت دیگر در فهرست نیست. دوباره از تب ایجنت‌های خارجی انتخاب کنید.',
    en: 'That agent is no longer listed. Pick it again from the external agents tab.'
  },
  HUB_DISABLED: {
    fa: 'ایجنت‌های خارجی روی این نسخه خاموش‌اند.',
    en: 'External agents are switched off on this deployment.'
  },
  STRONG_OWNER_REQUIRED: {
    fa: 'این کار باید از اپ روی دستگاه خودتان انجام شود تا حساب شما شناسایی شود.',
    en: 'Run this from the app on your own device so FBT can identify your account.'
  },
  NETWORK_UNAVAILABLE: {
    fa: 'ارتباط با سرور FBT برقرار نشد. اتصال را بررسی کنید.',
    en: 'FBT could not be reached. Check the connection.'
  },
  TIMEOUT: {
    fa: 'پاسخ دیر آمد. درخواست دوباره ساخته نشد؛ می‌توانید دوباره بفرستید.',
    en: 'The reply took too long. No duplicate request was created; you can send again.'
  },
  REQUEST_IN_PROGRESS: {
    fa: 'همین درخواست در حال اجراست؛ چند لحظه صبر کنید.',
    en: 'That request is already in progress. Wait a moment.'
  }
});

export function taskErrorCopy(code, fa, detail = null) {
  const row = ERROR_COPY[code];
  if (row) return fa ? row.fa : row.en;
  return detail || (fa ? 'درخواست انجام نشد.' : 'The request could not be completed.');
}

const timeLabel = (at, fa) => {
  try {
    return new Date(at).toLocaleTimeString(fa ? 'fa-IR' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

/**
 * «پاییدنِ این» — the offer that turns an answer into an alerter.
 *
 * It renders only when the plugin declared a watch AND this run held a subject
 * that survives the trip back through the parser, so the button never appears on
 * an answer that could not be re-read. What gets armed is the plugin the person
 * is already talking to and the subject it just read — no new vocabulary, and no
 * way to arm a watch on something else by accident.
 *
 * The copy after arming says why nothing arrives immediately: the first complete
 * read records the state, and only a CHANGE is announced. A button that promised
 * a notification on the spot would be promising the one thing the watcher is
 * built never to do.
 */
function WatchOffer({ data = null, fa = false, agentId = null }) {
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(null);
  const [note, setNote] = useState(null);
  const watch = data?.watch || null;
  const subject = data?.subject || null;
  if (!watch || !subject) return null;
  const datum = String((fa ? watch.datumFa : watch.datumEn) || watch.datum || '');

  const onClick = async () => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      if (armed) {
        const out = await stopPluginWatch(armed.id);
        if (out?.ok) {
          setArmed(null);
          setNote({ kind: 'stopped', text: fa ? 'پایندگی برداشته شد.' : 'The watch was removed.' });
        } else {
          setNote({ kind: 'error', text: fa ? `برداشته نشد (${out?.code || 'UNKNOWN'}).` : `Not removed (${out?.code || 'UNKNOWN'}).` });
        }
        return;
      }
      const out = await armPluginWatch(subject, { agentId, lang: fa ? 'fa' : 'en' });
      if (out?.ok && out.watch?.id) {
        setArmed({ id: String(out.watch.id) });
        setNote({
          kind: 'armed',
          text: (fa
            ? 'ثبت شد. اولین خوانشِ کامل، وضعیتِ امروز را ثبت می‌کند و از آن پس اگر عوض شود خبر می‌دهیم.'
            : 'Armed. The first complete read records today’s state, and a change is announced after that.')
            + (out.durable === false
              ? (fa ? ' (ذخیرهٔ پایدار در این نمونه فعال نیست)' : ' (durable storage is off on this instance)')
              : '')
        });
      } else if (out?.code === 'NO_PUSH_IDENTITY') {
        setNote({ kind: 'error', text: fa ? 'برای خبر دادن، اجازهٔ نوتیفیکیشن لازم است؛ بدون آن هشداری نمی‌رسد.' : 'Notification permission is needed to announce anything; without it no alert can arrive.' });
      } else if (out?.code === 'TOO_MANY_WATCHES') {
        setNote({ kind: 'error', text: fa ? `سقفِ ${out.cap ?? 3} پایندگی پر است؛ یکی را بردارید تا این ثبت شود.` : `The cap of ${out.cap ?? 3} watches is full; remove one to arm this.` });
      } else {
        /* A code can be quoted, a sentence cannot be invented: the server named
           the reason, so the reason is shown. */
        setNote({ kind: 'error', text: fa ? `ثبت نشد (${out?.code || 'UNKNOWN'}).` : `Not armed (${out?.code || 'UNKNOWN'}).` });
      }
    } catch {
      setNote({ kind: 'error', text: fa ? 'ثبت نشد (خطای شبکه).' : 'Not armed (network error).' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="agentchat-watch" data-testid="agent-chat-watch" data-armed={armed ? 'true' : 'false'}>
      <button type="button" className="agentchat-watch-button" onClick={onClick} disabled={busy} data-testid="agent-chat-watch-toggle">
        {busy
          ? (fa ? 'در حال ثبت…' : 'Working…')
          : armed
            ? (fa ? 'برداشتنِ پایندگی' : 'Remove the watch')
            : (fa ? `پاییدنِ ${datum}` : `Watch ${datum}`)}
      </button>
      {note ? (
        <p className="agentchat-watch-note" data-kind={note.kind} data-testid="agent-chat-watch-note">{note.text}</p>
      ) : null}
    </div>
  );
}

function UseInAiTrade({ task, active, fa }) {
  const [queued, setQueued] = useState(false);
  const evidence = tradeResearchFromTask(task, active);
  if (!evidence) return null;
  return (
    <div className="agentchat-use-ai-trade-wrap">
      <button
        type="button"
        className="agentchat-swap-open agentchat-use-ai-trade"
        data-testid="agent-chat-use-ai-trade"
        onClick={() => setQueued(queueTradeResearchForAiTrade(evidence))}
      >
        {queued
          ? (fa ? 'گزارش در نشست برای AI ترید آماده شد' : 'Report queued for AI Trade in this session')
          : (fa ? 'افزودن گزارش زنده به تحلیل AI ترید' : 'Use this live report in AI Trade')}
      </button>
      {queued ? (
        <p className="agentchat-watch-note" role="status" data-testid="agent-chat-ai-trade-queued">
          {fa ? 'این گزارش فقط در حافظهٔ همین نشست می‌ماند؛ پیش از ارسال، باید انتخاب کنی در تحلیل استفاده شود.' : 'This report stays in this session only; choose whether to include it before analysis.'}
        </p>
      ) : null}
    </div>
  );
}

export default function AgentChatDock({ fa = false, onOpenHub = null }) {
  const active = useActiveAgent();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [approvedConsentKey, setApprovedConsentKey] = useState(null);
  const consentKey = active ? JSON.stringify([active.id, active.dataSources || []]) : null;
  const consented = Boolean(active && approvedConsentKey === consentKey);
  const [swapAction, setSwapAction] = useState(null);
  const [tick, setTick] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const aliveRef = useRef(true);
  const runningRef = useRef(false);
  const lastAgentIdRef = useRef(active?.id);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const messages = useMemo(() => (active ? (sessionResults.get(active.id) || []) : []), [active, tick]);

  const push = useCallback((agentId, message) => {
    const list = sessionResults.get(agentId) || [];
    sessionResults.set(agentId, [...list, message].slice(-24));
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (lastAgentIdRef.current === active?.id) return;
    lastAgentIdRef.current = active?.id;
    setError(null);
    setApprovedConsentKey(null);
    setDraft('');
    setSwapAction(null);
  }, [active?.id]);

  useEffect(() => {
    const node = listRef.current;
    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' });
  }, [messages.length, busy]);

  const toExternal = active ? (active.native !== true && active.source !== 'native') : false;
  const nativeDataSources = Array.isArray(active?.dataSources) ? active.dataSources : [];
  const needsNativeConsent = Boolean(active && !toExternal && nativeDataSources.length > 0);
  const requiresConsent = toExternal || needsNativeConsent;

  const run = useCallback(async (text) => {
    const trimmed = String(text || '').trim();
    if (!active || !trimmed) return;
    if (runningRef.current) { setDraft(trimmed); return; }
    if (requiresConsent && !consented) {
      setDraft(trimmed);
      inputRef.current?.focus();
      setError(taskErrorCopy('CONSENT_REQUIRED', fa));
      return;
    }
    runningRef.current = true;
    setError(null);
    setBusy(true);
    setDraft('');
    try {
      push(active.id, { id: `u-${Date.now()}`, role: 'user', text: trimmed, at: Date.now() });
      const out = await createTask({
        agentId: active.id,
        taskText: trimmed,
        categories: ['task_text'],
        context: {},
        nativeDataApproved: needsNativeConsent && consented,
        nativeDataSources: needsNativeConsent ? nativeDataSources : null,
        idempotencyKey: newIdempotencyKey('chat')
      });
      if (!out.ok) {
        push(active.id, {
          id: `e-${Date.now()}`,
          role: 'agent',
          error: true,
          code: out.code || null,
          text: taskErrorCopy(out.code, fa, out.detail),
          at: Date.now()
        });
        return;
      }
      let task = out.task;
      push(active.id, { id: `a-${Date.now()}`, role: 'agent', task, at: Date.now() });
      /* A2A providers may finish later. Poll the same task row — never create a
         second one for the same question. */
      const started = Date.now();
      while (aliveRef.current && task && (task.active === true || task.state === 'reconciling') && Date.now() - started < 45_000) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        if (!aliveRef.current) break;
        const refreshed = await getTask(task.id);
        if (!refreshed.ok) break;
        task = refreshed.task;
        const list = sessionResults.get(active.id) || [];
        sessionResults.set(active.id, list.map((m) => (m.role === 'agent' && m.task?.id === task.id ? { ...m, task } : m)));
        setTick((n) => n + 1);
      }
    } catch {
      push(active.id, { id: `e-${Date.now()}`, role: 'agent', error: true,
        text: taskErrorCopy('NETWORK_UNAVAILABLE', fa), at: Date.now() });
    } finally {
      runningRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  }, [active, consented, fa, needsNativeConsent, push, requiresConsent]);

  /* The main chat's suggestion row hands a prompt to this dock. */
  useEffect(() => {
    if (!active) return;
    return subscribeAgentPrompt(({ prompt }) => { void run(prompt); }, active.id);
  }, [run, active?.id]);
  useEffect(() => {
    if (!active) return;
    const ready = consumeAgentPrompt();
    if (ready && (!ready.agentId || ready.agentId === active.id)) void run(ready.prompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id]);

  if (!active) return null;

  const name = fa ? (active.nameFa || active.name) : (active.name || active.nameFa);
  const chips = (fa ? (active.examplesFa?.length ? active.examplesFa : active.examples) : (active.examples?.length ? active.examples : active.examplesFa)) || [];
  const preview = toExternal ? composeConsentMessage({ taskText: draft, categories: ['task_text'] }) : null;

  return (
    <section className="agentchat" data-testid="agent-chat-dock" dir={fa ? 'rtl' : 'ltr'}>
      <header className="agentchat-head">
        <span className="agentchat-mark" aria-hidden="true">✦</span>
        <div className="agentchat-id">
          <strong>{name}</strong>
          <span className="agentchat-meta">
            {active.native || active.source === 'native'
              ? (nativeDataSources.length
                ? (fa ? 'اجرا داخل FBT · منابع دادهٔ عمومی پیش از اجرا نمایش داده می‌شوند' : 'Runs inside FBT · public data sources are disclosed before reads')
                : (fa ? 'پیش‌نویس محلی در FBT · بدون پرس‌وجوی ارائه‌دهنده تا رضایت جداگانه' : 'Local draft in FBT · no provider query until separate approval'))
              : (fa ? `ارائه‌دهنده: ${active.providerName || active.providerId}` : `Provider: ${active.providerName || active.providerId}`)}
          </span>
        </div>
        <span className="agentchat-state" data-live={active.status === 'LIVE' ? 'true' : 'false'}>
          {active.status === 'LIVE' ? (fa ? 'فعال' : 'active') : (active.status || '—')}
        </span>
        <button
          type="button"
          className="agentchat-ghost"
          onClick={() => { clearActiveAgent(); detachPlugin().catch(() => {}); setApprovedConsentKey(null); }}
          data-testid="agent-chat-deactivate"
        >
          {fa ? 'پایان' : 'Done'}
        </button>
      </header>

      {messages.length ? (
        <div className="agentchat-log" ref={listRef} role="log" aria-live="polite" data-testid="agent-chat-log">
          {messages.map((message) => (
            <div key={message.id} className="agentchat-turn" data-role={message.role} data-error={message.error ? 'true' : 'false'}>
              <div className="agentchat-bubble">
                {message.role === 'user' ? (
                  <p>{message.text}</p>
                ) : message.task ? (
                  <>
                    <div className="agentchat-bubble-head">
                      <span>{message.task.agentName || name}</span>
                      <span className="agentchat-time">{timeLabel(message.at, fa)}</span>
                    </div>
                    {message.task.result?.data?.needsInput ? (
                      <p className="agentchat-hint" data-testid="agent-chat-needs-input">
                        {fa ? 'این ایجنت برای جواب دقیق به یک ورودی روشن‌تر نیاز دارد. یکی از نمونه‌ها را بزنید یا نماد/آدرس را بنویسید.' : 'This agent needs a clearer input. Tap an example or include the symbol/address.'}
                      </p>
                    ) : null}
                    {message.task.result?.data?.dataStatus === 'unavailable' ? (
                      <p className="agentchat-hint" data-testid="agent-chat-data-unavailable">
                        {fa
                          ? 'خواندن منابع داده ناموفق بود؛ هیچ عددی ساخته نشد. علت و اقدام لازم در گزارش زیر آمده است.'
                          : 'The source reads failed; no number was invented. See the diagnostic and action below.'}
                      </p>
                    ) : null}
                    {message.task.result ? (
                      <ResultView result={message.task.result} fa={fa} />
                    ) : (
                      <p className="agentchat-muted">{message.task.terminal
                        ? (fa ? 'اجرا پایان یافت؛ خروجی در دسترس نیست.' : 'Run ended; no result is available.')
                        : (fa ? 'در حال اجرا…' : 'Running…')}</p>
                    )}
                    {message.task.result?.data?.chatAction?.type === 'cross_chain_swap' ? (
                      <button
                        type="button"
                        className="agentchat-swap-open"
                        onClick={() => setSwapAction(message.task.result.data.chatAction)}
                        data-testid="agent-chat-open-swap"
                      >
                        {fa ? 'بازکردن پیش‌نویس در Bridge/Swap' : 'Open draft in Bridge/Swap'}
                      </button>
                    ) : null}
                    {message.task.result ? (
                      <>
                        <WatchOffer data={message.task.result.data} fa={fa} agentId={active.id} />
                        <UseInAiTrade task={message.task} active={active} fa={fa} />
                      </>
                    ) : null}
                    {message.task.errorCode ? (
                      <p className="agentchat-error">{taskErrorCopy(message.task.errorCode, fa, message.task.safeErrorMessage)}</p>
                    ) : null}
                  </>
                ) : (
                  <p className="agentchat-error">{message.text}</p>
                )}
              </div>
            </div>
          ))}
          {busy ? (
            <div className="agentchat-turn" data-role="agent">
              <div className="agentchat-bubble agentchat-working" role="status">
                <span className="agentchat-dot" aria-hidden="true" />
                {fa ? 'در حال اجرا…' : 'Running…'}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="agentchat-empty">
          {fa
            ? 'این ایجنت در چت فعال است. یکی از پیشنهادهای زیر را بزنید یا درخواست خودتان را بنویسید — نتیجه همین‌جا نمایش داده می‌شود.'
            : 'This agent is active in the chat. Tap a suggestion or write your own request; the result appears right here.'}
        </p>
      )}

      {chips.length ? (
        <div className="agentchat-chips" role="group" aria-label={fa ? 'نمونه درخواست‌ها' : 'Example requests'}>
          {chips.slice(0, 4).map((chip, index) => (
            <button
              key={`${chip}-${index}`}
              type="button"
              className="agentchat-chip"
              onClick={() => void run(chip)}
              disabled={busy}
              data-testid={`agent-chat-chip-${index}`}
            >
              {chip}
            </button>
          ))}
        </div>
      ) : null}

      <form
        className="agentchat-form"
        onSubmit={(event) => { event.preventDefault(); void run(draft); }}
      >
        <input
          ref={inputRef}
          className="agentchat-input"
          value={draft}
          onChange={(event) => { setDraft(event.target.value); setError(null); }}
          placeholder={fa ? `از ${name} بپرسید…` : `Ask ${name}…`}
          aria-label={fa ? 'درخواست از ایجنت فعال' : 'Request to the active agent'}
          maxLength={2000}
          dir="auto"
          data-testid="agent-chat-input"
        />
        <button
          type="submit"
          className="agentchat-send"
          disabled={busy || !draft.trim() || (requiresConsent && !consented)}
          data-testid="agent-chat-send"
        >
          {busy ? '…' : (fa ? 'ارسال' : 'Send')}
        </button>
      </form>

      {(requiresConsent || active.native || active.source === 'native') ? (
        <div className="agentchat-consent" data-testid="agent-chat-consent">
          {active.native || active.source === 'native' ? <NativeDataDisclosure agent={active} fa={fa} /> : null}
          {requiresConsent ? (
            <label className="ah-approve" data-on={consented ? 'true' : 'false'}>
              <input
                className="ah-approve-input"
                type="checkbox"
                checked={consented}
                onChange={(event) => setApprovedConsentKey(event.target.checked ? consentKey : null)}
                data-testid="agent-chat-consent-approve"
              />
              <span className="ah-approve-box" aria-hidden="true">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </span>
              <span className="ah-approve-copy">
                <strong>{needsNativeConsent
                  ? (fa ? 'پرس‌وجوهای عمومی بالا را تأیید می‌کنم' : 'Approve the public-data queries listed above')
                  : (fa ? 'تأیید ارسال درخواست به ارائه‌دهنده' : 'Approve sending this request to the provider')}</strong>
                <span>{needsNativeConsent
                  ? (fa
                    ? 'ایجنت فقط پس از تأیید، فیلدهای عمومیِ نمایش‌داده‌شده را برای خواندن داده می‌فرستد.'
                    : 'The agent sends the disclosed public query fields only after you approve.')
                  : (fa
                    ? 'متن پیش‌نمایش به ارائه‌دهندهٔ خارجی می‌رود و شرایط و حریم خصوصی او اعمال می‌شود.'
                    : 'The previewed task text goes to the external provider, under their terms and privacy policy.')}</span>
              </span>
            </label>
          ) : null}
          {toExternal && (active.provider?.termsUrl || active.provider?.privacyUrl) ? (
            <nav className="agentchat-policy" aria-label={fa ? 'شرایط و حریم خصوصی' : 'Terms and privacy'}>
              {active.provider?.termsUrl ? <a href={internalHash(active.provider.termsUrl) || active.provider.termsUrl} {...(internalHash(active.provider.termsUrl) ? {} : { target: '_blank', rel: 'noopener noreferrer nofollow' })}>{fa ? 'شرایط' : 'terms'}</a> : null}
              {active.provider?.privacyUrl ? <a href={internalHash(active.provider.privacyUrl) || active.provider.privacyUrl} {...(internalHash(active.provider.privacyUrl) ? {} : { target: '_blank', rel: 'noopener noreferrer nofollow' })}>{fa ? 'حریم خصوصی' : 'privacy'}</a> : null}
            </nav>
          ) : null}
          {toExternal && draft.trim().length >= 4 && preview?.ok ? (
            <details className="agentchat-preview" data-testid="agent-chat-preview">
              <summary>{fa ? 'دقیقاً این متن ارسال می‌شود' : 'Exactly this text is sent'}</summary>
              <pre className="ah-pre">{preview.text}</pre>
            </details>
          ) : null}
        </div>
      ) : null}

      {swapAction ? (
        <section className="agentchat-swap-desk" data-testid="agent-chat-swap-desk">
          <header>
            <strong>{fa ? 'پیش‌نویس Bridge/Swap' : 'Bridge/Swap draft'}</strong>
            <button type="button" className="agentchat-ghost" onClick={() => setSwapAction(null)}>
              {fa ? 'بستن' : 'Close'}
            </button>
          </header>
          <CrossChainDesk
            key={`${swapAction.fromChain}-${swapAction.toChain}-${swapAction.fromToken}-${swapAction.toToken}-${swapAction.amount}`}
            source="agent-chat"
            initial={{
              fromChain: swapAction.fromChain,
              toChain: swapAction.toChain,
              fromToken: swapAction.fromToken,
              toToken: swapAction.toToken,
              amount: swapAction.amount
            }}
          />
        </section>
      ) : null}

      {error ? <p className="agentchat-error" role="alert" data-testid="agent-chat-error">{error}</p> : null}

      <footer className="agentchat-foot">
        <span>{fa ? 'همان بروکر و همان کلید توقف تب ایجنت‌های خارجی.' : 'Same broker and kill switches as the external agents tab.'}</span>
        {onOpenHub ? (
          <button type="button" className="agentchat-ghost" onClick={onOpenHub}>
            {fa ? 'مدیریت ایجنت‌ها' : 'Manage agents'}
          </button>
        ) : null}
      </footer>
    </section>
  );
}
