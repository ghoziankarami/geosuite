// Independent numerical oracle for clipped-resource quantities and all six grade units.
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
const base=existsSync(fileURLToPath(new URL('../../../package.json',import.meta.url)))?'../../../':'../../';
const ctx=vm.createContext({});
for(const file of ['src/shared/geostat/grade-units.js','src/shared/geostat/resource-quantities.js'])
 vm.runInContext(readFileSync(fileURLToPath(new URL(`${base}${file}`,import.meta.url)),'utf8'),ctx);
const q=ctx.OrebitResourceQuantities.aggregate;let checks=0;
const close=(a,b,label)=>{assert.ok(Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(b)),`${label}: ${a} != ${b}`);checks++;};
// One 1,000 m³ cell: 2,000 t, with independently specified equivalent grades.
for(const [unit,grade,expected] of [['%',1,20],['g/t',10000,20],['ppm',10000,20],['ppb',1e7,20],['kg/m³',20,20],['g/m³',20000,20]]){
 const result=q({records:[{blockIndex:0,domainCode:'A',filledVolume:1000}],grades:[grade],densities:[2],selectedIndexes:[0],unit,volumePerBlock:1000});
 close(result.supported.tonnes,2000,`${unit} rock mass`);close(result.estimated.metalTonnes,expected,`${unit} contained metal`);close(result.selected.volume,1000,`${unit} selected volume`);
}
const half=q({records:[{blockIndex:0,domainCode:'A',filledVolume:500}],grades:[1],densities:[2],selectedIndexes:[0],unit:'%',volumePerBlock:1000});
close(half.supported.tonnes,1000,'half-cell tonnes');close(half.estimated.metalTonnes,10,'half-cell metal');
const split=q({records:[{blockIndex:0,domainCode:'A',filledVolume:500},{blockIndex:1,domainCode:'B',filledVolume:500}],grades:[1,1],densities:[2,3],selectedIndexes:[0,1],unit:'%',volumePerBlock:1000});
close(split.supported.tonnes,2500,'split-domain density-weighted tonnes');close(split.domains.A.tonnes,1000,'domain A tonnes');close(split.domains.B.tonnes,1500,'domain B tonnes');
const missing=q({records:[{blockIndex:0,domainCode:'A',filledVolume:500}],grades:[NaN],densities:[2],selectedIndexes:[],unit:'g/t',volumePerBlock:1000});
close(missing.supported.tonnes,1000,'supported includes unestimated mass');close(missing.unestimated.tonnes,1000,'unestimated mass');assert.equal(missing.estimated.blocks,0);checks++;
assert.throws(()=>q({records:[{blockIndex:0,domainCode:'A',filledVolume:700},{blockIndex:0,domainCode:'B',filledVolume:400}],grades:[1],densities:[2],selectedIndexes:[0],unit:'%',volumePerBlock:1000}),/RESOURCE_QUANTITY_SUPPORT_OVERLAP/);checks++;
for(const domainCode of ['__proto__','constructor','toString','hasOwnProperty',"SAP 'quoted'"]){
 const result=q({records:[{blockIndex:0,domainCode,filledVolume:500}],grades:[1],densities:[2],selectedIndexes:[0],unit:'%',volumePerBlock:1000});
 assert.ok(Object.hasOwn(result.domains,domainCode),`literal domain ${domainCode} owns its rollup`);checks++;
 close(result.domains[domainCode].tonnes,1000,`${domainCode} domain tonnes`);
 close(result.domains[domainCode].meanGrade,1,`${domainCode} domain grade`);
 close(result.domains[domainCode].metalTonnes,10,`${domainCode} contained metal`);
}
// NUM-01 tolerance, fixed before any of these numbers were produced: 1e-9 relative
// for plain arithmetic (the owner only multiplies and adds float64) and exact
// equality for reported block counts. Expected values come from the physical
// definition -- mass = volume x density, metal = mass x grade / divisor -- never
// from reading the owner's output and never adjusted to match it.
const TOL=1e-9;
const near=(a,b,label)=>{assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=TOL*Math.max(1,Math.abs(b)),`${label}: ${a} != ${b}`);checks++;};
const perMass={'%':1/100,'g/t':1/1e6,ppm:1/1e6,ppb:1/1e9};
const perVolume={'kg/m³':1/1e3,'g/m³':1/1e6};
const oracleMetal=(volume,density,grade,unit)=>unit in perMass?volume*density*grade*perMass[unit]:volume*grade*perVolume[unit];
const oracleGrade=(rows,unit)=>{let weighted=0,weight=0;for(const row of rows){const w=unit in perMass?row.volume*row.density:row.volume;weighted+=w*row.grade;weight+=w;}return weight?weighted/weight:null;};
const one=(unit,grade=1,density=2)=>q({records:[{blockIndex:0,domainCode:'A',filledVolume:1000}],grades:[grade],densities:[density],selectedIndexes:[0],unit,volumePerBlock:1000});
const cube=one('%');
near(cube.supported.tonnes,1000*2,'1,000 m³ at 2 t/m³ is 2,000 t of rock');
near(cube.estimated.metalTonnes,oracleMetal(1000,2,1,'%'),'1 % of 2,000 t is 20 t metal by the physical definition');
near(cube.estimated.metalTonnes,20,'1,000 m³ x 2 t/m³ x 1 % = 20 t metal');
near(cube.estimated.meanGrade,1,'a uniform grade survives the rollup unchanged');
const gram=one('g/t');
near(gram.estimated.metalTonnes,.002,'1 g/t on 2,000 t is 2 kg');
near(gram.supported.tonnes,2000,'the declared unit does not change rock mass');
near(half.estimated.metalTonnes,oracleMetal(500,2,1,'%'),'half-cell metal uses the filled volume, not the full cell volume');
near(half.supported.tonnes,500*2,'half-cell rock mass is half the cell mass');
const shared=q({records:[{blockIndex:0,domainCode:'A',filledVolume:400},{blockIndex:0,domainCode:'B',filledVolume:600}],grades:[2],densities:[2.5],selectedIndexes:[0],unit:'%',volumePerBlock:1000});
near(shared.supported.volume,1000,'two domains in one cell add to the cell, not to twice the cell');
assert.equal(shared.supported.blocks,1);checks++;
near(shared.supported.tonnes,1000*2.5,'the shared cell contributes its mass once');
near(shared.domains.A.tonnes,400*2.5,'domain A carries only its own filled volume');
near(shared.domains.B.tonnes,600*2.5,'domain B carries only its own filled volume');
near(shared.domains.A.tonnes+shared.domains.B.tonnes,shared.supported.tonnes,'domain rollups add to the supported mass with no double count');
near(shared.estimated.metalTonnes,oracleMetal(1000,2.5,2,'%'),'contained metal follows the cell mass once');
const mixed=[{volume:1000,density:2,grade:200},{volume:500,density:3,grade:100}];
const mixedRun=unit=>q({records:mixed.map((row,index)=>({blockIndex:index,domainCode:'A',filledVolume:row.volume})),grades:mixed.map(row=>row.grade),densities:mixed.map(row=>row.density),selectedIndexes:[0,1],unit,volumePerBlock:1000});
for(const unit of ['%','g/t','ppm','ppb','kg/m³','g/m³']){
 const result=mixedRun(unit);
 near(result.supported.tonnes,mixed.reduce((sum,row)=>sum+row.volume*row.density,0),`${unit}: rock mass is the sum of volume x density`);
 near(result.estimated.metalTonnes,mixed.reduce((sum,row)=>sum+oracleMetal(row.volume,row.density,row.grade,unit),0),`${unit}: metal is the sum of per-block physical metal`);
 near(result.estimated.meanGrade,oracleGrade(mixed,unit),`${unit}: mean grade uses ${unit in perMass?'rock-mass':'volume'} weighting`);
}
const massWeighted=mixedRun('%').estimated.meanGrade,volumeWeighted=mixedRun('kg/m³').estimated.meanGrade;
assert.ok(massWeighted!==volumeWeighted);checks++;
near(massWeighted,(2000*200+1500*100)/3500,'% weights grades by rock mass');
near(volumeWeighted,(1000*200+500*100)/1500,'kg/m³ weights grades by volume');
const blanks=q({records:[0,1,2].map(blockIndex=>({blockIndex,domainCode:'A',filledVolume:1000})),grades:[null,undefined,0],densities:[2,2,2],selectedIndexes:[0,1,2],unit:'%',volumePerBlock:1000});
near(blanks.supported.tonnes,6000,'blank grades keep their rock mass in the supported population');
assert.equal(blanks.estimated.blocks,1);checks++;
assert.equal(blanks.unestimated.blocks,2);checks++;
near(blanks.unestimated.tonnes,4000,'null and undefined stay unestimated instead of becoming zero grade');
near(blanks.estimated.metalTonnes,0,'a genuine zero grade is an estimate with zero metal');
assert.equal(blanks.unestimated.meanGrade,null);checks++;
assert.equal(blanks.selected.blocks,1);checks++;
near(blanks.selected.tonnes,1000*2,'selection keeps only the estimated cell mass, never a blank one');
const full=q({records:[{blockIndex:0,domainCode:'A',filledVolume:1000}],grades:[1,1],densities:[2,2],selectedIndexes:[0],unit:'%',volumePerBlock:1000});
near(full.supported.volume,1000,'a fully filled cell contributes exactly one cell volume');
assert.equal(full.supported.blocks,1);checks++;
near(full.supported.tonnes,2000,'the full cell is not counted against the unsupported neighbour');
near(full.unestimated.tonnes,0,'a block without a support record is not an unestimated full cell');
assert.throws(()=>one('%',1,0),/RESOURCE_QUANTITY_DENSITY_INVALID/);checks++;
assert.throws(()=>one('%',1,null),/RESOURCE_QUANTITY_DENSITY_INVALID/);checks++;
const pct=one('%'),ppm=one('ppm');
near(pct.supported.tonnes,ppm.supported.tonnes,'changing only the declared unit leaves rock mass unchanged');
near(pct.supported.volume,ppm.supported.volume,'changing only the declared unit leaves volume unchanged');
assert.ok(pct.estimated.metalTonnes!==ppm.estimated.metalTonnes);checks++;
// WP-139: coal energy units (kcal/kg & MJ/kg) keep rock mass, null metalTonnes, exact GJ, and propagate NaN on negative grades.
const kcal=one('kcal/kg',5500,1.4);
near(kcal.supported.tonnes,1400,'coal kcal/kg rock mass');
assert.equal(kcal.estimated.metalTonnes,null);checks++;
near(kcal.estimated.energyGJ,1400*5500*0.0041868,'coal kcal/kg energy GJ');
const mj=one('MJ/kg',5500*0.0041868,1.4);
assert.equal(mj.estimated.metalTonnes,null);checks++;
near(mj.estimated.energyGJ,kcal.estimated.energyGJ,'coal MJ/kg matches kcal/kg energy GJ');
const negCoal=one('kcal/kg',-100,1.4);
assert.equal(negCoal.estimated.metalTonnes,null);checks++;
assert.ok(Number.isNaN(negCoal.estimated.energyGJ),'negative coal calorific value preserves NaN instead of 0');checks++;
console.log(`resource physical quantity oracle: ${checks} checks passed`);
