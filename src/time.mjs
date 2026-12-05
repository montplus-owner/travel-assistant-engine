// Time model (draft 3). Pure functions; no DOM; no trip-specific knowledge.
// Everything is computed on instants (zone basis) or on a ship pseudo-timeline (ship_manual basis); the two are never mixed.
// The device clock is never an implicit truth: anchors can override it, and a detected clock jump disables countdowns.
import {wallToEpoch,isValidZone,isRealDate} from './tz.mjs';
const fmtCache=new Map();
function fmt(tz){let f=fmtCache.get(tz);if(!f){f=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});fmtCache.set(tz,f);}return f;}
export const toMinutes=s=>{const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(s||'');return m?Number(m[1])*60+Number(m[2]):null;};
export const minutesToHHMM=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
export function wallClock(epochMs,tz){
  if(!Number.isFinite(epochMs)||!isValidZone(tz))return null;
  const p=Object.fromEntries(fmt(tz).formatToParts(new Date(epochMs)).map(x=>[x.type,x.value]));
  return {date:`${p.year}-${p.month}-${p.day}`,minute:Number(p.hour)*60+Number(p.minute)};
}
export const ANCHOR_MAX_MS=12*3600e3, MISMATCH_MS=5*60e3, SKEW_MAX_MS=5*60e3;
export const POLICY_DEFAULTS={live_signal_max_age_min:60,travel_estimate_max_age_min:30,family_energy_max_age_min:180,check_max_age_min:120};
export const policyOf=pkg=>({...POLICY_DEFAULTS,...(pkg.signal_policy||{})});

const pseudo=(date,minute)=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date||'');return m&&isRealDate(date)?Date.UTC(+m[1],+m[2]-1,+m[3])+minute*60000:null;};
/** Anchor -> current instant on its own timeline, or {invalid}. zone anchors yield a real instant, ship anchors a pseudo-instant.
 *  Limitation: a DST change inside the 12 h validity window is not modeled for ship anchors. */
export function anchorNow(anchor,nowMs,tz){
  const m=/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(anchor?.wall||'');
  if(!m||!Number.isFinite(anchor.confirmed_epoch_ms)||!Number.isFinite(nowMs))return {invalid:'bad'};
  const hhmm=`${m[2]}:${m[3]}`;
  const base=tz?wallToEpoch(m[1],hhmm,tz):pseudo(m[1],Number(m[2])*60+Number(m[3]));
  if(base===null)return {invalid:'bad'};
  const delta=nowMs-anchor.confirmed_epoch_ms;
  if(delta<0)return {invalid:'rolled_back'};
  if(delta>ANCHOR_MAX_MS)return {invalid:'expired'};
  return {instant:base+delta};
}
/** Current moment on a basis: {instant,warnings}. instant=null => no countdown (unknown time), never a guess.
 *  skewMs (optional) = (Date.now drift) - (monotonic drift) since app start; a jump > 5 min means the device clock changed. */
export function nowOn({basis,tz},nowMs,state,skewMs=0){
  const warnings=[];
  if(Math.abs(skewMs)>SKEW_MAX_MS){return {instant:null,warnings:['device_clock_jumped']};}
  const anchors=state?.time_anchors||{};
  if(basis==='ship_manual'){
    if(anchors.ship&&Number.isFinite(state?.ship_time_change_epoch_ms)&&anchors.ship.confirmed_epoch_ms<state.ship_time_change_epoch_ms)
      return {instant:null,warnings:['ship_time_reconfirm_needed']}; // armator changed ship time after this anchor: it is void
    const r=anchorNow(anchors.ship,nowMs,null);
    if(r.instant!==undefined)return {instant:r.instant,warnings};
    warnings.push(!anchors.ship?'ship_time_unknown':r.invalid==='rolled_back'?'device_clock_rolled_back':'ship_time_expired');
    return {instant:null,warnings};
  }
  if(!tz||!isValidZone(tz))return {instant:null,warnings:['zone_unknown']};
  const a=anchors[tz];
  if(a){
    const r=anchorNow(a,nowMs,tz);
    if(r.instant!==undefined){if(Math.abs(r.instant-nowMs)>MISMATCH_MS)warnings.push('device_clock_mismatch');return {instant:r.instant,warnings};}
    if(r.invalid==='rolled_back'){return {instant:null,warnings:['device_clock_rolled_back']};}
  }
  return {instant:nowMs,warnings};
}
/** Display clock {date,minute} for an instant on a basis (ship pseudo-instants render as UTC fields). */
export function clockAt(instant,basis,tz){
  if(instant===null||instant===undefined)return null;
  if(basis==='ship_manual'){const t=new Date(instant);return {date:t.toISOString().slice(0,10),minute:t.getUTCHours()*60+t.getUTCMinutes()};}
  return wallClock(instant,tz);
}
export const stageBasis=(stage,day)=>stage?.time_basis==='ship_manual'?{basis:'ship_manual'}:stage?.time_basis==='zone'?{basis:'zone',tz:stage.timezone||day.timezone}:{basis:stage?.time_basis||'none'};
/** Clock for a stage (kept for display): {clock,instant,warnings}. device_local uses deviceZone. */
export function resolveClock(stage,day,nowMs,state,deviceZone,skewMs=0){
  if(!stage)return {clock:null,instant:null,warnings:[]};
  let b=stageBasis(stage,day);
  if(stage.time_basis==='device_local')b=deviceZone?{basis:'zone',tz:deviceZone}:{basis:'none'};
  if(b.basis==='none')return {clock:null,instant:null,warnings:stage.time_basis==='device_local'?['zone_unknown']:[]};
  const r=nowOn(b,nowMs,state,skewMs);
  return {clock:clockAt(r.instant,b.basis,b.tz),instant:r.instant,warnings:r.warnings};
}

