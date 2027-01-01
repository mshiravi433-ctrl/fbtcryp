import {afterEach,it,expect,vi} from 'vitest';
vi.mock('../src/lib/apiBase.js',()=>({apiBase:()=>'/api'}));
import {fetchAiGatewayHealth,fetchAiProviders,fetchAiTools,fetchGatewaySelfTest} from '../src/lib/aiGatewayClient.js';
afterEach(()=>vi.unstubAllGlobals());
it.each([400,429,500,503])('a payload cannot turn HTTP %s into a successful provider/health observation',async(status)=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({ok:true,status:200,error:'refused',providers:[]}),{status})));
  expect(await fetchAiGatewayHealth()).toMatchObject({ok:false,status});
});
it.each(['<html>Proxy error</html>','','null','[]','"online"','42'])('fails closed on malformed/non-object health response %s',async(text)=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(text)));
  expect(await fetchAiGatewayHealth()).toEqual({ok:false,status:200,error:'INVALID_RESPONSE'});
});
it('retains explicit application failure and the actual successful HTTP status',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({ok:false,status:999,error:'UNAVAILABLE'}))));
  expect(await fetchAiProviders()).toMatchObject({ok:false,status:200,error:'UNAVAILABLE'});
});
it.each([fetchAiGatewayHealth,fetchAiProviders,fetchAiTools,fetchGatewaySelfTest])('propagates cancellation for read-only diagnostics',async(read)=>{
  let inner;vi.stubGlobal('fetch',vi.fn((_url,{signal})=>{inner=signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')),{once:true}));}));
  const controller=new AbortController(),pending=read({signal:controller.signal});controller.abort();
  expect(await pending).toMatchObject({ok:false});expect(inner.aborted).toBe(true);
});
it('preserves valid JSON data and correctly reports transport success',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({ok:true,status:'not-a-transport-code',tools:[{id:'read-only'}]}))));
  expect(await fetchAiTools()).toEqual({ok:true,status:200,tools:[{id:'read-only'}]});
});

it('does not leak an unhandled rejection when the optional WalletConnect warm-up is blocked',async()=>{
  const {warmVerifyEnclave}=await import('../src/lib/wc/verify.js');
  const read=vi.fn(()=>Promise.reject(new Error('offline fixture')));
  expect(warmVerifyEnclave({win:{},fetchImpl:read})).toMatchObject({warmed:true});
  await new Promise(resolve=>setTimeout(resolve,0));
  expect(read).toHaveBeenCalledOnce();
});
