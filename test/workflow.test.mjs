import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../server.mjs';
import {openStore} from '../core.mjs';

test('Lokale Auftragswege starten keine Cloud-CLI, sind idempotent und speichern Strategierückgaben',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'acc-phase3-'));
 let localCalls=0, cloudCalls=0, badAnswer=false;
 const mock=http.createServer(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'qwen3.5-4b'}]}));
  for await (const ignored of req){}
  localCalls++;
  const content=JSON.stringify({category:badAnswer?'push':'frage',summary:'Synthetische Antwort',prompt:'Nächster Schritt'});
  res.end(JSON.stringify({choices:[{message:{content}}]}));
 }).listen(0,'127.0.0.1');
 await once(mock,'listening');
 const config={port:0,dataPath:folder,project:{id:'fixture',name:'Testprojekt'},lmStudio:{base:'http://127.0.0.1:'+mock.address().port+'/v1'}};
 const acc=start(config,{catalog:{},status:async()=>{cloudCalls++;throw Error('Cloud darf nicht gestartet werden');}});
 await once(acc.server,'listening');
 const base='http://127.0.0.1:'+acc.server.address().port;
 const call=async(path,data)=>{
  const response=await fetch(base+'/api/'+path,data===undefined?{headers:{'X-ACC-Token':acc.token}}:
   {method:'POST',headers:{'X-ACC-Token':acc.token,'Content-Type':'application/json',Origin:base},body:JSON.stringify(data)});
  return {status:response.status,body:await response.json()};
 };
 try{
  const {body:chat}=await call('chat',{project:'fixture'});
  const request={chat:chat.id,key:randomUUID(),text:'Synthetische Frage',workflow:'denken'};
  const first=await call('job',request);
  assert.equal(first.status,200);
  assert.equal(first.body.reply.model,'qwen3.5-4b');
  assert.deepEqual(await call('job',request),first);
  assert.equal((await call('job',{...request,text:'Andere Eingabe'})).status,400);
  assert.equal((await call('job',{...request,key:randomUUID(),workflow:'automatik'})).status,200);
  badAnswer=true;
  assert.equal((await call('job',{...request,key:randomUUID(),workflow:'automatik'})).status,400);
  assert.equal(localCalls,3);
  assert.equal(cloudCalls,0);
  const {body:draft}=await call('strategy',{project:'fixture',role:'claude',text:'Fiktives Projekt'});
  assert.equal(draft.delivery,'manuell');
  assert.equal((await call('strategy/result',{draft:draft.id,text:'Synthetische strategische Bewertung'})).status,201);
  const {body:state}=await call('state');
  assert.equal(state.jobs.length,0);
  assert.equal(state.chats[0].messages.length,4);
  assert.equal(state.preparations.at(-1).draft,draft.id);
  assert.equal(state.config.strategicRoles.length,2);
 }finally{
  await Promise.all([new Promise(resolve=>acc.server.close(resolve)),new Promise(resolve=>mock.close(resolve))]);
  acc.store.close();
  rmSync(folder,{recursive:true,force:true});
 }
});

test('Neustart markiert wartende und laufende Aufträge für kontrollierte Fortsetzung',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'acc-restart-'));
 const old=openStore(join(folder,'center.sqlite'));
 old.save('job',{id:'queued',status:'wartet',intent:'run'});
 old.save('job',{id:'running',status:'läuft',intent:'run'});
 old.save('job',{id:'done',status:'fertig',intent:'run'});
 old.close();
 const app=start({port:0,dataPath:folder},{catalog:{},status:async()=>assert.fail('Kein Auftrag darf automatisch starten')});
 await once(app.server,'listening');
 try{
  for(const id of ['queued','running'])assert.deepEqual(app.store.get('job',id),{id,status:'unterbrochen',intent:'pause'});
  assert.equal(app.store.get('job','done').status,'fertig');
 }finally{
  await new Promise(resolve=>app.server.close(resolve));
  app.store.close();
  rmSync(folder,{recursive:true,force:true});
 }
});

test('Auftragswarteschlange reiht Folgeaufträge ein und protokolliert Steuerbefehle',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'acc-queue-'));
 const unavailable={available:false,reason:'Testadapter offline'};
 let releaseFirst;
 const firstStarted=new Promise(resolve=>{releaseFirst=resolve;});
 let statusCalls=0;
 const providers={
  catalog:{},
  async status(){
   statusCalls++;
   if(statusCalls===1)await firstStarted;
   return {codex:unavailable,claude:unavailable};
  }
 };
 const app=start({port:0,dataPath:folder,worktrees:folder,project:{id:'fixture',name:'Testprojekt',path:folder}},providers);
 await once(app.server,'listening');
 const base='http://127.0.0.1:'+app.server.address().port;
 const call=async(path,data)=>{
  const response=await fetch(base+'/api/'+path,data===undefined?{headers:{'X-ACC-Token':app.token}}:
   {method:'POST',headers:{'X-ACC-Token':app.token,'Content-Type':'application/json',Origin:base},body:JSON.stringify(data)});
  return {status:response.status,body:await response.json()};
 };
 try{
  const {body:chat}=await call('chat',{project:'fixture'});
  const first=await call('job',{chat:chat.id,key:randomUUID(),workflow:'programmieren',text:'Erster Auftrag',attachments:[{name:'plan.md',text:'Inhalt'}]});
  assert.equal(first.status,201);
  const second=await call('job',{chat:chat.id,key:randomUUID(),workflow:'programmieren',text:'Zweiter Auftrag in Warteschlange'});
  assert.equal(second.status,201);
  assert.equal(second.body.status,'wartet');
  const stopped=await call('control',{job:second.body.id,action:'stop'});
  assert.equal(stopped.status,200);
  assert.equal(stopped.body.status,'gestoppt');
  const instr=await call('control',{job:first.body.id,action:'instruction',text:'Hinweis für nächsten Schritt'});
  assert.equal(instr.status,200);
  assert.equal(instr.body.instructions.length,1);
  releaseFirst();
  await new Promise(resolve=>setTimeout(resolve,80));
  const {body:state}=await call('state');
  assert.deepEqual(state.chats[0].messages[0].attachments,['plan.md']);
  const events=app.store.get('activity','activity-'+second.body.id)?.events??[];
  assert.equal(events.filter(e=>/warteschlange/i.test(e.title)).length,1);
  assert.ok(events.some(e=>e.title.includes('gestoppt')));
 }finally{
  await new Promise(resolve=>app.server.close(resolve));
  app.store.close();
  rmSync(folder,{recursive:true,force:true});
 }
});
