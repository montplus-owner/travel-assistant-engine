// Next Action, Plan B and Emergency selection (draft 3). Recommendations only: nothing here changes status, plan or program.
// Data freshness/scope rule: a signal that is stale, from another day, or for another revision of its subject is UNKNOWN, never true/false.
import {toMinutes,deadlineStatus,resolveClock,policyOf} from './time.mjs';
export const statusOf=(state,id)=>state?.activities?.[id]?.status||'pending';
const OPEN=new Set(['pending','in_progress']);
const noPhase=p=>p===undefined||p===null||p==='';

// ---------- freshness / scope ----------
/** Entry age check against nowMs. Future-dated entries (> 5 min) and unparsable stamps are not fresh. */
export function fresh(at,nowMs,maxAgeMin){
  const t=Date.parse(at);
  if(!Number.isFinite(t)||!Number.isFinite(nowMs))return false;
  const age=nowMs-t;
  return age>=-5*60e3&&age<=maxAgeMin*60e3;
}
const sameRev=(entryRev,subject)=>(entryRev??1)===(subject?.rev??1);
/** Scoped signal value: {value,why}. why!=='' => value is undefined (UNKNOWN). */
function readEntry(entry,ctx,maxAge,subject){
  if(!entry)return {why:'missing'};
  if(entry.day_id!==undefined&&entry.day_id!==ctx.day.id)return {why:'other_day'};
  if(entry.day_id===undefined&&subject===undefined)return {why:'scope_unknown'};
  if(!fresh(entry.at,ctx.nowMs,maxAge))return {why:'stale'};
  if(subject&&!sameRev(entry.rev,subject))return {why:'stale_revision'};
  return {entry,why:''};
}
/** Result of a check (checks[]): 'met' | 'unmet' | 'unknown' (+why). Only an explicit, fresh, same-revision result decides. */
export function checkState(checkId,ctx){
  const chk=ctx.pkg.checks?.find(c=>c.id===checkId);
  if(!chk)return {result:'unknown',why:'no_such_check'};
  const e=ctx.state?.check_results?.[checkId];
  if(!e)return {result:'unknown',why:'missing'};
  if(!sameRev(e.rev,chk))return {result:'unknown',why:'stale_revision'};
  const max=chk.max_age_min??policyOf(ctx.pkg).check_max_age_min;
  if(!fresh(e.at,ctx.nowMs,max))return {result:'unknown',why:'stale'};
  return {result:['met','unmet'].includes(e.result)?e.result:'unknown',why:''};
}
const triOf=r=>r==='met'?true:r==='unmet'?false:'unknown';

// ---------- deadlines ----------
/** A deadline is closed only by real completion: every activity bound to it (deadline_id) is done. Elapsed time never closes it;
 *  skipped does not close it; a deadline protecting several activities stays open until all are done.
 *  A plan target without own activities that relates to an official deadline follows that deadline. */
export function deadlineClosed(id,ctx,seen=new Set()){
  if(seen.has(id))return false;seen.add(id);
  const d=ctx.pkg.deadlines?.find(x=>x.id===id);if(!d)return false;
  const linked=ctx.pkg.activities.filter(a=>a.deadline_id===id);
  if(linked.length)return linked.every(a=>statusOf(ctx.state,a.id)==='done');
  return d.relates_to?deadlineClosed(d.relates_to,ctx,seen):false;
}
export function deadlineStatuses(ctx){
  return ctx.pkg.deadlines?.filter(d=>d.day_id===ctx.day.id&&!deadlineClosed(d.id,ctx)).map(d=>deadlineStatus(d,ctx)).filter(Boolean)||[];
}
/** Status of one deadline by id (any day): null, {state:'closed'} or a deadlineStatus result. */
export function statusOfDeadline(id,ctx){
  const d=ctx.pkg.deadlines?.find(x=>x.id===id);
  if(!d)return null;
  return deadlineClosed(id,ctx)?{id,state:'closed'}:deadlineStatus(d,ctx);
}

