/** Full built-app acceptance using fake public balances, market and model
 * fixtures. No live provider, signature, purchase or transaction is allowed. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';
import { EVM_CHAINS } from '../src/lib/chains.js';
const base=new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787');
if(!['127.0.0.1','localhost'].includes(base.hostname))throw Error('LOCAL_FIXTURES_ONLY');
const folder='.scratch/portfolio-browser';await mkdir(folder,{recursive:true});
const browser=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote']});
const results=[];
try{
 for(const lang of ['en','fa']){
 const fa=lang==='fa',context=await browser.createBrowserContext(),page=await context.newPage(),errors=[],forbidden=[],advisories=[],searches=[];
 await page.setViewport({width:fa?390:1440,height:fa?844:1000});page.on('pageerror',e=>errors.push(e.message));
 await page.evaluateOnNewDocument(lang=>{
  if(window!==window.top||!/^https?:$/.test(location.protocol))return;
  const address='0x'+'1'.repeat(40),now=Date.now();localStorage.setItem('fbt-lang',lang);localStorage.setItem('fbt-settings-v1',JSON.stringify({state:{guideReadAt:now,theme:'dark'},version:0}));localStorage.setItem('fbt-wallet-session-v1',JSON.stringify({v:1,mode:'injected',address,chainId:1,minutes:60,issuedAt:now,expiresAt:now+3600000}));
  window.__walletCalls=[];window.ethereum={isMetaMask:true,on(){},removeListener(){},request:async({method})=>{window.__walletCalls.push(method);if(method==='eth_accounts')return[address];if(method==='eth_chainId')return'0x1';throw Error(`FORBIDDEN_WALLET_METHOD_${method}`);}};
 },lang);
 const natives=[...new Map(Object.values(EVM_CHAINS).map(c=>[c.native.coingeckoId,{id:c.native.coingeckoId,symbol:c.native.symbol,name:c.native.symbol,price:3000,change24h:-2,change7d:3,volume:1e9,mcap:1e11}])).values()];
 await page.setRequestInterception(true);
 page.on('request',request=>{
  const u=new URL(request.url()),p=u.pathname;
  const json=(body,status=200)=>request.respond({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
  if(request.method()==='OPTIONS')return request.respond({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
  let body;try{body=JSON.parse(request.postData()||'null');}catch{}
  if(request.method()==='POST' && (Array.isArray(body)?body:[body]).every(r=>r?.jsonrpc==='2.0')){
   const batch=Array.isArray(body)?body:[body],out=batch.map(r=>{let value='0x0';if(!['eth_chainId','eth_getBalance','eth_blockNumber','eth_call','eth_getCode','getSlot'].includes(r.method))forbidden.push(r.method);if(r.method==='eth_chainId')value='0x1';if(r.method==='eth_getBalance')value='0x1bc16d674ec80000';if(r.method==='eth_call')value='0x'+'0'.repeat(64);return{id:r.id,jsonrpc:'2.0',result:value};});return json(Array.isArray(body)?out:out[0]);
  }
  if(/\/execute|\/sign$|\/send-transaction|\/shop\/order/.test(p)){forbidden.push(p);return json({error:'FORBIDDEN'},403);}
  if(/search/.test(p)&&!p.endsWith('/search/trending')&&p.startsWith('/api/')){searches.push(p);return json({items:[]});}
  if(p==='/api/health')return json({ok:true});
  if(p==='/api/markets')return json(natives.map(r=>({...r,lastUpdated:Date.now(),dataProvenance:'live'})));
  if(p==='/api/news')return json({at:Date.now(),items:Array.from({length:12},(_,i)=>({id:`news-${i}`,title:`Fresh crypto fixture ${i}`,summary:'A reported event, not verified price impact',source:'Fixture newsroom',at:Date.now()-i*10000,url:`https://example.com/news-${i}`}))});
  if(p.includes('/scenario/daily/'))return json({series:Array.from({length:31},(_,i)=>({t:Date.now()-(31-i)*86400000,c:2500+i*10}))});
  if(p.endsWith('/gateway/chat')){advisories.push(body);let summary;try{summary=JSON.parse(body.user);}catch{}return summary?.assets?json({ok:true,provider:'kilofree',degraded:false,text:fa?'تمرکز دارایی‌ها را با هدف خود مقایسه کن و پیش از تغییر ترکیب، نقدشوندگی و هزینه خروج را بسنج.':'Compare asset concentration with your goals and review liquidity and exit costs before changing allocation.'}):json({ok:false,error:'FIXTURE_NO_PUBLIC_COMMENTARY'},503);}
  if(p.startsWith('/api/'))return json({ok:false,error:'FIXTURE_OPTIONAL_SOURCE_UNAVAILABLE'},503);
  if(u.origin!==base.origin && ['fetch','xhr','ping'].includes(request.resourceType()))return json({error:'FIXTURE_NO_NETWORK'},503);
  return request.continue();
 });
 const send=async text=>{await page.waitForSelector('.iaos-input');await page.type('.iaos-input',text,{delay:5});await page.keyboard.press('Enter');};
 try{
  await page.goto(`${base.origin}/?app=1`,{waitUntil:'domcontentloaded'});await page.waitForSelector('.app-shell',{timeout:60000});await page.waitForFunction(()=>window.__walletCalls?.includes('eth_accounts'));
  await page.evaluate(()=>{location.hash='#/intent';});await page.waitForSelector('[data-testid="intent-ai-new-season"]',{timeout:60000});await page.click('[data-testid="intent-ai-new-season"]');
  await send(fa?'اخبار امروز کریپتو':'latest crypto news');await page.waitForSelector('[data-testid="guided-domain-report"]',{timeout:60000});
  assert.match(await page.$eval('[data-testid="guided-domain-report"]',e=>e.textContent),/Fresh crypto fixture/);assert.deepEqual(searches,[]);
  await send(fa?'پرتفوی من را تحلیل کن':'analyze my portfolio');await page.waitForSelector('[data-testid="portfolio-research-summary"]',{timeout:90000});
  const summary='[data-testid="portfolio-research-summary"]';const text=await page.$eval(summary,e=>e.textContent);assert.match(text,/ETH/);assert.match(text,fa?/−?۲|−?٢|2/:/-2/);assert.doesNotMatch(text,/Connection unavailable|اتصال برقرار نیست/);
  assert.equal(await page.$eval('.frc-advanced',e=>e.open),false);
  assert.ok((await page.$$(`${summary} meter`)).length>0);
  const tab=async name=>{await page.evaluate((s,name)=>[...document.querySelectorAll(`${s} [role="tab"]`)].find(e=>e.textContent===name).click(),summary,name);};
  await tab(fa?'عملکرد':'Performance');await page.waitForSelector(`${summary} svg[role="img"]`,{timeout:30000});
  await page.$eval(summary,e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:`${folder}/performance-${lang}.png`,fullPage:true});
  await tab(fa?'تحلیل‌گرها':'Analysts');const old=advisories.length;
  assert.equal(await page.$eval(`${summary} input[type="checkbox"]`,e=>e.checked),false);
  await page.click(`${summary} input[type="checkbox"]`);
  await page.evaluate((s,label)=>[...document.querySelectorAll(`${s} button`)].find(e=>e.textContent===label).click(),summary,fa?'درخواست بررسی ترکیب':'Request allocation review');
  await page.waitForSelector('[data-testid="portfolio-consented-advice"]',{timeout:30000});assert.equal(advisories.length,old+1);
  const approved=advisories.at(-1);assert.doesNotMatch(approved.user,/0x1111111111111111111111111111111111111111|valueUsd|amount|transactions/);
  const snap=await page.$eval(summary,e=>({overflow:document.documentElement.scrollWidth>innerWidth+2,text:e.textContent}));assert.equal(snap.overflow,false);
  await page.$eval(summary,e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:`${folder}/analysts-${lang}.png`,fullPage:true});
  assert.deepEqual(forbidden,[]);assert.deepEqual(errors.filter(e=>e!=='Failed to fetch'),[]);
  results.push({lang,newsUsesFeed:true,pricedWallet:true,historyChart:true,explicitSummaryConsent:true,overflow:false,fixtureBacked:true});
 }catch(e){await page.screenshot({path:`${folder}/failure-${lang}.png`,fullPage:true});await writeFile(`${folder}/failure-${lang}.txt`,`${e.stack}\n${await page.$eval('body',e=>e.innerText)}`);throw e;}
 finally{await context.close();}
 }
}finally{await browser.close();await writeFile(`${folder}/results.json`,JSON.stringify(results,null,2));}
console.log(JSON.stringify(results,null,2));
