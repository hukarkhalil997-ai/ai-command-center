import {isAbsolute} from 'node:path';
import {realpathSync} from 'node:fs';
import {date,id,run} from './core.mjs';
import {localProjectTests} from './local-tests.mjs';

export function isolatedProjectTests(config,invoke=run){
 const engine=config.docker;
 const prefix=['--host','npipe:////./pipe/docker_engine'];
 return async (project,workspace,context)=>{
  const profile=config.testProfiles?.[project.id];
  if(profile?.kind==='lokal')return localProjectTests(config,profile,invoke)(project,workspace,context);
  if(!profile||typeof engine!=='string'||!isAbsolute(engine))
   throw Error('Für dieses Projekt fehlt ein freigegebenes isoliertes Testprofil.');
  if(realpathSync(profile.projectPath)!==realpathSync(project.path)||
     !/^sha256:[a-f0-9]{64}$/.test(profile.image)||
     !Array.isArray(profile.command)||profile.command.length<1||profile.command.length>24||
     profile.command.some(part=>typeof part!=='string'||!part||part.length>240))
   throw Error('Das lokale Testprofil ist ungültig.');
  const source=realpathSync(workspace);
  if(/[,"\r\n]/.test(source))throw Error('Arbeitsbereich kann nicht sicher eingebunden werden.');
  const name='acc-test-'+id();
  const options={cwd:config.appRoot,env:{DOCKER_CONTEXT:'',DOCKER_TLS_VERIFY:'',DOCKER_CERT_PATH:''}};
  const args=[...prefix,'run','--rm','--name',name,'--pull','never','--network','none',
   '--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--user','65534:65534',
   '--pids-limit','128','--memory','1g','--cpus','2','--log-driver','none',
   '--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=256m',
   '--mount','type=bind,source='+source+',target=/workspace,readonly',
   '--workdir','/workspace','--env','HOME=/tmp',profile.image,...profile.command];
  try{
   const result=await invoke(engine,args,{...options,signal:AbortSignal.timeout(180000)});
   return {name:'Isolierter Projekttest',code:result.code,at:date()};
  }catch(error){
   if(error.name==='AbortError'){
    await invoke(engine,[...prefix,'rm','-f',name],{...options,signal:AbortSignal.timeout(10000)}).catch(()=>{});
    throw Error('Der isolierte Projekttest hat das Zeitlimit erreicht.');
   }
   throw Error('Die lokale Docker-Testumgebung konnte nicht gestartet werden.');
  }
 };
}
