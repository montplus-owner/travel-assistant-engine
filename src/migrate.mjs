// State migration across package revisions (import AND rollback). Pure: never mutates inputs.
// Matching is by activity id only. Progress is never invented, dropped silently or transferred without confirmation.
const clone=o=>JSON.parse(JSON.stringify(o));
export function migrateState(state,newPkg,{action='import',prevPkg=null,now=new Date().toISOString(),sha256}={}){
  if(state.trip_id!==newPkg.trip_id)throw new Error('trip_id mismatch');
  if(!['import','rollback'].includes(action))throw new Error('bad action');
  const out=clone(state),report={kept:[],orphaned:[],restored:[],added:[],conflicts:[],transfer_suggestions:[],dropped_programs:[]};
  const newActs=new Map(newPkg.activities.map(a=>[a.id,a])),oldActs=new Map((prevPkg?.activities||[]).map(a=>[a.id,a]));
  out.orphaned=out.orphaned||{};
  for(const [id,entry] of Object.entries(state.activities||{})){
    if(newActs.has(id)){
      report.kept.push(id);
      const o=oldActs.get(id),n=newActs.get(id);
      if(o&&['done','skipped'].includes(entry.status)&&(o.priority!==n.priority||o.deadline_id!==n.deadline_id||JSON.stringify(o.depends_on||[])!==JSON.stringify(n.depends_on||[])||o.day_id!==n.day_id))
        report.conflicts.push({id,status:entry.status,why:'activity changed materially after it was marked'});
    }else{
      out.orphaned[id]={status:entry.status,at:entry.at,reason:action==='rollback'?'removed_by_rollback':'removed_by_import',package_revision:newPkg.revision};
      delete out.activities[id];report.orphaned.push(id);
    }
  }
  for(const [id,entry] of Object.entries(state.orphaned||{})){
    if(newActs.has(id)&&!out.activities[id]){out.activities[id]={status:entry.status,at:entry.at};delete out.orphaned[id];report.restored.push(id);}
  }
  for(const a of newPkg.activities){
    if(!out.activities[a.id]&&!report.restored.includes(a.id))report.added.push(a.id);
    for(const old of a.replaces||[]){
      const e=state.activities?.[old]||state.orphaned?.[old];
      if(e&&!state.activities?.[a.id])report.transfer_suggestions.push({from:old,to:a.id,status:e.status});
    }
  }
  const progIds=new Set((newPkg.programs||[]).map(p=>p.id));
  for(const [day,prog] of Object.entries(out.active_program||{}))if(!progIds.has(prog)){delete out.active_program[day];report.dropped_programs.push(day);}
  out.package_revision=newPkg.revision;out.updated_at=now;
  out.import_history=[...(state.import_history||[]),{action,revision:newPkg.revision,imported_at:now,sha256:sha256||'0'.repeat(64)}].slice(-20);
  return {state:out,report};
}
