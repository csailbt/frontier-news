// Persistent candidate ledger. Automated sightings are never editorial decisions.
import { createHash } from 'node:crypto';
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TIERS = ['activity','capability','operating-benefit','competitive-advantage'];
export const DISPOSITIONS = ['admitted','already-present','revised-existing','held-for-clarification','rejected','reopened'];
const hash = v => createHash('sha256').update(typeof v === 'string' ? v : canonical(v)).digest('hex');
const canonical = v => JSON.stringify(v, (_k,x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])) : x);
const requireThat = (ok, message) => { if (!ok) throw Error(message); };
const timestamp = v => typeof v === 'string' && Number.isFinite(Date.parse(v));
const order = (a,b) => Date.parse(a.at ?? a.collected) - Date.parse(b.at ?? b.collected) || a.id.localeCompare(b.id);
export function normalizeURL(raw) {
  const u = new URL(raw);
  requireThat(['http:','https:'].includes(u.protocol) && !u.username && !u.password, 'Invalid public source URL');
  u.hash = '';
  for (const key of [...u.searchParams.keys()]) if (/^(utm_.*|fbclid|gclid|msclkid|mc_cid|mc_eid)$/i.test(key)) u.searchParams.delete(key);
  // Retain scheme, meaningful query order, path case and trailing slash.
  return u.href;
}
export const candidateId = url => 'ws-' + hash(normalizeURL(url)).slice(0,24);
export const snapshotId = snapshot => 'run-' + hash(snapshot);
export const newLedger = baseline => {
  requireThat(JSON.stringify(baseline.ladder)===JSON.stringify(TIERS), 'Unexpected evidence ladder');
  return {schemaVersion:1, ladder:baseline.ladder, ladderDefinitions:baseline.ladder_definitions, runs:{}, candidates:{}, payloads:{}, sourceReviews:{}, decisions:{}, receipts:{}};
};
export function ingest(ledger,snapshot,commit=null) {
  requireThat(ledger.schemaVersion===1, 'Unsupported ledger schema');
  requireThat(snapshot.queue==='weak-signals-candidates' && snapshot.review_status==='unreviewed' && timestamp(snapshot.collected) && Array.isArray(snapshot.items), 'Not a valid unreviewed candidate snapshot');
  const health=snapshot.collection_health;
  requireThat(Number.isInteger(health?.verticals_ok)&&health.verticals_ok>0&&Number.isInteger(health?.verticals_failed)&&health.verticals_failed>=0, 'Invalid collection health; total failure must not replace last good');
  requireThat(!commit || /^[a-f0-9]{40}$/.test(commit),'Invalid Git commit');
  // Validate before writing anything. Source identity is scoped to URL; distinct claims
  // attached to the same URL remain separate immutable observation payloads.
  const rows=snapshot.items.map((row,index)=>{
    requireThat(row && typeof row.url==='string' && typeof row.company==='string' && typeof row.signal==='string' && TIERS.includes(row.ladder_tier_guess),'Invalid candidate at '+index);
    return {row,index,url:normalizeURL(row.url),id:candidateId(row.url),payload:hash(row)};
  });
  const id=snapshotId(snapshot);
  if(ledger.runs[id]){
    if(commit&&!ledger.runs[id].commits.includes(commit)) ledger.runs[id].commits.push(commit);
    return id;
  }
  const {items,...metadata}=snapshot;
  const run={id,collected:snapshot.collected,commits:commit?[commit]:[],health,metadata,observations:[]};
  for(const v of rows){
    const existing=ledger.candidates[v.id];
    requireThat(!existing||existing.url===v.url,'Candidate ID collision');
    if(!existing) ledger.candidates[v.id]={id:v.id,url:v.url,sightings:[]};
    ledger.payloads[v.payload]??=v.row;
    const observation={candidate:v.id,payload:v.payload,index:v.index};
    run.observations.push(observation);
    ledger.candidates[v.id].sightings.push({run:id,payload:v.payload,index:v.index});
  }
  ledger.runs[id]=run;
  return id;
}
export function attachReceipt(ledger, run, receipt, depositedAt) {
  requireThat(ledger.runs[run] && /^p-\d+$/.test(receipt) && timestamp(depositedAt),'Invalid receipt association');
  const existing=ledger.receipts[receipt];
  requireThat(!existing || (existing.run===run && existing.depositedAt===depositedAt),'Receipt already linked differently');
  ledger.receipts[receipt]??={run,depositedAt};
}
export function reconcile(ledger, records, provenance) {
  // The caller supplies a PUBLIC, already-reviewed source export. A source match
  // is a cross-reference, not proof that the candidate's particular claim passed review.
  requireThat(typeof provenance==='string'&&provenance.length>0,'Missing review dataset provenance');
  for(const r of records){
    requireThat(typeof r.id==='string' && Array.isArray(r.urls) && r.urls.length>0 && typeof r.dataset==='string','Invalid review record');
    const hits = [...new Set(r.urls.flatMap(url=>{try {let id=candidateId(url); return ledger.candidates[id]?[id]:[];} catch {return [];}}))];
    for(const id of hits){
      const link={candidate:id,recordId:r.id,dataset:r.dataset,recordStatus:r.status??null,checkedAt:r.checkedAt??null,tier:r.tier??null,provenance,sourceMatch:r.matchMethod??'normalized-url',matchedURLs:r.urls.filter(url=>{try{return candidateId(url)===id;}catch{return false;}}),summary:r.summary??null,limitations:r.limitations??null};
      const key='link-'+hash(link); ledger.sourceReviews[key]??=link;
    }
  }
}
export function recordDecision(ledger, entry) {
  requireThat(ledger.candidates[entry.candidate]&&DISPOSITIONS.includes(entry.disposition)&&timestamp(entry.at),'Invalid decision target, disposition or date');
  for(const field of ['reviewer','reason']) requireThat(typeof entry[field]==='string'&&entry[field].trim(),'Missing decision '+field);
  requireThat(Array.isArray(entry.evidence)&&entry.evidence.length>0,'Decision needs an evidence reference');
  for(const url of entry.evidence) normalizeURL(url);
  requireThat(entry.tier===null||TIERS.includes(entry.tier),'Invalid assessed tier (use null if not assessed)');
  if(['admitted','already-present','revised-existing'].includes(entry.disposition)){
    requireThat(typeof entry.reviewedRecordId==='string'&&entry.reviewedRecordId.trim()&&typeof entry.destination==='string'&&entry.destination.trim(),'Reviewed disposition requires destination and record ID');
    requireThat(entry.disposition==='already-present'||TIERS.includes(entry.tier),'Admitted or revised evidence requires an assessed tier');
  }
  if(entry.tier==='competitive-advantage') for(const field of ['comparator','defensibility','operatingBenefit','limitations']) requireThat(typeof entry[field]==='string'&&entry[field].trim(),'Competitive advantage requires '+field);
  const id='decision-'+hash(entry);
  ledger.decisions[id]??={...entry,id};
  return id;
}
export function candidateState(ledger,id) {
  const c=ledger.candidates[id]; if(!c) return null;
  const runs=Object.values(ledger.runs).sort(order); const latest=runs.at(-1);
  const sightings=c.sightings.map(s=>({...s,collected:ledger.runs[s.run].collected,row:ledger.payloads[s.payload]})).sort((a,b)=>Date.parse(a.collected)-Date.parse(b.collected)||a.run.localeCompare(b.run)||a.index-b.index);
  const decisions=Object.values(ledger.decisions).filter(x=>x.candidate===id).sort(order);
  const links=Object.values(ledger.sourceReviews).filter(x=>x.candidate===id);
  const decision=decisions.at(-1);
  return {id,url:c.url,firstSeen:sightings[0].collected,lastSeen:sightings.at(-1).collected,inLatest:sightings.some(s=>s.run===latest.id),sightings,decisions,links,disposition:decision?.disposition??'pending',assessedTier:decision?.tier??null,latestGuess:sightings.at(-1).row.ladder_tier_guess};
}
export function verify(ledger) {
  const obs=Object.values(ledger.runs).flatMap(r=>r.observations.map(o=>({...o,run:r.id})));
  const sightings=Object.values(ledger.candidates).flatMap(c=>c.sightings.map(s=>({...s,candidate:c.id})));
  requireThat(canonical(obs.map(canonical).sort())===canonical(sightings.map(canonical).sort()),'Run and candidate indexes differ');
  for(const [k,c] of Object.entries(ledger.candidates)){
    requireThat(c.id===k&&candidateId(c.url)===k&&c.sightings.length>0,'Invalid candidate index');
    for(const s of c.sightings) requireThat(ledger.runs[s.run]&&ledger.payloads[s.payload]&&hash(ledger.payloads[s.payload])===s.payload&&candidateId(ledger.payloads[s.payload].url)===k,'Invalid observation');
  }
  for(const [id,r] of Object.entries(ledger.runs)){
    const restored={...r.metadata,items:r.observations.map(o=>ledger.payloads[o.payload])};
    requireThat(r.metadata.collected===r.collected&&canonical(r.metadata.collection_health)===canonical(r.health),'Run metadata mismatch');
    requireThat(r.id===id&&snapshotId(restored)===id,'Snapshot integrity mismatch');
  }
  for(const [key,r] of Object.entries(ledger.receipts)) requireThat(/^p-\d+$/.test(key)&&ledger.runs[r.run]&&timestamp(r.depositedAt),'Orphan receipt');
  for(const [key,link] of Object.entries(ledger.sourceReviews)) requireThat(ledger.candidates[link.candidate]&&key==='link-'+hash(link),'Orphan or changed review link');
  for(const [key,d] of Object.entries(ledger.decisions)){const {id,...entry}=d; requireThat(key===id&&key==='decision-'+hash(entry)&&ledger.candidates[d.candidate],'Orphan or changed decision');}
  return {runs:Object.keys(ledger.runs).length,candidates:Object.keys(ledger.candidates).length,observations:obs.length,decisions:Object.keys(ledger.decisions).length,links:Object.keys(ledger.sourceReviews).length};
}
const root=fileURLToPath(new URL('../',import.meta.url));
const readJSON=async f=>JSON.parse(await readFile(f,'utf8'));
async function atomicSave(path,ledger){
  verify(ledger);
  const tmp=path+'.'+process.pid+'.tmp';
  try { await writeFile(tmp,JSON.stringify(ledger)+'\n',{flag:'wx'}); await rename(tmp,path); }
  finally {await unlink(tmp).catch(()=>{});}
}
export function baselineRecords(baseline) {
  return baseline.signals.filter(r=>r.review_status==='reviewed').map(r=>({id:r.id,dataset:'frontier-news pilot baseline',urls:r.sources.map(s=>s.url),status:r.review_status,checkedAt:r.checked,tier:r.ladder_tier,summary:r.observed_outcome?.claim,limitations:r.evidence?.limitations}));
}
async function main() {
  const [cmd,...args]=process.argv.slice(2);
  const out=resolve(process.env.SIGNALS_LEDGER_FILE||root+'data/signals-ledger.json');
  const baseline=await readJSON(root+'data/signals.json');
  let ledger;
  try {ledger=await readJSON(out);}catch(e){if(e.code!=='ENOENT')throw e;ledger=newLedger(baseline);}
  if(cmd==='ingest'){
    ingest(ledger,await readJSON(args[0]||root+'data/signals-candidates.json'),args[1]||null);
  } else if(cmd==='backfill-git'||cmd==='sync'){
    const git=(...a)=>execFileSync('git',a,{cwd:root,encoding:'utf8',maxBuffer:64*1024*1024}).trim();
    requireThat(git('rev-parse','--is-shallow-repository')==='false','Full Git history required');
    const commits=git('log','--reverse','--format=%H',args[0]||'HEAD','--','data/signals-candidates.json').split('\n').filter(Boolean);
    for(const sha of commits) ingest(ledger,JSON.parse(git('show',sha+':data/signals-candidates.json')),sha);
    if(cmd==='sync') ingest(ledger,await readJSON(root+'data/signals-candidates.json'));
  } else if(cmd==='backfill-manifest'){
    const manifest=await readJSON(args[0]);
    for(const row of manifest) ingest(ledger,await readJSON(row.path),row.sha);
  } else if(cmd==='reconcile'){
    const {records,provenance}=await readJSON(args[0]);reconcile(ledger,records,provenance);
  } else if(cmd==='review'){
    recordDecision(ledger,await readJSON(args[0]));
  } else if(cmd==='receipt'){
    attachReceipt(ledger,args[0],args[1],args[2]);
  } else if(cmd==='verify'){console.log(JSON.stringify(verify(ledger),null,2));return;}
  else throw Error('Usage: signals-ledger.mjs ingest [snapshot] [commit] | backfill-git [ref] | sync [ref] | backfill-manifest manifest.json | reconcile public-review.json | review decision.json | receipt run-id p-N timestamp | verify');
  reconcile(ledger,baselineRecords(baseline),'data/signals.json · '+baseline.version);
  await atomicSave(out,ledger);console.log(JSON.stringify(verify(ledger)));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(e=>{console.error(e.message);process.exitCode=1;});
