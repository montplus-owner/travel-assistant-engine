// Time model (draft 2). Pure functions, no DOM, no trip-specific knowledge.
// The device clock is never an implicit source of truth: every clock comes from a stage basis or a manual anchor.
const fmtCache=new Map();
function fmt(tz){let f=fmtCache.get(tz);if(!f){f=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});fmtCache.set(tz,f);}return f;}
export const toMinutes=s=>{const m=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(s||'');return m?Number(m[1])*60+Number(m[2]):null;};
export const minutesToHHMM=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
export function wallClock(epochMs,tz){
  if(!Number.isFinite(epochMs))return null;
  try{const p=Object.fromEntries(fmt(tz).formatToParts(new Date(epochMs)).map(x=>[x.type,x.value]));return {date:`${p.year}-${p.month}-${p.day}`,minute:Number(p.hour)*60+Number(p.minute)};}catch{return null;}
}
export const ANCHOR_MAX_MS=12*3600e3, MISMATCH_MIN=5;

/** Clock from a manual anchor {wall:'YYYY-MM-DDTHH:MM', confirmed_epoch_ms}. Returns {clock}|{invalid:'expired'|'rolled_back'|'bad'}.
 *  Limitation: elapsed time is added to the confirmed wall time, so a DST change inside the 12 h window is not modeled. */
export function anchorClock(anchor,nowMs){
  const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(anchor?.wall||'');
  if(!m||!Number.isFinite(anchor.confirmed_epoch_ms)||!Number.isFinite(nowMs))return {invalid:'bad'};
  const [y,mo,d,h,mi]=m.slice(1).map(Number),wall=Date.UTC(y,mo-1,d,h,mi);
  if(new Date(wall).toISOString().slice(0,16)!==anchor.wall)return {invalid:'bad'};
  const delta=nowMs-anchor.confirmed_epoch_ms;
  if(delta<0)return {invalid:'rolled_back'};
  if(delta>ANCHOR_MAX_MS)return {invalid:'expired'};
  const t=new Date(wall+delta);
  return {clock:{date:t.toISOString().slice(0,10),minute:t.getUTCHours()*60+t.getUTCMinutes()}};
}

/** Which package day is "today", by each day's own zone (not the phone's date). */
export function selectDay(pkg,nowMs,overrideDate){
  const today=pkg.days.find(d=>wallClock(nowMs,d.timezone)?.date===d.date)||null;
  if(overrideDate){const day=pkg.days.find(d=>d.date===overrideDate)||null;if(day)return {day,mode:today&&today.id===day.id?'today':'preview'};}
  return today?{day:today,mode:'today'}:{day:null,mode:'outside'};
}

/** Clock for a stage. Returns {clock, warnings[]}; clock=null when the basis is unknown (no countdown, never a guess). */
export function resolveClock(stage,day,nowMs,state,deviceZone){
  const warnings=[];
  if(!stage)return {clock:null,warnings};
  const anchors=state?.time_anchors||{};
  if(stage.time_basis==='ship_manual'){
    const r=anchorClock(anchors.ship,nowMs);
    if(r.clock)return {clock:r.clock,warnings};
    if(anchors.ship)warnings.push(r.invalid==='rolled_back'?'device_clock_rolled_back':'ship_time_expired');else warnings.push('ship_time_unknown');
    return {clock:null,warnings};
  }
  if(stage.time_basis==='zone'||stage.time_basis==='device_local'){
    const tz=stage.time_basis==='zone'?(stage.timezone||day.timezone):deviceZone;
    if(!tz)return {clock:null,warnings:['zone_unknown']};
    const dev=wallClock(nowMs,tz),a=anchors[tz];
    if(a){
      const r=anchorClock(a,nowMs);
      if(r.clock){
        if(dev&&(dev.date!==r.clock.date||Math.abs(dev.minute-r.clock.minute)>MISMATCH_MIN))warnings.push('device_clock_mismatch');
        return {clock:r.clock,warnings};
      }
      if(r.invalid==='rolled_back'){warnings.push('device_clock_rolled_back');return {clock:null,warnings};}
    }
    return {clock:dev,warnings};
  }
  return {clock:null,warnings};
}

