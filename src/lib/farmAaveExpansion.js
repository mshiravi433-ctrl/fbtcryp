// Literal environment keys prevent leaking/duplicating the entire Vite env.
const snapshot = () => typeof __FARM_AAVE_EXPANSION_ENV__ !== 'undefined'
  ? __FARM_AAVE_EXPANSION_ENV__ : {
    VITE_ENABLE_AAVE_ETHEREUM_SUPPLY: import.meta.env.VITE_ENABLE_AAVE_ETHEREUM_SUPPLY,
    VITE_AAVE_ETHEREUM_SUPPLY_PUBLIC: import.meta.env.VITE_AAVE_ETHEREUM_SUPPLY_PUBLIC,
    VITE_AAVE_ETHEREUM_SUPPLY_ALLOWLIST: import.meta.env.VITE_AAVE_ETHEREUM_SUPPLY_ALLOWLIST,
    VITE_ENABLE_AAVE_OPTIMISM_SUPPLY: import.meta.env.VITE_ENABLE_AAVE_OPTIMISM_SUPPLY,
    VITE_AAVE_OPTIMISM_SUPPLY_PUBLIC: import.meta.env.VITE_AAVE_OPTIMISM_SUPPLY_PUBLIC,
    VITE_AAVE_OPTIMISM_SUPPLY_ALLOWLIST: import.meta.env.VITE_AAVE_OPTIMISM_SUPPLY_ALLOWLIST
  };
export function aaveExpansionRollout(chain) {
  if (!['ETHEREUM', 'OPTIMISM'].includes(chain)) throw new Error('AAVE_EXPANSION_UNKNOWN_CHAIN');
  const env = snapshot();
  const enabled = env[`VITE_ENABLE_AAVE_${chain}_SUPPLY`] === 'true';
  const openToPublic = enabled && env[`VITE_AAVE_${chain}_SUPPLY_PUBLIC`] === 'true';
  const allowlist = Object.freeze(String(env[`VITE_AAVE_${chain}_SUPPLY_ALLOWLIST`] || '')
    .split(',').map(s => s.trim().toLowerCase()).filter(s => /^0x[a-f0-9]{40}$/.test(s) && !/^0x0{40}$/.test(s)));
  return Object.freeze({ enabled, openToPublic, allowlist,
    supplyAllowedFor: owner => enabled && /^0x[a-f0-9]{40}$/i.test(String(owner || ''))
      && !/^0x0{40}$/i.test(owner) && (openToPublic || allowlist.includes(owner.toLowerCase())) });
}
