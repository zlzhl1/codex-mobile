import fs from 'node:fs';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
const{websocketUrl}=JSON.parse(fs.readFileSync(new URL('../data/desktop-connection.json',import.meta.url),'utf8'));
const ws=new WebSocket(websocketUrl);ws.on('error',()=>{});await once(ws,'open');let id=0;const waits=new Map();
ws.on('message',bytes=>{const m=JSON.parse(bytes);if(m.method)return;const w=waits.get(m.id);if(!w)return;waits.delete(m.id);clearTimeout(w.timer);m.error?w.reject(new Error(m.error.message)):w.resolve(m.result);});
const rpc=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;const timer=setTimeout(()=>{waits.delete(n);reject(new Error(method+' timeout'));},12000);waits.set(n,{resolve,reject,timer});ws.send(Buffer.from(JSON.stringify({id:n,method,params})));});
try{const init=await rpc('initialize',{clientInfo:{name:'native-binary-protocol-check',version:'1'},capabilities:{experimentalApi:true}});assert.equal(typeof init.userAgent,'string');const models=await rpc('model/list',{limit:1});assert.ok(models.data.length);const result=await rpc('thread/unsubscribe',{threadId:'unloaded-protocol-check'});assert.equal(result.status,'unsubscribed');console.log('Native binary JSON frames, initialize response, model protocol and client-scoped unsubscribe: PASS');}finally{ws.close();}
