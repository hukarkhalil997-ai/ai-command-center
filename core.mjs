import {spawn} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {isAbsolute,relative,resolve} from 'node:path';

export const id=()=>randomUUID();
export const modes=['team','codex','claude','review','expert','auto'];
export const levels=['spar','standard','leistung'];
const secrets=/(-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-(?:ant-)?[A-Za-z0-9_-]{18,}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b|(?:PASSWORD|PASSWORT|SECRET|API_KEY|ACCESS_TOKEN)\s*[:=]\s*["']?[^\s"',]{8,})/gi;
export const redact=value=>String(value??'').replace(secrets,'[geschützt]');
const personal=[[/\bBearer\s+[A-Za-z0-9._~+\/-]{12,}=*/gi,'Bearer [geschützt]'],[/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g,'[geschützt]'],
 [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi,'$1[geschützt]@'],[/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,'[E-Mail]'],
 [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g,'[IBAN]']];
// Für Anzeige und Protokoll. Zusätzlich zu Geheimnissen werden Kontakt- und Kontodaten verdeckt.
export const shown=value=>personal.reduce((text,[pattern,mask])=>text.replace(pattern,mask),redact(value));
export function input(value,limit=40000){
 if(typeof value!=='string'||!value.trim()||value.length>limit)throw Error('Text fehlt oder ist zu lang.');
 if(redact(value)!==value)throw Error('Der Text enthält ein mögliches Geheimnis.');
 return value.trim();
}
export function localPath(root,file){
 const path=resolve(root,file),rel=relative(root,path);
 if(rel==='..'||rel.startsWith('../')||rel.startsWith('..\\')||isAbsolute(rel))throw Error('Pfad außerhalb des Projekts.');
 return path;
}
export function safeFile(file){
 if(typeof file!=='string'||file.length>210||file.includes('\\')||file.split('/').some(part=>!part||part.startsWith('.')||!/^[a-zA-Z0-9_()[\] .-]+$/.test(part)||/[ .]$/.test(part)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))return false;
 if(/(^|\/)(?:migrations|node_modules|outputs|infra|scripts|deployment|secrets?|fixtures|config|backups?)(\/|$)/i.test(file))return false;
 if(/(?:^|\/)(?:AGENTS|CLAUDE|README|CODEOWNERS|LICENSE)\.|\b(?:auth|deploy|credential|password|token|key|security|schema|migration)\b/i.test(file))return false;
 return /^(apps|packages|docs|tests)\/.+\.(?:mjs|js|ts|tsx|css|md)$/i.test(file);
}
export const parse=value=>JSON.parse(value.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''));
export function openStore(file){
 const db=new DatabaseSync(file);
 db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL);");
 const get=db.prepare('SELECT data FROM items WHERE id=? AND kind=?');
 const all=db.prepare('SELECT data FROM items WHERE kind=? ORDER BY rowid');
 const save=db.prepare('INSERT INTO items(id,kind,data) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data WHERE items.kind=excluded.kind');
 return {close:()=>db.close(),get:(kind,id)=>JSON.parse(get.get(id,kind)?.data??'null'),all:kind=>all.all(kind).map(r=>JSON.parse(r.data)),save:(kind,row)=>{save.run(row.id,kind,JSON.stringify(row));return row;}};
}
export function environment(extra={}){
 return Object.fromEntries(Object.entries({...process.env,...extra}).filter(([key])=>!/(?:API_KEY|AUTH_TOKEN|ACCESS_TOKEN|PASSWORD|PASSPHRASE|PRIVATE_KEY|SSH_AUTH_SOCK|AWS_|AZURE_|GOOGLE_APPLICATION_CREDENTIALS|GH_TOKEN|GITHUB_TOKEN|DATABASE_URL|PNPM_AUTH|NPM_TOKEN)/i.test(key)));
}
export function run(binary,args,{cwd,stdin='',onStart,onLine,onError,env,signal}={}){
 return new Promise((done,reject)=>{
  const child=spawn(binary,args,{cwd,windowsHide:true,env:environment(env),stdio:['pipe','pipe','pipe'],signal});
  let stdout='',stderr='',partial='';
  child.once('spawn',()=>onStart?.(child.pid));
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   stdout=(stdout+chunk).slice(-2000000);
   if(!onLine)return;
   const lines=(partial+chunk).split(/\r?\n/);partial=lines.pop().slice(-300000);
   for(const line of lines)onLine(line);
  });
  child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-32000);onError?.(chunk);});
  child.stdin.on('error',()=>{});
  child.stdin.end(stdin);
  child.once('error',reject);
  child.once('close',(code,signal)=>{if(partial)onLine?.(partial);done({code,signal,stdout,stderr});});
 });
}
export function modelFor(level,complexity,catalog){
 const choices=complexity==='schwierig'&&level==='leistung'?['gpt-6.2-astra','gpt-6.2-sol']:complexity==='routine'&&level==='spar'?['gpt-6-luna','gpt-5.6-luna','gpt-6.2-sol']:['gpt-6.2-sol'];
 const model=choices.find(name=>Object.hasOwn(catalog,name));
 const preferred=complexity==='routine'&&level==='spar'?'low':'medium';
 const supported=catalog[model]??[];
 return {model,effort:supported.includes(preferred)?preferred:supported.includes('medium')?'medium':undefined};
}
export function validatePlan(value,allowed,limit){
 if(!value||typeof value!=='object'||!Array.isArray(value.tasks)||value.tasks.length>limit)throw Error('Unbrauchbarer Aufgabenplan.');
 const seen=new Set();
 const tasks=value.tasks.map(task=>{
  if(!Array.isArray(task.files)||!task.files.length||task.files.length>3)throw Error('Plan braucht ein bis drei konkrete Dateien je Aufgabe.');
  const files=task.files.map(file=>{
   const key=file.toLowerCase();
   if(seen.has(key)||!allowed.includes(file)||!safeFile(file))throw Error('Plan enthält überlappende oder ungeeignete Dateien.');
   seen.add(key);return file;
  });
  return {title:input(task.title,120),instruction:input(task.instruction,2400),files};
 });
 return {summary:input(value.summary,5000),tasks};
}
export const date=()=>new Date().toISOString();