/** Which package day is "today". Never picks arbitrarily: several matches => ambiguous unless the user chose (state.current_day_id).
 *  opts: {overrideDate (preview), state}. */
export function selectDay(pkg,nowMs,opts={}){
  const {overrideDate,state}=opts;
  const matches=pkg.days.filter(d=>wallClock(nowMs,d.timezone)?.date===d.date);
  const chosen=state?.current_day_id?pkg.days.find(d=>d.id===state.current_day_id):null;
  if(overrideDate){const day=pkg.days.find(d=>d.date===overrideDate)||null;
    if(day)return {day,mode:matches.some(m=>m.id===day.id)?'today':'preview',candidates:matches};}
  if(matches.length===1)return {day:matches[0],mode:'today',candidates:matches};
  if(matches.length>1){
    if(chosen&&matches.some(m=>m.id===chosen.id))return {day:chosen,mode:'today',candidates:matches};
    return {day:null,mode:'ambiguous',candidates:matches};
  }
  if(chosen)return {day:chosen,mode:'manual',candidates:[]}; // user corrected the day; clock matches no day
  return {day:null,mode:'outside',candidates:[]};
}

const claimOf=d=>d.kind==='plan_target'?'plan_target':d.time===undefined?'official_unknown_time':d.confirmed?'official_confirmed':'official_unconfirmed';
const revOk=(entryRev,obj)=>(entryRev??1)===(obj?.rev??1);
/** Deadline timeline position: {basis,t} (instant or ship pseudo-instant) for a wall time. */
function instantFor(deadline,time,date,day,stage,tzOverride){
  const basis=deadline.basis||'zone';
  if(basis==='ship_manual')return {basis,t:pseudo(date,toMinutes(time))};
  const tz=tzOverride||deadline.timezone||stage?.timezone||day.timezone;
  const e=wallToEpoch(date,time,tz);return {basis,t:e,tz};
}
/**
 * Status of one deadline: null (not applicable now / not actionable) or
 * {state:'needs_check',reason,...} | {state:'countdown',...}. ctx={pkg,day,nowMs,state,phase,deviceZone,skewMs}.
 * effective target = earlier of (explicit plan target) and (earliest known official time, incl. manual earlier confirmation, minus buffer ONCE);
 * unknown/unconfirmed official keeps the explicit plan target with a warning. warn_min only sets the alert level (not subtracted).
 */
