import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const base=process.argv.find(a=>/^https?:/.test(a))||'http://127.0.0.1:18765';
const db=JSON.parse(fs.readFileSync(path.join(root,'data/state.json'),'utf8'));
const auth=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({token:db.pairingToken})});assert.equal(auth.status,200);
const cookie=auth.headers.get('set-cookie').split(';')[0];
async function api(route,data){const r=await fetch(base+route,{method:data?'POST':'GET',headers:{cookie,...(data?{'Content-Type':'application/json',Origin:base}:{})},body:data?JSON.stringify(data):undefined});const result=await r.json();assert.equal(r.status,200,`${route}: ${JSON.stringify(result).slice(0,500)}`);return result;}
const state=await api('/api/state');assert.ok(state.projects.length>=12);
const samples=[];
for(const [name,expected]of [['技能大赛','01a2201b-6adc-71f3-a6a9-05ceeee24399'],['面试','01a19b79-1957-70b3-b109-dd4819a56222'],['llamafactory','01a1be57-ac83-78c0-815c-7276135710da']]){
 const project=state.projects.find(p=>p.name===name);assert.ok(project);const chats=await api('/api/projects/'+project.id+'/threads');assert.ok(chats.data.some(t=>t.id===expected),`${name} is missing its known desktop chat`);assert.ok(chats.data.every(t=>t.uiProjectId===project.id));samples.push({name,total:chats.total,loaded:chats.data.length});
 if(chats.nextCursor){const next=await api('/api/projects/'+project.id+'/threads?cursor='+chats.nextCursor);assert.ok(next.data.every(t=>!chats.data.some(f=>f.id===t.id)));}
}
console.log(JSON.stringify({projects:state.projects.length,projectMembership:samples}));
const original=JSON.parse(fs.readFileSync(path.join(root,'data/vision-verification.json'),'utf8'));
const imageHistory=await api('/api/threads/'+original.threadId);assert.ok(imageHistory.thread.turns.some(t=>(t.items||[]).some(i=>i.type==='agentMessage'&&i.text.includes('7429'))));
const historyImage=imageHistory.thread.turns.flatMap(t=>t.items||[]).flatMap(i=>i.content||[]).find(c=>c.type==='mobileImage');assert.ok(historyImage);assert.equal((await fetch(base+historyImage.url,{headers:{cookie}})).status,200);
if(process.argv.includes('--fork')){
 const project=state.projects.find(p=>p.name==='技能大赛');const created=await api('/api/threads',{projectId:project.id});const id=created.thread.id;
 async function turn(text){const response=await api('/api/threads/'+id+'/turns',{text,images:[],requestId:randomUUID()});const deadline=Date.now()+90000;while(Date.now()<deadline){await new Promise(r=>setTimeout(r,1200));const h=await api('/api/threads/'+id);if(!h.runtime?.turnId){const t=h.thread.turns.find(t=>t.id===response.turn.id);assert.ok(t);assert.equal(t.status,'completed');return t;}}throw new Error('Test turn timed out');}
 const first=await turn('复制与Fork验收：请只回复“第一条消息同步正常”，不要使用工具，也不要修改文件。');
 await turn('请只回复“第二条消息同步正常”，不要使用工具，也不要修改文件。');
 const fork=await api('/api/threads/'+id+'/fork',{turnId:first.id});const forkHistory=await api('/api/threads/'+fork.thread.id);const text=forkHistory.thread.turns.flatMap(t=>t.items||[]).filter(i=>i.type==='agentMessage').map(i=>i.text).join('\n');
 assert.match(text,/第一条消息同步正常/);assert.doesNotMatch(text,/第二条消息同步正常/);assert.equal(fork.thread.projectId,project.id);
 const chats=await api('/api/projects/'+project.id+'/threads');assert.ok(chats.data.some(t=>t.id===id));assert.ok(chats.data.some(t=>t.id===fork.thread.id));
 const settings=new DatabaseSync(path.join(os.homedir(),'.codex','.codex-global-state.sqlite'),{readOnly:true});
 const assignments=JSON.parse(settings.prepare("SELECT value FROM settings WHERE scope='global' AND key='thread-project-assignments'").get().value);settings.close();
 assert.equal(assignments[id].projectId,project.id);assert.equal(assignments[fork.thread.id].projectId,project.id);
 const evidence={sourceThreadId:id,forkThreadId:fork.thread.id,forkThroughTurnId:first.id,sourceProject:project.name,forkRetainsFirstTurnOnly:true,desktopMembershipPersisted:true,at:new Date().toISOString()};fs.writeFileSync(path.join(root,'data/replica-verification.json'),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
}
console.log('Project navigation, desktop history pagination, original image loading, and current pairing login: PASS');
