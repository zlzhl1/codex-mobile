import fs from 'node:fs';
import { CodexBridge } from '../lib/codex.mjs';
const config=JSON.parse(fs.readFileSync(new URL('../config.json',import.meta.url),'utf8'));
const bridge=new CodexBridge({cwd:config.defaultCwd,executable:config.codexExecutable});
try{
 await bridge.start();
 if(process.argv.includes('--active')){
  const info=await bridge.call('thread/read',{threadId:'01a2201b-6adc-71f3-a6a9-05ceeee24399'});
  const turns=await bridge.call('thread/turns/list',{threadId:info.thread.id,limit:2,sortDirection:'desc',itemsView:'notLoaded'});
  const legacy=await bridge.call('thread/list',{projectId:'699273a2-9e20-4183-904b-75b20a260305',limit:3,modelProviders:[],sortKey:'updated_at'});
  console.log(JSON.stringify({thread:info.thread.status,projectId:info.thread.projectId,legacy:legacy.data.map(t=>({id:t.id,projectId:t.projectId})),turns:turns.data.map(t=>({id:t.id,status:t.status}))}));
  process.exitCode=0;
 }else{
 const result=await bridge.call('project/list',{limit:100,sortKey:'position'});
 const projects=result.data;
 const samples=await Promise.all(projects.filter(p=>['技能大赛','面试','llamafactory'].includes(p.name)).map(async p=>({project:p.name,...await bridge.call('thread/list',{projectId:p.id,limit:3,sortKey:'updated_at',modelProviders:[]})})));
 console.log(JSON.stringify({projects,samples:samples.map(s=>({project:s.project,nextCursor:s.nextCursor,threads:s.data.map(t=>({id:t.id,name:t.name,cwd:t.cwd,projectId:t.projectId,status:t.status}))}))},null,2));
 }
}finally{bridge.stop();}