// ---------- programs ----------
export function activeProgram(pkg,day,state){
  const progs=(pkg.programs||[]).filter(p=>p.day_id===day.id);
  const main=progs.find(p=>p.kind==='main')||null;
  const ch=state?.active_program?.[day.id];
  if(!ch)return {program:main,stale:false};
  const p=progs.find(x=>x.id===ch.program_id);
  if(!p||!sameRev(ch.rev,p))return {program:main,stale:true}; // choice refers to something that no longer means the same: fall back, say so
  return {program:p,stale:false};
}
/** Activities visible for the day: those outside any program plus the active (default: main) program. */
export function visibleActivities(pkg,day,state){
  const progs=(pkg.programs||[]).filter(p=>p.day_id===day.id);
  const inAny=new Set(progs.flatMap(p=>p.activity_ids));
  const keep=new Set(activeProgram(pkg,day,state).program?.activity_ids||[]);
  return pkg.activities.filter(a=>a.day_id===day.id&&(!inAny.has(a.id)||keep.has(a.id)));
}
/** Is a program admissible? Blocking requirement checks of its activities must be met. Text alone never decides. */
export function programAdmissibility(pkg,program,ctx){
  const blockers=[];let unknown=false;
  const ids=new Set(program.activity_ids);
  for(const a of pkg.activities.filter(x=>ids.has(x.id)))
    for(const r of a.requirements||[]){
      if(!r.blocking)continue;
      const s=checkState(r.check_id,ctx);
      if(s.result==='unmet')blockers.push({activity_id:a.id,check_id:r.check_id,result:'unmet'});
      else if(s.result==='unknown'){unknown=true;blockers.push({activity_id:a.id,check_id:r.check_id,result:'unknown',why:s.why});}
    }
  const unmet=blockers.some(b=>b.result==='unmet');
  return {admissible:unmet?false:unknown?'unknown':true,blockers};
}

// ---------- conditions ----------
/** Tri-state: true | false | 'unknown'. cx={ctx,activity,phase}. */
function condition(c,cx){
  const {ctx,activity}=cx;
  switch(c.type){
    case 'phase_is':return noPhase(ctx.phase)?'unknown':ctx.phase===c.phase;
    case 'phase_not':return noPhase(ctx.phase)?'unknown':ctx.phase!==c.phase;
    case 'remaining_min_at_least':{
      const id=c.deadline_id||activity?.deadline_id;
      const s=id?statusOfDeadline(id,ctx):null;
      return s?.state==='countdown'?s.remaining>=c.minutes:'unknown';
    }
    case 'user_flag':return ctx.state?.user_flags?.[c.flag]===undefined?'unknown':!!ctx.state.user_flags[c.flag];
    case 'live_check':return c.check_id?triOf(checkState(c.check_id,ctx).result):'unknown'; // bound to a result; a bare label decides nothing
    default:return 'unknown';
  }
}
const all3=rs=>rs.includes(false)?false:rs.includes('unknown')?'unknown':true;

