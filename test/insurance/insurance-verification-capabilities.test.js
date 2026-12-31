import {it,expect} from 'vitest';
import {coverageProofImplemented,verificationCapabilities} from '../../server/insurance/verification-capabilities.js';
import {publicProvider} from '../../server/insurance/provider-registry.js';
import {InsurAceAdapter} from '../../server/insurance/adapters/insurace.js';
const address=`0x${'1'.repeat(40)}`;
const provider=(id)=>({providerId:id,status:'LIVE',enabled:true,configured:true,adapter:{addresses:{CoverBroker:address,CoverNFT:address,CoverViewer:address},coverContractFor:()=>address}});
it.each(['insurace','opencover','unknown'])('does not inherit Nexus verification for %s even when credentials/contracts are present',id=>{
  const p=provider(id);expect(coverageProofImplemented(p)).toBe(false);
  expect(publicProvider(p).verification).toMatchObject({coveragePeriod:false,purchaseReady:false,payoutAssets:[],blockedReason:'COVERAGE_PERIOD_READER_UNAVAILABLE'});
});
it('reports only the implemented Nexus asset/chain proof and never claims production validation',()=>{
  expect(verificationCapabilities(provider('nexus-mutual'))).toMatchObject({coveragePeriod:true,purchaseReady:true,payoutAssets:['USDC','DAI'],payoutChainIds:[1],productionValidated:false});
});
it.each(['missing','zero','disabled'])('keeps Nexus purchase blocked for %s configuration',field=>{
  const p=provider('nexus-mutual');if(field==='missing')delete p.adapter.addresses.CoverViewer;
  if(field==='zero')p.adapter.addresses.CoverViewer=`0x${'0'.repeat(40)}`;
  if(field==='disabled')p.enabled=false;
  expect(verificationCapabilities(p).purchaseReady).toBe(false);
});
it('InsurAce discovery credentials cannot advertise purchase or payout verification',()=>{
  const info=new InsurAceAdapter({enabled:true,apiCode:'offline-only',chainAllowlist:['ETH']}).getProviderInfo();
  expect(info.configured).toBe(true);expect(info.purchaseConfigured).toBe(false);expect(info.payoutVerification).toBe(false);
});
