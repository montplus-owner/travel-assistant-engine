// Next Action and Plan B selection (draft 2). Recommendations only: nothing here changes status, plan or program.
import {toMinutes,deadlineStatus,resolveClock} from './time.mjs';
export const statusOf=(state,id)=>state?.activities?.[id]?.status||'pending';
const OPEN=new Set(['pending','in_progress']);

/** Tri-state: true | false | 'unknown' */
function condition(c,ctx){
  switch(c.type){
    case 'phase_is':return ctx.phase===undefined||ctx.phase===''?'unknown':ctx.phase===c.phase;
    case 'phase_not':return ctx.phase===undefined||ctx.phase===''?'unknown':ctx.phase!==c.phase;
    case 'remaining_min_at_least':return ctx.remaining===undefined?'unknown':ctx.remaining>=c.minutes;
    case 'user_flag':return ctx.state?.user_flags?.[c.flag]===undefined?'unknown':!!ctx.state.user_flags[c.flag];
    case 'live_check':{const v=c.flag?ctx.state?.user_flags?.[c.flag]:undefined;return v===undefined?'unknown':!!v;}
    default:return 'unknown';
  }
}
const all3=rs=>rs.includes(false)?false:rs.includes('unknown')?'unknown':true;

export function deadlineStatuses(ctx){
  return ctx.pkg.deadlines?.filter(d=>d.day_id===ctx.day.id).map(d=>deadlineStatus(d,ctx)).filter(Boolean)||[];
}
/** Activities visible for the day: those outside any program plus the active (default: main) program. */
export function visibleActivities(pkg,day,state){
  const progs=(pkg.programs||[]).filter(p=>p.day_id===day.id);
  const inAny=new Set(progs.flatMap(p=>p.activity_ids));
  const chosen=progs.find(p=>p.id===state?.active_program?.[day.id])||progs.find(p=>p.kind==='main');
  const keep=new Set(chosen?.activity_ids||[]);
  return pkg.activities.filter(a=>a.day_id===day.id&&(!inAny.has(a.id)||keep.has(a.id)));
}

/** ctx: {pkg,day,nowMs,state,phase,deviceZone}. */
export function nextAction(ctx){
  const {pkg,day,state,phase}=ctx;
  const statuses=deadlineStatuses(ctx);
  const alerts=statuses.filter(s=>s.state==='needs_check');
  const counting=statuses.filter(s=>s.state==='countdown');
  const urgent=counting.filter(s=>s.level==='critical'||s.level==='passed').sort((a,b)=>a.remaining-b.remaining)[0];
  if(urgent)return {type:'deadline',deadline:urgent,suggest_plan_b:true,alerts,note:'Najpierw termin krytyczny. To rekomendacja, nic nie zmieniono.'};
  const acts=visibleActivities(pkg,day,state).sort((a,b)=>(a.order??1e9)-(b.order??1e9)||(toMinutes(a.start)??1e9)-(toMinutes(b.start)??1e9));
  const open=acts.filter(a=>OPEN.has(statusOf(state,a.id)));
  if(!open.length)return {type:'all_done',alerts};
  const blocked=[];let firstCheck=null,firstReady=null;
  for(const a of open){
    const unmet=[...(a.depends_on||[]).filter(id=>statusOf(state,id)!=='done'),...(a.depends_on_settled||[]).filter(id=>!['done','skipped'].includes(statusOf(state,id)))];
    if(unmet.length){blocked.push({id:a.id,reason:'depends_on',on:unmet});continue;}
    const remaining=counting.find(s=>s.id===a.deadline_id)?.remaining;
    const results=(a.conditions||[]).map(c=>({c,r:condition(c,{phase,remaining,state})}));
    const r=all3(results.map(x=>x.r));
    if(r===false){blocked.push({id:a.id,reason:'condition_false'});continue;}
    if(r==='unknown'){if(!firstCheck)firstCheck={activity:a,checks:results.filter(x=>x.r==='unknown').map(x=>x.c)};continue;}
    firstReady=a;break;
  }
  if(firstCheck&&(!firstReady||(acts.indexOf(firstCheck.activity)<acts.indexOf(firstReady))))
    return {type:'needs_check',activity:firstCheck.activity,checks:firstCheck.checks,fallback:firstReady,alerts,note:'Warunek nieznany: sprawdz go, zanim uznasz czynnosc za gotowa.'};
  if(firstReady)return {type:'activity',activity:firstReady,alerts,note:'Pierwsza otwarta pozycja nie jest dowodem aktualnego stanu. Oznacz wykonane czynnosci recznie.'};
  return {type:'blocked',blocked,alerts};
}

