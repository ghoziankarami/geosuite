// Physical unit oracle: metric definitions, independent of any UI/model population.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
let root=path.dirname(fileURLToPath(import.meta.url));
while(!fs.existsSync(path.join(root,'build/build.mjs'))) {const p=path.dirname(root);assert.notEqual(p,root);root=p;}
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root,'src/shared/geostat/grade-units.js'),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'src/shared/io/parse.js'),'utf8'),ctx);
const u=ctx.OrebitGradeUnits;
let checks=0;
function close(a,b) {checks++;assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=1e-12*Math.max(1,Math.abs(b)),`${a} != ${b}`);}
for(const [unit,grade] of [['%',.0001],['g/t',1],['ppm',1],['ppb',1000]]) {
  close(u.containedTonnes(2700,1000,grade,unit),.0027);
  for(const [other,value] of [['%',.0001],['g/t',1],['ppm',1],['ppb',1000]]) close(u.convertGrade(grade,unit,other),value);
}
for(const [unit,grade] of [['kg/m³',1],['g/m³',1000]]) {
  close(u.containedTonnes(2700,1000,grade,unit),1);
  close(u.containedTonnes(9900,1000,grade,unit),1); // Density cannot change volumetric metal.
}
close(u.convertGrade(1,'kg/m3','g/m3'),1000);
assert.throws(()=>u.convertGrade(1,'g/t','kg/m3'),/GRADE_UNIT_CONVERSION/);
assert.throws(()=>u.containedTonnes(1,1,1,'unknown'),/GRADE_UNIT_UNSUPPORTED/);
assert.ok(Number.isNaN(u.containedTonnes(1,1,-1,'ppb')));
assert.ok(Number.isNaN(u.containedTonnes(1,undefined,1,'g/m³')));
close(u.containedTonnes(2700,undefined,1,'g/t'),.0027);
close(u.containedTonnes(0,0,0,'ppb'),0);
for(const [label,unit] of [['Au_ppb','ppb'],['Ag_pct','%'],['Cu (ppm)','ppm'],['Ni (wt%)','%'],['Au (g/t)','g/t'],['Sn_gm3','g/m³'],['Sn (kg/m³)','kg/m³'],['generic_grade_ppb','ppb']]) {checks++;assert.equal(u.fromHeader(label),unit);}
assert.equal(u.fromHeader('ambiguous_grade'),null);
for(const unit of u.options) {checks++;assert.equal(u.normalize(u.schemaToken(unit)),unit);}
const parsed=vm.runInContext("_parseSchemaComments('# units: sn_gm3=g/m³, sn_kgm3=kg/m³, au_ppb=ppb\\nhole_id,au_ppb\\nH1,1000')",ctx);
assert.equal(parsed.meta.units.sn_gm3,'g/m3');assert.equal(parsed.meta.units.sn_kgm3,'kg/m3');assert.equal(parsed.meta.units.au_ppb,'ppb');
// NUM-01: expectations are the metric definitions written out, tolerance 1e-12
// relative as fixed at the head of this file. 2,000 t at 1 g/t is 2,000 g = 2 kg.
close(u.containedTonnes(2000,undefined,1,'g/t'),.002);
close(u.containedTonnes(2000,undefined,1,'ppm'),.002);
close(u.containedTonnes(2000,undefined,1000,'ppb'),.002);
close(u.containedTonnes(2000,undefined,1,'%'),20);
for(const unit of ['%','g/t','ppm','ppb','kg/m³','g/m³']){checks++;assert.ok(Number.isFinite(u.containedTonnes(2000,1000,0,unit))&&u.containedTonnes(2000,1000,0,unit)===0,`an explicit zero grade is zero metal in ${unit}`);}
for(const blank of [null,undefined,NaN,'',]){checks++;assert.ok(Number.isNaN(u.containedTonnes(2000,1000,blank,'g/t')),`blank grade ${String(blank)} stays blank, not zero`);}
for(const blank of [null,undefined]){checks++;assert.ok(Number.isNaN(u.containedTonnes(2000,1000,blank,'g/m³')),`blank volumetric grade ${String(blank)} stays blank, not zero`);}
checks++;assert.ok(u.isVolumetric('kg/m³')&&u.isVolumetric('g/m³')&&['%','g/t','ppm','ppb','kcal/kg','MJ/kg'].every(unit=>!u.isVolumetric(unit)),'exactly the two volumetric units are volume weighted');
checks++;assert.ok(u.isEnergy('kcal/kg')&&u.isEnergy('MJ/kg')&&['%','g/t','ppm','ppb','kg/m³','g/m³'].every(unit=>!u.isEnergy(unit)),'exactly the two coal energy units are energy-family');
// WP-139 (UNIT-01): Coal calorific value ISO 1928 exact definition (1 kcal_IT = 4.1868 kJ = 0.0041868 MJ).
close(u.convertGrade(5000,'kcal/kg','MJ/kg'),20.934);
close(u.convertGrade(20.934,'MJ/kg','kcal/kg'),5000);
close(u.convertGrade(6000,'kcalkg','mj/kg'),25.1208);
close(u.containedEnergyGJ(1e6,5000,'kcal/kg'),20934000);
close(u.containedEnergyGJ(1e6,20.934,'MJ/kg'),20934000);
close(u.containedEnergyGJ(2000,0,'kcal/kg'),0);
close(u.containedEnergyGJ(2000,0,'MJ/kg'),0);
assert.ok(Number.isNaN(u.containedTonnes(1e6,1e6,5000,'kcal/kg')),'coal energy never fabricates contained metal tonnes');
assert.ok(Number.isNaN(u.containedTonnes(1e6,1e6,20.934,'MJ/kg')),'MJ/kg never fabricates contained metal tonnes');
assert.ok(Number.isNaN(u.containedEnergyGJ(1e6,-1,'kcal/kg')),'negative calorific value stays NaN');
for(const bad of ['%','g/t','ppm','ppb','kg/m³','g/m³']) {
  checks++;assert.throws(()=>u.convertGrade(5000,'kcal/kg',bad),/GRADE_UNIT_CONVERSION/);
  checks++;assert.throws(()=>u.convertGrade(1,bad,'MJ/kg'),/GRADE_UNIT_CONVERSION/);
}
for(const unsup of ['oz/t','lb/t','ct/t','ct/m³','BTU/lb']) {
  checks++;assert.equal(u.normalize(unsup),null,`unsupported ${unsup} stays rejected`);
  checks++;assert.equal(u.fromHeader(`Grade (${unsup})`),null,`unsupported header ${unsup} stays null`);
  checks++;assert.throws(()=>u.containedTonnes(1000,1000,1,unsup),/GRADE_UNIT_UNSUPPORTED/);
  checks++;assert.throws(()=>u.containedEnergyGJ(1000,1,unsup),/GRADE_UNIT_UNSUPPORTED/);
}
for(const [label,unit] of [['CV_kcalkg','kcal/kg'],['gcv_kcal_kg','kcal/kg'],['CV (kcal/kg)','kcal/kg'],['GCV [MJ/kg]','MJ/kg'],['cal_mjkg','MJ/kg'],['Ash (%)','%'],['TS_pct','%'],['TM (wt%)','%']]) {checks++;assert.equal(u.fromHeader(label),unit);}
const coalParsed=vm.runInContext("_parseSchemaComments('# units: cv_kcalkg=kcal/kg, gcv_mjkg=MJ/kg, ash_pct=%\\nhole_id,cv_kcalkg\\nC1,5500')",ctx);
checks++;assert.equal(u.normalize(coalParsed.meta.units.cv_kcalkg),'kcal/kg');
checks++;assert.equal(u.normalize(coalParsed.meta.units.gcv_mjkg),'MJ/kg');
checks++;assert.ok(u.metalFormula('g/t').includes('rock_t x grade_gpt')&&u.metalFormula('g/m³').includes('volume_m3 x grade_gm3')&&u.metalFormula('g/m³').includes('rock tonnage is not determined')&&u.metalFormula('kcal/kg').includes('energy_GJ = rock_t x grade_kcalkg x 0.0041868'),'the published formula names the actual support basis per unit family');
checks++;assert.equal(new Set(u.options).size,u.options.length,'all eight supported units are distinct');
console.log(`${checks} physical grade-unit checks passed`);