// ---------- Next Action ----------
/** ctx: {pkg,day,nowMs,state,phase,deviceZone,skewMs}. */
export function nextAction(ctx){
  const {pkg,day,state}=ctx;
  const statuses=deadlineStatuses(ctx);
  const alerts=statuses.filter(s=>s.state==='needs_check');
  const counting=statuses.filter(s=>s.state==='countdown');
  const ap=activeProgram(pkg,day,state);
  const notes=ap.stale?['program_choice_stale']:[];
  const urgent=counting.filter(s=>s.level==='critical'||s.level==='passed').sort((a,b)=>a.remaining-b.remaining)[0];
  if(urgent)return {type:'deadline',deadline:urgent,suggest_plan_b:true,alerts,notes,note:'Najpierw termin krytyczny. To rekomendacja, nic nie zmieniono.'};
  const acts=visibleActivities(pkg,day,state).sort((a,b)=>(a.order??1e9)-(b.order??1e9)||(toMinutes(a.start)??1e9)-(toMinutes(b.start)??1e9));
  const visible=new Set(acts.map(a=>a.id));
  const open=acts.filter(a=>OPEN.has(statusOf(state,a.id)));
  if(!open.length)return {type:'all_done',alerts,notes};
  const blocked=[];let firstCheck=null,firstReady=null;
  for(const a of open){
    // a dependency on something absent from the chosen variant neither blocks nor auto-skips: it is ignored (and reported)
    // only a SAME-DAY activity missing from the chosen variant is ignored; a dependency on another day is always honored
    const absent=id=>!visible.has(id)&&pkg.activities.find(x=>x.id===id)?.day_id===day.id;
    const dep=ids=>ids.filter(id=>!absent(id)),ign=[...(a.depends_on||[]),...(a.depends_on_settled||[])].filter(absent);
    const unmet=[...dep(a.depends_on||[]).filter(id=>statusOf(state,id)!=='done'),...dep(a.depends_on_settled||[]).filter(id=>!['done','skipped'].includes(statusOf(state,id)))];
    if(unmet.length){blocked.push({id:a.id,reason:'depends_on',on:unmet});continue;}
    const results=[];
    for(const c of a.conditions||[])results.push({c,r:condition(c,{ctx,activity:a})});
    for(const rq of a.requirements||[]){
      if(!rq.blocking)continue;
      const s=checkState(rq.check_id,ctx);
      results.push({c:{type:'requirement',check_id:rq.check_id,label:rq.text,why:s.why},r:triOf(s.result)});
    }
    const r=all3(results.map(x=>x.r));
    if(r===false){blocked.push({id:a.id,reason:results.some(x=>x.c.type==='requirement'&&x.r===false)?'requirement_unmet':'condition_false'});continue;}
    if(r==='unknown'){if(!firstCheck)firstCheck={activity:a,checks:results.filter(x=>x.r==='unknown').map(x=>x.c)};continue;}
    firstReady={activity:a,ignored_dependencies:ign};break;
  }
  const checkWins=firstCheck&&(!firstReady||(acts.indexOf(firstCheck.activity)<acts.indexOf(firstReady.activity)&&(firstCheck.activity.priority==='HARD'||firstReady.activity.priority!=='HARD')));
  if(checkWins)
    return {type:'needs_check',activity:firstCheck.activity,checks:firstCheck.checks,fallback:firstReady?.activity||null,alerts,notes,note:'Warunek nieznany: sprawdz go, zanim uznasz czynnosc za gotowa.'};
  if(firstReady)return {type:'activity',activity:firstReady.activity,ignored_dependencies:firstReady.ignored_dependencies,pending_checks:firstCheck?{activity_id:firstCheck.activity.id,checks:firstCheck.checks}:null,alerts,notes,note:'Pierwsza otwarta pozycja nie jest dowodem aktualnego stanu. Oznacz wykonane czynnosci recznie.'};
  return {type:'blocked',blocked,alerts,notes};
}

