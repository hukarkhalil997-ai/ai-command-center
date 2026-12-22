import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {activityLog} from '../activity.mjs';
import {openStore} from '../core.mjs';
import {localProjectTests} from '../local-tests.mjs';
import {describe} from '../providers.mjs';

test('Live-Protokoll schützt, begrenzt, speichert und streamt echte Ereignisse',()=>{
 const root=mkdtempSync(join(tmpdir(),'acc-activity-'));
 const store=openStore(join(root,'a.sqlite'));
 try{
  const log=activityLog(store), seen=[];
  const stop=log.follow('j',0,message=>seen.push(message));
  log.add('j','Prüfung','test','Kontakt max@example.test','API_KEY=synthetisch Authorization: Bearer abcdefghijklmnop postgresql://u:geheim@127.0.0.1/x DE02120300000000202051');
  const [first]=seen;
  assert.equal(first.event.title,'Kontakt [E-Mail]');
  assert.doesNotMatch(first.event.detail,/abcdefgh|synthetisch|geheim@|DE0212/);
  log.live('j','Codex','x'.repeat(9000));
  assert.equal(seen.at(-1).live.text.length,4000);
  stop();
  for(let i=0;i<450;i++)log.add('j','Koordinator','meldung','Schritt '+i);
  assert.equal(seen.length,2);
  const again=[];activityLog(store).follow('j',0,message=>again.push(message));
  assert.equal(again.length,400);
  assert.equal(again.at(-1).event.n,451);
 }finally{store.close();rmSync(root,{recursive:true,force:true});}
});

test('CLI-Ereignisse werden ohne interne Denkinhalte übersetzt',()=>{
 const rows=describe({type:'assistant',message:{content:[{type:'thinking',thinking:'intern'},{type:'text',text:'Ich prüfe.'},{type:'tool_use',name:'Read',input:{file_path:'a.ts'}}]}});
 assert.deepEqual(rows.map(row=>row[0]),['meldung','werkzeug']);
 assert.doesNotMatch(JSON.stringify(rows),/intern/);
 assert.deepEqual(describe({type:'item.completed',item:{type:'command_execution',command:'npm test',exit_code:1,aggregated_output:'rot'}}),[['fehler','npm test · Exit 1','rot']]);
});

test('Lokales Testprofil sperrt geänderte Testumgebung und riskante Aufrufe und verlangt die Erfolgsmarke',async()=>{
 const root=mkdtempSync(join(tmpdir(),'acc-local-'));
 try{
  const path=join(root,'repo'),workspace=join(root,'work'),postgres=join(root,'pg');
  for(const folder of [path,workspace,join(postgres,'pgsql','bin')])mkdirSync(folder,{recursive:true});
  const profile={kind:'lokal',projectPath:path,powerShell:process.execPath,pnpm:process.execPath,postgres,store:root,timeoutMinutes:1,runs:[{focus:['D4_BROWSER_FOCUS'],marker:'ISOLATED_OK'}]};
  let guarded='',diff='+const a=1;',line='ISOLATED_OK',calls=[];
  const invoke=async(binary,args,options)=>{
   if(args[0]==='diff')return {code:0,stdout:args[1]==='--name-only'?guarded:diff};
   calls.push([args,options.env]);if(args.includes('-BrowserOnly'))options.onLine(line);return {code:0,stdout:''};
  };
  const verify=localProjectTests({},profile,invoke), context={base:'a'.repeat(40)};
  assert.equal((await verify({path},workspace,context)).code,0);
  assert.equal(calls.length,4);
  assert.equal(calls.at(-1)[1].D4_BROWSER_FOCUS,'true');
  line='anders';assert.equal((await verify({path},workspace,context)).code,1);
  calls=[];guarded='infra/test-phase3.ps1';await assert.rejects(verify({path},workspace,context),/geschützte Testumgebung/);
  guarded='';diff="+import('node:child_process')";await assert.rejects(verify({path},workspace,context),/manuell geprüft/);
  await assert.rejects(verify({path},path,context),/getrennten Arbeitsbereich/);
  assert.equal(calls.length,0);
 }finally{rmSync(root,{recursive:true,force:true});}
});
