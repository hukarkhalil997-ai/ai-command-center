import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {start} from '../server.mjs';

const config=JSON.parse(readFileSync('settings.local.json','utf8'));
const folder=mkdtempSync(join(tmpdir(),'acc-browser-phase3-'));
const require=createRequire(import.meta.url);
const {chromium}=require(join(process.cwd(),'runtime/browser/node_modules/playwright-core'));
let acc,browser;
const providers={catalog:{},status:async()=>({codex:{authenticated:false},claude:{authenticated:false}})};
try{
 acc=start({dataPath:folder,port:0,lmStudio:config.lmStudio,project:{id:'phase3',name:'Synthetische Browserabnahme',path:process.cwd()}},providers);
 await once(acc.server,'listening');
 const origin='http://127.0.0.1:'+acc.server.address().port;
 browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const page=await browser.newPage({viewport:{width:1366,height:850}});
 await page.addInitScript(({origin,token})=>{
  if(location.origin===origin)sessionStorage.setItem('acc-local',token);
 },{origin,token:acc.token});
 await page.goto(origin+'/');
 const message=page.getByRole('textbox',{name:'Nachricht oder Entwicklungsauftrag'});
 await message.fill('Reine synthetische Frage. Welcher Test prüft doppelte Mengenabrechnung?');
 const [response]=await Promise.all([
  page.waitForResponse(item=>item.url().endsWith('/api/job'),{timeout:240000}),
  page.getByRole('button',{name:'Lokal senden',exact:true}).click(),
 ]);
 assert.equal(response.status(),200);
 const result=await response.json();
 assert.equal(result.reply.model,'qwen3.5-4b');
 await page.getByRole('log').getByText(result.reply.text,{exact:true}).waitFor();
 await page.reload();
 await page.getByRole('log').getByText(result.reply.text,{exact:true}).waitFor();
 await page.locator('#workflow').selectOption('programmieren');
 assert.equal(await page.locator('#mode').inputValue(),'team');
 assert.equal(await page.locator('#budget').inputValue(),'spar');
 await page.locator('#workflow').selectOption('automatik');
 assert.equal(await page.getByRole('button',{name:'Lokal senden',exact:true}).isVisible(),true);
 await message.fill('Ein Testbericht für ein synthetisches Projekt');
 if(!await page.locator('.tool-group').evaluate(node=>node.open))await page.locator('.tool-group summary').click();
 await page.locator('#strategy-role').selectOption('claude');
 await page.getByRole('button',{name:'Manuelle Übergabe erstellen',exact:true}).click();
 await page.getByRole('textbox',{name:'Antwort aus dem strategischen Chat'}).fill('Synthetische Bewertung überarbeitet.');
 await page.getByRole('button',{name:'Antwort übernehmen',exact:true}).click();
 await page.getByRole('heading',{name:'Claude Chat · manuell übernommen',exact:true}).waitFor();
 for(const width of [820,390]){
  await page.setViewportSize({width,height:820});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 }
 console.log('ACC_PHASE3_CHROME_REAL_QWEN_PERSISTENCE_STRATEGY_AND_RESPONSIVE_OK');
}finally{
 await browser?.close();
 if(acc){
  await new Promise(resolve=>acc.server.close(resolve));
  acc.store.close();
 }
 rmSync(folder,{recursive:true,force:true});
}