// ---------- Plan B ----------
const AUTO=new Set(['unknown_stage','time_short','family_energy','live_signal','travel_time']);
/** Current stage: from the confirmed phase, else the day's only stage, else null (unknown). */
export const currentStage=(pkg,day,phase)=>stageOfPhase(pkg,phase)||(day.stage_ids?.length===1?pkg.stages.find(s=>s.id===day.stage_ids[0])||null:null);
/** All declared conditions take part (AND, tri-state). false anywhere => false; else unknown anywhere => unknown. */
function ruleStatus(r,ctx,trigger,delayMin){
  const w=r.when||{},missing=[];let res=true;
  const fold=v=>{if(v===false)res=false;else if(v==='unknown'&&res!==false)res='unknown';};
  const pol=policyOf(ctx.pkg);
  let estimate=null;
  // trigger gate (user-chosen triggers)
  if(r.trigger==='weather'||r.trigger==='transport')fold(trigger===r.trigger);
  if(r.trigger==='delay')fold(trigger==='delay');
  // stage scope: a rule for another stage never fires, an unknown stage makes it UNKNOWN
  if(r.stage_id){const st=currentStage(ctx.pkg,ctx.day,ctx.phase);
    if(!st){missing.push('stage');fold('unknown');}else fold(st.id===r.stage_id);}
  if(w.phase_in?.length){if(noPhase(ctx.phase)){missing.push('phase');fold('unknown');}else fold(w.phase_in.includes(ctx.phase));}
  if(r.trigger==='unknown_stage'){fold(noPhase(ctx.phase));if(res===true&&w.phase_in?.length)return {status:false,missing:[]};}
  if(w.delay_min_at_least!==undefined){if(delayMin===undefined){missing.push('delay');fold('unknown');}else fold(delayMin>=w.delay_min_at_least);}
  if(w.family_energy_is!==undefined){
    const e=readEntry(ctx.state?.family_energy,ctx,pol.family_energy_max_age_min);
    if(e.why){missing.push('family_energy:'+e.why);fold('unknown');}else fold(e.entry.level===w.family_energy_is);}
  if(w.live_signals?.length){
    const sigs=ctx.state?.live_signals||{};
    const rs=w.live_signals.map(s=>{
      const key=s.source_id?`${s.signal}:${s.source_id}`:s.signal;
      const e=readEntry(sigs[key],ctx,s.max_age_min??pol.live_signal_max_age_min);
      if(e.why){missing.push(`live:${s.signal}:${e.why}`);return 'unknown';}
      const sc=s.scope||'day';
      if(sc==='route'){
        if(e.entry.route_id===undefined){missing.push(`live:${s.signal}:scope_unknown`);return 'unknown';}
        if(e.entry.route_id!==w.route_id){missing.push(`live:${s.signal}:other_route`);return 'unknown';} // evidence about another route says nothing here
      }else if(sc==='stage'){
        if(e.entry.stage_id===undefined){missing.push(`live:${s.signal}:scope_unknown`);return 'unknown';}
        if(e.entry.stage_id!==r.stage_id){missing.push(`live:${s.signal}:other_stage`);return 'unknown';}
      }
      return e.entry.state==='confirmed';});
    fold(all3(rs));}
  if(w.travel_min_over!==undefined){
    const route=ctx.pkg.routes?.find(x=>x.id===w.route_id);
    const ent=ctx.state?.travel_estimates?.[w.route_id];
    const okOwn=ent&&fresh(ent.at,ctx.nowMs,pol.travel_estimate_max_age_min)&&sameRev(ent.rev,route);
    let v;
    if(okOwn)v=ent.minutes;
    else if(w.accept_planning_estimate&&route&&route.est_kind!=='unknown'&&route.est_minutes!==undefined){v=route.est_minutes;estimate='planning';}
    if(v===undefined){missing.push('travel_estimate:'+w.route_id+(ent?(sameRev(ent.rev,route)?':stale':':stale_revision'):''));fold('unknown');}
    else fold(v>w.travel_min_over);
  }
  if(w.remaining_min_at_most!==undefined){
    const target=r.relative_to_deadline_id?statusOfDeadline(r.relative_to_deadline_id,ctx):deadlineStatuses(ctx).filter(s=>s.state==='countdown').sort((a,b)=>a.remaining-b.remaining)[0];
    if(target?.state==='closed')fold(false); // the obligation is already done: no time pressure
    else if(!target||target.state!=='countdown'){missing.push('deadline_time');fold('unknown');}
    else fold(target.remaining<=w.remaining_min_at_most);
  }
  return {status:res,missing,estimate};
}
const nCond=r=>Object.keys(r.when||{}).length;
const cls=r=>r.rank_class==='safety'?0:1;
/** Deterministic order: safety class, priority desc, day-specific before global, more conditions first, id asc. */
export const ruleOrder=(a,b)=>cls(a)-cls(b)||(b.priority??50)-(a.priority??50)||(b.day_id?1:0)-(a.day_id?1:0)||nCond(b)-nCond(a)||(a.id<b.id?-1:a.id>b.id?1:0);

