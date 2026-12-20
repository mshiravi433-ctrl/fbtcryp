/** Render the SAME annual-APY snapshot the server evaluated; never fetch again. */
export function yieldMonitorReport(mon, out, { locale = 'fa' } = {}) {
  const fa = String(locale).startsWith('fa');
  const label = String(mon?.label || (fa ? 'پایش بازده' : 'Yield monitor')).slice(0, 160);
  const ev = out?.evaluation;
  const reason = ev?.reason || out?.error || 'YIELDS_UNAVAILABLE';
  if (!ev?.ok) {
    const messages = {
      YIELDS_NO_ELIGIBLE_POOLS: [ 'فید خوانده شد، اما استخر واجد شرایطی با APY قابل‌خواندن در آن نبود؛ این به معنی قطع فید یا نبود فرصت در کل بازار نیست.', 'The feed was read, but its filtered set had no eligible pool with a readable APY. This is not a feed outage or proof that no opportunity exists market-wide.' ],
      YIELDS_STALE: [ 'دادهٔ بازده قدیمی است یا زمان معتبر ندارد؛ برای هشدار تازه استفاده نشد.', 'The yield reading was stale or lacked a valid observation time; it was not used for a fresh alert.' ],
      YIELDS_INVALID_RESPONSE: [ 'پاسخ فید با قالب استخرهای بازده سازگار نبود.', 'The feed response did not match the yield-pools contract.' ],
      YIELDS_UNAVAILABLE: [ 'منابع بازده پاسخ معتبر ندادند. اتصال خروجی HTTPS سرور به yields.llama.fi و api.kamino.finance و وضعیت سرویس‌ها باید بررسی شود.', 'No valid yield source answered. Check server HTTPS egress to yields.llama.fi and api.kamino.finance and upstream service health.' ]
    };
    const detail = (messages[reason] || messages.YIELDS_UNAVAILABLE)[fa ? 0 : 1];
    const failures = (Array.isArray(out?.sourceFailures) ? out.sourceFailures : []).slice(0, 4)
      .map(row => `${row.source}: ${row.code}${row.httpStatus ? ` (HTTP ${row.httpStatus})` : ''}`).join('\n');
    return `${fa ? `«${label}»: ${detail} شرطت تغییر نکرد و هشدار تازه‌ای ساخته نشد.` : `"${label}": ${detail} Your condition is unchanged; no new alert was generated.`} (${reason})${failures ? `\n${failures}` : ''}`;
  }
  const evidence = ev.yieldEvidence;
  const value = ev.display ?? ev.value;
  const percent = n => typeof n === 'number' && Number.isFinite(n) ? `${n.toFixed(2)}${fa ? '٪' : '%'}` : '—';
  const verdict = out.triggered ? (fa ? 'شرط برقرار شد.' : 'Condition met.') : (fa ? 'فعلاً شرط کامل برقرار نیست.' : 'The complete condition is not met right now.');
  const scope = evidence?.partial || evidence?.truncated ? (fa ? ' پوشش فید محدود/ناقص است.' : ' Feed coverage is partial/bounded.') : '';
  const header = fa
    ? `«${label}»: بیشترین APY سالانه در استخرهای مشاهده‌شده ${percent(value)}؛ آستانه ${percent(Number(mon?.threshold))}. ${verdict} این سود محقق‌شدهٔ کیف‌پول یا تضمین سود نیست.${scope}`
    : `"${label}": highest observed annual APY ${percent(value)}; target ${percent(Number(mon?.threshold))}. ${verdict} This is not realised wallet profit or a return guarantee.${scope}`;
  const pools = Array.isArray(evidence?.topPools) ? evidence.topPools : [];
  const riskFa = { low: 'کم', medium: 'متوسط', high: 'زیاد' };
  return header + (pools.length ? '\n\n' + pools.slice(0, 3).map((pool, index) =>
    `${index + 1}. ${pool.project || pool.symbol || '—'} · ${pool.chain || '—'}: ${percent(pool.apy)} APY · ${fa ? 'ریسک' : 'risk'} ${fa ? riskFa[pool.risk] || '—' : pool.risk || '—'} · ${pool.source || '—'}`).join('\n') : '');
}
