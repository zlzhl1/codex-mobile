import fs from 'node:fs';
const archive='C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1120.6357.0_x64__2p2nqsd0c76g0\\app\\resources\\app.asar';
const fd=fs.openSync(archive,'r'),prefix=Buffer.alloc(16);fs.readSync(fd,prefix,0,16,0);
const headerBytes=prefix.readUInt32LE(4),jsonBytes=prefix.readUInt32LE(12),buffer=Buffer.alloc(jsonBytes);fs.readSync(fd,buffer,0,jsonBytes,16);
const header=JSON.parse(buffer.toString('utf8')),entries=[];
function walk(tree,base=''){for(const[name,entry]of Object.entries(tree.files||{})){const p=base?base+'/'+name:name;if(entry.files)walk(entry,p);else entries.push({path:p,...entry});}}
walk(header);
const options=process.argv.slice(2),filter=options.find(a=>a.startsWith('--file='))?.slice(7),before=Number(options.find(a=>a.startsWith('--before='))?.slice(9)||400),after=Number(options.find(a=>a.startsWith('--after='))?.slice(8)||700),limit=Number(options.find(a=>a.startsWith('--limit='))?.slice(8)||2);
const needles=options.filter(a=>!a.startsWith('--'));if(!needles.length)needles.push('CODEX_APP_SERVER_WS_URL','CODEX_APP_SERVER_USE_LOCAL_DAEMON');
const matches=[];
for(const entry of entries){
 if((filter&&!entry.path.includes(filter))||!/\.(?:js|cjs|mjs)$/.test(entry.path)||entry.unpacked||!entry.size||entry.size>18*1024*1024)continue;
 const body=Buffer.alloc(entry.size);fs.readSync(fd,body,0,body.length,8+headerBytes+Number(entry.offset));const text=body.toString('utf8');
 for(const needle of needles){let at=text.indexOf(needle),count=0;while(at!==-1&&count++<limit){matches.push({file:entry.path,needle,excerpt:text.slice(Math.max(0,at-before),at+after)});at=text.indexOf(needle,at+needle.length);}}
}
fs.closeSync(fd);console.log(JSON.stringify(matches,null,2));
