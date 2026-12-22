import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
 import {activityLog} from '../activity.mjs';
import {date,id,openStore,run} from '../core.mjs';
import {engine} from '../orchestrator.mjs';
import {isolatedProjectTests} from '../project-tests.mjs';

const git=process.platform==='win32'?'git.exe':'git';

test('Synthetische Teamadapter nutzen parallele Arbeitsbereiche, Korrektur und gesperrte Integration bis zur grünen Prüfung',async()=>{
 const root=mkdtempSync(join(tmpdir(),'acc-team-fixture-'));
 const project={id:'fixture',path:join(root,'repo'),name:'Testprojekt',memory:join(root,'vault')};
 const store=openStore(join(root,'fixture.sqlite'));
 const call=async(...args)=>{
  const result=await run(git,args,{cwd:project.path});
  assert.equal(result.code,0,result.stderr);
  return result.stdout.trim();
 };
 try{
  mkdirSync(join(project.path,'apps','fixture'),{recursive:true});
  mkdirSync(project.memory);
  for(const name of ['a','b'])writeFileSync(join(project.path,'apps','fixture',name+'.mjs'),'export default 0;\n');
  await call('init','-b','main');
  await call('add','--all');
  await call('-c','user.name=ACC Test','-c','user.email=test@localhost','commit','-m','Synthetic fixture');
  const base=await call('rev-parse','HEAD');
  const roleCalls=[];
  let parallel=0, planning=0, overlap=false, reviewA=0, failed=true, question=false;
  const providers={status:async()=>({codex:{authenticated:true},claude:{authenticated:true}}),
   async ask(name,_prompt,{format,emit}){
    roleCalls.push([name,format]);
    if(format==='review'){
     const approved=name!=='claude'||++reviewA>1;
     return JSON.stringify({approved,summary:approved?'Synthetisch geprüft':'Konstante im Test korrigieren'});
    }
    const file='apps/fixture/'+(name==='codex'?'a':'b')+'.mjs';
    parallel++;
    await new Promise(resolve=>setTimeout(resolve,120));
    overlap ||= parallel>1;
    parallel--;
    emit({status:'beendet',exit:0});
    return JSON.stringify({summary:'Synthetische Änderung',edits:[
     {file,old:name==='codex'&&reviewA===1?'export default 2;':'export default 0;',replacement:'export default '+(name==='codex'&&reviewA===0?'2':'1')+';'},
    ]});
   }};
  const coordinator=engine({store,providers,config:{git,worktrees:join(root,'worktrees'),appRoot:root,testProfiles:{fixture:{}}},
   prepare:async()=>{planning++;return {category:question?'frage':'entwicklung',model:'Synthetischer Testadapter',
    summary:question?'Synthetische Antwort':'Zwei Module ändern',paths:question?[]:['apps/fixture/a.mjs','apps/fixture/b.mjs']};},
   verify:async(_project,worktree)=>{
    for(const name of ['a','b'])assert.equal(readFileSync(join(worktree,'apps','fixture',name+'.mjs'),'utf8').trim(),'export default 1;');
    return {name:'Synthetische Kandidatenprüfung',code:failed?1:0,at:date()};
   }});
  const chat=store.save('chat',{id:id(),messages:[]});
  const job=store.save('job',{id:id(),status:'wartet',mode:'team',budget:'spar',text:'Passe beide Module an.',
   log:[],runs:[],paused:[],intent:'run',calls:0,instructions:[],attachments:[],created:date()});
  await coordinator.start(job,project,chat);
  assert.equal(job.status,'blockiert');
  assert.match(job.error,/Projekttest fehlgeschlagen/);
  assert.equal(job.resultCommit,undefined);
  assert.equal(job.integrationChecks.at(-1).code,1);
  assert.ok(overlap);
  assert.equal(planning,1);
  assert.equal(roleCalls.filter(([,mode])=>mode==='edit').length,3);
  assert.equal(roleCalls.filter(([,mode])=>mode==='review').length,3);
  assert.notEqual(job.tasks[0].workspace.path,job.tasks[1].workspace.path);
  assert.equal(await call('rev-parse','HEAD'),base);
  assert.equal(await call('status','--porcelain'),'');
  failed=false;
  job.status='wartet';
  await coordinator.start(job,project,chat);
  assert.equal(job.status,'fertig');
  assert.match(job.resultCommit,/^[a-f0-9]{40}$/);
  assert.equal(job.calls,6);
  assert.equal(store.get('chat',chat.id).messages.length,1);
  assert.equal(readdirSync(join(project.memory,'07 – Übergaben')).length,2);
  question=true;
  const auto=store.save('job',{id:id(),status:'wartet',mode:'auto',budget:'spar',text:'Fiktive Frage?',
   log:[],runs:[],paused:[],intent:'run',calls:0,instructions:[],attachments:[],created:date()});
  await coordinator.start(auto,project,chat);
  assert.equal(auto.status,'fertig');
  assert.equal(auto.calls,0);
  assert.equal(auto.summary,'Synthetische Antwort');
 }finally{
  store.close();
  rmSync(root,{recursive:true,force:true});
 }
});

