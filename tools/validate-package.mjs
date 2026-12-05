// TRIP_PACKAGE validation: size -> JSON -> forbidden keys -> version gates -> schema -> semantics -> privacy heuristics.
// Returns {ok, errors}. Error messages carry structural ids and field names, never package free text.
import {validate} from './schema-lite.mjs';
import {isValidZone,isRealDate,wallToEpoch} from '../src/tz.mjs';
export const MAX_BYTES=2*1024*1024;
export const ENGINE_VERSION='1.0.0';
const BAD=new Set(['__proto__','constructor','prototype']);
import {PACKAGE_SCHEMA as SCHEMA} from './schemas.mjs';
const cmpVer=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]<y[i]?-1:1;return 0;};
const hm=s=>{const m=/^(\d\d):(\d\d)$/.exec(s||'');return m?+m[1]*60+ +m[2]:null;};

/** Real URL checks beyond the schema pattern. Returns an error code or null. */
export function urlProblem(u,{allow=['https','geo','tel']}={}){
  if(typeof u!=='string')return 'not_string';
  if(u.startsWith('https://')){
    if(!allow.includes('https'))return 'scheme_not_allowed';
    let x;try{x=new URL(u);}catch{return 'unparsable';}
    if(!x.hostname||x.hostname.startsWith('.')||!x.hostname.includes('.')&&x.hostname!=='localhost')return 'no_host';
    if(x.username||x.password)return 'credentials_in_url';
    return null;
  }
  if(u.startsWith('geo:')){
    if(!allow.includes('geo'))return 'scheme_not_allowed';
    const m=/^geo:(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:;[A-Za-z0-9=.\-_]+)*$/.exec(u);
    if(!m)return 'bad_geo';
    if(Math.abs(+m[1])>90||Math.abs(+m[2])>180)return 'geo_out_of_range';
    return null;
  }
  if(u.startsWith('tel:')){return allow.includes('tel')&&/^tel:(\+[1-9][0-9]{6,14}|[0-9]{3})$/.test(u)?null:'bad_tel';}
  return 'scheme_not_allowed';
}

const REL_OK=new Set(['verified','reported']);
const dayDiff=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000);

