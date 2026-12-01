import fs from 'node:fs';
const root=new URL('../.protocol-full/',import.meta.url);
for(const file of ['ClientRequest.json','ServerNotification.json']){
 const schema=JSON.parse(fs.readFileSync(new URL(file,root),'utf8'));
 const cases=schema.oneOf||schema.anyOf||[];
 console.log(JSON.stringify({file,methods:cases.map(c=>({method:c.properties?.method?.enum?.[0],params:c.properties?.params?.$ref})).filter(c=>/model|config|settings|subscribe|thread\/(?:read|resume|loaded)/.test(c.method||''))}));
}
for(const name of ['ThreadResumeResponse','ThreadSettingsUpdateParams','ThreadConfigUpdateParams']){
 const file=new URL('v2/'+name+'.json',root);if(!fs.existsSync(file))continue;const s=JSON.parse(fs.readFileSync(file,'utf8'));console.log(JSON.stringify({name,properties:s.properties}));
}
