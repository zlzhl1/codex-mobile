import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
const base=process.argv.find(a=>/^https?:/.test(a))||'http://127.0.0.1:18765';
const data=new URL('../data/',import.meta.url),db=JSON.parse(fs.readFileSync(new URL('state.json',data),'utf8'));
const connection=JSON.parse(fs.readFileSync(new URL('desktop-connection.json',data),'utf8'));
async function login(){const r=await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:base},body:JSON.stringify({token:db.pairingToken})});assert.equal(r.status,200);return r.headers.get('set-cookie').split(';')[0];}
async function api(cookie,route,input){const r=await fetch(base+route,{method:input?'POST':'GET',headers:{cookie,...(input?{Origin:base,'Content-Type':'application/json'}:{})},body:input?JSON.stringify(input):undefined});const result=await r.json();assert.equal(r.status,200,`${route}: ${JSON.stringify(result).slice(0,700)}`);return result;}
async function stream(cookie){const abort=new AbortController(),response=await fetch(base+'/api/events',{headers:{cookie},signal:abort.signal});assert.equal(response.status,200);const events=[],reader=response.body.getReader(),decoder=new TextDecoder();let pending='';
 const consume=(async()=>{try{while(true){const{value,done}=await reader.read();if(done)return;pending+=decoder.decode(value,{stream:true});let at;while((at=pending.indexOf('\n\n'))>=0){const frame=pending.slice(0,at);pending=pending.slice(at+2);const text=frame.split('\n').find(l=>l.startsWith('data: '));if(text)events.push({id:frame.match(/^id: (.+)/m)?.[1],type:frame.match(/^event: (.+)/m)?.[1],data:JSON.parse(text.slice(6))});}}}catch(e){if(e.name!=='AbortError')throw e;}})();
 return{events,close:async()=>{abort.abort();await consume;}};
}
const cookieA=await login(),cookieB=await login(),a=await stream(cookieA),b=await stream(cookieB);
const ws=new WebSocket(connection.websocketUrl);ws.on('error',()=>{});await once(ws,'open');const pending=new Map(),nativeEvents=[];let sequence=0;
ws.on('message',bytes=>{const m=JSON.parse(bytes);if(!m.method&&pending.has(m.id)){const waiter=pending.get(m.id);pending.delete(m.id);m.error?waiter.reject(new Error(m.error.message)):waiter.resolve(m.result);}else nativeEvents.push(m);});
function rpc(method,params={}){const id=++sequence;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});}
async function until(check,label,timeout=90000){const deadline=Date.now()+timeout;while(Date.now()<deadline){if(check())return;await new Promise(r=>setTimeout(r,100));}throw new Error('Timed out: '+label);}
let threadId;
try{
 await rpc('initialize',{clientInfo:{name:'sync-integration-probe',title:'Shared backend integration verification',version:'1'},capabilities:{experimentalApi:true}});ws.send(JSON.stringify({method:'initialized'}));
 const state=await api(cookieA,'/api/state'),project=state.projects.find(p=>p.name==='技能大赛');
 const original=await rpc('thread/start',{cwd:state.defaultCwd,projectId:project.nativeId,model:state.model,sandbox:'workspace-write',approvalPolicy:'on-request'});threadId=original.thread.id;
 await rpc('thread/name/set',{threadId,name:'三端同步验收（同一聊天直接续聊）'});
 const view=await api(cookieA,'/api/threads/'+threadId+'/attach',{});assert.equal(view.owned,false);assert.equal(view.canContinue,true);
 const second=state.models.find(m=>m.id!==state.model);assert.ok(second);
 const effortFor=model=>(model.supportedReasoningEfforts.find(e=>(e.reasoningEffort||e)==='low')||model.supportedReasoningEfforts[0])?.reasoningEffort||model.defaultReasoningEffort;
 await rpc('thread/settings/update',{threadId,model:second.id,effort:effortFor(second)});
 const changed=events=>events.some(e=>e.data?.method==='thread/settings/updated'&&e.data.params.threadId===threadId&&e.data.params.threadSettings.model===second.id);
 await until(()=>changed(a.events)&&changed(b.events),'native model selection reaches both browsers');
 const primary=state.models.find(m=>m.id===state.model);
 await api(cookieA,'/api/threads/'+threadId+'/settings',{model:state.model,effort:effortFor(primary)});
 await until(()=>nativeEvents.some(e=>e.method==='thread/settings/updated'&&e.params.threadId===threadId&&e.params.threadSettings.model===state.model),'browser model selection reaches native connection');
 const first=await rpc('turn/start',{threadId,input:[{type:'text',text:'三端同步验收第一轮：请仅回复“桌面消息已同步”。不要调用工具，不修改文件。'}]});
 await until(()=>nativeEvents.some(e=>e.method==='turn/completed'&&e.params.threadId===threadId&&e.params.turn.id===first.turn.id),'native first turn completes');
 const secondTurn=await api(cookieA,'/api/threads/'+threadId+'/turns',{text:'继续同一聊天，第二轮请仅回复“手机原会话续聊成功”。不要调用工具，不修改文件。',images:[],requestId:randomUUID()});assert.equal(secondTurn.thread.id,threadId);
 await until(()=>nativeEvents.some(e=>e.method==='turn/completed'&&e.params.turn.id===secondTurn.turn.id),'phone continuation completes');
 const third=await api(cookieB,'/api/threads/'+threadId+'/turns',{text:'继续第三轮，请仅回复“网页原会话续聊成功”。不要调用工具，不修改文件。',images:[],requestId:randomUUID()});assert.equal(third.thread.id,threadId);
 await until(()=>nativeEvents.some(e=>e.method==='turn/completed'&&e.params.turn.id===third.turn.id),'web continuation completes');
 for(const client of[a,b])for(const turnId of[first.turn.id,secondTurn.turn.id,third.turn.id])assert.ok(client.events.some(e=>e.data?.method==='item/agentMessage/delta'&&e.data.params.turnId===turnId),'Missing incremental reply');
 const history=await api(cookieB,'/api/threads/'+threadId);assert.equal(history.thread.id,threadId);assert.equal(history.thread.forkedFromId,null);const answers=history.thread.turns.flatMap(t=>t.items||[]).filter(i=>i.type==='agentMessage').map(i=>i.text).join('\n');assert.match(answers,/桌面消息已同步/);assert.match(answers,/手机原会话续聊成功/);assert.match(answers,/网页原会话续聊成功/);
 const evidence={threadId,turnIds:[first.turn.id,secondTurn.turn.id,third.turn.id],sameThreadWithoutFork:true,modelChangesBothDirections:true,incrementalEventsBothBrowsers:true,transportClients:'one native-protocol client and two authenticated SSE clients',nativeDesktopAppVerified:false,at:new Date().toISOString()};fs.writeFileSync(new URL('shared-sync-verification.json',data),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
}finally{await a.close();await b.close();ws.close();}
