import {existsSync,mkdirSync,realpathSync,statSync,symlinkSync,writeFileSync} from 'node:fs';
import {delimiter,isAbsolute,join} from 'node:path';
import {date,run} from './core.mjs';

// Diese Dateien steuern den Testlauf selbst. Ein Kandidat mit Änderungen daran wird nicht ausgeführt.
const guarded=['infra','scripts','packages/database','tests/helpers','package.json','pnpm-lock.yaml','pnpm-workspace.yaml','.npmrc','apps/*/package.json','packages/*/package.json'];
// shortcut: Textprüfung statt Betriebssystem-Sandbox, ersetzen sobald ein Container-Profil verfügbar ist.
const risky=/child_process|worker_threads|node:vm|\beval\s*\(|new Function|process\.(?:kill|binding|dlopen)|\b(?:rm|rmSync|unlink|unlinkSync|rmdir|rmdirSync)\s*\(|https?:\/\/(?!127\.0\.0\.1|localhost)/;

export function localProjectTests(config,profile,invoke=run){
 return async (project,workspace,{base,activity=()=>{},live=()=>{}}={})=>{
  const files=[profile.powerShell,profile.pnpm,profile.postgres,profile.store];
  const minutes=profile.timeoutMinutes;
  if(realpathSync(profile.projectPath)!==realpathSync(project.path)||files.some(file=>typeof file!=='string'||!isAbsolute(file)||!existsSync(file))||
     !Number.isInteger(minutes)||minutes<1||minutes>120||!Array.isArray(profile.runs)||!profile.runs.length||profile.runs.length>6||
     profile.runs.some(item=>!/^[A-Z0-9_]{6,60}$/.test(item.marker??'')||[...item.focus].some(name=>!/^[A-Z0-9_]+_FOCUS$/.test(name))))
   throw Error('Das lokale Testprofil ist ungültig.');
  if(!/^[a-f0-9]{40}$/.test(base??''))throw Error('Für die lokale Prüfung fehlt der Ausgangscommit.');
  const source=realpathSync(workspace);
  if(source===realpathSync(project.path))throw Error('Die Prüfung läuft ausschließlich in einem getrennten Arbeitsbereich.');
  const git=async(...args)=>{
   const result=await invoke(config.git??'git.exe',args,{cwd:source});
   if(result.code!==0)throw Error('Der Prüfkandidat konnte nicht gelesen werden.');
   return result.stdout;
  };
  const touched=(await git('diff','--name-only',base,'HEAD','--',...guarded)).trim();
  if(touched)throw Error('Der Kandidat ändert die geschützte Testumgebung: '+touched.split(/\r?\n/).join(', '));
  const added=(await git('diff','--no-ext-diff','--unified=0',base,'HEAD','--','apps','packages','tests')).split(/\r?\n/).filter(line=>/^\+(?!\+\+)/.test(line));
  const hit=added.find(line=>risky.test(line));
  if(hit)throw Error('Der Kandidat enthält einen Aufruf, der vor der lokalen Ausführung manuell geprüft werden muss: '+hit.slice(1,160).trim());

  const runtime=join(source,'.runtime');
  mkdirSync(runtime,{recursive:true});
  const link=join(runtime,'postgresql18');
  if(!existsSync(link))symlinkSync(profile.postgres,link,'junction');
  if(realpathSync(link)!==realpathSync(profile.postgres)||!statSync(join(link,'pgsql','bin')).isDirectory())throw Error('PostgreSQL-Testlaufzeit ist unerwartet.');
  // Die Projektskripte rufen pnpm selbst auf, auf diesem Rechner liegt es nicht im Suchpfad.
  const tools=join(runtime,'acc-bin');
  mkdirSync(tools,{recursive:true});
  writeFileSync(join(tools,'pnpm.cmd'),'@"'+process.execPath+'" "'+profile.pnpm+'" %*\r\n');
  const path=tools+delimiter+(process.env.PATH??'');
  const deadline=Date.now()+minutes*60000;
  async function step(title,binary,args,env={},marker){
   activity('test',title,'');
   let pid,output='',sent=0,expired=false;
   const add=chunk=>{output=(output+chunk).slice(-60000);if(Date.now()-sent>400){sent=Date.now();live(output);}};
   const timer=setTimeout(()=>{expired=true;if(pid)void invoke('taskkill.exe',['/PID',String(pid),'/T','/F']).catch(()=>{});},Math.max(1,deadline-Date.now()));
   let result;
   try{result=await invoke(binary,args,{cwd:source,env:{CI:'true',PATH:path,...env},onStart:value=>{pid=value;},onLine:line=>add(line+'\n'),onError:add});}
   finally{clearTimeout(timer);live('');}
   if(expired)throw Error('Der isolierte Projekttest hat das Zeitlimit erreicht.');
   const code=result.code===0&&marker&&!output.split(/\r?\n/).includes(marker)?1:result.code;
   activity(code===0?'test':'fehler',title+' · Exit '+code,output);
   return code;
  }
  const pnpm=(...args)=>[profile.pnpm,...args];
  const steps=[
   ['Abhängigkeiten offline verknüpfen',process.execPath,pnpm('install','--offline','--frozen-lockfile','--store-dir',profile.store)],
   ['TypeScript-Prüfung',process.execPath,pnpm('typecheck')],
   ['Unit-Tests',process.execPath,pnpm('test')],
   ...profile.runs.map(item=>['PostgreSQL- und Browserprüfung '+(item.focus.join(', ')||'Gesamtlauf'),profile.powerShell,
    ['-NoProfile','-File',join(source,'infra','test-phase3.ps1'),'-BrowserOnly'],Object.fromEntries(item.focus.map(name=>[name,'true'])),item.marker]),
  ];
  for(const item of steps){
   const code=await step(...item);
   if(code!==0)return {name:'Isolierter Projekttest · '+item[0],code,at:date()};
  }
  return {name:'Isolierter Projekttest · PostgreSQL und Browser',code:0,at:date()};
 };
}