const AUTO=new Set(['unknown_stage','time_short','family_energy','live_signal','travel_time']);
function ruleStatus(r,ctx,statuses,trigger,delayMin){
  const w=r.when||{},missing=[];let res=true;
  const fold=v=>{if(v===false)res=false;else if(v==='unknown'&&res!==false)res=res===true?'unknown':res;};
  if(w.phase_in?.length){if(ctx.phase===undefined||ctx.phase===''){missing.push('phase');fold('unknown');}else fold(w.phase_in.includes(ctx.phase));}
  switch(r.trigger){
    case 'unknown_stage':fold(ctx.phase===undefined||ctx.phase==='');
      if(res===true&&w.phase_in?.length)return {status:false,missing:[]}; // phase_in makes no sense without a phase
      break;
    case 'weather':case 'transport':fold(trigger===r.trigger);break;
    case 'delay':{if(trigger!=='delay')fold(false);else if(delayMin===undefined){missing.push('delay');fold('unknown');}else fold(delayMin>=(w.delay_min_at_least??0));break;}
    case 'family_energy':{const e=ctx.state?.family_energy;if(!e){missing.push('family_energy');fold('unknown');}else fold(e.level===w.family_energy_is);break;}
    case 'live_signal':{
      const rs=(w.live_signals||[]).map(s=>{const sig=ctx.state?.live_signals||{};const v=s.source_id?sig[`${s.signal}:${s.source_id}`]??sig[s.signal]:sig[s.signal];
        if(!v){missing.push('live:'+s.signal);return 'unknown';}return v.state==='confirmed';});
      fold(all3(rs));break;}
    case 'travel_time':{
      const route=ctx.pkg.routes?.find(x=>x.id===w.route_id),own=ctx.state?.travel_estimates?.[w.route_id]?.minutes;
      const v=own??(route&&route.est_kind!=='unknown'?route.est_minutes:undefined);
      if(v===undefined){missing.push('travel_estimate:'+w.route_id);fold('unknown');}else fold(v>w.travel_min_over);break;}
    case 'time_short':break;
  }
  if(r.trigger==='time_short'){
    const target=r.relative_to_deadline_id?statuses.find(s=>s.id===r.relative_to_deadline_id):statuses.filter(s=>s.state==='countdown').sort((a,b)=>a.remaining-b.remaining)[0];
    if(!target||target.state!=='countdown'){missing.push('deadline_time');fold('unknown');}
    else if(w.remaining_min_at_most!==undefined)fold(target.remaining<=w.remaining_min_at_most);
  }
  return {status:res,missing};
}
const nCond=r=>Object.keys(r.when||{}).length;
/** Deterministic order: priority desc, day-specific before global, more conditions first, id asc. */
export const ruleOrder=(a,b)=>(b.priority??50)-(a.priority??50)||(b.day_id?1:0)-(a.day_id?1:0)||nCond(b)-nCond(a)||(a.id<b.id?-1:a.id>b.id?1:0);

/** ctx as nextAction; trigger = user-chosen ('weather'|'transport'|'delay'|null); delayMin = user-entered delay. */
export function selectPlanB(ctx,trigger=null,delayMin){
  const statuses=deadlineStatuses(ctx);
  const matches=[],needs_check=[];
  for(const r of (ctx.pkg.plan_b_rules||[]).filter(r=>!r.day_id||r.day_id===ctx.day.id).sort(ruleOrder)){
    const s=ruleStatus(r,ctx,statuses,trigger,delayMin);
    if(s.status===true)matches.push({rule:r,advisory:true});
    else if(s.status==='unknown'&&(AUTO.has(r.trigger)&&r.trigger!=='unknown_stage'||r.trigger===trigger))needs_check.push({rule:r,missing:s.missing,advisory:true});
  }
  return {primary:matches[0]||null,matches,needs_check};
}
export {resolveClock};
