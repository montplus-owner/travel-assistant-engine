// Feedback export: user-controlled, no telemetry, no GPS. The caller shows `entries` to the user,
// who may edit or exclude entries before the file is written. Nothing is sent anywhere.
import {validate} from '../tools/schema-lite.mjs';
import {readFileSync} from 'node:fs';
const S=JSON.parse(readFileSync(new URL('../contract/TRIP_FEEDBACK_SCHEMA.json',import.meta.url),'utf8'));
const COORD=/-?\d{1,3}\.\d{4,}\s*[,;]\s*-?\d{1,3}\.\d{4,}/;
export function buildFeedbackExport(state,{exclude=[],edits={},kinds,exportedAt=new Date().toISOString()}={}){
  const entries=(state.feedback||[]).filter(f=>!exclude.includes(f.id)&&(!kinds||kinds.includes(f.kind))).map(f=>{
    const e={...f};
    if(typeof edits[f.id]==='string')e.text=edits[f.id];
    for(const k of ['decision_reason']) if(typeof edits[f.id+':'+k]==='string')e[k]=edits[f.id+':'+k];
    return e;
  });
  return {feedback_version:'1.0',trip_id:state.trip_id,package_revision:state.package_revision,exported_at:exportedAt,entries};
}
export function validateFeedbackExport(x){
  const errors=validate(S,x);
  const strings=[];(function walk(o){if(typeof o==='string')strings.push(o);else if(Array.isArray(o))o.forEach(walk);else if(o&&typeof o==='object')Object.values(o).forEach(walk);})(x);
  if(strings.some(s=>COORD.test(s)))errors.push('eksport zawiera wspolrzedne w tekscie (usun przed zapisem)');
  if(strings.some(s=>/[\w.+-]+@[\w-]+(\.[\w-]+)+/.test(s)))errors.push('eksport zawiera adres e-mail (usun przed zapisem)');
  return {ok:errors.length===0,errors};
}
