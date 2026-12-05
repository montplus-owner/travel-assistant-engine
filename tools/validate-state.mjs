// TRIP_STATE validation, optionally against the active package. Messages never echo free text.
import {validate} from './schema-lite.mjs';
import {STATE_SCHEMA as S} from './schemas.mjs';
const BAD=new Set(['__proto__','constructor','prototype']);
export function validateState(raw,pkg=null){
  let st;try{st=typeof raw==='string'?JSON.parse(raw):raw;}catch{return {ok:false,errors:['niepoprawny JSON']};}
  const errors=[];
  (function walk(o,p){if(o&&typeof o==='object')for(const k of Object.keys(o)){if(BAD.has(k))errors.push('zabroniony klucz '+p+'/'+k);walk(o[k],p+'/'+k);}})(st,'');
  if(errors.length)return {ok:false,errors};
  errors.push(...validate(S,st));if(errors.length)return {ok:false,errors:errors.slice(0,50)};
  // anchors: confirmed wall time and confirmation instant must be plausibly the same moment (|offset| <= 14 h)
  for(const [k,a] of Object.entries(st.time_anchors||{})){
    const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(a.wall),wall=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5]);
    if(Math.abs(wall-a.confirmed_epoch_ms)>14*3600e3)errors.push(`time_anchors.${k}: czas scienny i chwila potwierdzenia sa niespojne (roznica > 14 h)`);
  }
  if(pkg){
    if(st.trip_id!==pkg.trip_id)errors.push('trip_id stanu rozni sie od pakietu');
    const acts=new Set(pkg.activities.map(a=>a.id)),dls=new Map((pkg.deadlines||[]).map(d=>[d.id,d])),routes=new Map((pkg.routes||[]).map(r=>[r.id,r])),progs=new Map((pkg.programs||[]).map(p=>[p.id,p])),
      checks=new Map((pkg.checks||[]).map(c=>[c.id,c])),days=new Set(pkg.days.map(d=>d.id)),stages=new Set(pkg.stages.map(s=>s.id)),
      phases=new Set(pkg.stages.flatMap(s=>(s.phases||[]).map(p=>p.id)));
    const revOk=(entryRev,obj)=>(entryRev??1)===(obj?.rev??1);
    for(const id of Object.keys(st.activities))if(!acts.has(id))errors.push(`stan zawiera czynnosc spoza pakietu: ${id} (powinna byc w orphaned)`);
    for(const id of Object.keys(st.orphaned||{}))if(acts.has(id))errors.push(`orphaned zawiera czynnosc obecna w pakiecie: ${id}`);
    for(const [id,m] of Object.entries(st.manual_deadlines||{})){if(dls.get(id)?.kind!=='official')errors.push(`manual_deadlines: ${id} nie jest terminem official`);else if(!revOk(m.rev,dls.get(id)))errors.push(`manual_deadlines: ${id} potwierdzone dla innej wersji znaczenia terminu (stare potwierdzenie nie obowiazuje)`);}
    for(const [id,e] of Object.entries(st.travel_estimates||{})){if(!routes.has(id))errors.push(`travel_estimates: nieznana trasa ${id}`);else if(!revOk(e.rev,routes.get(id)))errors.push(`travel_estimates: ${id} dla innej wersji trasy`);}
    for(const [day,e] of Object.entries(st.active_program||{})){const p=progs.get(e.program_id);if(!p||p.day_id!==day)errors.push(`active_program: program ${e.program_id} nie pasuje do dnia ${day}`);else if(!revOk(e.rev,p))errors.push(`active_program: program ${e.program_id} zmienil znaczenie od wyboru`);}
    for(const [id,e] of Object.entries(st.check_results||{})){if(!checks.has(id))errors.push(`check_results: nieznana kontrola ${id}`);else if(!revOk(e.rev,checks.get(id)))errors.push(`check_results: ${id} dla innej wersji znaczenia kontroli`);}
    for(const [k,e] of Object.entries(st.live_signals||{})){if(e.day_id&&!days.has(e.day_id))errors.push(`live_signals: nieznany dzien w ${k}`);if(e.stage_id&&!stages.has(e.stage_id))errors.push(`live_signals: nieznany etap w ${k}`);if(e.route_id&&!routes.has(e.route_id))errors.push(`live_signals: nieznana trasa w ${k}`);}
    for(const [day,ph] of Object.entries(st.day_phase||{})){if(!days.has(day))errors.push(`day_phase: nieznany dzien ${day}`);if(!phases.has(ph))errors.push(`day_phase: nieznana faza w dniu ${day} (faza jest jednoznaczna w calym pakiecie)`);}
    if(st.current_day_id&&!days.has(st.current_day_id))errors.push('current_day_id: nieznany dzien');
    if(st.family_energy&&!days.has(st.family_energy.day_id))errors.push('family_energy: nieznany dzien');
    if(st.package_revision>pkg.revision)errors.push('stan odnosi sie do nowszej rewizji niz pakiet');
  }
  return {ok:errors.length===0,errors};
}
if(typeof process!=='undefined'&&process.argv?.[1]){
  const {fileURLToPath}=await import('node:url');
  if(process.argv[1]===fileURLToPath(import.meta.url)){
    const {readFileSync}=await import('node:fs');
    const pkg=process.argv[3]?JSON.parse(readFileSync(process.argv[3],'utf8')):null;
    const r=validateState(readFileSync(process.argv[2],'utf8'),pkg);
    console.log(r.ok?'OK':'FAIL:\n - '+r.errors.join('\n - '));process.exit(r.ok?0:1);
  }
}
