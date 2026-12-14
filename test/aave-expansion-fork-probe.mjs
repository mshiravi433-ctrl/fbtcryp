#!/usr/bin/env node
// Local mainnet-fork rehearsal only. No production signer, key or transaction.
// A successful run is evidence for the selected market, not an audit or canary.
import { spawn, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { JsonRpcProvider, Contract, Interface } from 'ethers';
const id = process.argv.find(arg => /^--market=/.test(arg))?.slice(9);
const expected = { 'aave-ethereum': { chainId: 1, rpcKey: 'ETH_RPC_URL' }, 'aave-optimism': { chainId: 10, rpcKey: 'OPTIMISM_RPC_URL' } }[id];
if (!expected) { console.error('Choose --market=aave-ethereum or --market=aave-optimism'); process.exit(1); }
const upstream = String(process.env[expected.rpcKey] || '').trim();
if (!upstream) { console.error(`${expected.rpcKey} required: explicit read-only fork RPC; no evidence earned.`); process.exit(1); }
const port = Number(process.env.ANVIL_PORT || 8561);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local Anvil port');
const url = `http://127.0.0.1:${port}`;
async function rpc(target, method, params=[]) {
  const res = await fetch(target, { method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}), signal:AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const body=await res.json(); if(body.error) throw new Error(body.error.message);return body.result;
}
let processHandle, provider, passed=0;
function check(ok, text) { if(!ok) throw new Error(text);passed++;console.log(`PASS ${text}`); }
try {
  // Verify upstream before Anvil's explicit local chain-id override.
  check(Number(BigInt(await rpc(upstream,'eth_chainId')))===expected.chainId,'upstream chain identity');
  execFileSync('anvil',['--version'],{stdio:'ignore'});
  // Never attach to an already-running service that might not be our fork.
  let occupied=false;try {await rpc(url,'eth_chainId');occupied=true}catch{}
  if(occupied) throw new Error('Local Anvil port already occupied; choose ANVIL_PORT');
  processHandle=spawn('anvil',['--fork-url',upstream,'--chain-id',String(expected.chainId),'--port',String(port),'--host','127.0.0.1','--silent'],{stdio:'ignore'});
  let startupError;processHandle.on('error',error=>{startupError=error});
  for(let n=0;n<60;n++) {
    if(startupError) throw startupError;
    if(processHandle.exitCode!==null) throw new Error('Anvil exited during startup');
    try {await rpc(url,'eth_blockNumber');break}catch {await new Promise(r=>setTimeout(r,500))}
    if(n===59) throw new Error('Anvil startup timeout');
  }
  execFileSync('npx',['vite','build','-c','test/vite.aave-expansion.mjs','--logLevel','error'],{stdio:'inherit'});
  const {adapters,simulateGuardedStep,assertSignerContext}=await import(pathToFileURL(resolve('test/.out/aave-expansion/aave-expansion-fork-adapter.js')).href);
  const adapter=adapters[id],m=adapter.config;
  provider=new JsonRpcProvider(url,expected.chainId,{staticNetwork:true});
  const signer=await provider.getSigner(0),owner=await signer.getAddress();
  await rpc(url,'anvil_setBalance',[owner,'0x56BC75E2D63100000']);
  await rpc(url,'anvil_setNonce',[owner,'0x0']);let nonce=0;
  check((await adapter.verifyDeployment(provider,{force:true})).ok,'canonical provider / pool / native USDC reserve verified');
  const status=await adapter.getReserveStatus(provider);
  check(status.active&&!status.paused&&!status.frozen,'reserve accepts supply');
  const usdc=new Contract(m.usdc,['function balanceOf(address) view returns(uint256)','function transfer(address,uint256) returns(bool)'],provider);
  const amount=5000000n;
  let holder;
  for(const candidate of [m.aUsdc,m.pool]) if(await usdc.balanceOf(candidate)>=amount) {holder=candidate;break}
  if(!holder) throw new Error('No reserve-held USDC available for local impersonated funding');
  await rpc(url,'anvil_setBalance',[holder,'0xDE0B6B3A7640000']);
  await rpc(url,'anvil_impersonateAccount',[holder]);
  try {
    const hash=await rpc(url,'eth_sendTransaction',[{from:holder,to:m.usdc,data:usdc.interface.encodeFunctionData('transfer',[owner,amount])}]);
    check((await provider.waitForTransaction(hash,1,30000))?.status===1,'local-fork funding transaction confirmed');
  } finally {await rpc(url,'anvil_stopImpersonatingAccount',[holder])}
  const before=await adapter.getPosition(provider,owner);
  const plan=await adapter.buildSupplyPlan({provider,owner,amountUsdc:'5',nativeBalance:await provider.getBalance(owner)});
  check(plan.steps.length>0&&plan.checks.blocked.length===0,'real adapter produced unblocked exact-amount plan');
  const tokenABI=new Interface(['function approve(address,uint256)']);
  for(const step of plan.steps) {
    if(step.kind==='approve') check(tokenABI.decodeFunctionData('approve',step.data)[1]===amount,'approval exact and bounded');
    const simulation=await simulateGuardedStep({provider,owner,step});check(simulation.provenSafe===true,'local step passes eth_call and estimateGas');
    await assertSignerContext(signer,{owner,chainId:m.chainId});
    const receipt=await(await signer.sendTransaction({to:step.to,data:step.data,value:0n,nonce:nonce++})).wait();
    check((await adapter.verifyAaveReceipt({provider,receipt,owner,action:step.kind,amountWei:amount,
      beforePositionWei:step.kind==='supply'?before.aTokenBalance:null})).ok,'local receipt and post-state prove action');
  }
  const supplied=await adapter.getPosition(provider,owner);check(supplied.aTokenBalance>before.aTokenBalance,'position increased');
  const withdrawal=await adapter.buildWithdrawPlan({provider,owner,amountUsdc:'max'});
  const step=withdrawal.steps[0];check((await simulateGuardedStep({provider,owner,step})).provenSafe===true,'withdrawal simulation clean');
  await assertSignerContext(signer,{owner,chainId:m.chainId});
  const receipt=await(await signer.sendTransaction({to:step.to,data:step.data,value:0n,nonce:nonce++})).wait();
  check((await adapter.verifyAaveReceipt({provider,receipt,owner,action:'withdraw',amountWei:(1n<<256n)-1n,beforePositionWei:supplied.aTokenBalance})).ok,'withdrawal receipt verified');
  check((await adapter.getPosition(provider,owner)).aTokenBalance===0n,'all aTokens redeemed on local fork');
  console.log(`${passed}/${passed} passed — PASS ${id}; local fork only`);
} catch(error) {
  console.error(`FAIL ${id}: ${error.message}`);process.exitCode=1;
} finally {
  provider?.destroy();processHandle?.kill('SIGTERM');
}
