import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {id,input,localPath,modelFor,openStore,safeFile,validatePlan} from '../core.mjs';
import {start} from '../server.mjs';

test('Sparprofil wählt ein verfügbares Routine-Modell mit Low',()=>{
 assert.deepEqual(modelFor('spar','routine',{'gpt-6-luna':['low','medium'],'gpt-6.2-sol':['medium']}),{model:'gpt-6-luna',effort:'low'});
 assert.equal(modelFor('leistung','schwierig',{'gpt-6.2-sol':['medium']}).model,'gpt-6.2-sol');
 assert.equal(modelFor('spar','routine',{}).model,undefined);
});
test('Dateiziele, Überlappung und offensichtliche Geheimnisse werden begrenzt',()=>{
 assert.equal(safeFile('apps/web/app/mitarbeiter/[id]/page.tsx'),true);
 for(const file of ['../docs/test.md','docs/x.md:stream','docs/../a.md','docs/com1.md','docs/x. /y.md','apps/api/src/auth.service.ts','docs/AGENTS.md','packages/database/migrations/a.sql'])
  assert.equal(safeFile(file),false,file);
 assert.throws(()=>localPath('sample','../outside'));
 assert.throws(()=>input('PASSWORD = example-credential'));
 const same={title:'Beispiel',instruction:'Beschreibung',files:['docs/test.md']};
 assert.throws(()=>validatePlan({summary:'Plan',tasks:[same,same]},['docs/test.md'],2),/überlappende/);
});
test('SQLite-Chats bleiben nach einem Neustart erhalten',()=>{
 const directory=mkdtempSync(join(tmpdir(),'acc-db-'));
 try{
  const path=join(directory,'test.sqlite'),key=id();
  const first=openStore(path);first.save('chat',{id:key,title:'Synthetisch'});first.close();
  const second=openStore(path);assert.equal(second.get('chat',key).title,'Synthetisch');second.close();
 }finally{rmSync(directory,{recursive:true,force:true});}
});
test('HTTP verweigert Fremd-Origin und fehlende Authentifizierung; Chats, Prompts und blockierter Auftrag bleiben erhalten',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'acc-http-'));
 const unavailable={available:false,reason:'Testadapter offline'};
 const providers={catalog:{},status:async()=>({codex:unavailable,claude:unavailable})};
 const project={id:'fixture',path:directory,name:'Synthetisch'};
 let instance;
 try{
  instance=start({project,dataPath:directory,worktrees:directory},providers);
  await once(instance.server,'listening');
  const origin='http://127.0.0.1:'+instance.server.address().port;
  const auth={'X-ACC-Token':instance.token};
  const get=path=>fetch(origin+'/api/'+path,{headers:auth});
  const post=(path,data,source=origin)=>fetch(origin+'/api/'+path,{method:'POST',
   headers:{...auth,origin:source,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal((await fetch(origin+'/api/state')).status,403);
  assert.equal((await post('chat',{project:'fixture'},'http://example.test')).status,403);
  assert.match((await fetch(origin)).headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
  const chat=await (await post('chat',{project:'fixture'})).json();
  assert.equal((await post('prompt',{project:'fixture',title:'Beispiel',text:'Fiktiver Auftrag'})).status,201);
  const request={chat:chat.id,text:'Synthetische Frage',key:id()};
  assert.equal((await post('job',request)).status,201);
  assert.equal((await post('job',request)).status,200);
  assert.equal((await post('job',{...request,text:'Andere Aufgabe'})).status,400);
  const state=await (await get('state')).json();
  assert.equal(state.jobs.length,1);assert.equal(state.jobs[0].status,'blockiert');
  assert.match(state.jobs[0].error,/CLI-Anmeldung/);
  assert.equal(state.chats[0].messages.length,1);
 }finally{
  if(instance){const closing=once(instance.server,'close');instance.server.close();await closing;instance.store.close();}
  rmSync(directory,{recursive:true,force:true});
 }
});
