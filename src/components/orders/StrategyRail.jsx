export default function StrategyRail({ children, label }) {
  const onKeyDown = (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const rail = event.currentTarget;
    const cards = Array.from(rail.querySelectorAll('.ord-new-card:not(:disabled)'));
    const here = cards.indexOf(event.target);
    if (here < 0) return;
    const rtl = getComputedStyle(rail).direction === 'rtl';
    const delta = event.key === 'ArrowRight' ? (rtl ? -1 : 1) : (rtl ? 1 : -1);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? cards.length - 1
      : Math.max(0, Math.min(cards.length - 1, here + delta));
    event.preventDefault();
    cards[next]?.focus();
    cards[next]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  };
  return (
    <div className="ord-rail" role="group" aria-label={label} onKeyDown={onKeyDown} data-testid="order-strategy-rail">
      {children}
    </div>
  );
}
