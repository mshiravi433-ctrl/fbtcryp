import { buildEnv } from '../buildEnv';
import { audited as splitRouterAudited } from '../splitRouterArtifact.json';
import { splitRouterAddressFor, loadSplitRouterInfo, routeSupplyPlan } from './splitRouter';

function refuse(code) { const error = new Error(code); error.code = code; throw error; }

/**
 * Only money IN uses this helper. An absent router means an explicitly free
 * direct deposit; a configured but unreadable/unapproved router is NOT the
 * same thing and must never silently skip the platform fee.
 * The checked-in audit marker is false. This change does not release a router.
 */
export async function prepareFarmDepositFees(plan, { provider, chainId, protocolId, asset, readAllowance } = {}) {
  if (!plan?.steps?.length) return plan;
  const key = { 8453:'VITE_FBT_SPLIT_ROUTER_BASE', 42161:'VITE_FBT_SPLIT_ROUTER_ARBITRUM', 1:'VITE_FBT_SPLIT_ROUTER_ETHEREUM' }[chainId];
  const configured = key && String(buildEnv(key) || '').trim();
  const address = splitRouterAddressFor(chainId);
  if (configured && !address) refuse('FARM_FEE_UNVERIFIED');
  if (!address) return { ...plan, checks: { ...plan.checks, farmDepositFee: { mode:'direct', feeBps:0, verified:true } } };
  if (splitRouterAudited !== true) refuse('FARM_FEE_ROUTER_UNAUDITED');
  const info = await loadSplitRouterInfo(provider, chainId);
  if (!info || typeof info.address !== 'string' || info.address.toLowerCase() !== address.toLowerCase()) refuse('FARM_FEE_UNVERIFIED');
  let routerAllowanceWei = null;
  if (protocolId !== 'lido') {
    if (typeof readAllowance !== 'function') refuse('FARM_FEE_UNVERIFIED');
    routerAllowanceWei = await readAllowance(address);
    if (typeof routerAllowanceWei !== 'bigint' || routerAllowanceWei < 0n) refuse('FARM_FEE_UNVERIFIED');
  }
  const routed = routeSupplyPlan(plan, { chainId, protocolId, asset, feeBps:info.feeBps, routerAllowanceWei });
  if (!routed?.checks?.splitRouter) refuse('FARM_FEE_UNVERIFIED');
  return { ...routed, checks: { ...routed.checks, farmDepositFee: { mode:'routed', verified:true, feeBps:Number(info.feeBps) } } };
}
