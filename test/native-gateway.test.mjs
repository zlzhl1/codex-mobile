import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once, EventEmitter } from 'node:events';
import WebSocket from 'ws';
import { NativeGateway } from '../lib/native-gateway.mjs';

class FakeBridge extends EventEmitter {
 constructor(){super();this.initializeResult={userAgent:'test'};this.pending=new Map();this.calls=[];}
 async start(){}
 async call(method,params){this.calls.push(method);if(method==='thread/settings/update'){const threadSettings={model:params.model,effort:'high'};this.emit('message',{method:'thread/settings/updated',params:{threadId:params.threadId,threadSettings}});}return{method,value:params.value};}
 send(){}
 respond(id,result){if(!this.pending.has(id))throw new Error('Already answered');this.pending.delete(id);this.emit('answered',{id,threadId:'thread'});this.answer=result;}
}
async function client(url,name='test-client'){
 const ws=new WebSocket(url);ws.on('error',()=>{});await once(ws,'open');const events=[],requests=new Map();
 ws.on('message',data=>{const msg=JSON.parse(data);if(!msg.method&&requests.has(msg.id)){const{resolve,reject}=requests.get(msg.id);requests.delete(msg.id);msg.error?reject(msg.error):resolve(msg.result);}else events.push(msg);});
 const rpc=(id,method,params={})=>new Promise((resolve,reject)=>{requests.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
 await rpc(0,'initialize',{clientInfo:{name}});return{ws,events,rpc};
}
test('native clients share events while identical request IDs stay independent',async t=>{
 const server=http.createServer(),bridge=new FakeBridge(),gateway=new NativeGateway(server,bridge,{token:'native-secret'});server.listen(0,'127.0.0.1');await once(server,'listening');
 const url=`ws://127.0.0.1:${server.address().port}/native/native-secret`;
 const a=await client(url),b=await client(url);t.after(()=>{a.ws.terminate();b.ws.terminate();gateway.close();server.close();});
 const results=await Promise.all([a.rpc(1,'test',{value:'a'}),b.rpc(1,'test',{value:'b'})]);assert.deepEqual(results.map(r=>r.value),['a','b']);
 await a.rpc(2,'thread/settings/update',{threadId:'thread',model:'next'});await new Promise(r=>setTimeout(r,20));
 assert.ok(a.events.some(e=>e.method==='thread/settings/updated'));assert.ok(b.events.some(e=>e.params?.threadSettings?.model==='next'));
 await a.rpc(3,'thread/unsubscribe',{threadId:'thread'});assert.equal(bridge.calls.includes('thread/unsubscribe'),false);
 bridge.pending.set('approval',{id:'approval'});bridge.emit('message',{id:'approval',method:'item/commandExecution/requestApproval',params:{threadId:'thread'}});await new Promise(r=>setTimeout(r,10));
 a.ws.send(JSON.stringify({id:'approval',result:{decision:'decline'}}));await new Promise(r=>setTimeout(r,20));assert.deepEqual(bridge.answer,{decision:'decline'});assert.ok(b.events.some(e=>e.method==='serverRequest/resolved'));
});
test('native control socket rejects browser origins and incorrect capabilities',async t=>{
 const server=http.createServer(),gateway=new NativeGateway(server,new FakeBridge(),{token:'secret'});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{gateway.close();server.close();});
 for(const options of [{path:'wrong'},{path:'secret',origin:'https://example.invalid'},{path:'secret',forwarded:true}]){
  const ws=new WebSocket(`ws://127.0.0.1:${server.address().port}/native/${options.path}`,{...(options.origin?{origin:options.origin}:{}),...(options.forwarded?{headers:{'X-Forwarded-For':'100.64.0.20'}}:{})});let message='';ws.on('error',error=>{message=error.message;});await new Promise(resolve=>ws.on('close',resolve));assert.match(message,/403/);
 }
});
