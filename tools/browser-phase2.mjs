import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const config=JSON.parse(readFileSync('settings.local.json','utf8'));
const require=createRequire(import.meta.url);
const {chromium}=require(join(process.cwd(),'runtime/browser/node_modules/playwright-core'));
const token=readFileSync(join(config.dataPath,'access-token'),'utf8').trim();
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1280,height:850}});
 const origin='http://127.0.0.1:'+config.port;
 await page.addInitScript(({origin,token})=>{
  if(location.origin===origin)sessionStorage.setItem('acc-local',token);
 },{origin,token});
 await page.goto(origin+'/');
 await page.getByText('Localhost · verbunden',{exact:true}).waitFor();
 await page.locator('.tool-group summary').click();
 const cold=process.env.ACC_COLD_START_TEST==='true',recheck=process.env.ACC_RECHECK_PREPARATION_ID;
 await page.getByText(cold?'qwen3.5-4b · lokal nicht erreichbar':'qwen3.5-4b · lokal verfügbar',{exact:true}).waitFor();
 await page.locator('#message').fill('Reine synthetische Prüfung. Benenne kurz einen Test für eine Rechnungskorrektur.');
 let result;
 if(recheck){
  result=await page.evaluate(async key=>{
   const response=await fetch('/api/state',{headers:{'X-ACC-Token':sessionStorage.getItem('acc-local')}});
   return (await response.json()).preparations.find(row=>row.id===key);
  },recheck);
 }else{
  const [response]=await Promise.all([
   page.waitForResponse(resp=>new URL(resp.url()).pathname==='/api/prepare'&&resp.request().method()==='POST',{timeout:cold?380000:190000}),
   page.getByRole('button',{name:'Mit LM Studio vorbereiten',exact:true}).click(),
  ]);
  assert.equal(response.status(),201,(await response.text()).slice(0,200));
  result=await response.json();
 }
 assert.equal(result.model,'qwen3.5-4b');
 assert.ok(result.sources.length>=1&&result.summary.length>2);
 const card=page.locator('[data-preparation-id="'+result.id+'"]');
 await card.getByText(result.summary,{exact:true}).waitFor();
 const [stored]=await Promise.all([
  page.waitForResponse(resp=>new URL(resp.url()).pathname==='/api/preparation/note'&&resp.request().method()==='POST'),
  card.getByRole('button',{name:'In Obsidian ablegen',exact:true}).click(),
 ]);
 assert.equal(stored.status(),200);
 if(!await page.locator('.tool-group').evaluate(node=>node.open))await page.locator('.tool-group summary').click();
 await page.locator('#strategy-role').selectOption('claude');
 const [created]=await Promise.all([
  page.waitForResponse(resp=>new URL(resp.url()).pathname==='/api/strategy'&&resp.request().method()==='POST'),
  page.getByRole('button',{name:'Manuelle Übergabe erstellen',exact:true}).click(),
 ]);
 assert.equal(created.status(),201);
 const strategy=await created.json();
 await page.locator('[data-preparation-id="'+strategy.id+'"]').getByRole('heading',{name:'Claude Chat',exact:true}).waitFor();
 console.log('ACC_PHASE2_CHROME_REAL_QWEN_STRATEGY_AND_OBSIDIAN_OK',result.category,result.sources.length);
}finally{await browser.close();}
