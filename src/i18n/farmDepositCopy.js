// Loaded with the Farm route, not the eager English app dictionary.
export const FARM_DEPOSIT_COPY = {
  "expansionPending": "This new market is prepared in code. Public deposits remain off until fork rehearsal, canary verification and release configuration are complete. Existing positions can still be read and withdrawn.",
  "cta": "Deposit in app",
  "amountUnits": "Enter the actual token amount in the deposit form. The analysis calculator is in USD and is not a deposit instruction.",
  "lidoExit": "Lido takes ETH and issues stETH. Unstaking uses a withdrawal queue; immediate redemption is not guaranteed.",
  "directFee": "FBT deposit fee for this plan: 0. This is a direct protocol deposit; network and protocol costs are separate. FBT does not collect a deposit fee on this route.",
  "prepareOnly": "Getting tokens does not deposit them into this pool.",
  "feeEstimate": "Hypothetical interface fee; not a deposit quote",
  "feeEstimateNote": "The analysis fee is a scenario assumption, not a charge or proof of revenue. Only the final deposit preview determines the actual FBT fee."
};
export function farmDepositTranslator(t) {
  return (key, options = {}) => {
    const name = String(key).startsWith('farm.depositFlow.') ? key.slice('farm.depositFlow.'.length) : null;
    return name && Object.hasOwn(FARM_DEPOSIT_COPY, name)
      ? t(key, { defaultValue: FARM_DEPOSIT_COPY[name], ...options })
      : t(key, options);
  };
}
