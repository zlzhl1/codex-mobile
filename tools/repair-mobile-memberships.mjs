import fs from 'node:fs';
import { DesktopCatalog } from '../lib/catalog.mjs';
const db=JSON.parse(fs.readFileSync(new URL('../data/state.json',import.meta.url),'utf8'));
const catalog=new DesktopCatalog(null,()=>db.threads);
let count=0;
try{for(const thread of db.threads){if(thread.projectId&&catalog.read().assignments[thread.id]?.projectId!==thread.projectId){catalog.assignThread(thread.id,thread.projectId);count++;}}}
finally{catalog.settings?.close();}
console.log(`Synchronized project membership for ${count} mobile-created threads.`);