export function semanticErrors(pkg){
  const errs=[],E=m=>errs.push(m);
  const ids=(arr,name)=>{const s=new Set();for(const x of arr||[]){if(s.has(x.id))E(`duplikat id w ${name}: ${x.id}`);s.add(x.id);}return s;};
  const stageSet=ids(pkg.stages,'stages'),daySet=ids(pkg.days,'days'),actSet=ids(pkg.activities,'activities'),dlSet=ids(pkg.deadlines,'deadlines'),
    placeSet=ids(pkg.places,'places'),srcSet=ids(pkg.sources,'sources'),hubSet=ids(pkg.hub_links,'hub_links'),routeSet=ids(pkg.routes,'routes'),progSet=ids(pkg.programs,'programs'),
    checkSet=ids(pkg.checks,'checks');
  ids(pkg.plan_b_rules,'plan_b_rules');
  const need=(set,id,where)=>{if(id!==undefined&&!set.has(id))E(`brak odwolania ${where}`);};
  const stages=new Map((pkg.stages||[]).map(s=>[s.id,s])),days=new Map((pkg.days||[]).map(d=>[d.id,d])),acts=new Map((pkg.activities||[]).map(a=>[a.id,a])),
    dls=new Map((pkg.deadlines||[]).map(d=>[d.id,d])),places=new Map((pkg.places||[]).map(p=>[p.id,p])),srcs=new Map((pkg.sources||[]).map(s=>[s.id,s])),
    progs=new Map((pkg.programs||[]).map(p=>[p.id,p])),routes=new Map((pkg.routes||[]).map(r=>[r.id,r])),checks=new Map((pkg.checks||[]).map(c=>[c.id,c]));
  // phase ids are unique across ALL stages (state stores a bare phase id)
  const phaseOwner=new Map();
  for(const s of pkg.stages||[])for(const p of s.phases||[]){if(phaseOwner.has(p.id))E(`id fazy ${p.id} powtorzone w wielu etapach lub dwa razy`);phaseOwner.set(p.id,s.id);}
  const phasesOf=sid=>new Set((stages.get(sid)?.phases||[]).map(p=>p.id));
  const allPhases=new Set(phaseOwner.keys());
  const phaseOk=(p,stageId,where)=>{if(p===undefined)return;const set=stageId&&stages.has(stageId)?phasesOf(stageId):allPhases;if(!set.has(p))E(`faza nie nalezy do etapu (${where})`);};
  const zone=(z,where)=>{if(z!==undefined&&!isValidZone(z))E(`nieistniejaca strefa czasowa (${where})`);};
  const date=(d,where)=>{if(d!==undefined&&!isRealDate(d))E(`nieistniejaca data (${where})`);};
  const evBad=sid=>{const e=srcs.get(sid)?.evidence;return e!==undefined&&!REL_OK.has(e);};
  // an object belongs to a day if it is that day's, or (for deadlines) the following day's
  const dayOfDeadlineOk=(deadlineId,dayId)=>{const d=dls.get(deadlineId),a=days.get(dayId);if(!d||!a)return true;const b=days.get(d.day_id);if(!b)return true;return d.day_id===dayId||dayDiff(a.date,b.date)===1;};

  for(const s of pkg.stages||[]){zone(s.timezone,'stage '+s.id);
    if(s.time_basis==='zone'&&!s.timezone)E(`etap ${s.id}: time_basis zone wymaga timezone`);
    if(s.context==='ship'&&s.time_basis==='zone')E(`etap ${s.id}: czas statku nie moze byc czasem strefowym (rozdziel czas portu i statku)`);
    if(s.time_basis==='ship_manual'&&s.context!=='ship')E(`etap ${s.id}: ship_manual tylko dla kontekstu ship`);}
  zone(pkg.home_timezone,'home_timezone');
  for(const d of pkg.days||[]){date(d.date,'day '+d.id);zone(d.timezone,'day '+d.id);d.stage_ids.forEach(s=>need(stageSet,s,'day '+d.id));}
  const dates=(pkg.days||[]).map(d=>d.date);if(new Set(dates).size!==dates.length)E('dwa dni z ta sama data');

  const zoneOf=(a)=>a.timezone||stages.get(a.stage_id)?.timezone||days.get(a.day_id)?.timezone;
  for(const a of pkg.activities||[]){
    const w='activity '+a.id,day=days.get(a.day_id),st=stages.get(a.stage_id);
    need(daySet,a.day_id,w);need(stageSet,a.stage_id,w);need(dlSet,a.deadline_id,w);need(placeSet,a.place_id,w);need(srcSet,a.source_id,w);need(routeSet,a.route_id,w);
    date(a.date,w+' date');date(a.end_date,w+' end_date');zone(a.timezone,w);zone(a.end_timezone,w);
    if(day&&a.stage_id&&!day.stage_ids.includes(a.stage_id))E(`${w}: etap spoza etapow dnia`);
    if(day&&a.date&&a.date!==day.date)E(`${w}: date rozni sie od daty dnia`);
    if(a.deadline_id&&dls.has(a.deadline_id)&&!dayOfDeadlineOk(a.deadline_id,a.day_id))E(`${w}: deadline_id wskazuje termin z niezgodnego dnia`);
    if(a.deadline_id&&a.stage_id&&dls.get(a.deadline_id)?.stage_id&&dls.get(a.deadline_id).day_id===a.day_id&&dls.get(a.deadline_id).stage_id!==a.stage_id&&!days.get(a.day_id)?.stage_ids.includes(dls.get(a.deadline_id).stage_id))E(`${w}: etap terminu spoza etapow dnia`);
    if(a.route_id&&routes.has(a.route_id)){const r=routes.get(a.route_id);if(a.place_id&&a.place_id!==r.to_place_id)E(`${w}: place_id niezgodny z celem trasy ${a.route_id}`);}
    for(const x of a.depends_on||[]){need(actSet,x,'depends_on '+a.id);if(x===a.id)E(`czynnosc zalezy od siebie: ${a.id}`);}
    for(const x of a.depends_on_settled||[]){need(actSet,x,'depends_on_settled '+a.id);if(x===a.id)E(`czynnosc zalezy od siebie: ${a.id}`);
      if(acts.get(x)?.priority==='HARD')E(`${w}: depends_on_settled wskazuje czynnosc HARD ${x} (pominiecie obowiazkowej nie spelnia zaleznosci)`);
      if((a.depends_on||[]).includes(x))E(`${w}: ${x} jednoczesnie w depends_on i depends_on_settled`);}
    if(a.priority==='HARD')for(const x of [...(a.depends_on||[]),...(a.depends_on_settled||[])])
      if(acts.has(x)&&acts.get(x).priority!=='HARD')E(`${w}: czynnosc HARD nie moze zalezec od nieobowiazkowej ${x} (opcjonalna atrakcja nie blokuje bezpieczenstwa)`);
    for(const c of a.conditions||[]){need(srcSet,c.source_id,'condition '+a.id);need(dlSet,c.deadline_id,'condition '+a.id);need(checkSet,c.check_id,'condition '+a.id);phaseOk(c.phase,a.stage_id,'condition '+a.id);
      if((c.type==='phase_is'||c.type==='phase_not')&&c.phase===undefined)E(`${w}: warunek ${c.type} bez phase`);
      if(c.type==='remaining_min_at_least'){if(c.minutes===undefined)E(`${w}: warunek remaining_min_at_least bez minutes`);
        if(!c.deadline_id&&!a.deadline_id)E(`${w}: remaining_min_at_least bez wskazanego terminu (deadline_id warunku lub czynnosci)`);
        if(c.deadline_id&&dls.has(c.deadline_id)&&!dayOfDeadlineOk(c.deadline_id,a.day_id))E(`${w}: deadline_id warunku z niezgodnego dnia`);}
      if(c.type==='user_flag'&&c.flag===undefined)E(`${w}: warunek user_flag bez flag`);
      if(c.type==='live_check'){if(c.check_id===undefined)E(`${w}: warunek live_check bez check_id (powiazanie z wynikiem kontroli)`);
        else if(checks.has(c.check_id)&&checks.get(c.check_id).kind!=='live')E(`${w}: live_check wskazuje kontrole innego rodzaju`);}}
    for(const rq of a.requirements||[]){need(checkSet,rq.check_id,'requirement '+a.id);
      if(rq.blocking&&!rq.check_id)E(`${w}: wymaganie blocking bez check_id (opis tekstowy nie rozstrzyga dopuszczalnosci)`);
      if(rq.check_id&&checks.has(rq.check_id)&&checks.get(rq.check_id).kind!=='requirement')E(`${w}: wymaganie wskazuje kontrole innego rodzaju`);}
    if(a.start&&a.end){
      const z0=zoneOf(a),z1=a.end_timezone||z0,d0=a.date||day?.date,d1=a.end_date||d0;
      if(z0&&d0&&st?.time_basis!=='ship_manual'){const e0=wallToEpoch(d0,a.start,z0),e1=wallToEpoch(d1,a.end,z1);if(e0!==null&&e1!==null&&e1<=e0)E(`${w}: koniec nie pozniej niz start (po przeliczeniu stref)`);}
      else if(d1===d0&&a.end<=a.start)E(`${w}: end <= start`);
    }
    if(a.time_kind==='official'){if(!a.source_id)E(`official bez zrodla: ${a.id}`);else if(evBad(a.source_id))E(`${w}: czynnosc official ze zrodlem o statusie ${srcs.get(a.source_id).evidence} (wymagane verified lub reported)`);}
  }
  const g=new Map((pkg.activities||[]).map(a=>[a.id,[...(a.depends_on||[]),...(a.depends_on_settled||[])]])),mark=new Map();
  const dfs=n=>{if(mark.get(n)===1){E(`cykl zaleznosci przy ${n}`);return;}if(mark.get(n)===2)return;mark.set(n,1);(g.get(n)||[]).forEach(x=>g.has(x)&&dfs(x));mark.set(n,2);};[...g.keys()].forEach(dfs);

  // deadlines
  const instant=(d)=>{const day=days.get(d.day_id),st=stages.get(d.stage_id);if(!day||!d.time)return null;
    const dt=d.date||day.date,basis=d.basis||'zone';
    if(basis==='ship_manual'){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(dt);const h=hm(d.time);return m?{basis,t:Date.UTC(+m[1],+m[2]-1,+m[3])+h*60000}:null;}
    const tz=d.timezone||st?.timezone||day.timezone,e=wallToEpoch(dt,d.time,tz);return e===null?null:{basis,t:e};};
  for(const d of pkg.deadlines||[]){
    const w='deadline '+d.id,day=days.get(d.day_id),st=stages.get(d.stage_id);
    need(daySet,d.day_id,w);need(stageSet,d.stage_id,w);need(srcSet,d.source_id,w);date(d.date,w);zone(d.timezone,w);
    if(day&&d.stage_id&&!day.stage_ids.includes(d.stage_id))E(`${w}: etap spoza etapow dnia`);
    (d.applies_in_phases||[]).forEach(p=>phaseOk(p,d.stage_id,w));
    if(st){
      if(d.basis==='ship_manual'&&st.time_basis!=='ship_manual')E(`${w}: basis ship_manual w etapie bez czasu statku`);
      if(st.time_basis==='ship_manual'&&d.basis!=='ship_manual')E(`${w}: etap statku wymaga basis ship_manual`);
    }
    if(d.kind==='official'){
      if(d.buffer_min!==undefined)E(`${w}: bufor tylko dla plan_target (unikamy podwojnego odejmowania)`);
      if(d.relates_to!==undefined)E(`${w}: relates_to tylko dla plan_target`);
      if(d.confirmed&&(!d.time||!d.source_id))E(`${w}: official+confirmed wymaga godziny i zrodla`);
      if(d.confirmed&&d.source_id&&evBad(d.source_id))E(`${w}: official+confirmed ze zrodlem o statusie ${srcs.get(d.source_id).evidence} (nie prezentuj jako fakt bez dowodu)`);
    }
    if(d.kind==='plan_target'){
      if(d.confirmed)E(`${w}: plan_target nie bywa 'confirmed'`);
      if(d.window_start||d.window_end)E(`${w}: okno odprawy tylko dla official`);
      const off=d.relates_to?dls.get(d.relates_to):undefined;
      if(d.relates_to){need(dlSet,d.relates_to,w);if(off&&off.kind!=='official')E(`${w}: relates_to musi wskazywac termin official`);}
      if(d.buffer_min!==undefined&&!d.relates_to)E(`${w}: bufor wymaga relates_to`);
      if(!d.time&&!(off?.time))E(`${w}: cel planistyczny bez godziny i bez wyliczalnego terminu oficjalnego`);
      if(off){
        if((off.basis||'zone')!==(d.basis||'zone'))E(`${w}: podstawa czasu celu (${d.basis||'zone'}) rozni sie od podstawy terminu oficjalnego (${off.basis||'zone'}) - brak wiarygodnego przeliczenia`);
        else if(d.time&&off.time){const a=instant(d),b=instant(off);
          if(a&&b&&a.t>b.t-(d.buffer_min||0)*60000)E(`${w}: cel planistyczny pozniejszy niz termin oficjalny minus bufor (porownanie rzeczywistych chwil)`);}
        if(d.time&&off.time&&dayDiff((d.date||day?.date),(off.date||days.get(off.day_id)?.date))<-1)E(`${w}: cel planistyczny dzien po terminie oficjalnym`);
      }
    }
    if(d.window_start&&d.window_end&&hm(d.window_start)>hm(d.window_end))E(`${w}: okno konczy sie przed startem`);
  }
  // programs
  const mainPerDay=new Map();
  for(const p of pkg.programs||[]){
    const w='program '+p.id;need(daySet,p.day_id,w);
    for(const x of p.activity_ids){need(actSet,x,w);const a=acts.get(x);if(a&&a.day_id!==p.day_id)E(`${w}: czynnosc ${x} z innego dnia`);}
    if(p.kind==='main')mainPerDay.set(p.day_id,(mainPerDay.get(p.day_id)||0)+1);
    for(const a of pkg.activities||[])if(a.day_id===p.day_id&&a.priority==='HARD'&&!p.activity_ids.includes(a.id))E(`${w}: pomija czynnosc HARD ${a.id} (kazdy program zachowuje wszystkie czynnosci HARD dnia)`);
  }
  for(const [day,n] of mainPerDay)if(n>1)E(`dzien ${day}: wiecej niz jeden program podstawowy`);
  for(const day of new Set((pkg.programs||[]).map(p=>p.day_id)))if(!mainPerDay.has(day))E(`dzien ${day}: brak programu podstawowego`);
  // plan B
  for(const r of pkg.plan_b_rules||[]){
    const w='rule '+r.id,c=r.recommendation,wh=r.when||{};
    need(daySet,r.day_id,w);need(stageSet,r.stage_id,w);need(dlSet,r.relative_to_deadline_id,w);
    if(r.day_id&&r.stage_id&&!days.get(r.day_id)?.stage_ids.includes(r.stage_id))E(`${w}: etap spoza etapow dnia`);
    (wh.phase_in||[]).forEach(p=>phaseOk(p,r.stage_id,w));
    const keep=c.keep_activity_ids||[],drop=c.drop_activity_ids||[],prot=c.protect_deadline_ids||[];
    keep.concat(drop).forEach(x=>need(actSet,x,w));prot.forEach(x=>need(dlSet,x,w));need(hubSet,c.action_link_id,w);need(progSet,c.switch_to_program_id,w);
    if(keep.some(x=>drop.includes(x)))E(`keep i drop zawieraja to samo w ${r.id}`);
    drop.forEach(x=>{if(acts.get(x)?.priority==='HARD')E(`Plan B ${r.id} odpuszcza czynnosc HARD ${x}`);});
    if(c.switch_to_program_id){const p=progs.get(c.switch_to_program_id);if(p){if(p.kind!=='alternate')E(`${w}: switch_to_program_id nie wskazuje programu alternatywnego`);if(!r.day_id)E(`${w}: regula przelaczajaca program dnia wymaga day_id`);else if(p.day_id!==r.day_id)E(`${w}: program z innego dnia`);}}
    const dayBound=[...keep,...drop].map(x=>acts.get(x)).filter(Boolean).map(a=>a.day_id);
    if(!r.day_id){if(dayBound.length||prot.length||c.switch_to_program_id||r.relative_to_deadline_id)E(`${w}: regula globalna (bez day_id) odwoluje sie do obiektow konkretnego dnia`);}
    else{for(const dd of dayBound)if(dd!==r.day_id)E(`${w}: czynnosc z innego dnia niz regula`);
      for(const x of [...prot,...(r.relative_to_deadline_id?[r.relative_to_deadline_id]:[])])if(dls.has(x)&&!dayOfDeadlineOk(x,r.day_id))E(`${w}: termin z niezgodnego dnia`);}
    need(routeSet,wh.route_id,w);
    if(wh.travel_min_over!==undefined&&!wh.route_id)E(`${w}: travel_min_over wymaga route_id`);
    for(const ls of wh.live_signals||[]){need(srcSet,ls.source_id,w);if(ls.scope==='route'&&!wh.route_id)E(`${w}: sygnal o zakresie route wymaga when.route_id`);if(ls.scope==='stage'&&!r.stage_id)E(`${w}: sygnal o zakresie stage wymaga stage_id reguly`);}
    if(r.trigger==='travel_time'&&(!wh.route_id||wh.travel_min_over===undefined))E(`${w}: trigger travel_time wymaga route_id i travel_min_over`);
    if(r.trigger==='live_signal'&&!(wh.live_signals||[]).length)E(`${w}: trigger live_signal wymaga when.live_signals`);
    if(r.trigger==='family_energy'&&!wh.family_energy_is)E(`${w}: trigger family_energy wymaga family_energy_is`);
    if(r.trigger==='time_short'&&wh.remaining_min_at_most===undefined)E(`${w}: trigger time_short wymaga remaining_min_at_most`);
    if(r.trigger==='delay'&&wh.delay_min_at_least===undefined)E(`${w}: trigger delay wymaga delay_min_at_least`);
    // every declared condition takes part in AND evaluation; combinations that can never be evaluated are rejected
    if(wh.delay_min_at_least!==undefined&&r.trigger!=='delay')E(`${w}: delay_min_at_least tylko dla triggera delay (opoznienie wpisuje uzytkownik)`);
    if((r.trigger==='weather'||r.trigger==='transport')&&wh.travel_min_over!==undefined)E(`${w}: trigger ${r.trigger} nie laczy sie z travel_min_over`);
  }
  // routes, places
  for(const r of pkg.routes||[]){const w='route '+r.id;need(placeSet,r.from_place_id,w);need(placeSet,r.to_place_id,w);need(srcSet,r.source_id,w);
    if(r.est_kind==='unknown'&&r.est_minutes!==undefined)E(`${w}: est_kind unknown nie moze miec est_minutes (nie wymyslamy czasu dojazdu)`);
    if(r.est_kind!=='unknown'&&r.est_minutes===undefined)E(`${w}: est_kind ${r.est_kind} wymaga est_minutes`);}
  const lodgings=[];
  for(const p of pkg.places||[]){const w='place '+p.id;need(srcSet,p.hours_source_id,w);
    if((p.lat===undefined)!==(p.lon===undefined))E(`lat/lon tylko parami: ${p.id}`);
    if(p.menu_url){const u=urlProblem(p.menu_url,{allow:['https']});if(u)E(`${w}: menu_url ${u}`);}
    if(p.stay){date(p.stay.from,w);date(p.stay.to,w);if(p.stay.from>p.stay.to)E(`${w}: stay konczy sie przed startem`);}
    for(const h of p.hours||[])if(hm(h.open)>=hm(h.close))E(`${w}: godziny otwarcia: close <= open`);
    if(p.kind==='lodging'){lodgings.push(p);
      if(p.lat!==undefined||p.lon!==undefined||p.nav_query!==undefined)E(`${w}: nocleg nie moze miec wspolrzednych ani nav_query w pakiecie (polityka prywatnosci)`);
      if(!p.local_address_slot)E(`${w}: nocleg wymaga local_address_slot`);}
    else if(p.local_address_slot)E(`${w}: local_address_slot tylko dla noclegu`);
  }
  const slots=lodgings.map(p=>p.local_address_slot).filter(Boolean);if(new Set(slots).size!==slots.length)E('powtorzony local_address_slot (kazdy nocleg ma osobne pole)');
  for(let i=0;i<lodgings.length;i++)for(let j=i+1;j<lodgings.length;j++){const a=lodgings[i].stay,b=lodgings[j].stay;if(a&&b&&a.from<b.to&&b.from<a.to)E(`noclegi ${lodgings[i].id} i ${lodgings[j].id} maja nakladajace sie pobyty`);}
  for(const s of pkg.sources||[]){date(s.verified_on,'source '+s.id);if(s.url){const u=urlProblem(s.url,{allow:['https']});if(u)E(`source ${s.id}: url ${u}`);}}
  for(const h of pkg.hub_links||[]){const w='hub '+h.id;need(srcSet,h.source_id,w);
    const u=urlProblem(h.url);if(u)E(`${w}: url ${u}`);
    if(h.kind==='phone'&&!h.url.startsWith('tel:'))E(`${w}: kind phone wymaga tel:`);
    if(h.kind!=='phone'&&h.url.startsWith('tel:'))E(`${w}: tel: tylko dla kind phone`);
    if(h.fallback_url){const f=urlProblem(h.fallback_url,{allow:['https']});if(f)E(`${w}: fallback_url ${f}`);}
    if(!h.manual_launch&&h.kind==='app')E(`${w}: aplikacja wymaga manual_launch (skrot moze nie dzialac)`);}
  // emergency: scope, no universal number
  const em=[];
  for(const e of pkg.emergency||[]){const w='emergency '+e.id;
    for(const sid of e.applies_to?.stage_ids||[])need(stageSet,sid,w);
    for(const c of e.contacts||[]){need(srcSet,c.source_id,w);
      if(typeof c.tel!=='string'||urlProblem(c.tel,{allow:['tel']}))E(`${w}: niepoprawny numer telefonu`);
      if(c.kind==='emergency_services'){
        if(srcs.get(c.source_id)?.evidence!=='verified')E(`${w}: numer alarmowy wymaga zrodla ze statusem verified`);
        const ap=e.applies_to;if(!ap||!((ap.country_codes||[]).length||(ap.stage_ids||[]).length))E(`${w}: numer alarmowy wymaga zakresu (kraj lub etap)`);
        else{for(const sid of ap.stage_ids||[]){const sc=stages.get(sid)?.country;if(sc&&(ap.country_codes||[]).length&&!ap.country_codes.includes(sc))E(`${w}: etap ${sid} jest w kraju ${sc} spoza zakresu`);}
          em.push({id:e.id,tel:c.tel,countries:new Set(ap.country_codes||[]),stages:new Set(ap.stage_ids||[])});}}}}
  for(let i=0;i<em.length;i++)for(let j=i+1;j<em.length;j++){const a=em[i],b=em[j];
    const overlap=[...a.countries].some(x=>b.countries.has(x))||[...a.stages].some(x=>b.stages.has(x));
    if(overlap&&a.tel!==b.tel)E(`numery alarmowe ${a.id} i ${b.id} maja nakladajacy sie zakres, a rozne numery (niejednoznaczne)`);}
  return errs;
}
export function privacyHeuristics(pkg){
  const errs=[],strings=[];
  (function walk(o){if(typeof o==='string')strings.push(o);else if(Array.isArray(o))o.forEach(walk);else if(o&&typeof o==='object')Object.values(o).forEach(walk);})(pkg);
  const text=strings.join('\n');
  if(/[\w.+-]+@[\w-]+(\.[\w-]+)+/.test(text))errs.push('wyglada na adres e-mail');
  if(/(?<![\w.:+-])\d{9,}(?!\w)/.test(text))errs.push('dluga sekwencja cyfr (rezerwacja/paszport?)');
  if(/-?\d{1,3}\.\d{4,}\s*[,;]\s*-?\d{1,3}\.\d{4,}/.test(text))errs.push('wspolrzedne w tekscie swobodnym');
  return errs;
}
export function validatePackage(raw,{engineVersion=ENGINE_VERSION}={}){
  const bytes=typeof raw==='string'?new TextEncoder().encode(raw).length:raw.length;
  if(bytes>MAX_BYTES)return {ok:false,errors:['plik za duzy']};
  let pkg;try{pkg=JSON.parse(typeof raw==='string'?raw:new TextDecoder().decode(raw));}catch{return {ok:false,errors:['niepoprawny JSON']};}
  const errors=[];
  (function walk(o,p){if(o&&typeof o==='object')for(const k of Object.keys(o)){if(BAD.has(k))errors.push('zabroniony klucz '+p+'/'+k);walk(o[k],p+'/'+k);}})(pkg,'');
  if(errors.length)return {ok:false,errors};
  if(pkg&&typeof pkg.schema_version==='string'&&pkg.schema_version.split('.')[0]!==SCHEMA.properties.schema_version.const.split('.')[0])return {ok:false,errors:['nieobslugiwana wersja schematu']};
  if(pkg&&typeof pkg.min_engine_version==='string'&&/^\d+\.\d+\.\d+$/.test(pkg.min_engine_version)&&cmpVer(pkg.min_engine_version,engineVersion)>0)return {ok:false,errors:['pakiet wymaga nowszej wersji aplikacji']};
  const se=validate(SCHEMA,pkg);if(se.length)return {ok:false,errors:se.slice(0,50)};
  errors.push(...semanticErrors(pkg),...privacyHeuristics(pkg));
  return {ok:errors.length===0,errors,package:errors.length?undefined:pkg};
}
if(typeof process!=='undefined'&&process.argv?.[1]){
  const {fileURLToPath}=await import('node:url');
  if(process.argv[1]===fileURLToPath(import.meta.url)){
    const {readFileSync}=await import('node:fs');
    const r=validatePackage(readFileSync(process.argv[2]));
    console.log(r.ok?'OK':'FAIL:\n - '+r.errors.join('\n - '));process.exit(r.ok?0:1);
  }
}
