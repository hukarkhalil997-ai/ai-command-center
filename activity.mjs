import {date,shown} from './core.mjs';

const limit=400;
// Echte Ereignisse je Auftrag. Gespeichert wird ausschließlich geschützter, gekürzter Text.
export function activityLog(store){
 const followers=new Map(), latest=new Map();
 const tell=(job,message)=>{for(const send of followers.get(job)??[])send(message);};
 const read=job=>store.get('activity','activity-'+job)?.events??
  (store.get('job',job)?.log??[]).map((row,i)=>({n:i+1,at:row.at,who:'Koordinator',type:'meldung',title:shown(row.message)}));
 return {
  add(job,who,type,title,detail=''){
   const events=read(job);
   const text=shown(detail).trim();
   const event={n:(events.at(-1)?.n??0)+1,at:date(),who,type,title:shown(title).replace(/\s+/g,' ').slice(0,300),
    ...(text?{detail:text.length>4000?'… gekürzt …\n'+text.slice(-4000):text}:{})};
   store.save('activity',{id:'activity-'+job,events:[...events,event].slice(-limit)});
   tell(job,{event});
  },
  live(job,who,text){
   const value={who,text:shown(text).slice(-4000)};
   if(text)latest.set(job+who,{job,...value});else latest.delete(job+who);
   tell(job,{live:value});
  },
  follow(job,after,send){
   for(const event of read(job))if(event.n>after)send({event});
   for(const row of latest.values())if(row.job===job)send({live:{who:row.who,text:row.text}});
   const group=followers.get(job)??new Set();
   group.add(send);followers.set(job,group);
   return ()=>{group.delete(send);if(!group.size)followers.delete(job);};
  },
 };
}
