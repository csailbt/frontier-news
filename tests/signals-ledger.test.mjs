import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newLedger,normalizeURL,candidateId,ingest,attachReceipt,recordDecision,reconcile,candidateState,verify,TIERS,snapshotId} from '../backend-node/signals-ledger.mjs';
const baseline=JSON.parse(readFileSync(new URL('../data/signals.json',import.meta.url)));
const recovered=JSON.parse(readFileSync(new URL('../data/signals-ledger.json',import.meta.url)));
const latest=JSON.parse(readFileSync(new URL('../data/signals-candidates.json',import.meta.url)));
const src='https://example.com/report?id=3';
const row=(url=src,tier='activity')=>({url,company:'Example',signal:'Hypothetical report',ladder_tier_guess:tier,provenance:'vendor-reported',quantitative_outcome:'none stated'});
const snap=(day,items,ok=5)=>({queue:'weak-signals-candidates',review_status:'unreviewed',collected:'2026-12-'+day+'T12:00:00Z',note:'unreviewed fixture',collection_health:{verticals_ok:ok,verticals_failed:5-ok},items});
const fixture=()=>newLedger(baseline);
test('recovered run fingerprints, candidate indexes and latest snapshot',()=>{
 const s=verify(recovered);assert.ok(s.runs>=54);assert.ok(s.candidates>=476);assert.ok(s.observations>=685);
 const receiptRun=Object.values(recovered.runs).find(r=>r.collected==='2026-12-18T18:02:16.479Z');assert.equal(receiptRun.collected,'2026-12-18T18:02:16.479Z');assert.equal(receiptRun.observations.length,13);assert.ok(recovered.runs[snapshotId(latest)]);
 const prev=Object.values(recovered.runs).find(r=>r.collected.startsWith('2026-12-17'));
 assert.equal(prev.observations.length,15);const yesterday=new Set(prev.observations.map(o=>o.candidate));assert.equal(receiptRun.observations.filter(o=>yesterday.has(o.candidate)).length,2);
 assert.equal(receiptRun.health.verticals_ok,5);
 assert.ok(Object.values(recovered.runs).some(r=>r.health.verticals_failed===4));
});
test('stable URL identity, original source variants preserved; meaningful URLs distinct',()=>{
 assert.equal(candidateId(src),candidateId(src+'&utm_source=news#section'));
 assert.notEqual(candidateId(src),candidateId('https://example.com/report?id=4'));
 assert.notEqual(candidateId('https://example.com/Report'),candidateId('https://example.com/report'));
 assert.throws(()=>normalizeURL('javascript:alert(1)'));
 assert.throws(()=>normalizeURL('https://name:pw@example.com/'));
 const l=fixture();ingest(l,snap('01',[row(src),row(src+'&utm_source=email','capability')]));
 assert.equal(verify(l).candidates,1);assert.equal(verify(l).observations,2);
 assert.equal(candidateState(l,candidateId(src)).sightings[1].row.url,src+'&utm_source=email');
});
test('replay idempotence, new commit provenance, disappeared/reappeared candidates',()=>{
 const l=fixture();const d1=snap('01',[row()]);const id=ingest(l,d1);ingest(l,d1,'a'.repeat(40));
 const old=candidateId(src); assert.equal(l.runs[id].commits.length,1);
 ingest(l,snap('02',[]));assert.equal(candidateState(l,old).inLatest,false);
 ingest(l,snap('03',[row(src,'capability')]));assert.equal(candidateState(l,old).inLatest,true);
 assert.equal(candidateState(l,old).sightings.length,2);assert.equal(candidateState(l,old).latestGuess,'capability');assert.equal(candidateState(l,old).assessedTier,null);
 assert.equal(verify(l).observations,2);
});
test('out-of-order historical ingest preserves chronological first/last',()=>{
 const l=fixture();ingest(l,snap('03',[row(src,'operating-benefit')]));ingest(l,snap('01',[row()]));assert.equal(candidateState(l,candidateId(src)).latestGuess,'operating-benefit');assert.match(candidateState(l,candidateId(src)).firstSeen,/12-01/);
});
test('partial and zero-result runs do not erase evidence; total failure rejected',()=>{
 const l=fixture();ingest(l,snap('01',[row()]));ingest(l,snap('02',[],1));assert.equal(verify(l).candidates,1);const before=JSON.stringify(l);assert.throws(()=>ingest(l,snap('03',[],0)));assert.equal(JSON.stringify(l),before);
});
test('invalid row rejects whole run and preserves ledger',()=>{
 const l=fixture();const before=JSON.stringify(l);assert.throws(()=>ingest(l,snap('01',[row(),row('not-a-url')])));
 assert.equal(JSON.stringify(l),before);
});
test('review decisions append, survive recapture, need real editorial evidence',()=>{
 const l=fixture();ingest(l,snap('01',[row()]));const candidate=candidateId(src);
 const hold={candidate,disposition:'held-for-clarification',at:'2026-12-02T12:00:00Z',reviewer:'Fixture reviewer',reason:'No comparator',evidence:[src],tier:null};
 recordDecision(l,hold);recordDecision(l,hold);ingest(l,snap('03',[row(src,'competitive-advantage')]));
 assert.equal(candidateState(l,candidate).disposition,'held-for-clarification');assert.equal(candidateState(l,candidate).assessedTier,null);
 assert.throws(()=>recordDecision(l,{...hold,disposition:'admitted',tier:'competitive-advantage'}));
 const admit={...hold,at:'2026-12-04T12:00:00Z',disposition:'admitted',tier:'capability',reviewedRecordId:'test-1',destination:'Test only',reason:'Validated benchmark'};
 recordDecision(l,admit);assert.equal(candidateState(l,candidate).decisions.length,2);assert.equal(candidateState(l,candidate).assessedTier,'capability');
 assert.throws(()=>recordDecision(l,{...admit,tier:'competitive-advantage'}));
 recordDecision(l,{...admit,at:'2026-12-05T12:00:00Z',tier:'activity',disposition:'revised-existing'});
 assert.equal(candidateState(l,candidate).assessedTier,'activity');assert.equal(verify(l).decisions,3);
});
test('reconciliation is many-to-many and not a disposition or tier promotion',()=>{
 const l=fixture();ingest(l,snap('01',[row()]));const records=['a1','a2'].map(id=>({id,dataset:'Test',urls:[src],status:'reviewed',tier:'capability'}));
 reconcile(l,records,'fixture rev 1');reconcile(l,records,'fixture rev 1');
 const state=candidateState(l,candidateId(src));assert.equal(state.links.length,2);assert.equal(state.assessedTier,null);assert.equal(state.disposition,'pending');
});
test('receipt attaches once to immutable snapshot and rejects reassignment',()=>{
 const l=fixture();const a=ingest(l,snap('01',[row()])),b=ingest(l,snap('02',[]));attachReceipt(l,a,'p-999999','2026-12-01T13:00:00Z');attachReceipt(l,a,'p-999999','2026-12-01T13:00:00Z');assert.throws(()=>attachReceipt(l,b,'p-999999','2026-12-01T13:00:00Z'));assert.equal(Object.keys(l.receipts).length,1);
});
test('verify detects historical payload tampering',()=>{
 const l=fixture();ingest(l,snap('01',[row()]));Object.values(l.payloads)[0].signal='changed';assert.throws(()=>verify(l));
});
