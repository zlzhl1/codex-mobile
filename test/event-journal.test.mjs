import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventJournal } from '../lib/event-journal.mjs';
test('reconnect replays only events after the acknowledged cursor',()=>{
 const j=new EventJournal();const a=j.append('rpc',{text:'一'});const id=a.match(/^id: (.+)/)[1];const b=j.append('rpc',{text:'二'});assert.deepEqual(j.since(id),[b]);assert.deepEqual(j.since(b.match(/^id: (.+)/)[1]),[]);
});
test('expired cursors and a restarted service require a fresh snapshot',()=>{
 const j=new EventJournal({maxEvents:1});const old=j.append('rpc',{text:'old'}).match(/^id: (.+)/)[1];j.append('rpc',{text:'new'});assert.equal(j.since(old),null);const fresh=new EventJournal();assert.equal(fresh.since(old),null);
});