test('Docker-Profil übernimmt keine Befehle aus dem Projekt und erzwingt lokale Containergrenzen',async()=>{
 const path=process.cwd();
 const profile={projectPath:path,image:'sha256:'+'1'.repeat(64),command:['node','--test','test/project.test.mjs']};
 const exe=join(path,'docker.exe');
 let args;
 const invoke=async(_binary,list)=>{args=list;return {code:0};};
 const verify=isolatedProjectTests({docker:exe,testProfiles:{fixture:profile},appRoot:path},invoke);
 assert.equal((await verify({id:'fixture',path},path)).code,0);
 assert.deepEqual(args.slice(0,3),['--host','npipe:////./pipe/docker_engine','run']);
 for(const [flag,value] of [['--network','none'],['--pull','never'],['--cap-drop','ALL'],['--user','65534:65534']])
  assert.equal(args[args.indexOf(flag)+1],value);
 assert.ok(args.includes('--read-only'));
 assert.ok(args[args.indexOf('--mount')+1].endsWith('target=/workspace,readonly'));
 assert.deepEqual(args.slice(-3),profile.command);
 await assert.rejects(verify({id:'unknown',path},path),/freigegebenes isoliertes Testprofil/);
 await assert.rejects(isolatedProjectTests({docker:exe,testProfiles:{fixture:{...profile,image:'node:latest'}}},invoke)({id:'fixture',path},path),/ungültig/);
});

test('Automatischer Entwicklerwechsel bei Nutzungslimit und Einzelbetrieb bei fehlendem Anbieter',async()=>{
 const root=mkdtempSync(join(tmpdir(),'acc-failover-'));
 const project={id:'fixture',path:join(root,'repo'),name:'Testprojekt',memory:join(root,'vault')};
 const store=openStore(join(root,'fixture.sqlite'));
 const activity=activityLog(store);
 const call=async(...args)=>{
  const result=await run(git,args,{cwd:project.path});
  assert.equal(result.code,0,result.stderr);
  return result.stdout.trim();
 };
 try{
  mkdirSync(join(project.path,'apps','fixture'),{recursive:true});
  mkdirSync(project.memory);
  writeFileSync(join(project.path,'apps','fixture','a.mjs'),'export default 0;\n');
  await call('init','-b','main');
  await call('add','--all');
  await call('-c','user.name=ACC Test','-c','user.email=test@localhost','commit','-m','Base');
  const seen=[], called=[];
  const providers={
   status:async()=>({codex:{authenticated:true,reason:'ok'},claude:{authenticated:true,reason:'ok'}}),
   async ask(name,_prompt,{emit}){
    called.push(name);
    if(name==='codex'){
     emit({status:'limit',exit:1,error:'Nutzungslimit erreicht.'});
     throw Error('Nutzungslimit erreicht.');
    }
    emit({status:'beendet',exit:0});
    return JSON.stringify({summary:'Übernommen von Claude Code',edits:[{file:'apps/fixture/a.mjs',old:'export default 0;',replacement:'export default 42;'}]});
   }
  };
  const coordinator=engine({store,providers,activity,config:{git,worktrees:join(root,'worktrees'),appRoot:root,testProfiles:{fixture:{}}},
   prepare:async()=>({category:'entwicklung',model:'Synthetisch',summary:'Modul anpassen',paths:['apps/fixture/a.mjs']}),
   verify:async(_project,worktree)=>{
    assert.equal(readFileSync(join(worktree,'apps','fixture','a.mjs'),'utf8').trim(),'export default 42;');
    return {name:'Synthetischer Test',code:0,at:date()};
   }});
  const chat=store.save('chat',{id:id(),messages:[]});
  const job=store.save('job',{id:id(),status:'wartet',mode:'team',budget:'spar',text:'Ändere apps/fixture/a.mjs.',
   log:[],runs:[],paused:[],intent:'run',calls:0,instructions:[],attachments:[],created:date()});
  const stopFollow=activity.follow(job.id,0,msg=>seen.push(msg));
  await coordinator.start(job,project,chat);
  stopFollow();
  assert.equal(job.status,'fertig');
  assert.deepEqual(job.limited,['codex']);
  assert.deepEqual(called,['codex','claude']);
  assert.equal(job.tasks[0].agent,'claude');
  assert.match(job.resultCommit,/^[a-f0-9]{40}$/);
  assert.ok(seen.some(m=>m.event?.title?.includes('automatischer Entwicklerwechsel auf Claude Code')));
  assert.ok(seen.some(m=>m.event?.type==='commit'));
  assert.ok(seen.some(m=>m.event?.type==='obsidian'));

  const reviewOnly=engine({store,providers:{status:async()=>({codex:{authenticated:false,reason:'off'},claude:{authenticated:true,reason:'ok'}})},
   config:{git,worktrees:join(root,'worktrees'),appRoot:root}});
  const blocked=store.save('job',{id:id(),status:'wartet',mode:'review',budget:'spar',text:'Prüfe apps/fixture/a.mjs.',
   log:[],runs:[],paused:[],intent:'run',calls:0,instructions:[],attachments:[],created:date()});
  await reviewOnly.start(blocked,project,chat);
  assert.equal(blocked.status,'blockiert');
  assert.match(blocked.error,/CLI-Anmeldung/);
 }finally{store.close();rmSync(root,{recursive:true,force:true});}
});

