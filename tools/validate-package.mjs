// TRIP_PACKAGE validation: size -> JSON -> forbidden keys -> schema -> semantics -> privacy heuristics.
// Returns {ok, errors}. Error messages never echo package content (may be private).
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {validate} from './schema-lite.mjs';
export const MAX_BYTES=2*1024*1024;
const BAD=new Set(['__proto__','constructor','prototype']);
const SCHEMA=JSON.parse(readFileSync(new URL('../contract/TRIP_PACKAGE_SCHEMA.json',import.meta.url),'utf8'));
export const ENGINE_VERSION='1.0.0';
const cmpVer=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]<y[i]?-1:1;return 0;};

export function semanticErrors(pkg){
  const errs=[];
  const ids=(arr,name)=>{const s=new Set();for(const x of arr||[]){if(s.has(x.id))errs.push(`duplikat id w ${name}`);s.add(x.id);}return s;};
  const stage=ids(pkg.stages,'stages'),day=ids(pkg.days,'days'),act=ids(pkg.activities,'activities'),dl=ids(pkg.deadlines,'deadlines'),
    place=ids(pkg.places,'places'),src=ids(pkg.sources,'sources'),hub=ids(pkg.hub_links,'hub_links');ids(pkg.plan_b_rules,'plan_b_rules');
  const need=(set,id,where)=>{if(id!==undefined&&!set.has(id))errs.push(`brak odwolania w ${where}`);};
  const phases=new Set((pkg.stages||[]).flatMap(s=>(s.phases||[]).map(p=>p.id)));
  const phase=(p,where)=>{if(p!==undefined&&!phases.has(p))errs.push(`nieznana faza w ${where}`);};
  for(const d of pkg.days||[]){d.stage_ids.forEach(s=>need(stage,s,'day '+d.id));
    if(new Date(d.date+'T00:00:00Z').toISOString().slice(0,10)!==d.date)errs.push('niepoprawna data dnia '+d.id);}
  const dates=(pkg.days||[]).map(d=>d.date);if(new Set(dates).size!==dates.length)errs.push('dwa dni z ta sama data');
  for(const a of pkg.activities||[]){
    need(day,a.day_id,'activity '+a.id);need(stage,a.stage_id,'activity '+a.id);need(dl,a.deadline_id,'activity '+a.id);need(place,a.place_id,'activity '+a.id);need(src,a.source_id,'activity '+a.id);
    (a.depends_on||[]).forEach(x=>{need(act,x,'depends_on '+a.id);if(x===a.id)errs.push('czynnosc zalezy od siebie: '+a.id);});
    (a.conditions||[]).forEach(c=>phase(c.phase,'condition '+a.id));
    if(a.start&&a.end&&a.end<=a.start)errs.push('end <= start w '+a.id);
    if(a.time_kind==='official'&&!a.source_id)errs.push('official bez zrodla: '+a.id);
  }
  const g=new Map((pkg.activities||[]).map(a=>[a.id,a.depends_on||[]])),st=new Map();
  const dfs=n=>{if(st.get(n)===1){errs.push('cykl zaleznosci przy '+n);return;}if(st.get(n)===2)return;st.set(n,1);(g.get(n)||[]).forEach(x=>g.has(x)&&dfs(x));st.set(n,2);};[...g.keys()].forEach(dfs);
  for(const d of pkg.deadlines||[]){need(day,d.day_id,'deadline '+d.id);need(stage,d.stage_id,'deadline '+d.id);need(src,d.source_id,'deadline '+d.id);(d.applies_in_phases||[]).forEach(p=>phase(p,'deadline '+d.id));
    if(d.kind==='official'&&d.confirmed&&!d.source_id)errs.push('official+confirmed bez zrodla: '+d.id);}
  const byId=new Map((pkg.activities||[]).map(a=>[a.id,a]));
  for(const r of pkg.plan_b_rules||[]){need(day,r.day_id,'rule '+r.id);need(stage,r.stage_id,'rule '+r.id);const c=r.recommendation;
    const keep=c.keep_activity_ids||[],drop=c.drop_activity_ids||[];
    keep.concat(drop).forEach(x=>need(act,x,'rule '+r.id));(c.protect_deadline_ids||[]).forEach(x=>need(dl,x,'rule '+r.id));need(hub,c.action_link_id,'rule '+r.id);
    (r.when?.phase_in||[]).forEach(p=>phase(p,'rule '+r.id));
    if(keep.some(x=>drop.includes(x)))errs.push('keep i drop zawieraja to samo w '+r.id);
    drop.forEach(x=>{if(byId.get(x)?.priority==='HARD')errs.push(`Plan B ${r.id} odpuszcza czynnosc HARD`);});
  }
  for(const p of pkg.places||[])if((p.lat===undefined)!==(p.lon===undefined))errs.push('lat/lon tylko parami: '+p.id);
  for(const e of pkg.emergency||[])(e.contacts||[]).forEach(c=>need(src,c.source_id,'emergency '+e.id));
  for(const h of pkg.hub_links||[])need(src,h.source_id,'hub '+h.id);
  return errs;
}
export function privacyHeuristics(text){
  const errs=[];
  if(/[\w.+-]+@[\w-]+\.[\w.]+/.test(text))errs.push('wyglada na adres e-mail');
  if(/\b\d{9,}\b/.test(text.replace(/tel:\+?\d+/g,'')))errs.push('dluga sekwencja cyfr (rezerwacja/paszport?)');
  return errs;
}
export function validatePackage(raw,{engineVersion=ENGINE_VERSION}={}){
  const bytes=typeof raw==='string'?new TextEncoder().encode(raw).length:raw.length;
  if(bytes>MAX_BYTES)return {ok:false,errors:['plik za duzy']};
  let pkg;try{pkg=JSON.parse(typeof raw==='string'?raw:new TextDecoder().decode(raw));}catch{return {ok:false,errors:['niepoprawny JSON']};}
  const errors=[];
  (function walk(o,p){if(o&&typeof o==='object')for(const k of Object.keys(o)){if(BAD.has(k))errors.push('zabroniony klucz '+p+'/'+k);walk(o[k],p+'/'+k);}})(pkg,'');
  if(errors.length)return {ok:false,errors};
  if(pkg&&typeof pkg==='object'&&typeof pkg.schema_version==='string'&&pkg.schema_version.split('.')[0]!==SCHEMA.properties.schema_version.const.split('.')[0])
    return {ok:false,errors:['nieobslugiwana wersja schematu']};
  if(pkg&&typeof pkg.min_engine_version==='string'&&/^\d+\.\d+\.\d+$/.test(pkg.min_engine_version)&&cmpVer(pkg.min_engine_version,engineVersion)>0)
    return {ok:false,errors:['pakiet wymaga nowszej wersji aplikacji']};
  const se=validate(SCHEMA,pkg);if(se.length)return {ok:false,errors:se.slice(0,50)};
  errors.push(...semanticErrors(pkg),...privacyHeuristics(JSON.stringify(pkg)));
  return {ok:errors.length===0,errors,package:errors.length?undefined:pkg};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const r=validatePackage(readFileSync(process.argv[2]));
  console.log(r.ok?'OK':'FAIL:\n - '+r.errors.join('\n - '));process.exit(r.ok?0:1);
}
