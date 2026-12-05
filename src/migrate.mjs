// State migration across package revisions (import AND rollback). Pure: never mutates inputs.
// Matching is by activity id only. Progress is never invented, dropped silently or transferred without confirmation.
const clone=o=>JSON.parse(JSON.stringify(o));
export function migrateState(state,newPkg,{action='import',prevPkg=null,now=new Date().toISOString(),sha256}={}){
  if(state.trip_id!==newPkg.trip_id)throw new Error('trip_id mismatch');
  if(!['import','rollback'].includes(action))throw new Error('bad action');
  const out=clone(state),report={kept:[],orphaned:[],restored:[],added:[],conflicts:[],transfer_suggestions:[],dropped_programs:[],invalidated:[],revalidated:[]};
  const newActs=new Map(newPkg.activities.map(a=>[a.id,a])),oldActs=new Map((prevPkg?.activities||[]).map(a=>[a.id,a]));
  out.orphaned=out.orphaned||{};
  for(const [id,entry] of Object.entries(state.activities||{})){
    if(newActs.has(id)){
      report.kept.push(id);
      const o=oldActs.get(id),n=newActs.get(id);
      if(o&&['done','skipped'].includes(entry.status)&&(o.priority!==n.priority||o.deadline_id!==n.deadline_id||JSON.stringify(o.depends_on||[])!==JSON.stringify(n.depends_on||[])||o.day_id!==n.day_id))
        report.conflicts.push({id,status:entry.status,why:'activity changed materially after it was marked'});
    }else{
      out.orphaned[id]={status:entry.status,at:entry.at,orphan_reason:action==='rollback'?'removed_by_rollback':'removed_by_import',package_revision:newPkg.revision,...(entry.reason!==undefined?{skip_reason:entry.reason}:{})};
      delete out.activities[id];report.orphaned.push(id);
    }
  }
  for(const [id,entry] of Object.entries(state.orphaned||{})){
    if(newActs.has(id)&&!out.activities[id]){out.activities[id]={status:entry.status,at:entry.at,...(entry.skip_reason!==undefined?{reason:entry.skip_reason}:{})};delete out.orphaned[id];report.restored.push(id);}
  }
  for(const a of newPkg.activities){
    if(!out.activities[a.id]&&!report.restored.includes(a.id))report.added.push(a.id);
    for(const old of a.replaces||[]){
      const e=state.activities?.[old]||state.orphaned?.[old];
      if(e&&!state.activities?.[a.id])report.transfer_suggestions.push({from:old,to:a.id,status:e.status});
    }
  }
  linkedState(out,newPkg,report);
  out.package_revision=newPkg.revision;out.updated_at=now;
  out.import_history=[...(state.import_history||[]),{action,revision:newPkg.revision,imported_at:now,sha256:sha256||'0'.repeat(64)}].slice(-20);
  return {state:out,report};
}

// ---- linked state: confirmations whose subject disappeared or changed meaning are invalid (kept aside, never silently applied) ----
const rv=x=>x?.rev??1;
/** For each linked kind: current subject lookup + validity of an entry. */
function linkedRules(pkg){
  const dl=new Map((pkg.deadlines||[]).map(d=>[d.id,d])),rt=new Map((pkg.routes||[]).map(r=>[r.id,r]));
  const ck=new Map((pkg.checks||[]).map(c=>[c.id,c])),pg=new Map((pkg.programs||[]).map(p=>[p.id,p]));
  const days=new Map(pkg.days.map(d=>[d.id,d]));
  const phaseOk=(day,ph)=>{const d=days.get(day);return !!d&&pkg.stages.some(s=>d.stage_ids?.includes(s.id)&&s.phases?.some(p=>p.id===ph));};
  return {
    manual_deadline:(k,e)=>{const d=dl.get(k);return !d?'object_removed':rv(e)!==rv(d)||(e.basis&&e.basis!==(d.basis||'zone'))?'meaning_changed':'';},
    travel_estimate:(k,e)=>{const r=rt.get(k);return !r?'object_removed':rv(e)!==rv(r)?'meaning_changed':'';},
    check_result:(k,e)=>{const c=ck.get(k);return !c?'object_removed':rv(e)!==rv(c)?'meaning_changed':'';},
    active_program:(k,e)=>{const p=pg.get(e.program_id);return !days.has(k)?'scope_removed':!p?'object_removed':p.day_id!==k||rv(e)!==rv(p)?'meaning_changed':'';},
    day_phase:(k,e)=>phaseOk(k,e)?'':'scope_removed',
    live_signal:(k,e)=>e.day_id!==undefined&&!days.has(e.day_id)?'scope_removed':'',
    family_energy:(k,e)=>e.day_id!==undefined&&!days.has(e.day_id)?'scope_removed':'',
    current_day:(k,e)=>days.has(e.day_id)?'':'scope_removed'
  };
}
const SLOTS={manual_deadline:'manual_deadlines',travel_estimate:'travel_estimates',check_result:'check_results',active_program:'active_program',day_phase:'day_phase',live_signal:'live_signals'};
function linkedState(out,pkg,report){
  const rules=linkedRules(pkg),stale=[...(out.stale_confirmations||[])];
  // 1) previously invalidated entries become valid again when the same meaning is back (rollback)
  const keep=[];
  for(const s of stale){
    const slot=SLOTS[s.kind],ok=rules[s.kind]&&!rules[s.kind](s.key,s.entry);
    if(ok&&slot&&out[slot]?.[s.key]===undefined){out[slot]=out[slot]||{};out[slot][s.key]=s.entry;report.revalidated.push({kind:s.kind,key:s.key});}
    else if(ok&&s.kind==='family_energy'&&!out.family_energy){out.family_energy=s.entry;report.revalidated.push({kind:s.kind,key:s.key});}
    else if(ok&&s.kind==='current_day'&&!out.current_day_id){out.current_day_id=s.entry.day_id;report.revalidated.push({kind:s.kind,key:s.key});}
    else keep.push(s);
  }
  const bad=(kind,key,entry,why)=>{keep.push({kind,key,why,package_revision:pkg.revision,entry});report.invalidated.push({kind,key,why});if(kind==='active_program')report.dropped_programs.push(key);};
  for(const [kind,slot] of Object.entries(SLOTS))
    for(const [k,e] of Object.entries(out[slot]||{})){
      const why=rules[kind](k,e);
      if(why){bad(kind,k,e,why);delete out[slot][k];}
    }
  if(out.family_energy){const why=rules.family_energy('',out.family_energy);if(why){bad('family_energy','family_energy',out.family_energy,why);delete out.family_energy;}}
  if(out.current_day_id){const e={day_id:out.current_day_id},why=rules.current_day('current_day_id',e);if(why){bad('current_day','current_day_id',e,why);delete out.current_day_id;}}
  if(keep.length)out.stale_confirmations=keep.slice(-100);else delete out.stale_confirmations;
}
