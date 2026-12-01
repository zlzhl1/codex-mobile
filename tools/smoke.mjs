import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const base=process.argv.find(a=>/^https?:/.test(a))||'http://127.0.0.1:18765';
const db=JSON.parse(fs.readFileSync(path.join(root,'data/state.json'),'utf8'));
let cookie;
async function call(route,{method='GET',data,bytes,origin=base,auth=true,headers={}}={}){
  const response=await fetch(base+route,{method,headers:{...(auth&&cookie?{cookie}:{}),...(method!=='GET'?{Origin:origin}:{}),...(data?{'Content-Type':'application/json'}:{}),...headers},body:bytes|| (data?JSON.stringify(data):undefined)});
  return response;
}
const unauth=await call('/api/state',{auth:false});assert.equal(unauth.status,401);
const response=await call('/api/login',{method:'POST',data:{token:db.pairingToken}});assert.equal(response.status,200);cookie=response.headers.get('set-cookie').split(';')[0];
const state=await(await call('/api/state')).json();assert.equal(state.online,true);assert.ok(state.models.length);
assert.equal((await call('/api/uploads',{method:'POST',origin:'https://example.invalid',bytes:Buffer.from('<svg>bad</svg>')})).status,403);
assert.equal((await call('/api/uploads',{method:'POST',bytes:Buffer.from('<svg>bad</svg>'),headers:{'Content-Type':'image/png'}})).status,415);
assert.equal((await call('/api/threads/01a2201b-6adc-71f3-a6a9-05ceeee24399/interrupt',{method:'POST',data:{}})).status,403);
const bytes=fs.readFileSync(path.join(root,'data/vision-test.png'));
const uploadResponse=await call('/api/uploads',{method:'POST',bytes,headers:{'Content-Type':'image/png','X-File-Name':'vision-test.png'}});assert.equal(uploadResponse.status,200);const upload=await uploadResponse.json();
const image=await call(upload.url);assert.deepEqual(Buffer.from(await image.arrayBuffer()),bytes);
console.log(JSON.stringify({base,checks:'unauthenticated access, cross-origin writes, spoofed image uploads, desktop history write protection, authenticated image upload/download: PASS',models:state.models.length}));
if(process.argv.includes('--vision')){
  const r=await call('/api/threads',{method:'POST',data:{cwd:state.defaultCwd}});const created=await r.json();assert.equal(r.status,200,JSON.stringify(created));
  const id=created.thread.id,requestId=randomUUID();
  const input={text:'图片上传链路验收：请只根据附图回答图片中的四位数字，并分别说明左边和右边图形的颜色与形状。只读图，不使用任何工具，不修改任何文件。请用一句中文回答。',images:[upload.id],requestId};
  const turnResponse=await call('/api/threads/'+id+'/turns',{method:'POST',data:input});const turn=await turnResponse.json();assert.equal(turnResponse.status,200,JSON.stringify(turn));
  const replay=await(await call('/api/threads/'+id+'/turns',{method:'POST',data:input})).json();assert.equal(replay.turn.id,turn.turn.id);
  const deadline=Date.now()+150000;let finished=false;
  while(Date.now()<deadline){
    await new Promise(resolve=>setTimeout(resolve,2000));
    const historyResponse=await call('/api/threads/'+id);const result=await historyResponse.json();assert.equal(historyResponse.status,200,JSON.stringify(result));
    const finalTurn=result.thread.turns?.find(t=>t.id===turn.turn.id);
    const messages=(finalTurn?.items||result.runtime?.items||[]).filter(i=>i.type==='agentMessage').map(i=>i.text).join('\n');
    if(result.runtime&&!result.runtime.turnId){
      const evidence={threadId:id,turnId:turn.turn.id,status:result.runtime.status,answer:messages,at:new Date().toISOString()};fs.writeFileSync(path.join(root,'data/vision-verification.json'),JSON.stringify(evidence,null,2));
      console.log(JSON.stringify({vision:evidence}));
      assert.match(messages,/7429/);assert.match(messages,/红/);assert.match(messages,/蓝/);assert.match(messages,/圆/);assert.match(messages,/方/);finished=true;break;
    }
  }
  assert.equal(finished,true,'Vision turn did not finish in 150 seconds');
}
