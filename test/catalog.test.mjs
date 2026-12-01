import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DesktopCatalog, desktopProjectData, projectForThread } from '../lib/catalog.mjs';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const data = desktopProjectData({
 'local-projects': { a: { name:'面试',rootPaths:['D:\\面试','D:\\model_train'] }, b: { name:'训练',rootPaths:['D:\\model_train'] } },
 'project-order':['b','removed','a'],
 'app-server-project-id-by-legacy-project-id-by-host':{'local:home':{a:'native-a',b:'native-b'}},
 'thread-project-assignments':{one:{projectKind:'local',projectId:'a'}},
 'projectless-thread-ids':['two'],
});
test('desktop project order, names and migration identities are preserved',()=>{
 assert.deepEqual(data.projects.map(p=>p.id),['b','a']);assert.equal(data.projects[0].nativeId,'native-b');
});
test('explicit membership wins over overlapping project directory paths',()=>{
 assert.equal(projectForThread({id:'one',cwd:'D:\\model_train',projectId:'native-b'},data),'a');
 assert.equal(projectForThread({id:'unknown',cwd:'D:\\model_train'},data),null);
 assert.equal(projectForThread({id:'two',projectId:'native-b'},data),null);
});
test('native project assignments and new mobile chats remain in the correct project',()=>{
 assert.equal(projectForThread({id:'new',projectId:'native-b'},data),'b');
 assert.equal(projectForThread({id:'mobile'},data,[{id:'mobile',projectId:'a'}]),'a');
});
test('current SQLite settings take precedence over a stale JSON export',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'codex-catalog-'));
 const json=path.join(dir,'.codex-global-state.json'),database=path.join(dir,'.codex-global-state.sqlite');
 fs.writeFileSync(json,JSON.stringify({'thread-project-assignments':{stale:{projectId:'old'}}}));
 const writer=new DatabaseSync(database);writer.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT)');
 writer.prepare('INSERT INTO settings VALUES(?,?,?)').run('global','local-projects',JSON.stringify({current:{name:'Current',rootPaths:['D:\\Current']}}));
 writer.prepare('INSERT INTO settings VALUES(?,?,?)').run('global','thread-project-assignments',JSON.stringify({live:{projectKind:'local',projectId:'current'}}));writer.close();
 const catalog=new DesktopCatalog(null,()=>[],{stateDirectory:dir});
 try{assert.equal(catalog.read().assignments.live.projectId,'current');assert.equal(catalog.read().assignments.stale,undefined);catalog.assignThread('new-thread','current');const latest=catalog.read();assert.equal(latest.assignments.live.projectId,'current');assert.equal(latest.assignments['new-thread'].projectId,'current');const reader=new DatabaseSync(database,{readOnly:true});const hosts=JSON.parse(reader.prepare("SELECT value FROM settings WHERE key='thread-project-membership-host-ids'").get().value);assert.equal(hosts['new-thread'],'local');reader.close();}
 finally{catalog.settings?.close();fs.unlinkSync(json);fs.unlinkSync(database);fs.rmdirSync(dir);}
});
