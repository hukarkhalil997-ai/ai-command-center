import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {join,relative} from 'node:path';

const approvedRoot=new Set(['.gitignore','AGENTS.md','CLAUDE.md','README.md','TEAM-REGELN.md',
 'CLAUDE-ANMELDEN.ps1','activity.mjs','local-tests.mjs','START-AI-COMMAND-CENTER.ps1','init.ps1','package.json','core.mjs',
 'local-intelligence.mjs','orchestrator.mjs','project-tests.mjs','providers.mjs','server.mjs','workflow.mjs']);
const approvedArea=/^(desktop|schemas|test|web)\/[A-Za-z0-9._-]+\.(?:mjs|js|json|html|css|cs|ps1)$/;
const approvedTools=new Set(['tools/browser-phase2.mjs','tools/browser-phase3.mjs','tools/local-phase4.mjs','tools/export-source.mjs']);
const signature=/(?:-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----|\b(?:github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|sk-(?:ant-)?[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16})\b)/;
const git=(...args)=>{
 const result=spawnSync('git',['-c','core.autocrlf=false',...args],{maxBuffer:12*1024*1024,windowsHide:true});
 if(result.status!==0)throw Error('Git-Quellexport konnte nicht vollständig gelesen werden.');
 return result.stdout;
};
const commit=git('rev-parse','--verify','HEAD').toString().trim();
const root=realpathSync(git('rev-parse','--show-toplevel').toString().trim());
const output=join(root,'private');
if(!lstatSync(output).isDirectory()||relative(root,realpathSync(output))!=='private')
 throw Error('Geschützter lokaler Ausgabeordner fehlt.');
const matches=git('ls-tree','-r','-z',commit).toString('utf8').split('\0').filter(Boolean);
const manifest=[];
for(const row of matches){
 const tab=row.indexOf('\t'), path=row.slice(tab+1), meta=row.slice(0,tab);
 if(!approvedRoot.has(path)&&!approvedArea.test(path)&&!approvedTools.has(path))continue;
 if(!/^100(?:644|755) blob [a-f0-9]{40}$/.test(meta))throw Error('Ungeeigneter Git-Dateityp '+path);
 const blob=git('cat-file','blob',meta.split(' ').at(-1));
 if(blob.includes(0)||blob.length>256*1024||signature.test(blob.toString('utf8')))
  throw Error('Manuelle Inhaltsprüfung erforderlich '+path);
 manifest.push({path,sha256:createHash('sha256').update(blob).digest('hex')});
}
if(!manifest.some(row=>row.path==='server.mjs')||!manifest.some(row=>row.path==='package.json'))
 throw Error('Quellstand unvollständig.');
const prefix=join(output,'ai-command-center-source-'+commit.slice(0,12));
const zip=prefix+'.zip';
const archive=git('archive','--format=zip',commit,'--',...manifest.map(row=>row.path));
writeFileSync(zip,archive,{flag:'wx',mode:0o600});
writeFileSync(prefix+'.json',JSON.stringify({commit,files:manifest},null,2)+'\n',{flag:'wx',mode:0o600});
console.log('ACC_SOURCE_EXPORT '+commit+' '+manifest.length+' files');
