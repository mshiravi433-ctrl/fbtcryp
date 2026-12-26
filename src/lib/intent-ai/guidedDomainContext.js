/** Bounded public context for domain-aware provider commentary. No raw adapter
 * responses, account balances, addresses or local Lab state. Descriptive text
 * cannot promote a numeric evidence gate or authorize execution.
 */
const PRIVATE = new Set(['wallet', 'loan', 'rewards', 'lab', 'security', 'protection', 'insurance']);
const clean = (v, max = 200) => String(v ?? '').slice(0, max)
  .replace(/0x[a-fA-F0-9]{40,}/g, '[address omitted]')
  .replace(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/g, '[identifier omitted]')
  .replace(/[\u0000-\u001f]/g, ' ');
export function publicDomainContext(report, request) {
  if (PRIVATE.has(request.category) || /positions|account|activity|orders|coverage|claims|approvals/i.test(request.action)) return null;
  const domain = report.domainResearch, futures = report.futuresAnalysis;
  if (!domain && !futures) return null;
  const items = domain ? domain.sections.flatMap(s => [
    { title: s.title, detail: s.note || '', source: '', at: null },
    ...s.entries.slice(0, 3).map(r => ({ title: r.title, detail: r.detail, source: r.source || '', at: r.at || null }))
  ]).slice(0, 10) : [{ title: `${futures.instrument.symbol} · ${futures.instrument.provider}`, detail: 'Exact selected venue instrument; gross hypothetical long/short scenarios are NOT predictions or executable quotes. Account liquidation and net costs remain unknown.', source: futures.instrument.source, at: futures.instrument.quoteAt }];
  return { schema: 'fbt.domain-context.v1', category: request.category, action: request.action,
    authority: 'descriptive-only-not-server-attested', canExecute: false,
    items: items.map(r => ({ title: clean(r.title, 180), detail: clean(r.detail, 280), source: clean(r.source, 100),
      at: typeof r.at === 'number' && Number.isFinite(r.at) && r.at > 0 && r.at <= Date.now() + 60000 && r.at < 8640000000000000 ? r.at : null })) };
}
export function attachDomainContext(packet, report) {
  if (packet.privateTopic) return packet;
  const domainContext = publicDomainContext(report, packet.request);
  if (!domainContext) return packet;
  const out = { ...packet, domainContext: { ...domainContext, items: [...domainContext.items] } };
  while (JSON.stringify(out).length > 6000 && out.domainContext.items.length) { out.domainContext.items.pop(); out.truncated = true; }
  if (!out.domainContext.items.length) delete out.domainContext;
  return out;
}
export function validateDomainContext(context, request, privateTopic) {
  if (privateTopic || context == null) return null;
  if (context.schema !== 'fbt.domain-context.v1' || context.category !== request.category || context.action !== request.action ||
      context.authority !== 'descriptive-only-not-server-attested' || context.canExecute !== false || !Array.isArray(context.items) || context.items.length > 10) throw Error('REPORT_INPUT_INVALID');
  return { schema: context.schema, category: request.category, action: request.action,
    authority: context.authority, canExecute: false, items: context.items.map(row => {
      if (!row || typeof row.title !== 'string' || typeof row.detail !== 'string' || typeof row.source !== 'string' ||
          (row.at !== null && (typeof row.at !== 'number' || !Number.isFinite(row.at) || row.at <= 0 || row.at > Date.now() + 60000 || row.at >= 8640000000000000))) throw Error('REPORT_INPUT_INVALID');
      return { title: clean(row.title, 180), detail: clean(row.detail, 280), source: clean(row.source, 100), at: row.at };
    }) };
}
