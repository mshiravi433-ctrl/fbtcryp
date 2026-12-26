/** Actual built-app acceptance with intercepted fixtures, never live market evidence.
 * No model inference, orders, signatures or purchases are allowed by this probe. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import puppeteer from 'puppeteer';
import { guidedSurfaces } from '../src/lib/intent-ai/guidedSurfaces.js';
import { guidedText } from '../src/components/GuidedFinanceCopy.js';
const base = new URL(process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:8787');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw Error('LOCAL_FIXTURE_ONLY');
const folder='.scratch/domain-upgrade/browser'; await mkdir(folder,{recursive:true});
const browser=await puppeteer.launch({executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote']});
const results=[];
const cases=[['futures','long'],['news','headlines'],['shop','products'],['global','forex'],['security','dashboard'],['whales','topWallet'],['whales','topTrades'],['whales','topCoin'],...Object.keys(guidedSurfaces.lab).map(a=>['lab',a])];
try {
 for(const [category,action] of cases) for(const lang of category==='lab'?['fa']:['en','fa']) {
  const context=await browser.createBrowserContext(),page=await context.newPage(),errors=[],forbidden=[],packets=[];
  const fa=lang==='fa';await page.setViewport({width:fa?390:1440,height:fa?844:1000});
  page.on('pageerror',e=>errors.push(e.message));
  await page.evaluateOnNewDocument(lang=>{try{localStorage.setItem('fbt-lang',lang);localStorage.setItem('fbt-settings-v1',JSON.stringify({state:{theme:'dark',guideReadAt:Date.now()},version:0}));}catch{}},lang);
  await page.setRequestInterception(true);
  page.on('request',request=>{
   const u=new URL(request.url()),p=u.pathname;
   const json=(body,status=200)=>request.respond({status,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(body)});
   if(/\/send-transaction|\/sign$|\/execute$|\/orders\/create|\/shop\/order/.test(p)){forbidden.push(p);return json({error:'FORBIDDEN'},403);}
   if(p.endsWith('/gateway/report')){packets.push(JSON.parse(request.postData()||'{}'));return json({ok:false,error:'FIXTURE_NO_MODEL'},503);}
   if(/\/gateway\//.test(p))return json({ok:false,error:'FIXTURE_NO_MODEL'},503);
   if(p==='/api/v1/smart-money/wallets/verified')return json({at:Date.now(),wallets:[{address:'wallet-a',label:'Fixture A',chain:'1',score:90,closedTrades:5,sample:{observedDays:2,swaps:10},coverage:1},{address:'wallet-b',label:'Fixture B',chain:'1',score:80,closedTrades:40,sample:{observedDays:60,swaps:100},coverage:1}]});
   if(p==='/api/v1/smart-money/intelligence')return json({at:Date.now(),observed:{windowSwaps:[{symbol:'REAL_CLOSE',chain:'1',side:'sell',qualified:true,realizedRoiPct:12,at:Date.now()}],flow:[{symbol:'FLOW_CANDIDATE',chain:'1',netUsd:2000,wallets:2}]},earlyEntries:[{symbol:'ENTRY_A',chain:'1',changePct:5},{symbol:'ENTRY_B',chain:'1',changePct:2}]});
   if(p==='/api/health')return json({ok:true});
   if(p==='/api/v1/futures/markets')return json({ok:true,data:{provider:'drift',markets:[{marketId:'7',symbol:'BTC/USDC',mid:100,maxLeverage:10,isMarketOpen:true,priceAt:Date.now(),openInterestUsd:10000,volume24hUsd:50000}]}});
   if(p==='/api/v1/futures/candles')return json({ok:true,data:{provider:'drift',marketId:'7',resolution:'60',candles:Array.from({length:40},(_,i)=>({startedAt:Date.now()-(42-i)*3600000,close:90+i/3}))}});
   if(p==='/api/news')return json({items:Array.from({length:12},(_,i)=>({id:`news-${i}`,title:`Bitcoin sourced fixture ${i}`,summary:'Reported regulatory discussion; impact unverified',source:'Fixture desk',at:Date.now()-i*60000,url:`https://example.com/fixture-${i}`,cats:['policy']}))});
   if(p==='/api/shop/countries')return json({rows:[{code:'NL',name:'Netherlands'}]});
   if(p==='/api/shop/catalogue')return json({rows:[{family:'Travel & Flights',name:'Travel & Flights',country:'NL'}]});
   if(p==='/api/shop/products')return json({rows:[{id:'one',label:'EUR 10',coinAmount:11,coin:'USDC'}],note:'Region NL only',howTo:'Redeem using the provider',contentLocale:'en'});
   if(p==='/api/ai/global/intelligence')return json({globalIntelligence:{domains:{forex:{status:'OK',source:'Fixture FX desk',at:Date.now(),data:{instruments:[{symbol:'EURUSD',price:1.1,unit:'USD per EUR',change24hPct:1}]}}}}});
   if(p==='/api/ai/global/cross-asset')return json({crossAsset:{regime:'fixture context',summary:'No causal inference'}});
   if(p.includes('/security/overview'))return json({ok:true,data:{components:[{name:'Fixture scanner',status:'DOWN',detail:'Source unavailable',checkedAt:new Date().toISOString()}]}});
   if(request.resourceType()==='fetch' && p.startsWith('/api/'))return json({ok:false,error:'FIXTURE_UNAVAILABLE'},503);
   if(u.origin!==base.origin && ['fetch','xhr','ping'].includes(request.resourceType()))return json({error:'FIXTURE_BLOCKED_EXTERNAL'},503);
   return request.continue();
  });
  const click=async(selector,text)=>{
   await page.waitForFunction((s,t)=>[...document.querySelectorAll(s)].some(e=>e.textContent.replace(/›/g,'').replace(/\s+/g,' ').trim()===t&&!e.disabled),{timeout:45000},selector,text);
   await page.evaluate((s,t)=>[...document.querySelectorAll(s)].find(e=>e.textContent.replace(/›/g,'').replace(/\s+/g,' ').trim()===t).click(),selector,text);
  };
  const next=async()=>{const old=await page.$eval('.gfc-step',e=>e.textContent);await click('.gfc form button',fa?'بعدی':'Next');await page.waitForFunction(old=>document.querySelector('.gfc-step')?.textContent!==old,{},old);};
  const choose=async(value)=>{await page.waitForSelector('.gfc [role="combobox"]:not(:disabled)',{timeout:45000});await page.click('.gfc [role="combobox"]');await page.waitForSelector('.gfc-picker-list [role="option"]');await page.evaluate(value=>{const options=[...document.querySelectorAll('.gfc-picker-list [role="option"]')];const hit=value?options.find(e=>e.dataset.value===value):options[0];if(!hit)throw Error('MISSING_FIXTURE_OPTION');hit.click();},value);await next();};
  try{
   await page.goto(`${base.origin}/?app=1`,{waitUntil:'domcontentloaded'});await page.waitForSelector('.app-shell',{timeout:60000});
   await page.evaluate(()=>{location.hash='#/intent';});await page.waitForSelector('[data-testid="intent-ai-new-season"]',{timeout:60000});await page.click('[data-testid="intent-ai-new-season"]');
   await page.waitForSelector('.iaos-input');await page.type('.iaos-input',category);await page.keyboard.press('Enter');
   await click('.gfc-options button',category==='whales'?guidedText(lang,category)(action):guidedSurfaces[category][action][fa?'fa':'en']);
   if(category==='futures'){await choose();for(const value of ['100','2']){await page.waitForSelector('.gfc form input');await page.type('.gfc form input',value,{delay:35});await page.waitForFunction(v=>document.querySelector('.gfc form input')?.value===v,{},value);await next();}}
   if(category==='shop'){await choose();await choose();}
   if(category==='whales' && action!=='topCoin'){await choose('1');await click('.gfc-actions button',fa?'تحلیل همین‌جا':'Analyze here');}
   if(category==='whales' && action==='topCoin') await click('.gfc-actions button',fa?'تحلیل همین‌جا':'Analyze here');
   const selector=category==='futures'?'[data-testid="guided-futures-report"]':category==='lab'?'[data-testid="guided-lab-workspace"]':'[data-testid="guided-domain-report"]';
   await page.waitForSelector(selector,{timeout:60000});
   if(category==='lab'){
    assert.ok(packets.every(p=>!p.domainContext && !(p.facts||[]).length),'private exercise state must not enter provider packet');
    await click(`${selector} button`,fa?'بازکردن تمرین در همین چت':'Open this exercise in chat');
    await page.waitForFunction(s=>{const e=document.querySelector(`${s} fieldset`);return e&&!/Loading tool|بارگذاری ابزار/.test(e.textContent)&&e.textContent.length>25;},{timeout:45000},selector);
    assert.equal(await page.$eval(selector,e=>/The Lab tool could not load|ابزار آزمایشگاه بارگذاری نشد/.test(e.textContent)),false,'actual tool must mount, not just error boundary');
   }
   const snap=await page.$eval(selector,e=>({text:e.textContent,charts:e.querySelectorAll('svg[role="img"]').length,overflow:document.documentElement.scrollWidth>innerWidth+2}));
   assert.equal(snap.overflow,false,`${category}/${action}/${lang} overflow`);
   if(category==='futures'){assert.match(snap.text,/BTC\/USDC/);assert.ok(await page.$(`${selector} table`));assert.equal(snap.charts,1);assert.equal(packets.length,1);}
   if(category==='news'){assert.match(snap.text,/Bitcoin sourced fixture/);assert.ok(await page.$(`${selector} a[href^="https://example.com/"]`));assert.ok(packets[0]?.domainContext);}
   if(category==='shop'){assert.match(snap.text,/11 USDC/);assert.match(snap.text,/Region NL only/);}
   if(category==='global'){assert.match(snap.text,/EURUSD/);assert.doesNotMatch(snap.text,/AAPL/);}
   if(category==='whales'){if(action==='topWallet'){assert.match(snap.text,/Fixture B/);assert.equal(snap.charts,1);}if(action==='topTrades'){assert.match(snap.text,/REAL_CLOSE/);assert.doesNotMatch(snap.text,/ENTRY_A/);assert.equal(snap.charts,0);}if(action==='topCoin'){assert.match(snap.text,/ENTRY_A/);assert.doesNotMatch(snap.text,/REAL_CLOSE/);}}
   if(category==='security'){assert.match(snap.text,/Fixture scanner/);assert.ok(packets.every(p=>!p.domainContext));}
   await page.$eval(selector,e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:`${folder}/${category}-${action}-${lang}.png`,fullPage:true});
   assert.deepEqual(forbidden,[]);assert.deepEqual(errors.filter(e=>e!=='Failed to fetch'),[]);
   results.push({category,action,lang,fixtureBacked:true,charts:snap.charts,overflow:false,errors});
  }catch(e){await page.screenshot({path:`${folder}/failure-${category}-${action}-${lang}.png`,fullPage:true});await writeFile(`${folder}/failure.txt`,`${e.stack}\n${await page.$eval('body',e=>e.innerText)}`);throw e;}
  finally{await context.close();}
 }
}finally{await browser.close();await writeFile(`${folder}/results.json`,JSON.stringify(results,null,2));}
console.log(JSON.stringify(results,null,2));
