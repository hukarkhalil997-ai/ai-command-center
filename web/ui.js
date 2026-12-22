const $=id=>document.getElementById(id);
const marker=location.hash.slice(1);
if(/^[A-Za-z0-9_-]{43}$/.test(marker)){sessionStorage.setItem('acc-local',marker);history.replaceState(null,'',location.pathname);}
const token=sessionStorage.getItem('acc-local');
let state,project,chat,lastLog='',busy=false;
const element=(tag,value,className)=>{
 const node=document.createElement(tag);node.textContent=value??'';if(className)node.className=className;return node;
};
const button=(caption,action)=>{
 const node=element('button',caption);node.type='button';node.addEventListener('click',()=>perform(action));return node;
};
async function api(path,body){
 const response=await fetch('/api/'+path,{method:body?'POST':'GET',headers:{'X-ACC-Token':token??'','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();if(!response.ok)throw Error(data.error);return data;
}
async function perform(action){
 $('error').textContent='';
 try{await action();await refresh();}catch(error){$('error').textContent=error.message;}
}
function renderMessageBody(text){
 const box=element('div','','msg-body');
 const source=String(text??'');
 const pattern=/```([a-zA-Z0-9_+-]*)\r?\n([\s\S]*?)```/g;
 let cursor=0, match;
 while((match=pattern.exec(source))){
  if(match.index>cursor)box.append(element('div',source.slice(cursor,match.index)));
  const block=element('div','','code-block');
  const head=element('div','','code-head');
  const copy=element('button','Kopieren');copy.type='button';
  const codeText=match[2].replace(/\r?\n$/,'');
  copy.addEventListener('click',()=>{navigator.clipboard?.writeText(codeText).then(()=>{copy.textContent='Kopiert';setTimeout(()=>{copy.textContent='Kopieren';},1500);}).catch(()=>{});});
  head.append(element('span',match[1]||'Code'),copy);
  const pre=element('pre'),code=element('code',codeText);
  pre.append(code);block.append(head,pre);box.append(block);
  cursor=pattern.lastIndex;
 }
 if(cursor<source.length)box.append(element('div',source.slice(cursor)));
 return box;
}
function selectChat(next){chat=next;sessionStorage.setItem('acc-chat',chat??'');lastLog='';render();}
function render(){
 const projects=state.projects;
 if(!project&&chat)project=state.chats.find(row=>row.id===chat)?.project;
 if(!projects.some(row=>row.id===project))project=projects[0]?.id;
 const current=projects.find(row=>row.id===project);
 $('project').replaceChildren(...projects.map(row=>{
  const option=element('option',row.name+(row.archived?' · Archiv':''));option.value=row.id;option.selected=row.id===project;return option;
 }));
 $('archive').textContent=current?.archived?'Wieder öffnen':'Archivieren';
 const chats=state.chats.filter(row=>row.project===project).reverse();
 if(!chat)chat=chats[0]?.id;
 $('chats').replaceChildren(...chats.map(row=>{
  const item=button(row.title,()=>selectChat(row.id));item.dataset.chatId=row.id;item.setAttribute('aria-current',String(chat===row.id));return item;
 }));
 $('prompts').replaceChildren(...state.prompts.filter(row=>row.project===project).reverse().map(row=>button(row.title,()=>{$('message').value=row.text;$('message').focus();})));
 const messages=chats.find(row=>row.id===chat)?.messages??[];
 const serialized=JSON.stringify(messages);
 if(serialized!==lastLog){
  lastLog=serialized;
  $('messages').replaceChildren(...(messages.length?messages.map(row=>{
   const note=element('article','','bubble '+row.role);
   note.append(element('h3',({user:'Du',local:'LM Studio',chatgpt:'ChatGPT',claude:'Claude',codex:'Codex','claude-code':'Claude Code',system:'System',assistant:'Gemeinsamer Bericht'})[row.role]??'System'));
   if(row.attachments?.length){
    const list=element('div','','attachments');
    for(const name of row.attachments)list.append(element('span',name,'chip'));
    note.append(list);
   }
   note.append(renderMessageBody(row.text));
   return note;
  }):[element('p','Beginne mit einer Frage oder einem Entwicklungsauftrag.')]));
  $('messages').scrollTop=$('messages').scrollHeight;
 }
 const rolePicker=$('strategy-role');
 if(!rolePicker.length)rolePicker.replaceChildren(...(state.config.strategicRoles??[]).map(role=>{
  const option=element('option',role.label+' · '+role.role);option.value=role.id;return option;
 }));
 renderPreparation();
 const latest=state.jobs.filter(row=>row.chat===chat).at(-1);
 const queued=state.jobs.filter(row=>row.project===project&&row.status==='wartet'&&row.intent==='run'&&row.id!==latest?.id);
 void followActivity(latest?.id);
 const runs=latest?.runs??[];
 const active=runs.filter(run=>!run.end&&run.status==='aktiv');
 const agent=run=>run.name==='claude'?'Claude Code':'Codex';
 const line=active.length?active.map(run=>agent(run)+' · '+run.phase).join(' | '):
  latest?[latest.mode,latest.status,runs.at(-1)?.phase].filter(Boolean).join(' · '):'Für diesen Chat liegt noch kein Entwicklungsauftrag vor.';
 if($('live-step').textContent!==line)$('live-step').textContent=line;
 const fingerprint=JSON.stringify({latest,queued});
 if($('jobs').dataset.current!==fingerprint){
  $('jobs').dataset.current=fingerprint??'';
  const nodes=[latest?renderJob(latest):element('p','Noch kein Auftrag.')];
  if(queued.length){
   const box=element('article','','card');
   box.append(element('h3','Warteschlange ('+queued.length+')'));
   queued.forEach((item,index)=>{
    const row=element('div','','inline queue-row');
    row.append(element('span',(index+1)+'. '+item.text.replace(/\s+/g,' ').slice(0,70)),button('Stoppen',()=>api('control',{job:item.id,action:'stop'})));
    box.append(row);
   });
   nodes.push(box);
  }
  $('jobs').replaceChildren(...nodes);
 }
 const links=[['GitHub',state.config.github??'Kein Ziel verifiziert'],['Obsidian',current?.memory??'Kein Projekt-Vault gekoppelt'],
  ['STRATO',state.config.strato??'Kein Live-Status'],['Modelle',state.config.models.filter(item=>/gpt-6\.2-(?:sol|astra)|gpt-6-luna|gpt-5\.6-luna/.test(item)).join(', ')||'Kein Cache verfügbar']];
 for(const target of ['connections','status-connections'])$(target).replaceChildren(...links.flatMap(([label,value])=>[element('dt',label),element('dd',value)]));
}
let followed,following,lastEvent=0;
const typeNames={start:'Start',meldung:'Meldung',ergebnis:'Ergebnis',werkzeug:'Werkzeug',ausgabe:'Ausgabe',fehler:'Fehler',befehl:'Befehl',geschrieben:'Bearbeitet',gelesen:'Gelesen',diff:'Änderung',test:'Test',commit:'Commit',obsidian:'Obsidian'};
function showActivity({event,live}){
 const panel=$('activity');
 if(live){
  const key='live-'+live.who.replace(/\W/g,'-');
  let node=$(key);
  if(!live.text)return node?.remove();
  if(!node){node=element('pre','','live');node.id=key;$('live-output').append(node);}
  node.textContent=live.who+' schreibt …\n'+live.text;node.scrollTop=node.scrollHeight;
  return;
 }
 lastEvent=event.n;
 const atEnd=panel.scrollHeight-panel.scrollTop-panel.clientHeight<40;
 const row=element(event.detail?'details':'div','','event '+event.type);
 const head=element(event.detail?'summary':'div','');
 head.append(element('span',new Date(event.at).toLocaleTimeString('de-DE')+' · '+event.who+' · '+(typeNames[event.type]??event.type),'event-meta'),element('span',event.title));
 row.append(head);
 if(event.detail)row.append(element('pre',event.detail));
 panel.append(row);
 if(atEnd)panel.scrollTop=panel.scrollHeight;
}
async function followActivity(job){
 if(followed===job&&following)return;
 following?.abort();
 if(followed!==job){followed=job;lastEvent=0;$('activity').replaceChildren();}
 $('live-output').replaceChildren();
 if(!job){following=undefined;return;}
 const connection=following=new AbortController();
 try{
  const response=await fetch('/api/activity',{method:'POST',signal:connection.signal,headers:{'X-ACC-Token':token??'','Content-Type':'application/json'},body:JSON.stringify({job,after:lastEvent})});
  if(!response.ok)return;
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  for(let partial='';;){
   const {done,value}=await reader.read();if(done||connection!==following)return;
   const lines=(partial+value).split('\n');partial=lines.pop();
   for(const line of lines)showActivity(JSON.parse(line));
  }
 }catch{/* Abbruch oder Verbindungsverlust, der nächste Abruf verbindet neu. */}
 finally{if(connection===following)following=undefined;}
}
function renderPreparation(){
 const items=(state.preparations??[]).filter(row=>row.project===project).slice(-3).reverse();
 const fingerprint=JSON.stringify(items);
 if($('preparations').dataset.current===fingerprint)return;
 $('preparations').dataset.current=fingerprint;
 $('preparations').replaceChildren(...items.map(item=>{
  const card=element('article','','card');
  card.dataset.preparationId=item.id;
  if(item.delivery==='manuell'){
   const label=element('label','Antwort aus dem strategischen Chat'),answer=element('textarea');
   answer.rows=3;answer.maxLength=12000;label.append(answer);
   card.append(label,button('Antwort übernehmen',async()=>{
    await api('strategy/result',{draft:item.id,text:answer.value});
   }));
  }
  const prompt=Array.isArray(item.prompt)?item.prompt.join('\n\n'):item.prompt;
  const copyBtn=element('button','Entwurf kopieren');copyBtn.type='button';
  copyBtn.addEventListener('click',()=>{navigator.clipboard?.writeText(prompt).then(()=>{copyBtn.textContent='Kopiert';setTimeout(()=>{copyBtn.textContent='Entwurf kopieren';},1500);}).catch(()=>{});});
  card.append(element('h3',item.label??item.model),element('p',item.summary??'Manueller Übergabeentwurf (ohne automatische Web-API)'),element('p',prompt),copyBtn,button('Prompt in Chatfeld übernehmen',()=>{$('message').value=prompt;$('message').focus();}));
  if(state.projects.find(row=>row.id===project)?.memory)card.append(button('In Obsidian ablegen',async()=>{const saved=await api('preparation/note',{id:item.id});$('provider-note').textContent='Obsidian-Notiz gespeichert · '+saved.file;}));
  return card;
 }));
}
function renderJob(job){
 const card=element('article','','card');
 card.append(element('h3',job.status),element('p',job.id),element('p','KI-Aufrufe '+job.calls),element('p',job.error??job.summary));
 if(job.limited?.length)card.append(element('p','Nutzungslimit gemeldet: '+job.limited.map(name=>name==='claude'?'Claude Code':'Codex').join(', ')));
 if(job.instructions?.length)card.append(element('p','Zusatzanweisungen ('+job.instructions.length+'): '+job.instructions.at(-1)));
 for(const task of job.tasks??[])card.append(element('p',task.title+' · '+task.agent+' · '+task.phase+(task.commit?' · '+task.commit.slice(0,9):'')+(task.workspace?' · '+task.workspace.branch:'')));
 if(job.localPlan)card.append(element('p',job.localPlan.model+' · '+job.localPlan.category+' · '+job.localPlan.summary));
 const checks=[...(job.tasks??[]).flatMap(task=>task.checks??[]),...(job.integrationChecks??[])];
 const testReport=element('details'),testTitle=element('summary','Technische Prüfnachweise');
 testReport.append(testTitle);
 for(const check of checks)testReport.append(element('p',[check.name,check.path,'Exit '+(check.code??'unbekannt'),new Date(check.at).toLocaleString('de-DE')].filter(Boolean).join(' · ')));
 if(!checks.length)testReport.append(element('p','Für diesen Auftrag sind noch keine ausgeführten Prüfungen erfasst.'));
 card.append(testReport);
 for(const pass of job.runs.slice(-8)){
  const elapsed=Math.max(0,Math.round((Date.parse(pass.end??new Date().toISOString())-Date.parse(pass.start))/1000));
  const detail=element('details'),head=element('summary',pass.name+' · '+pass.phase+' · '+pass.status+' · '+elapsed+' s');
  detail.append(head,element('p',[pass.model,pass.pid?'PID '+pass.pid:null,pass.session?'Sitzung '+pass.session:null,pass.exit==null?null:'Exit '+pass.exit].filter(Boolean).join(' · ')),
   element('p',pass.usage?JSON.stringify(pass.usage):'Noch keine Nutzungsdaten'),element('p',pass.error));
  card.append(detail);
 }
 if(job.status!=='fertig'){
  const actions=element('div','','inline');
  const control=(action,extra={})=>api('control',{job:job.id,action,...extra});
  for(const [caption,action] of [['Team pausieren','pause'],['Fortsetzen','resume'],['Stoppen','stop']]){
   const btn=button(caption,()=>control(action));
   if(action==='resume'&&['pausiert','unterbrochen','blockiert'].includes(job.status))btn.className='primary';
   actions.append(btn);
  }
  for(const [agent,caption] of [['codex','Codex'],['claude','Claude Code']])actions.append(button(caption+(job.paused.includes(agent)?' freigeben':' pausieren'),()=>control('agent',{agent})));
  actions.append(button('Zusatzanweisung senden',async()=>{if(!$('message').value.trim())throw Error('Zusatzanweisung zuerst im Chatfeld eingeben.');await control('instruction',{text:$('message').value});$('message').value='';}));
  card.append(actions);
 }
 return card;
}
async function refresh(){
 if(busy)return;busy=true;
 try{state=await api('state');$('connect').textContent='Localhost · verbunden';render();notifyDesktop();}
 finally{busy=false;}
}
async function projectStatus(){
 if(!project)return;
 const info=await api('project/status',{project});
 $('project-state').textContent=info.branch+' · '+info.head.slice(0,9)+' · '+info.changes+' lokale Änderungen';
}
$('shutdown').addEventListener('click',async()=>{
 if(!confirm('Lokalen Dienst beenden? Gespeicherte Chats bleiben erhalten.'))return;
 try{await api('shutdown',{});$('connect').textContent='Dienst beendet';}
 catch(error){$('error').textContent=error.message;}
});
$('theme').addEventListener('click',()=>{document.documentElement.classList.toggle('dark');localStorage.setItem('acc-dark',document.documentElement.classList.contains('dark'));});
document.documentElement.classList.toggle('dark',localStorage.getItem('acc-dark')==='true');
$('project').addEventListener('change',()=>perform(async()=>{project=$('project').value;selectChat(null);await projectStatus();}));
$('new-chat').addEventListener('click',()=>{
 const send=$('send').querySelector('button[type=submit]');
 if(send.disabled)return;
 send.disabled=true;
 void perform(async()=>{const row=await api('chat',{project});state.chats.push(row);selectChat(row.id);}).finally(()=>{send.disabled=false;});
});
$('new-project').addEventListener('click',()=>perform(async()=>{const name=prompt('Projektname'),path=name&&prompt('Vollständiger Pfad zum bestehenden Git-Repository');if(path){const result=await api('project',{name,path});project=result.project.id;chat=null;await projectStatus();}}));
$('archive').addEventListener('click',()=>perform(async()=>{const row=state.projects.find(row=>row.id===project);await api('project/archive',{project,archive:!row.archived});}));
$('claude-login').addEventListener('click',()=>perform(async()=>{const result=await api('claude-login',{});$('provider-note').textContent=result.status;}));
$('provider-refresh').addEventListener('click',()=>perform(refreshProviders));
async function localStatus(){const value=await api('local-model');$('agent-local').textContent=value.available?'Verfügbar':'Nicht verfügbar';$('local-model').textContent=value.model+(value.available?' · lokal verfügbar':' · lokal nicht erreichbar');}
$('lm-refresh').addEventListener('click',()=>perform(localStatus));
$('prepare').addEventListener('click',()=>{
 const button=$('prepare');button.disabled=true;$('local-model').textContent='Lokale Vorbereitung läuft …';
 void perform(async()=>{try{await api('prepare',{project,text:$('message').value,kind:$('prep-kind').value});}finally{await localStatus();}}).finally(()=>{button.disabled=false;});
});
$('strategy').addEventListener('click',()=>perform(()=>api('strategy',{project,role:$('strategy-role').value,text:$('message').value})));
$('strato').addEventListener('click',()=>perform(async()=>{
 const result=await api('strato',{});
 $('status-strato').textContent='Zuletzt abgerufen '+new Date(result.at).toLocaleString('de-DE')+' · '+result.services.length+' gemeldete Dienste';
 $('strato-live').replaceChildren(element('p',new Date(result.at).toLocaleString('de-DE')),...result.services.map(line=>element('p',line)));
}));
$('vscode').addEventListener('click',()=>perform(()=>api('vscode',{project})));
$('save-prompt').addEventListener('click',()=>perform(async()=>{const title=prompt('Name des Master-Prompts');if(title)await api('prompt',{project,title,text:$('message').value});}));
$('message').addEventListener('keydown',event=>{
 if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){
  event.preventDefault();
  $('send').requestSubmit();
 }
});
$('send').addEventListener('submit',event=>{
 event.preventDefault();
 const send=event.submitter;if(send.disabled)return;send.disabled=true;
 void perform(async()=>{
  if(!chat){const row=await api('chat',{project});chat=row.id;sessionStorage.setItem('acc-chat',chat);}
  const files=$('workflow').value==='programmieren'?[...$('files').files]:[];if(files.length>5||files.some(file=>file.size>12000))throw Error('Bis zu fünf Textdateien mit höchstens 12 KB je Datei.');
  const attachments=await Promise.all(files.map(async file=>({name:file.name,text:await file.text()})));
  const workflow=$('workflow').value;

  $('workflow-status').textContent=workflow==='programmieren'?'Entwicklungsauftrag wird eingereiht …':'LM Studio verarbeitet die Anfrage …';
  await api('job',{chat,key:crypto.randomUUID(),workflow,text:$('message').value,mode:$('mode').value,budget:$('budget').value,attachments});
  $('message').value='';$('files').value='';
 }).finally(()=>{send.disabled=false;setWorkflow();});
});
async function refreshProviders(){
 const providers=await api('providers');
 $('providers').replaceChildren();
 $('claude-login').hidden=providers.claude.authenticated;
 for(const [name,info] of Object.entries(providers)){ const indicator=$('agent-'+name);if(indicator)indicator.textContent=info.authenticated?'Angemeldet':'Anmeldung offen';
  const card=element('div','','card');card.append(element('h3',name==='claude'?'Claude Code':'Codex'),element('p',[info.version,info.reason].filter(Boolean).join(' · ')));$('providers').append(card);
 }
}
function setWorkflow(){
 const workflow=$('workflow').value;
 const coding=workflow==='programmieren';
 for(const id of ['agent-mode','budget-mode','attachment-control'])$(id).hidden=!coding;
 $('send').querySelector('[type=submit]').textContent=coding?'Entwicklungsauftrag senden':'Lokal senden';
 $('workflow-status').textContent=coding?'Auftrag und Anhänge gehen an die gewählten KI-Anbieter. Verwende ausschließlich freigegebene Entwicklungsdaten.':'Lokale Verarbeitung mit LM Studio.';
 localStorage.setItem('acc-workflow',workflow);
}
const savedWorkflow=localStorage.getItem('acc-workflow');
if(['denken','automatik','programmieren'].includes(savedWorkflow))$('workflow').value=savedWorkflow;
$('workflow').addEventListener('change',setWorkflow);
setWorkflow();
const native=window.chrome?.webview;
$('native-hide').hidden=!native;
$('native-hide').addEventListener('click',()=>native?.postMessage('hide'));
let lastCompleted;
function notifyDesktop(){
 const terminal=new Set(['fertig','fehler','blockiert']);
 const completed=new Set(state.jobs.filter(job=>terminal.has(job.status)).map(job=>job.id+'|'+job.status));
 if(lastCompleted&&[...completed].some(result=>!lastCompleted.has(result)))native?.postMessage('job-notification');
 lastCompleted=completed;
}
chat=sessionStorage.getItem('acc-chat');
try{
 await refresh();
 setInterval(()=>refresh().catch(()=>{$('connect').textContent='Verbindung unterbrochen';}),1800);
 void projectStatus().catch(error=>{$('project-state').textContent=error.message;});
 void refreshProviders().catch(error=>{$('provider-note').textContent=error.message;});
 void localStatus().catch(error=>{$('local-model').textContent=error.message;});
}catch(error){$('error').textContent=token?error.message:'Bitte über die Windows-Verknüpfung öffnen.';}
