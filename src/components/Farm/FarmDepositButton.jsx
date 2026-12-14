import { farmDepositTranslator } from '../../i18n/farmDepositCopy';
import { useSearchParams } from 'react-router-dom';
import { farmExecutionAdapterFor } from './FarmPositionHub';
import { farmDepositLocation } from '../../lib/farmDepositFlow';

/** A deposit entry point, deliberately separate from the token-preparation swap. */
export default function FarmDepositButton({ pool, t, onLeave, variant = 'primary' }) {
  const [params, setParams] = useSearchParams();
  const adapter = farmExecutionAdapterFor(pool);
  // Visibility is not permission: the panel still checks owner, chain, live
  // contract state, balances and simulations before any signature.
  if (!adapter?.openToPublic) return null;
  return <button type="button" className={`btn btn-${variant} farm-btn`}
    data-testid={`farm-deposit-${pool.id || adapter.id}`}
    onClick={() => {
      onLeave?.();
      setParams(farmDepositLocation(params, adapter.id));
    }}>
    {farmDepositTranslator(t)('farm.depositFlow.cta')}
  </button>;
}
