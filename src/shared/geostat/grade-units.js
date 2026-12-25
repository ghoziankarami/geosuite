/* Shared physical grade units. Labels/metadata never convert or overwrite raw grades. */
(function(root) {
  'use strict';
  const aliases=Object.freeze({pct:'%',percent:'%',persen:'%','wt%':'%','%':'%',gpt:'g/t',gt:'g/t','g/t':'g/t','g/ton':'g/t','g/tonne':'g/t',ppm:'ppm',ppb:'ppb',kg:'kg/m³',kgm3:'kg/m³','kg/m3':'kg/m³',gm3:'g/m³','g/m3':'g/m³',kcalkg:'kcal/kg','kcal/kg':'kcal/kg',mjkg:'MJ/kg','mj/kg':'MJ/kg'});
  const options=Object.freeze(['%','g/t','ppm','ppb','kg/m³','g/m³','kcal/kg','MJ/kg']);
  const divisors=Object.freeze({'%':100,'g/t':1e6,ppm:1e6,ppb:1e9,'kg/m³':1e3,'g/m³':1e6});
  const energyMjPerUnit=Object.freeze({'kcal/kg':0.0041868,'MJ/kg':1});
  function normalize(value) {
    if(typeof value!=='string') return null;
    return aliases[value.trim().toLowerCase().replace(/³/g,'3').replace(/[\s_]/g,'')]||null;
  }
  function fromHeader(value) {
    const header=String(value??'').trim().replace(/³/g,'3');
    const suffix=header.match(/_(gpt|ppm|ppb|pct|kgm3|gm3|kg|kcalkg|kcal_kg|mjkg|mj_kg)$/i);
    if(suffix) return normalize(suffix[1]);
    const notation=header.match(/[\s(\[]((?:wt\s*%)|%|ppm|ppb|g\/t|g\/ton(?:ne)?|kg\/m3|g\/m3|kcal\/kg|mj\/kg)[)\]]?\s*$/i);
    return notation?normalize(notation[1]):null;
  }
  function schemaToken(unit) {
    const normalized=normalize(unit);
    return {'%':'pct','g/t':'gpt',ppm:'ppm',ppb:'ppb','kg/m³':'kgm3','g/m³':'gm3','kcal/kg':'kcalkg','MJ/kg':'mjkg'}[normalized]||null;
  }
  const isVolumetric=unit=>['kg/m³','g/m³'].includes(normalize(unit));
  const isEnergy=unit=>['kcal/kg','MJ/kg'].includes(normalize(unit));
  function unitFamily(unit) {
    const u=normalize(unit);
    return !u?null:isVolumetric(u)?'volumetric':isEnergy(u)?'energy':'mass';
  }
  function metalFormula(unit) {
    const u=normalize(unit);if(!u) throw Error('GRADE_UNIT_UNSUPPORTED');
    if(isEnergy(u)) return `energy_GJ = rock_t x grade_${schemaToken(u)}${u==='kcal/kg'?' x 0.0041868':''}; mass-weighted coal quality (no contained metal tonnes)`;
    return `metal_t = ${isVolumetric(u)?'volume_m3':'rock_t'} x grade_${schemaToken(u)} / ${divisors[u]}` +
      (isVolumetric(u)?'; rock tonnage is not determined':'');
  }
  function convertGrade(value,from,to) {
    const a=normalize(from),b=normalize(to);
    if(!a || !b || unitFamily(a)!==unitFamily(b)) throw Error('GRADE_UNIT_CONVERSION');
    if(!Number.isFinite(value)) return NaN;
    if(isEnergy(a)) return value*energyMjPerUnit[a]/energyMjPerUnit[b];
    return value/divisors[a]*divisors[b];
  }
  function containedEnergyGJ(rockTonnes,grade,unit) {
    const u=normalize(unit);if(!isEnergy(u)) throw Error('GRADE_UNIT_UNSUPPORTED');
    if(!Number.isFinite(grade)||grade<0||!Number.isFinite(rockTonnes)||rockTonnes<0) return NaN;
    return rockTonnes*grade*energyMjPerUnit[u];
  }
  function containedTonnes(rockTonnes,volumeM3,grade,unit) {
    const u=normalize(unit);if(!u) throw Error('GRADE_UNIT_UNSUPPORTED');
    if(isEnergy(u)) return NaN;
    if(!Number.isFinite(grade) || grade<0) return NaN;
    const support=isVolumetric(u)?volumeM3:rockTonnes;
    if(!Number.isFinite(support) || support<0) return NaN;
    return support*grade/divisors[u];
  }
  const supported=Object.freeze({units:options,families:Object.freeze({mass:Object.freeze(['%','g/t','ppm','ppb']),volumetric:Object.freeze(['kg/m³','g/m³']),energy:Object.freeze(['kcal/kg','MJ/kg'])}),unsupported:Object.freeze(['oz/t','lb/t','ct/t','ct/m³'])});
  root.OrebitGradeUnits=Object.freeze({version:'physical-grade-units-v2',options,supported,normalize,fromHeader,schemaToken,unitFamily,isVolumetric,isEnergy,metalFormula,convertGrade,containedEnergyGJ,containedTonnes});
})(typeof window==='undefined'?globalThis:window);