test('Pause, Zusatzanweisung, Fortsetzung und Stopp arbeiten kontrolliert und verlustfrei',async()=>{
 const root=mkdtempSync(join(tmpdir(),'acc-control-'));
 const project={id:'fixture',path:join(root,'repo'),name:'Testprojekt',memory:join(root,'vault')};
 const store=openStore(join(root,'fixture.sqlite'));
 const call=async(...args)=>{
  const result=await run(git,args,{cwd:project.path});
  assert.equal(result.code,0,result.stderr);
  return result.stdout.trim();
 };
 try{
  mkdirSync(join(project.path,'apps','fixture'),{recursive:true});
  mkdirSync(project.memory);
  writeFileSync(join(project.path,'apps','fixture','a.mjs'),'export default 0;\n');
  await call('init','-b','main');
  await call('add','--all');
  await call('-c','user.name=ACC Test','-c','user.email=test@localhost','commit','-m','Base');
  let phaseCalls=0, sawInstruction=false;
  const chat=store.save('chat',{id:id(),messages:[]});
  const job=store.save('job',{id:id(),status:'wartet',mode:'claude',budget:'spar',text:'Passe das Modul an.',
   log:[],runs:[],paused:[],intent:'run',calls:0,instructions:[],attachments:[],created:date()});
  const providers={
   status:async()=>({codex:{authenticated:false,reason:'off'},claude:{authenticated:true,reason:'ok'}}),
   async ask(_name,prompt,{emit}){
    phaseCalls++;
    if(prompt.includes('Zusatzvorgabe-4711'))sawInstruction=true;
    emit({status:'beendet',exit:0});
    return JSON.stringify({summary:'Angepasst',edits:[{file:'apps/fixture/a.mjs',old:'export default 0;',replacement:'export default 7;'}]});
   }
  };
  const coordinator=engine({store,providers,config:{git,worktrees:join(root,'worktrees'),appRoot:root,testProfiles:{fixture:{}}},
   prepare:async()=>{
    job.intent='pause';
    return {category:'entwicklung',model:'Synthetisch',summary:'Plan',paths:['apps/fixture/a.mjs']};
   },
   verify:async()=>({name:'Synthetischer Test',code:0,at:date()})});
  await coordinator.start(job,project,chat);
  assert.equal(job.status,'pausiert');
  assert.equal(phaseCalls,0);
  job.instructions.push('Zusatzvorgabe-4711');
  job.intent='run';job.status='wartet';
  await coordinator.start(job,project,chat);
  assert.equal(job.status,'fertig');
  assert.equal(phaseCalls,1);
  assert.equal(sawInstruction,true);
  assert.match(job.resultCommit,/^[a-f0-9]{40}$/);

  const stopped=store.save('job',{id:id(),status:'wartet',mode:'claude',budget:'spar',text:'Ändere apps/fixture/a.mjs.',
   log:[],runs:[],paused:[],intent:'stop',calls:0,instructions:[],attachments:[],created:date()});
  await coordinator.start(stopped,project,chat);
  assert.equal(stopped.status,'gestoppt');
  assert.equal(phaseCalls,1);
 }finally{store.close();rmSync(root,{recursive:true,force:true});}
});
