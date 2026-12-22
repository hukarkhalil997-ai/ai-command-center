import {date,input} from './core.mjs';

export const workflows=['denken','programmieren','automatik'];

export function localMessage(store,chat,{key,text,answer}){
 const entry={role:'user',text,at:date(),localRequest:key};
 const reply={role:'local',text:answer.summary+'\n\n'+answer.prompt,
  at:answer.at,model:answer.model,category:answer.category,sources:answer.sources};
 const current=store.get('chat',chat.id);
 if(!current.messages.length)current.title=text.replace(/\s+/g,' ').slice(0,55);
 current.messages.push(entry,reply);
 store.save('chat',current);
 return {chat:chat.id,reply};
}

export async function inLocalWorkflow(store,chat,project,data,prepare){
 const text=input(data.text,12000);
 const key=String(data.key??'');
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(key))
  throw Error('Auftragskennung fehlt.');
 const previous=chat.messages.findIndex(row=>row.localRequest===key);
 if(previous>=0){
  if(chat.messages[previous].text!==text)throw Error('Auftragskennung bereits belegt.');
  return {chat:chat.id,reply:chat.messages[previous+1]};
 }
 if(data.attachments?.length)throw Error('Der lokale Chat verarbeitet Text aus dem Chatfeld.');
 const answer=await prepare(project,{text,kind:data.kind??'frage'});
 return localMessage(store,chat,{key,text,answer});
}
