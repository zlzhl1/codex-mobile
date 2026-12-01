import fs from 'node:fs';
const file=new URL('../public/index.html',import.meta.url);
let html=fs.readFileSync(file,'utf8');
const old='<span id="model-label" class="model-label">Codex</span>';
const replacement='<div id="model-label" class="model-label"><select id="current-model" aria-label="选择当前聊天的模型"></select><select id="current-effort" aria-label="选择思考强度"></select></div>';
if(!html.includes('id="current-model"')){if(!html.includes(old))throw new Error('Composer model control not found');html=html.replace(old,replacement);fs.writeFileSync(file,html);}
