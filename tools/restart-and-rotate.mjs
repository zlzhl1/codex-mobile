import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import http from 'node:http';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const stateFile=path.join(root,'data/state.json'),requestFile=path.join(root,'data/pairing-request.json');
const previous=JSON.parse(fs.readFileSync(stateFile,'utf8'));
const request=fs.existsSync(requestFile)?JSON.parse(fs.readFileSync(requestFile,'utf8')):null;
if(request&&(typeof request.token!=='string'||request.token.length<6))throw new Error('Invalid requested pairing code');
function script(name){const result=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,name)],{cwd:root,encoding:'utf8',windowsHide:true,timeout:25000});if(result.status!==0)throw new Error(`${name}: ${result.stderr||result.stdout||result.error}`);console.log(result.stdout.trim());}
const health=await fetch('http://127.0.0.1:18765/healthz',{headers:{Connection:'close'}});assert.equal(health.status,200);
const checkLogin=await fetch('http://127.0.0.1:18765/api/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://127.0.0.1:18765'},body:JSON.stringify({token:previous.pairingToken})});
if(checkLogin.ok){const cookie=checkLogin.headers.get('set-cookie').split(';')[0];const running=await(await fetch('http://127.0.0.1:18765/api/state',{headers:{cookie}})).json();if(running.runtime?.some(t=>t.turnId))throw new Error('A conversation is running on the shared backend. Wait for it to finish before restarting.');}
script('Stop-CodexMobile.ps1');
const current=JSON.parse(fs.readFileSync(stateFile,'utf8'));
if(request){current.pairingToken=request.token;fs.writeFileSync(stateFile,JSON.stringify(current,null,2),{mode:0o600});}
script('Start-CodexMobile.ps1');
async function login(token){return new Promise((resolve,reject)=>{const body=JSON.stringify({token});const req=http.request('http://127.0.0.1:18765/api/login',{method:'POST',agent:false,headers:{'Content-Type':'application/json',Origin:'http://127.0.0.1:18765','Content-Length':Buffer.byteLength(body)}},res=>{res.resume();res.on('end',()=>resolve({status:res.statusCode}));});req.on('error',reject);req.end(body);});}
assert.equal((await login(current.pairingToken)).status,200);
if(request){assert.equal((await login(previous.pairingToken)).status,401);fs.unlinkSync(requestFile);console.log('Pairing code updated; new code accepted and previous code rejected. Existing paired sessions retained.');}
else console.log('Updated service restarted; pairing code and existing sessions retained.');
