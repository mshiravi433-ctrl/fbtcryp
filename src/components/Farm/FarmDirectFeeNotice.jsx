import { farmDepositTranslator } from '../../i18n/farmDepositCopy';
// A direct fee-free deposit is a real execution plan, not an estimated swap fee.
export default function FarmDirectFeeNotice({ plan, t }) {
  if (plan?.checks?.farmDepositFee?.mode !== 'direct' || plan.checks.splitRouter) return null;
  return <p className="notice" data-testid="farm-direct-fee-notice">
    {farmDepositTranslator(t)('farm.depositFlow.directFee')}
  </p>;
}
