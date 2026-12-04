// TRIP_STATE validation, optionally against the active package. Messages never echo free text.
import {validate} from './schema-lite.mjs';
import {readFileSync} from 'node:fs';
const S=JSON.parse(readFileSync(new URL('../contract/TRIP_STATE_SCHEMA.json',import.meta.url),'utf8'));
const BAD=new Set(['__proto__','constructor','prototype']);
export function validateState(raw,pkg=null){
  let st;try{st=typeof raw==='string'?JSON.parse(raw):raw;}catch{return {ok:false,errors:['niepoprawny JSON']};}
  const errors=[];
  (function walk(o,p){if(o&&typeof o==='object')for(const k of Object.keys(o)){if(BAD.has(k))errors.push('zabroniony klucz '+p+'/'+k);walk(o[k],p+'/'+k);}})(st,'');
  if(errors.length)return {ok:false,errors};
  errors.push(...validate(S,st));if(errors.length)return {ok:false,errors:errors.slice(0,50)};
  if(pkg){
    if(st.trip_id!==pkg.trip_id)errors.push('trip_id stanu rozni sie od pakietu');
    const acts=new Set(pkg.activities.map(a=>a.id)),dls=new Map((pkg.deadlines||[]).map(d=>[d.id,d])),routes=new Set((pkg.routes||[]).map(r=>r.id)),progs=new Map((pkg.programs||[]).map(p=>[p.id,p]));
    for(const id of Object.keys(st.activities))if(!acts.has(id))errors.push(`stan zawiera czynnosc spoza pakietu: ${id} (powinna byc w orphaned)`);
    for(const id of Object.keys(st.orphaned||{}))if(acts.has(id))errors.push(`orphaned zawiera czynnosc obecna w pakiecie: ${id}`);
    for(const id of Object.keys(st.manual_deadlines||{}))if(dls.get(id)?.kind!=='official')errors.push(`manual_deadlines: ${id} nie jest terminem official`);
    for(const id of Object.keys(st.travel_estimates||{}))if(!routes.has(id))errors.push(`travel_estimates: nieznana trasa ${id}`);
    for(const [day,pid] of Object.entries(st.active_program||{})){const p=progs.get(pid);if(!p||p.day_id!==day)errors.push(`active_program: program ${pid} nie pasuje do dnia ${day}`);}
    if(st.package_revision>pkg.revision)errors.push('stan odnosi sie do nowszej rewizji niz pakiet');
  }
  return {ok:errors.length===0,errors};
}
