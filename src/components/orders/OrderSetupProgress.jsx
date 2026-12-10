import { orderExperienceCopy } from '../../i18n/orderExperienceCopy.js';

/** Input progress only: the final step never claims a signature or a fill. */
export default function OrderSetupProgress({ pairReady, inputsReady, keeper = false, locale = 'en' }) {
  const c = orderExperienceCopy(locale);
  const current = !pairReady ? 0 : !inputsReady ? 1 : 2;
  const labels = [c.pair, c.rules, c.review];
  return (
    <section className="ord-setup" aria-label={c.journey} data-testid="order-setup-progress">
      <header className="ord-setup-head">
        <strong>{c.journey}</strong>
        <span className="ord-setup-count"><bdi>{String(current + 1).padStart(2, '0')} / 03</bdi></span>
      </header>
      <ol className="ord-setup-steps">
        {labels.map((label, index) => (
          <li key={index} className={index < current ? 'is-complete' : index === current ? 'is-current' : ''}
            aria-current={index === current ? 'step' : undefined} data-step={index + 1}>
            <span className="ord-setup-node" aria-hidden="true">{index < current ? '✓' : index + 1}</span>
            <span>{label}</span>
          </li>
        ))}
      </ol>
      <p className="ord-setup-hint" role="status">{current === 0 ? c.pairHint : current === 1 ? c.rulesHint : c.reviewReady}</p>
      <details className="ord-setup-details">
        <summary>{c.details}</summary>
        <p>{keeper ? c.reviewKeeper : c.reviewWatch}</p>
      </details>
    </section>
  );
}