const claimOf=d=>d.kind==='plan_target'?'plan_target':d.time===undefined?'official_unknown_time':d.confirmed?'official_confirmed':'official_unconfirmed';
/**
 * Status of one deadline: null (not applicable now) or
 * {state:'needs_check',reason} | {state:'countdown',...}. Pure; ctx = {pkg,day,nowMs,state,phase,deviceZone}.
 * - official without time: needs_check (no fake countdown); an unconfirmed official stays official (never turned into a plan target).
 * - plan_target relates_to an official: safe target = official effective time - buffer, buffer subtracted once.
 * - manual earlier time for an official (state.manual_deadlines) shortens, never extends, and never edits the package evidence.
 */
export function deadlineStatus(deadline,ctx){
  const {pkg,day,nowMs,state,phase,deviceZone}=ctx;
  const stage=pkg.stages.find(s=>s.id===deadline.stage_id)||null;
  const phases=deadline.applies_in_phases;
  const applies=!phases?.length?'yes':phase===undefined||phase===''?'unknown_phase':phases.includes(phase)?'yes':'no';
  if(applies==='no')return null;
  const date=deadline.date||day.date;
  const base={id:deadline.id,label:deadline.label,kind:deadline.kind,claim:claimOf(deadline),applies,time_role:deadline.time_role||(deadline.kind==='official'?'final_arrival':'target')};
  // clock for this deadline
  let clock=null,warnings=[];
  if(deadline.basis==='ship_manual'){({clock,warnings}=resolveClock({time_basis:'ship_manual'},day,nowMs,state,deviceZone));}
  else if(deadline.timezone){clock=wallClock(nowMs,deadline.timezone);}
  else ({clock,warnings}=resolveClock(stage||{time_basis:'zone',timezone:day.timezone},day,nowMs,state,deviceZone));
  // effective time in minutes
  const manualFor=id=>{const m=state?.manual_deadlines?.[id];return m&&(m.date||date)===date?{min:toMinutes(m.time),m}:null;};
  const offOf=id=>pkg.deadlines.find(x=>x.id===id&&x.kind==='official');
  let target=toMinutes(deadline.time),shortened=false,via=null;
  if(deadline.kind==='official'){
    const man=manualFor(deadline.id);
    if(man&&man.min!==null){if(target===null||man.min<target){shortened=target!==null;target=man.min;via='manual';}}
  }else if(deadline.relates_to){
    const off=offOf(deadline.relates_to);
    if(off){
      const pkgOff=toMinutes(off.time);let offEff=pkgOff;const man=manualFor(off.id);
      if(man&&man.min!==null&&(offEff===null||man.min<offEff)){offEff=man.min;via='manual';}
      if(offEff!==null){const safe=Math.max(0,offEff-(deadline.buffer_min||0)),pkgSafe=pkgOff===null?null:Math.max(0,pkgOff-(deadline.buffer_min||0));
        const baseline=[target,pkgSafe].filter(x=>x!==null).reduce((a,b)=>Math.min(a,b),Infinity);
        if(target===null||safe<target){target=safe;via=via||'official';}
        shortened=via==='manual'&&baseline!==Infinity&&target<baseline;}
    }
  }
  if(target===null)return {...base,state:'needs_check',reason:'time_unknown',warnings};
  if(!clock)return {...base,state:'needs_check',reason:'clock_unknown',effective_target:target,warnings};
  if(clock.date!==date)return null;
  const remaining=target-clock.minute,buffer=deadline.buffer_min||0;
  const level=remaining<0?'passed':remaining<=Math.max(60,buffer)?'critical':remaining<=180?'soon':'ok';
  return {...base,state:'countdown',effective_target:target,remaining,level,shortened,via,buffer_min:buffer,warnings};
}
