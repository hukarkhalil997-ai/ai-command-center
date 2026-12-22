import http from 'node:http';
import {isIPv4} from 'node:net';
import {spawn} from 'node:child_process';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,realpathSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {date,environment,id,input,levels,modes,openStore,redact,run} from './core.mjs';
import {createProviders} from './providers.mjs';
import {activityLog} from './activity.mjs';
import {engine} from './orchestrator.mjs';
import {localIntelligence,strategicDraft,strategicRoles} from './local-intelligence.mjs';
import {inLocalWorkflow,workflows} from './workflow.mjs';

export const appRoot=fileURLToPath(new URL('.',import.meta.url));
export function start(config,providers=createProviders(config)){
 const directory=resolve(config.dataPath);
 mkdirSync(directory,{recursive:true,mode:0o700});
 const tokenPath=join(directory,'access-token');
 if(!existsSync(tokenPath))writeFileSync(tokenPath,randomBytes(32).toString('base64url'),{flag:'wx',mode:0o600});
 const token=readFileSync(tokenPath,'utf8').trim();
 if(!/^[A-Za-z0-9_-]{43}$/.test(token))throw Error('Lokaler Zugriffsmarker ungültig.');
 const store=openStore(join(directory,'center.sqlite'));
 if(config.project&&!store.get('project',config.project.id))store.save('project',config.project);
 for(const job of store.all('job'))if(['läuft','wartet'].includes(job.status)){
  job.status='unterbrochen';job.intent='pause';store.save('job',job);
 }
 const control=new Map();
 const local=localIntelligence(config.lmStudio);
 let localBusy=false;
 async function useLocal(prepare){
  if(localBusy)throw Error('Eine lokale Verarbeitung läuft bereits.');
  localBusy=true;
  try{return await prepare();}finally{localBusy=false;}
 }
 const activity=activityLog(store);
 const streams=new Set();
 const coordinator=engine({store,activity,providers,config:{...config,appRoot},prepare:(project,data)=>useLocal(()=>local.prepare(project,data))});
 const staticFiles={'/':['index.html','text/html'],'/ui.js':['ui.js','text/javascript'],'/style.css':['style.css','text/css']};
 const sameToken=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v)&&timingSafeEqual(Buffer.from(v),Buffer.from(token));
 function status(response,code,value){response.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});response.end(JSON.stringify(value));}
 async function body(request){
  const blocks=[];let size=0;
  for await(const part of request){size+=part.length;if(size>200000)throw Error('Anfrage zu groß.');blocks.push(part);}
  return JSON.parse(Buffer.concat(blocks).toString('utf8'));
 }
 const required=(kind,key)=>{
  const value=store.get(kind,key);
  if(!value)throw Error('Eintrag nicht gefunden.');
  return value;
 };
 function drainQueue(projectId){
  if(coordinator.isActive(projectId))return;
  const project=store.get('project',projectId);
  if(!project||project.archived)return;
  const next=store.all('job').find(item=>item.project===projectId&&item.status==='wartet'&&item.intent==='run'&&!control.has(item.id));
  if(!next)return;
  const chat=store.get('chat',next.chat);
  if(!chat)return;
  schedule(next,project,chat);
 }
 function schedule(job,project,chat){
  control.set(job.id,job);
  void coordinator.start(job,project,chat).finally(()=>{
   control.delete(job.id);
   if(['fertig','gestoppt'].includes(job.status))drainQueue(project.id);
  });
 }
 const server=http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  const origin='http://127.0.0.1:'+server.address().port;
  if(req.headers.host!==new URL(origin).host)return status(res,403,{error:'Unzulässiger Host.'});
  const route=String(req.url).split('?')[0];
  const file=staticFiles[route];
  if(req.method==='GET'&&file){res.setHeader('Content-Type',file[1]+'; charset=utf-8');return res.end(readFileSync(join(appRoot,'web',file[0])));}
  if(!route.startsWith('/api/')||!sameToken(req.headers['x-acc-token'])||
     req.method!=='GET'&&(req.headers.origin!==origin||!String(req.headers['content-type']).startsWith('application/json')))
   return status(res,403,{error:'Lokaler Zugriff nicht bestätigt.'});
  try{
   if(req.method==='GET'&&route==='/api/state')return status(res,200,{
    projects:store.all('project'),chats:store.all('chat'),jobs:store.all('job'),prompts:store.all('prompt'),preparations:store.all('preparation'),
    config:{github:config.github,strato:config.strato,workspace:config.workspace,models:Object.keys(providers.catalog),strategicRoles:strategicRoles()},
   });
   if(req.method==='GET'&&route==='/api/providers')return status(res,200,await providers.status());
   if(req.method==='GET'&&route==='/api/local-model')return status(res,200,await local.status());
   if(req.method!=='POST')return status(res,404,{error:'Seite nicht gefunden.'});
   const data=await body(req);
   if(route==='/api/activity'){
    const job=required('job',data.job);
    res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8'});res.flushHeaders();
    const stop=activity.follow(job.id,Number(data.after)||0,message=>res.write(JSON.stringify(message)+'\n'));
    streams.add(res);
    res.on('close',()=>{stop();streams.delete(res);});
    return;
   }
   if(route==='/api/chat'){
    const project=required('project',data.project);
    if(project.archived)throw Error('Das Projekt ist archiviert.');
    return status(res,201,store.save('chat',{id:id(),project:project.id,title:input(data.title??'Neuer Chat',120),messages:[]}));
   }
   if(route==='/api/prepare'||route==='/api/strategy'){
    const project=required('project',data.project);
    if(project.archived)throw Error('Das Projekt ist archiviert.');
    let value;
    if(route==='/api/strategy')value=strategicDraft(project,data);
    else{
     if(data.kind==='planung')throw Error('Die Entwicklungsplanung gehört zu einem Programmierauftrag.');
     value=await useLocal(()=>local.prepare(project,data));
    }
    return status(res,201,store.save('preparation',{...value,id:id(),project:project.id}));
   }
   if(route==='/api/strategy/result'){
    const draft=required('preparation',data.draft);
    const project=required('project',draft.project);
    if(project.archived||draft.delivery!=='manuell')throw Error('Keine aktive strategische Übergabe.');
    const answer=input(data.text,12000);
    return status(res,201,store.save('preparation',{id:id(),project:project.id,draft:draft.id,
     role:draft.role,label:draft.label+' · manuell übernommen',prompt:answer,sources:draft.sources,at:date()}));
   }
   if(route==='/api/preparation/note'){
    const item=required('preparation',data.id);
    const project=required('project',item.project);
    if(project.archived||!project.memory)throw Error('Das Projekt hat keinen aktiven Obsidian-Vault.');
    const root=realpathSync(project.memory), folder=join(root,'07 – Übergaben');
    if(realpathSync(folder)!==folder)throw Error('Der Übergabeordner liegt außerhalb des erwarteten Vault-Pfads.');
    const filename='ACC-'+item.id+'.md';
    const text=['# Lokale KI-Übergabe','',item.at,'',item.label??item.model,'',item.summary??'Strategieentwurf für manuelle Übergabe','',Array.isArray(item.prompt)?item.prompt.join('\n\n'):item.prompt,'','Quellen',...(item.sources??[]).map(file=>'- [['+file.replace(/\.md$/,'')+']]')].join('\n');
    try{writeFileSync(join(folder,filename),redact(text)+'\n',{flag:'wx',mode:0o600});}
    catch(error){if(error.code!=='EEXIST')throw error;}
    return status(res,200,{file:'07 – Übergaben/'+filename});
   }
   if(route==='/api/prompt')return status(res,201,store.save('prompt',{id:id(),project:required('project',data.project).id,title:input(data.title,120),text:input(data.text)}));
   if(route==='/api/project'){
    const path=realpathSync(input(data.path,300));
    if(!statSync(path).isDirectory())throw Error('Git-Arbeitsordner fehlt.');
    const project={id:id(),path,name:input(data.name,80),memory:null};
    const details=await coordinator.discover(project);
    if(store.all('project').some(item=>item.path.toLowerCase()===path.toLowerCase()))throw Error('Das Git-Projekt ist bereits registriert.');
    store.save('project',project);return status(res,201,{project,details});
   }
   if(route==='/api/project/status')return status(res,200,await coordinator.discover(required('project',data.project)));
   if(route==='/api/project/archive'){
    const project=required('project',data.project);
    if(coordinator.isActive(project.id))throw Error('Ein Auftrag läuft noch.');
    project.archived=Boolean(data.archive);return status(res,200,store.save('project',project));
   }
   if(route==='/api/shutdown'){
    if(control.size||localBusy)throw Error('Zuerst laufende Aufträge und lokale Vorbereitungen auslaufen lassen.');
    status(res,200,{ok:true});
    for(const stream of streams)stream.end();
    server.close(()=>store.close());
    server.closeIdleConnections();
    return;
   }
   if(route==='/api/claude-login'){
    if(!config.powerShell||!existsSync(config.claude))throw Error('Claude Code CLI und PowerShell sind erforderlich.');
    if((await providers.status()).claude.authenticated)return status(res,200,{status:'Bereits angemeldet.'});
    const child=spawn(config.powerShell,['-NoLogo','-NoProfile','-File',join(appRoot,'CLAUDE-ANMELDEN.ps1')],{cwd:appRoot,detached:true,stdio:'ignore',env:environment()});
    await new Promise((ok,fail)=>{child.once('spawn',ok);child.once('error',fail);});
    child.unref();return status(res,200,{status:'Anmeldung geöffnet. Schließe sie im offiziellen Anmeldefenster ab.'});
   }
   if(route==='/api/strato'){
    if(typeof config.stratoHost!=='string'||!isIPv4(config.stratoHost))throw Error('Kein autorisierter Server konfiguriert.');
    const result=await run('ssh.exe',['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UpdateHostKeys=no','-o','ConnectTimeout=8','root@'+config.stratoHost,'docker ps --format "{{.Names}} {{.Status}}"'],{cwd:appRoot});
    if(result.code!==0)throw Error('Lesender SSH-Abruf fehlgeschlagen: '+redact(result.stderr).slice(0,350));
    return status(res,200,{at:date(),services:redact(result.stdout).trim().split(/\r?\n/)});
   }
   if(route==='/api/vscode'){
    const project=required('project',data.project);
    if(!config.code)throw Error('VS Code ist nicht konfiguriert.');
    const path=project.id===config.project?.id&&config.workspace?config.workspace:project.path;
    const opened=await run(config.code,['--reuse-window',path],{cwd:appRoot});
    if(opened.code!==0)throw Error('VS Code konnte den Arbeitsbereich nicht öffnen.');
    return status(res,200,{ok:true});
   }
   if(route==='/api/job'){
    const chat=required('chat',data.chat),project=required('project',chat.project);
    if(project.archived)throw Error('Das Projekt ist archiviert.');
    if(data.workflow!==undefined&&!workflows.includes(data.workflow))throw Error('Unbekannter Arbeitsmodus.');
    // Automatik stays local. A model recommendation never authorizes a cloud call.
    if(data.workflow==='denken'||data.workflow==='automatik'){
     const kind=data.workflow==='automatik'?'auftrag':data.kind;
     const result=await useLocal(()=>inLocalWorkflow(store,chat,project,{...data,kind},local.prepare));
     return status(res,200,result);
    }
    const text=input(data.text);
    const mode=modes.includes(data.mode)?data.mode:'team',budget=levels.includes(data.budget)?data.budget:'spar';
    const attachments=(data.attachments??[]).slice(0,5).map(file=>({name:input(file.name,150),text:input(file.text,12000)}));
    const key=String(data.key??'');
    if(!/^[0-9a-f-]{36}$/.test(key))throw Error('Auftragskennung fehlt.');
    const previous=store.get('job',key);
    if(previous){
     if(previous.chat!==chat.id||previous.text!==text)throw Error('Auftragskennung bereits belegt.');
     return status(res,200,previous);
    }
    if(project.archived)throw Error('Das Projekt ist archiviert.');
    const queued=store.all('job').filter(item=>item.project===project.id&&item.status==='wartet'&&item.intent==='run');
    if(queued.length>=10)throw Error('Die Auftragswarteschlange dieses Projekts ist voll (höchstens 10 wartende Aufträge).');
    const job=store.save('job',{id:key,chat:chat.id,project:project.id,text,mode,budget,attachments,instructions:[],
     complexity:budget==='leistung'&&/architektur|transaktion|sicherheit/i.test(text)?'schwierig':text.length<850?'routine':'normal',
     created:date(),status:'wartet',intent:'run',paused:[],calls:0,runs:[],log:[]});
    if(!chat.messages.length)chat.title=text.replace(/\s+/g,' ').slice(0,55);
    chat.messages.push({role:'user',text,at:job.created,...(attachments.length?{attachments:attachments.map(file=>file.name)}:{})});store.save('chat',chat);
    if(coordinator.isActive(project.id)){
     const note='In die Auftragswarteschlange eingereiht (Position '+(queued.length+1)+').';
     activity.add(job.id,'Koordinator','meldung',note);
     job.log.push({at:date(),message:note});store.save('job',job);
    }else schedule(job,project,chat);
    return status(res,201,job);
   }
   if(route==='/api/control'){
    const job=control.get(data.job)??required('job',data.job);
    if(job.status==='fertig')throw Error('Der Auftrag ist abgeschlossen.');
    const note=message=>{activity.add(job.id,'Koordinator','meldung',message);job.log.push({at:date(),message});};
    if(data.action==='instruction'){
     const text=input(data.text,3000);
     job.instructions.push(text);
     if(job.instructions.length>8)job.instructions.shift();
     if(control.has(job.id))job.intent='pause';
     note('Zusatzanweisung für den nächsten noch nicht gestarteten Arbeitsschritt gespeichert.');
    }else if(data.action==='stop'||data.action==='pause'){
     job.intent=data.action;
     if(!control.has(job.id))job.status=data.action==='stop'?'gestoppt':'pausiert';
     note(data.action==='stop'?(control.has(job.id)?'Stopp angefordert – aktueller Schritt läuft kontrolliert aus.':'Auftrag gestoppt.'):
      (control.has(job.id)?'Pause angefordert – aktueller Schritt läuft kontrolliert aus.':'Auftrag pausiert.'));
    }else if(data.action==='agent'&&['codex','claude'].includes(data.agent)){
     const wasPaused=job.paused.includes(data.agent);
     job.paused=wasPaused?job.paused.filter(name=>name!==data.agent):[...job.paused,data.agent];
     note((data.agent==='claude'?'Claude Code':'Codex')+(wasPaused?' für weitere Schritte freigegeben.':' für weitere Schritte pausiert.'));
    }else if(data.action==='resume'){
     const project=required('project',job.project);
     if(project.archived)throw Error('Das Projekt ist archiviert.');
     if(coordinator.isActive(job.project))throw Error('Der aktuelle Arbeitsschritt läuft noch aus.');
     if(job.status==='unterbrochen'&&job.runs.some(pass=>!pass.end&&pass.pid&&alive(pass.pid)))throw Error('Ein früherer KI-Prozess ist noch aktiv.');
     job.intent='run';job.status='wartet';delete job.error;delete job.limited;
     note('Auftrag wird kontrolliert fortgesetzt.');
     store.save('job',job);schedule(job,project,required('chat',job.chat));
    }else throw Error('Aktion nicht verfügbar.');
    return status(res,200,store.save('job',job));
   }
   return status(res,404,{error:'Seite nicht gefunden.'});
  }catch(error){return status(res,400,{error:redact(error.message).slice(0,1000)});}
 });
 server.listen(config.port??0,'127.0.0.1');
 return {server,store,token};
}
function alive(pid){try{process.kill(pid,0);return true;}catch{return false;}}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const config=JSON.parse(readFileSync(join(appRoot,'settings.local.json'),'utf8'));
 const actual=start(config);
 actual.server.once('listening',()=>console.log('AI COMMAND CENTER bereit auf 127.0.0.1:'+actual.server.address().port));
}
