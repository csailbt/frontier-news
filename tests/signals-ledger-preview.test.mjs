// Dependency-free DOM-contract smoke test. Not a pixel/layout/browser test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {recordDecision,reconcile} from '../backend-node/signals-ledger.mjs';
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.attrs={};this.events={};this.value='';this._text='';}
  set textContent(s){this._text=String(s??'');this.children=[]}
  get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
  append(...children){this.children.push(...children)}
  replaceChildren(...children){this.children=children;this._text=''}
  setAttribute(k,v){this.attrs[k]=v}
  addEventListener(k,fn){this.events[k]=fn}
  querySelectorAll(tag){return this.children.flatMap(x=>[...(x.tagName===tag?[x]:[]),...x.querySelectorAll(tag)])}
}
const ledger=JSON.parse(readFileSync(new URL('../data/signals-ledger.json',import.meta.url)));
const original=Object.values(ledger.candidates)[0];
// Synthetic review metadata in test memory only, never persisted to public data.
const sample=ledger.payloads[original.sightings[0].payload];
reconcile(ledger,[{id:'fixture-1',dataset:'Fixture',urls:[original.url],status:'fixture reviewed'}],'synthetic example');
recordDecision(ledger,{candidate:original.id,disposition:'already-present',at:'2026-12-18T20:00:00Z',reviewer:'Fixture reviewer',reason:'Synthetic example only',evidence:[original.url],tier:'activity',reviewedRecordId:'fixture-1',destination:'Fixture'});
const html=readFileSync(new URL('../widget/signals-ledger-preview.html',import.meta.url),'utf8');
test('visualization renders real ledger; search, filter and details preserve evidence semantics',async()=>{
 const ids=Object.fromEntries(['embedded-ledger','coverage','metrics','plot','comparison','search','filter','tier','count','list','detail','definitions','provenance'].map(x=>[x,new Element('div')]));
 ids['embedded-ledger'].textContent=JSON.stringify(ledger);ids.filter.value='all';ids.tier.value='all';
 const document={getElementById:id=>ids[id],createElement:tag=>new Element(tag),createElementNS:(_ns,tag)=>new Element(tag)};
 const script=[...html.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/g)].at(-1)[1];
 vm.runInNewContext(script,{document,URL,console}); await new Promise(resolve=>setImmediate(resolve));
 assert.doesNotMatch(ids.coverage.textContent,/could not load/);
 assert.equal(ids.list.children.length,Object.keys(ledger.candidates).length);
 assert.ok(ids.plot.children.some(c=>c.tagName==='polyline'));
 const change=(id,v,event='change')=>{ids[id].value=v;ids[id].events[event]()};
 change('filter','latest');const last=Object.values(ledger.runs).sort((a,b)=>a.collected.localeCompare(b.collected)).at(-1);
 assert.equal(ids.list.children.length,new Set(last.observations.map(o=>o.candidate)).size);
 change('filter','absent');assert.equal(ids.list.children.length,Object.keys(ledger.candidates).length-new Set(last.observations.map(o=>o.candidate)).size);
 change('filter','all');change('search',original.id,'input');assert.ok(ids.list.children.length>=1);assert.match(ids.detail.textContent,/Latest guess/);assert.match(ids.detail.textContent,/already-present/);
 change('search','','input');change('filter','decided');assert.equal(ids.list.children.length,new Set(Object.values(ledger.decisions).map(d=>d.candidate)).size);
 change('filter','shift');assert.ok(ids.list.children.length>=33);
 change('search','zzzz-no-such-candidate','input');assert.match(ids.list.textContent,/No matching candidates/);
});