/** ctx as nextAction; trigger = user-chosen ('weather'|'transport'|'delay'|null); delayMin = user-entered delay.
 *  A match that switches to a program that is not admissible (blocking requirement unmet) goes to `rejected`;
 *  one with unknown admissibility stays a match flagged program.admissible='unknown'. One alternate level only. */
export function selectPlanB(ctx,trigger=null,delayMin){
  const matches=[],needs_check=[],rejected=[];
  for(const r of (ctx.pkg.plan_b_rules||[]).filter(r=>!r.day_id||r.day_id===ctx.day.id).sort(ruleOrder)){
    const s=ruleStatus(r,ctx,trigger,delayMin);
    if(s.status===true){
      const pid=r.recommendation?.switch_to_program_id;
      const prog=pid?ctx.pkg.programs?.find(p=>p.id===pid):null;
      const adm=prog?programAdmissibility(ctx.pkg,prog,ctx):null;
      const m={rule:r,advisory:true,...(s.estimate?{planning_estimate:true}:{}),...(adm?{program:{id:pid,admissible:adm.admissible,blockers:adm.blockers}}:{})};
      if(adm&&adm.admissible===false)rejected.push({...m,reason:'program_not_admissible'});else matches.push(m);
    }else if(s.status==='unknown'&&(AUTO.has(r.trigger)&&r.trigger!=='unknown_stage'||r.trigger===trigger))needs_check.push({rule:r,missing:s.missing,advisory:true});
  }
  return {primary:matches[0]||null,matches,needs_check,rejected};
}

// ---------- Emergency ----------
export const stageOfPhase=(pkg,phase)=>noPhase(phase)?null:pkg.stages.find(s=>s.phases?.some(p=>p.id===phase))||null;
/** Emergency entries for a scenario. Never uses GPS and never invents a number.
 *  scope: {stageId?, country?} (explicit user choice wins). If neither the phase, a single-stage day nor an explicit choice
 *  identifies where the person is, returns {type:'needs_choice',options:[...]} instead of any number. */
export function selectEmergency(pkg,day,phase,scenario,scope={}){
  const stage=scope.stageId?pkg.stages.find(s=>s.id===scope.stageId):stageOfPhase(pkg,phase)||(day.stage_ids?.length===1?pkg.stages.find(s=>s.id===day.stage_ids[0]):null);
  const country=scope.country||stage?.country||null;
  const all=(pkg.emergency||[]).filter(e=>e.scenario===scenario);
  const scoped=e=>!!(e.applies_to?.stage_ids?.length||e.applies_to?.country_codes?.length);
  const fits=e=>!scoped(e)||(stage&&e.applies_to.stage_ids?.includes(stage.id))||(country&&e.applies_to.country_codes?.includes(country));
  const withNumbers=all.filter(e=>(e.contacts||[]).some(c=>['emergency_services','police','medical'].includes(c.kind)||c.tel));
  const needsWhere=withNumbers.some(scoped);
  if(!stage&&!country&&needsWhere){
    const options=[...new Set(withNumbers.flatMap(e=>e.applies_to?.country_codes||[]))].sort();
    const stages=[...new Set(withNumbers.flatMap(e=>e.applies_to?.stage_ids||[]))].sort();
    return {type:'needs_choice',scenario,options:{countries:options,stage_ids:stages},note:'Nie wiadomo, gdzie jestes: wybierz kraj lub miejsce. Nie podajemy numeru na zgadywanie.'};
  }
  const items=all.filter(fits);
  return {type:items.length?'matches':'none',scenario,items,stage_id:stage?.id||null,country};
}
export {resolveClock};
