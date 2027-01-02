#!/usr/bin/env node
// The approved solid cuts composites at its measured boundary without moving grade or losing the parent assay.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const cols=['hole_id','from_m','to_m','sn_kgm3','domain'];
const rows=[['H1',0,2,1,'OLD'],['H1',2,4,3,'OLD'],['H1',4,6,5,'OLD']];
const DATA={cols,rows,elements:['sn_kgm3']};
const context=vm.createContext({DATA,colIdx:name=>cols.indexOf(name),availableElements:()=>['sn_kgm3'],window:{},console});
const root = new URL(fs.existsSync(new URL('../../build/build.mjs', import.meta.url)) ? '../../' : '../../../', import.meta.url);
vm.runInContext(fs.readFileSync(new URL('src/shared/geostat/composites.js',root),'utf8'),context);
const span=(state,entryMD,exitMD,geologicalDomainId)=>({state,entryMD,exitMD,geologicalDomainId});
const spans=[[span('outside',0,1.5,'__OUTSIDE__'),span('inside',1.5,2,'KAK')],[span('inside',2,4,'KAK')],[span('inside',4,5,'KAK'),span('boundary',5,6,'__BOUNDARY__')]];
const before=JSON.stringify(rows),plain=JSON.stringify(context.computeComposites(1,0.5,false,false));
const got=context.computeComposites(1,0.5,false,false,spans).composites;
const metal=list=>list.reduce((sum,c)=>sum+c.sn_kgm3_comp*(c.comp_to-c.comp_from),0),near=(a,b,m)=>assert.ok(Math.abs(a-b)<1e-9,`${m}: ${a} vs ${b}`);

assert.ok(got.every(c=>['KAK','Unassigned'].includes(c.domain_dominant)),'the old label is replaced');
const inside=got.filter(c=>c.domain_dominant==='KAK');
near(Math.min(...inside.map(c=>c.comp_from)),1.5,'cut at the upper contact');
near(Math.max(...inside.map(c=>c.comp_to)),5,'cut at the lower contact');
near(metal(inside),0.5*1+2*3+1*5,'grade x length inside the solid');
near(metal(got),2*1+2*3+2*5,'grade x length of the whole hole');
assert.equal(JSON.stringify([...new Set(got.flatMap(c=>JSON.parse(c.parent_observation_ids)))].sort()),JSON.stringify(['assay:0:H1:0:2','assay:1:H1:2:4','assay:2:H1:4:6']),'parts keep the parent assay ID');
assert.equal(JSON.stringify(rows),before,'raw rows are not changed');
assert.equal(JSON.stringify(context.computeComposites(1,0.5,false,false)),plain,'without spans the result is unchanged');
console.log('composite domain split: 8 passed');
