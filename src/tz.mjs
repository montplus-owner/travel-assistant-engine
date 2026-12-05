// Zone helpers shared by validator and engine. Pure functions.
const cache=new Map();
function fmt(tz){let f=cache.get(tz);if(!f){f=new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});cache.set(tz,f);}return f;}
export function isValidZone(tz){
  if(typeof tz!=='string'||!/^[A-Za-z_]+(\/[A-Za-z_+\-0-9]+){0,2}$/.test(tz))return false;
  try{fmt(tz);return true;}catch{return false;}
}
export function isRealDate(s){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||'');if(!m)return false;
  return new Date(Date.UTC(+m[1],+m[2]-1,+m[3])).toISOString().slice(0,10)===s;
}
function wallAsUtc(epoch,tz){
  const p=Object.fromEntries(fmt(tz).formatToParts(new Date(epoch)).map(x=>[x.type,x.value]));
  return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
}
/** Instant (epoch ms) for a wall time in a zone; null when zone/date/time is invalid. Ambiguous DST times resolve to the earlier instant. */
export function wallToEpoch(date,hhmm,tz){
  if(!isRealDate(date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm||'')||!isValidZone(tz))return null;
  const [y,mo,d]=date.split('-').map(Number),[h,mi]=hhmm.split(':').map(Number);
  const wall=Date.UTC(y,mo-1,d,h,mi);
  let guess=wall-(wallAsUtc(wall,tz)-wall);
  guess=wall-(wallAsUtc(guess,tz)-guess);
  return guess;
}
