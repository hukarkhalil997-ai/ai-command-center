import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {run,modelFor,redact} from './core.mjs';

// Übersetzt die dokumentierten JSON-Ereignisse beider CLIs in Arbeitsmeldungen.
// Interne Denkinhalte werden nicht angezeigt.
export function describe(event){
 const rows=[],json=value=>typeof value==='string'?value:JSON.stringify(value,null,1);
 const item=event.item;
 if(event.type==='system'&&event.subtype==='init')rows.push(['start','Claude Code gestartet',[event.model,'Werkzeuge: '+((event.tools??[]).join(', ')||'keine')].join('\n')]);
 if(event.type==='thread.started')rows.push(['start','Codex gestartet','']);
 for(const part of event.type==='assistant'?event.message?.content??[]:[]){
  if(part.type==='text'&&part.text)rows.push(['meldung','Arbeitsmeldung',part.text]);
  if(part.type==='tool_use')rows.push(part.name==='StructuredOutput'?['ergebnis',part.input?.summary??'Strukturierte Antwort',json(part.input)]:
   ['werkzeug',part.name+' '+(part.input?.file_path??part.input?.command??part.input?.pattern??''),json(part.input)]);
 }
 for(const part of event.type==='user'&&Array.isArray(event.message?.content)?event.message.content:[])
  if(part.type==='tool_result')rows.push([part.is_error?'fehler':'ausgabe','Werkzeugergebnis',json(part.content??'')]);
 if(event.type==='item.completed'&&item){
  if(item.type==='agent_message')rows.push(['ergebnis','Antwort',item.text]);
  if(item.type==='command_execution')rows.push([item.exit_code?'fehler':'befehl',item.command+' · Exit '+item.exit_code,item.aggregated_output]);
  if(item.type==='file_change')rows.push(['geschrieben',(item.changes??[]).map(change=>change.path).join(', '),json(item.changes)]);
  if(item.type==='mcp_tool_call')rows.push(['werkzeug',item.server+' '+item.tool,json(item.arguments)]);
  if(item.type==='error')rows.push(['fehler',item.message,'']);
 }
 if(event.type==='result')rows.push([event.is_error?'fehler':'meldung','Lauf beendet nach '+Math.round((event.duration_ms??0)/1000)+' s',event.is_error?json(event.result??event.errors??''):'']);
 if(event.type==='error'||event.type==='turn.failed')rows.push(['fehler',event.message??event.error?.message??'KI-Dienst meldet einen Fehler.','']);
 return rows;
}

export function createProviders(config){
 const paths={codex:config.codex??'codex.exe',claude:config.claude??'claude.exe'};
 let catalog={};
 try{
  const cache=JSON.parse(readFileSync(join(process.env.USERPROFILE,'.codex','models_cache.json'),'utf8'));
  catalog=Object.fromEntries(cache.models.map(model=>[model.slug,(model.supported_reasoning_levels??[]).map(row=>row.effort)]));
 }catch{}
 const providerEnv={CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',DISABLE_AUTOUPDATER:'1'};
 const probe=async name=>{
  try{
   const version=await run(paths[name],['--version'],{env:providerEnv});
   if(version.code!==0)return {available:false,reason:'CLI-Version konnte nicht ermittelt werden.'};
   const auth=await run(paths[name],name==='codex'?['login','status']:['auth','status'],{env:providerEnv});
   const output=auth.stdout+auth.stderr;
   const authState=name==='claude'&&auth.code===0?JSON.parse(auth.stdout):null;
   const authenticated=name==='codex'?auth.code===0&&/Logged in using ChatGPT/i.test(output):
    authState?.loggedIn===true&&authState.authMethod==='claude.ai'&&authState.apiProvider==='firstParty';
   return {available:true,version:redact(version.stdout.trim()).slice(0,120),authenticated,reason:authenticated?'Vorhandene Kontoanmeldung bestätigt.':'Eine Anmeldung über ein vorhandenes Abonnement ist erforderlich.'};
  }catch(error){return {available:false,reason:error.code==='ENOENT'?'CLI nicht gefunden.':'CLI-Status konnte nicht gelesen werden.'};}
 };
 return {
  status:()=>Promise.all(Object.keys(paths).map(async name=>[name,await probe(name)])).then(Object.fromEntries),catalog,
  async ask(name,prompt,{cwd,level,complexity,format,emit,activity=()=>{},live=()=>{}}){
   const selected=name==='codex'?modelFor(level,complexity,catalog):{};
   const schema=format?join(cwd,'schemas',format+'.json'):null;
   const args=name==='codex'?['exec','--json','--ephemeral','--ignore-user-config','--sandbox','read-only','--disable','shell_tool','-c','web_search="disabled"',
    ...(schema?['--output-schema',schema]:[]),...(selected.model?['--model',selected.model]:[]),...(selected.effort?['-c','model_reasoning_effort="'+selected.effort+'"']:[]),'--skip-git-repo-check','-']:
    ['--safe-mode','-p','--verbose','--output-format','stream-json','--include-partial-messages','--permission-mode','default','--tools','','--strict-mcp-config','--mcp-config','{"mcpServers":{}}',
     ...(schema?['--json-schema',readFileSync(schema,'utf8')]:[]),'--max-turns','1','--no-session-persistence'];
   let answer='',problem='',reportedModel=selected.model,session,usage,typed='',sent=0;
   const result=await run(paths[name],args,{cwd,stdin:prompt,env:providerEnv,
    onStart:pid=>emit({status:'aktiv',pid,model:reportedModel}),
    onLine:line=>{
     let event;try{event=JSON.parse(line);}catch{if(line.trim())activity('ausgabe','Unstrukturierte Ausgabe',line);return;}
     if(event.type==='stream_event'){
      const delta=event.event?.delta;
      if(event.event?.type==='content_block_start')typed='';
      typed+=delta?.text??delta?.partial_json??'';
      if(typed&&Date.now()-sent>250){sent=Date.now();live(typed);}
      return;
     }
     for(const row of describe(event))activity(...row);
     session=event.thread_id??event.session_id??session;
     reportedModel=event.model??event.message?.model??reportedModel;
     if(event.type==='item.completed'&&event.item?.type==='agent_message')answer=event.item.text;
     if(event.type==='result'&&!event.is_error){
      if(event.structured_output)answer=JSON.stringify(event.structured_output);
      else if(typeof event.result==='string')answer=event.result;
     }
     if(event.type==='error'||event.type==='turn.failed'||event.is_error)problem=redact(event.message??event.error?.message??event.result??'KI-Dienst meldet einen Fehler.').slice(0,450);
     usage=event.usage??usage;
     emit({event:event.type,pid:undefined,model:reportedModel,session,usage});
    },onError:chunk=>{if(chunk.trim())activity('ausgabe','Fehlerausgabe der CLI',chunk);}}).finally(()=>live(''));
   const limited=/rate.limit|usage.limit|quota|out of (credits|usage)|limit reached|exhausted/i.test(problem+' '+result.stderr);
   emit({status:result.code===0&&answer?'beendet':limited?'limit':'fehler',exit:result.code,model:reportedModel,session,usage,error:problem||undefined});
   if(result.code!==0||!answer)throw Error(limited?'Nutzungslimit erreicht.':problem||'CLI fehlgeschlagen: '+redact(result.stderr||result.stdout).trim().slice(-440));
   return answer;
  }
 };
}
