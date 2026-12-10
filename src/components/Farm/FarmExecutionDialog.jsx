import { Component, Suspense, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import FullScreenSheet from '../FullScreenSheet';
import AssetIcon from '../AssetIcon';
import { FARM_EXECUTION_ADAPTERS, HUB_ROWS } from './FarmPositionHub';
import { explicitFarmDepositAmount } from '../../lib/farmDepositFlow';
import { farmDepositTranslator } from '../../i18n/farmDepositCopy';
import { AAVE_USDC_MARKETS } from '../../lib/defi/aaveUsdcMarkets';
import { aaveExpansionRollout } from '../../lib/farmAaveExpansion';
import { farmWorkspaceCopy } from '../../i18n/farmWorkspaceCopy';

class ExecutionBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <p role="alert" className="notice">{this.props.message}</p> : this.props.children; }
}

/** A feed-independent entry to the existing guarded deposit/withdraw/revoke panels.
 * A URL selects a venue; it does not authorize a transaction or a wallet request.
 */
export default function FarmExecutionDialog() {
  const [params, setParams] = useSearchParams();
  const { t: baseT, i18n } = useTranslation();
  const t = farmDepositTranslator(baseT);
  const c = farmWorkspaceCopy(i18n?.language);
  const venue = params.get('venue');
  const adapter = FARM_EXECUTION_ADAPTERS.find(row => row.id === venue);
  const close = useCallback(() => {
    // Never dismiss an in-progress nested transaction review with the outer Escape.
    const own = document.querySelector('[data-testid="farm-execution-dialog"]');
    const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
    if (own && dialogs[dialogs.length - 1] !== own) return;
    const next = new URLSearchParams(params);
    for (const key of ['venue', 'flow', 'depositAmount']) next.delete(key);
    setParams(next, { replace: true });
  }, [params, setParams]);
  if (!adapter) return null;
  const meta = HUB_ROWS[adapter.id] || {};
  const title = meta.title || t(meta.titleKey, { defaultValue: adapter.id });
  const initialAmount = explicitFarmDepositAmount(params, adapter.id);
  const market = AAVE_USDC_MARKETS.find(row => row.id === adapter.id);
  const pendingRelease = market && !aaveExpansionRollout(market.chain.toUpperCase()).enabled;
  const Panel = adapter.Panel;
  return <FullScreenSheet open manageFocus onClose={close} title={title} kicker={c.execute}
    subtitle={c.executionNote} icon={<AssetIcon chain={meta.chain} size={26} />}
    closeLabel={t('common.close')} className="farm-execution-sheet" testId="farm-execution-dialog">
    <div className="farm-page farm-execution-content" data-venue={adapter.id}>
      <p className="faint">{t('farm.depositFlow.amountUnits')}</p>
      {pendingRelease && <p className="notice">{t('farm.depositFlow.expansionPending')}</p>}
      {adapter.id === 'lido' && <p className="notice">{t('farm.depositFlow.lidoExit')}</p>}
      <ExecutionBoundary key={adapter.id} message={c.executionError}>
        <Suspense fallback={<p role="status">{t('common.loading')}</p>}>
          <Panel key={adapter.id} pool={adapter.descriptor} initialAmount={initialAmount} />
        </Suspense>
      </ExecutionBoundary>
    </div>
  </FullScreenSheet>;
}
