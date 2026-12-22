import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {localIntelligence,projectKnowledge,strategicDraft} from '../local-intelligence.mjs';

test('Lokale Modellanbindung akzeptiert ausschließlich numerische Loopback-Ziele',()=>{
 for(const url of ['https://127.0.0.1:1234/v1','http://localhost:1234/v1','http://127.0.0.1:1234/v1?redirect=test','http://example.test/v1','http://name:pass@127.0.0.1/v1','http://127.0.0.1/v1/other']){
  assert.throws(()=>localIntelligence({base:url}),/Loopback/);
 }
});

test('Strategierollen erzeugen manuelle Übergaben und übernehmen keine Notizinhalte',()=>{
 const directory=mkdtempSync(join(tmpdir(),'acc-memory-'));
 try{
  const area=join(directory,'00 – Projektzentrale');
  mkdirSync(area);writeFileSync(join(area,'Arbeitsstand.md'),'Interne synthetische Kontrollmarke');
  writeFileSync(join(area,'Andere Notiz.md'),'Außerhalb der freigegebenen Auswahl');
  const project={name:'Synthetisch',memory:directory};
  assert.equal(projectKnowledge(project).length,1);
  for(const role of ['chatgpt','claude']){
   const draft=strategicDraft(project,{role,text:'Synthetische Fragestellung'});
   assert.equal(draft.delivery,'manuell');
   assert.match(draft.prompt.join('\n'),/Synthetische Fragestellung/);
   assert.doesNotMatch(draft.prompt.join('\n'),/Kontrollmarke|Außerhalb/);
   assert.equal(draft.sources.length,1);
  }
  assert.throws(()=>strategicDraft(project,{role:'publish',text:'Fiktiv'}),/Strategierolle/);
 }finally{rmSync(directory,{recursive:true,force:true});}
});

test('Lokale Vorbereitung verlangt das freigegebene Modell und verwirft weitere Antwortformen',async()=>{
 const requests=[];
 let invalid=false;
 const mock=http.createServer(async(req,res)=>{
  res.setHeader('content-type','application/json');
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'qwen3.5-4b'}]}));
  const parts=[];
  for await (const chunk of req)parts.push(chunk);
  requests.push(JSON.parse(Buffer.concat(parts).toString()));
  const content=JSON.stringify({category:invalid?'freigabe':'prüfung',summary:'Synthetische Prüffälle ordnen',prompt:'Führe dokumentierte Tests aus.'});
  res.end(JSON.stringify({choices:[{message:{content}}]}));
 });
 mock.listen(0,'127.0.0.1');
 await once(mock,'listening');
 try{
  const service=localIntelligence({base:'http://127.0.0.1:'+mock.address().port+'/v1'});
  assert.equal((await service.status()).available,true);
  assert.equal((await service.prepare({name:'Test'},{text:'Prüfung vorbereiten',kind:'bericht'})).category,'prüfung');
  assert.equal(requests[0].model,'qwen3.5-4b');
  assert.equal(requests[0].tools,undefined);
  invalid=true;
  await assert.rejects(service.prepare({name:'Test'},{text:'Prüfung vorbereiten'}),/Antwortformat/);
 }finally{const closed=once(mock,'close');mock.close();await closed;}
});
