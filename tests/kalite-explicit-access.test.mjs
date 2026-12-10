import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../chido-cloud.js',import.meta.url),'utf8');
test('Kalite global visibility is opt-in; no links means hidden unless explicitly global',()=>{
 const match=source.match(/const families=\(f\.data\|\|\[\]\)\.filter\(family=>([\s\S]*?)\);/);
 assert.ok(match);const filter=new Function('family','allowed','membership','return '+match[1]);
 const f={id:'family-a',scope:'shared',show_all_companies:false};const member={company_id:'company-a'};
 assert.equal(filter(f,new Set(),member),false);
 assert.equal(filter(f,new Set(['family-a']),member),true);
 assert.equal(filter({...f,show_all_companies:true},new Set(),member),true);
 assert.equal(filter({...f,show_all_companies:true,scope:'company',owner_company_id:'company-b'},new Set(),member),false);
 assert.equal(filter({...f,scope:'company',owner_company_id:'company-a'},new Set(),member),true);
 assert.match(source,/const familyFields = '[^']*show_all_companies/);
});