export function deadlineStatus(deadline,ctx){
  const {pkg,state,phase}=ctx;
  const day=pkg.days.find(d=>d.id===deadline.day_id)||ctx.day;
  const stage=pkg.stages.find(s=>s.id===deadline.stage_id)||null;
  const phases=deadline.applies_in_phases;
  const applies=!phases?.length?'yes':phase===undefined||phase===''?'unknown_phase':phases.includes(phase)?'yes':'no';
  if(applies==='no')return null;
  const date=deadline.date||day.date,basis=deadline.basis||'zone';
  const base={id:deadline.id,label:deadline.label,kind:deadline.kind,claim:claimOf(deadline),applies,time_role:deadline.time_role||(deadline.kind==='official'?'final_arrival':'target')};
  const warnings=[];
  const tzOf=(d,st,dy)=>d.timezone||st?.timezone||dy.timezone;
  const manualFor=(off)=>{ // manual earlier confirmation for an official deadline; stale entries are ignored
    const m=state?.manual_deadlines?.[off.id];if(!m)return null;
    const offStage=pkg.stages.find(s=>s.id===off.stage_id)||null,offDay=pkg.days.find(d=>d.id===off.day_id)||day;
    if(!revOk(m.rev,off)){warnings.push('manual_confirmation_stale');return null;}
    if(m.basis!==(off.basis||'zone')){warnings.push('manual_basis_mismatch');return null;}
    if((off.basis||'zone')==='ship_manual'&&Number.isFinite(state?.ship_time_change_epoch_ms)&&Date.parse(m.confirmed_at)<state.ship_time_change_epoch_ms){warnings.push('reconfirm_after_ship_time_change');return {stale:true};}
    const dt=m.date||off.date||offDay.date;
    const pos=instantFor(off,m.time,dt,offDay,offStage,m.timezone);return pos.t===null?null:pos;
  };
  const officialPos=(off)=>{ // earliest known position of an official deadline (package time and manual), or null
    const offStage=pkg.stages.find(s=>s.id===off.stage_id)||null,offDay=pkg.days.find(d=>d.id===off.day_id)||day;
    let best=null;
    if(off.time){const p=instantFor(off,off.time,off.date||offDay.date,offDay,offStage);if(p.t!==null)best=p;}
    const man=manualFor(off);
    if(man?.stale)return {stale:true};
    if(man&&(best===null||man.t<best.t)){best={...man,via:'manual'};}
    return best;
  };
  let target=null,via=null,shortened=false,planT=null;
  if(deadline.kind==='official'){
    const p=officialPos(deadline);
    if(p?.stale)return {...base,state:'needs_check',reason:'reconfirm_after_ship_time_change',warnings};
    if(p){target=p.t;via=p.via||'official';
      if(p.via==='manual'&&deadline.time){const pk=instantFor(deadline,deadline.time,date,day,stage);shortened=pk.t!==null&&p.t<pk.t;}}
  }else{
    if(deadline.time){const p=instantFor(deadline,deadline.time,date,day,stage);if(p.t!==null){planT=p.t;target=p.t;via='plan';}}
    const off=deadline.relates_to?pkg.deadlines.find(x=>x.id===deadline.relates_to&&x.kind==='official'):null;
    if(off){
      if((off.basis||'zone')!==basis){warnings.push('official_basis_mismatch');}
      else{
        const p=officialPos(off);
        if(p?.stale){warnings.push('reconfirm_after_ship_time_change');}
        else if(p){const safe=p.t-(deadline.buffer_min||0)*60000;
          const pkgOff=off.time?instantFor(off,off.time,off.date||(pkg.days.find(d=>d.id===off.day_id)||day).date,pkg.days.find(d=>d.id===off.day_id)||day,pkg.stages.find(s=>s.id===off.stage_id)||null):null;
          if(target===null||safe<target){target=safe;via=p.via==='manual'?'manual':'official';}
          const pkgSafe=pkgOff&&pkgOff.t!==null?pkgOff.t-(deadline.buffer_min||0)*60000:Infinity;
          shortened=p.via==='manual'&&safe<Math.min(planT??Infinity,pkgSafe);
          if(!off.confirmed&&p.via!=='manual')warnings.push('official_unconfirmed');
        }else warnings.push('official_needs_confirmation'); // unknown official time: explicit plan target stays, flagged
      }
    }
  }
  if(target===null)return {...base,state:'needs_check',reason:'time_unknown',warnings};
  const tzNow=basis==='ship_manual'?undefined:tzOf(deadline,stage,day);
  const now=nowOn({basis,tz:tzNow},ctx.nowMs,state,ctx.skewMs||0);
  warnings.push(...now.warnings);
  if(now.instant===null)return {...base,state:'needs_check',reason:'clock_unknown',target_instant:target,warnings};
  const remaining=Math.floor((target-now.instant)/60000);
  if(remaining>24*60||remaining<-12*60)return null; // not actionable now
  const warn=deadline.warn_min??60;
  const level=remaining<0?'passed':remaining<=warn?'critical':remaining<=Math.max(180,3*warn)?'soon':'ok';
  return {...base,state:'countdown',target_instant:target,remaining,level,shortened,via,buffer_min:deadline.buffer_min||0,warn_min:warn,warnings};
}
