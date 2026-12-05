import {h,clear} from './dom.js';
import {APP_VERSION} from './version.js';
import {makeStorage,getLocal,setLocal} from './storage.js';
import {validatePackage,urlProblem,MAX_BYTES} from '../tools/validate-package.mjs';
import {validateState} from '../tools/validate-state.mjs';
import {commitPackage,rollbackPackage,loadActive,saveState,listTrips,hasPrevious} from '../src/store.mjs';
import {buildBackup,verifyBackup,restoreBackup} from '../src/backup.mjs';
import {selectDay,wallClock,clockAt,policyOf} from '../src/time.mjs';
import {nextAction,selectPlanB,visibleActivities,deadlineStatuses,activeProgram,statusOf,selectEmergency,currentStage,stageOfPhase,programAdmissibility} from '../src/next.mjs';

const storage=makeStorage();
const $=id=>document.getElementById(id);
const A={pkg:null,text:null,state:null,tripId:null,tab:'today',viewDay:null,trigger:null,delay:'',pending:null,notice:null,gps:null,sos:false,skewBase:null};

// ---------- clock (device clock is never blindly trusted) ----------
const rebase=()=>{A.skewBase={w:Date.now(),p:performance.now()};};
const skewMs=()=>(Date.now()-A.skewBase.w)-(performance.now()-A.skewBase.p);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){rebase();render();}});
rebase();
const deviceZone=()=>{try{return Intl.DateTimeFormat().resolvedOptions().timeZone;}catch{return null;}};

// ---------- persistence ----------
const emptyState=pkg=>({state_version:'1.0',trip_id:pkg.trip_id,package_revision:pkg.revision,updated_at:new Date().toISOString(),activities:{}});
async function load(){
  const id=getLocal(storage,'current_trip',null)||listTrips(storage)[0]||null;
  if(!id){A.pkg=null;return;}
  const cur=await loadActive(storage,id);
  if(!cur){A.pkg=null;return;}
  A.tripId=id;A.pkg=cur.package;A.text=cur.packageText;A.state=cur.state||emptyState(cur.package);
  if(cur.usedPrevious)A.notice='Aktywny pakiet byl uszkodzony: uzywam poprzedniej kopii.';
}
function commit(mut){
  const next=JSON.parse(JSON.stringify(A.state));mut(next);next.updated_at=new Date().toISOString();
  const v=validateState(next,A.pkg);
  if(!v.ok){A.notice='Zapis odrzucony (stan niespojny): '+v.errors[0];render();return false;}
  try{saveState(storage,A.tripId,next);}catch{A.notice='Nie udalo sie zapisac na telefonie. Zrob eksport postepu.';render();return false;}
  A.state=next;render();return true;
}
const nowIso=()=>new Date().toISOString();
const act=id=>A.pkg.activities.find(a=>a.id===id);
const place=id=>A.pkg.places?.find(p=>p.id===id);

// ---------- formatting ----------
const hm=m=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
const dur=m=>{const a=Math.abs(m),hh=Math.floor(a/60),mm=a%60;return (hh?`${hh} h `:'')+`${mm} min`;};
const LEVEL={ok:'zapas',soon:'zbliza sie',critical:'KRYTYCZNE',passed:'PO TERMINIE'};
function deadlineWhen(st){
  const d=A.pkg.deadlines.find(x=>x.id===st.id);if(!d||st.target_instant===undefined)return '';
  const day=A.pkg.days.find(x=>x.id===d.day_id),stage=A.pkg.stages.find(s=>s.id===d.stage_id);
  const basis=d.basis||'zone';const c=clockAt(st.target_instant,basis==='ship_manual'?'ship_manual':'zone',d.timezone||stage?.timezone||day.timezone);
  return c?`${hm(c.minute)} ${basis==='ship_manual'?'(czas statku)':'(czas lokalny)'}`:'';
}
const WARN={device_clock_jumped:'Zegar telefonu przeskoczyl: odliczanie wylaczone. Potwierdz czas w Wiecej.',device_clock_mismatch:'Zegar telefonu rozni sie od potwierdzonego czasu.',official_needs_confirmation:'Godzina oficjalna nieznana: pokazuje cel planu. Sprawdz u organizatora.',official_unconfirmed:'Termin oficjalny niepotwierdzony.',manual_confirmation_stale:'Twoje reczne potwierdzenie dotyczy starej wersji terminu.',ship_time_reconfirm_needed:'Zmieniono czas statku: potwierdz go ponownie.',reconfirm_after_ship_time_change:'Zmieniono czas statku: potwierdz termin ponownie.',ship_time_unknown:'Czas statku nieznany: podaj go w Wiecej.',ship_time_expired:'Potwierdzenie czasu statku wygaslo (12 h).',device_clock_rolled_back:'Zegar telefonu cofniety: potwierdz czas.'};
const warnText=w=>WARN[w]||w;
const REASON={time_unknown:'Godzina nieznana: sprawdz u organizatora albo wpisz ja w Wiecej > Terminy.',clock_unknown:'Nie znam aktualnego czasu (zegar statku/telefonu): potwierdz czas w Wiecej.',reconfirm_after_ship_time_change:'Zmieniono czas statku: potwierdz termin ponownie w Wiecej.'};

// ---------- engine context ----------
function today(){return selectDay(A.pkg,Date.now(),{state:A.state});}
function ctxFor(day){return {pkg:A.pkg,day,nowMs:Date.now(),state:A.state,phase:A.state.day_phase?.[day.id]||'',deviceZone:deviceZone(),skewMs:skewMs()};}
const currentDay=()=>{
  if(A.viewDay){const d=A.pkg.days.find(x=>x.id===A.viewDay);if(d)return {day:d,mode:'view',candidates:[]};}
  return today();
};

// ---------- links (validated; external apps only on user tap) ----------
function safeHref(u){return u&&!urlProblem(u)?u:null;}
function navHref(pl){
  if(!pl)return null;
  if(pl.kind==='lodging'){const a=getLocal(storage,'addresses',{})[pl.local_address_slot];return a?`geo:0,0?q=${encodeURIComponent(a)}`:null;}
  if(pl.lat!==undefined&&pl.lon!==undefined)return `geo:${pl.lat},${pl.lon}?q=${pl.lat},${pl.lon}(${encodeURIComponent(pl.name||'cel')})`;
  if(pl.nav_query)return `geo:0,0?q=${encodeURIComponent(pl.nav_query)}`;
  return null;
}
function extLink(label,href,cls='btn'){const ok=safeHref(href);return ok?h('a',{class:cls,href:ok,rel:'noopener noreferrer'},label):null;}

// ---------- shared widgets ----------
function actionButtons(a){
  const s=statusOf(A.state,a.id);
  const set=(status,reason)=>commit(st=>{if(status==='pending')delete st.activities[a.id];else st.activities[a.id]={status,at:nowIso(),...(reason?{reason}:{})};});
  return h('div',{class:'row'},
    s==='done'||s==='skipped'?h('button',{type:'button',onclick:()=>set('pending')},'Cofnij'):[
      h('button',{type:'button',class:'primary',onclick:()=>set('done')},'Zrobione'),
      h('button',{type:'button',onclick:()=>set('skipped','recznie')},'Pomin')]);
}
function placeLine(a){
  const pl=a.place_id?place(a.place_id):null;if(!pl)return null;
  const href=navHref(pl);
  return h('div',{class:'row'},h('span',{class:'muted'},pl.name||''),
    href?extLink('Nawiguj',href):pl.kind==='lodging'?h('span',{class:'muted'},'Wpisz adres w Wiecej > Adresy'):null);
}
function checkButtons(checkId,label){
  const c=A.pkg.checks.find(x=>x.id===checkId);if(!c)return null;
  const set=r=>commit(st=>{st.check_results=st.check_results||{};st.check_results[checkId]={result:r,at:nowIso(),rev:c.rev??1};});
  return h('div',{class:'card warn'},h('div',{},'Sprawdz: ',label||c.label),
    h('div',{class:'row'},h('button',{type:'button',class:'primary',onclick:()=>set('met')},'Tak, spelnione'),h('button',{type:'button',onclick:()=>set('unmet')},'Nie')));
}
function activityRow(a,{full}={}){
  const s=statusOf(A.state,a.id);
  return h('li',{},h('div',{class:s!=='pending'?'done':''},h('strong',{},a.title),' ',a.priority==='HARD'?h('span',{class:'badge critical'},'obowiazkowe'):null,' ',a.start?h('span',{class:'muted'},a.start+(a.end?'-'+a.end:'')):null),
    s==='skipped'?h('div',{class:'muted'},'pominiete'):null,full?placeLine(a):null,actionButtons(a));
}

// ---------- views ----------
function viewToday(root){
  const sel=today();
  if(!sel.day){
    root.append(h('div',{class:'card warn'},h('strong',{},sel.mode==='ambiguous'?'Nie wiem, ktory to dzien':'Dzisiejsza data jest poza planem'),h('p',{},'Wybierz dzien recznie. Zegar telefonu nie wybiera dnia sam, gdy to niejednoznaczne.')));
    root.append(dayChooser(sel.candidates.length?sel.candidates:A.pkg.days));return;
  }
  const day=sel.day;
  if(A.viewDay)A.viewDay=null;
  if(sel.mode==='manual')root.append(h('div',{class:'card warn'},'Dzien wybrany recznie (zegar nie pasuje do planu). ',h('button',{type:'button',onclick:()=>commit(st=>{delete st.current_day_id;})},'Wroc do automatycznego')));
  const ctx=ctxFor(day);
  root.append(h('h2',{},day.title),day.hard_summary?h('p',{class:'muted'},day.hard_summary):null,phaseChips(day));
  // 1) what now
  const na=nextAction(ctx);
  for(const n of na.notes||[])root.append(h('div',{class:'card warn'},n==='program_choice_stale'?'Wybrany program nie pasuje do tej wersji pakietu: pokazuje podstawowy.':n));
  root.append(h('h2',{},'Co robimy teraz?'));
  root.append(nextCard(na,day,ctx));
  // 2) time
  const sts=deadlineStatuses(ctx);
  root.append(h('h2',{},'Ile mamy czasu?'));
  if(!sts.length)root.append(h('p',{class:'muted'},'Brak terminow na dzis w tej fazie.'));
  for(const s of sts)root.append(deadlineCard(s));
  // 3) mandatory
  const hard=visibleActivities(A.pkg,day,A.state).filter(a=>a.priority==='HARD').sort((a,b)=>(a.order??99)-(b.order??99));
  root.append(h('h2',{},'Co jest obowiazkowe?'),h('ul',{class:'plain'},hard.map(a=>activityRow(a))));
  // 4) problem
  root.append(h('h2',{},'Co zrobic przy problemie?'),h('button',{type:'button',class:'primary',onclick:()=>go('planb')},'Plan B'),
    h('button',{type:'button',class:'sos',onclick:()=>{A.sos=true;render();}},'Awaria / pomoc'),gpsBlock());
}
function dayChooser(days){
  return h('div',{},days.map(d=>h('button',{type:'button',class:'btn',onclick:()=>commit(st=>{st.current_day_id=d.id;})},`${d.date} ${d.title}`)));
}
function phaseChips(day){
  const stages=day.stage_ids.map(id=>A.pkg.stages.find(s=>s.id===id)).filter(Boolean);
  const cur=A.state.day_phase?.[day.id]||'';
  const chips=[];
  for(const st of stages)for(const ph of st.phases||[])chips.push(h('button',{type:'button','aria-pressed':String(cur===ph.id),onclick:()=>commit(s=>{s.day_phase=s.day_phase||{};s.day_phase[day.id]=ph.id;})},ph.label));
  if(!chips.length)return null;
  chips.push(h('button',{type:'button','aria-pressed':String(cur===''),onclick:()=>commit(s=>{if(s.day_phase)delete s.day_phase[day.id];})},'Nie wiem'));
  return h('div',{class:'card'},h('div',{class:'muted'},'Gdzie jestesmy? (wybierasz Ty, GPS tego nie zmienia)'),h('div',{class:'row'},chips));
}
function nextCard(na,day,ctx){
  if(na.type==='deadline'){
    const s=na.deadline;
    return h('div',{class:'card bad'},h('div',{class:'big'},s.label),h('div',{},s.level==='passed'?`Po terminie o ${dur(s.remaining)}`:`Zostalo ${dur(s.remaining)}`,' do ',deadlineWhen(s)),
      h('p',{},'Najpierw to. Nic nie zostalo zmienione automatycznie.'),h('button',{type:'button',class:'primary',onclick:()=>go('planb')},'Plan B'),nextActivityAfter(day,ctx));
  }
  if(na.type==='activity'){
    const a=na.activity;
    return h('div',{class:'card ok'},h('div',{class:'big'},a.title),a.start?h('div',{class:'muted'},a.start):null,placeLine(a),actionButtons(a),
      na.pending_checks?h('p',{class:'muted'},'Uwaga: inna pozycja czeka na sprawdzenie warunku.'):null);
  }
  if(na.type==='needs_check'){
    const a=na.activity;
    return h('div',{class:'card warn'},h('div',{class:'big'},a.title),h('p',{},'Najpierw sprawdz:'),
      na.checks.map(c=>c.check_id?checkButtons(c.check_id,c.label):h('p',{},c.type==='phase_is'||c.type==='phase_not'?'Wybierz, gdzie jestesmy (faza).':c.type==='remaining_min_at_least'?'Nieznany czas do terminu.':`Warunek: ${c.label||c.type}`)),
      na.fallback?h('div',{},h('p',{class:'muted'},'W miedzyczasie:'),h('strong',{},na.fallback.title),actionButtons(na.fallback)):null);
  }
  if(na.type==='blocked')return h('div',{class:'card warn'},h('strong',{},'Nic nie jest gotowe'),h('ul',{},na.blocked.map(b=>h('li',{},(act(b.id)?.title||b.id)+': '+(b.reason==='depends_on'?'czeka na: '+b.on.map(i=>act(i)?.title||i).join(', '):b.reason==='requirement_unmet'?'wymaganie niespelnione':'warunek niespelniony')))));
  if(na.type==='all_done')return h('div',{class:'card ok'},'Wszystko na dzis zalatwione.');
  return h('div',{class:'card'},'Brak danych.');
}
function nextActivityAfter(day,ctx){
  const open=visibleActivities(A.pkg,day,A.state).filter(a=>['pending','in_progress'].includes(statusOf(A.state,a.id))).sort((a,b)=>(a.order??99)-(b.order??99))[0];
  return open?h('div',{},h('p',{class:'muted'},'Najblizsza czynnosc:'),h('strong',{},open.title),actionButtons(open)):null;
}
function deadlineCard(s){
  if(s.state==='needs_check')return h('div',{class:'card warn'},h('strong',{},s.label),h('div',{},REASON[s.reason]||s.reason),(s.warnings||[]).map(w=>h('div',{class:'muted'},warnText(w))));
  return h('div',{class:'card '+(s.level==='critical'||s.level==='passed'?'bad':s.level==='soon'?'warn':'')},h('div',{class:'row'},h('strong',{},s.label),h('span',{class:'badge '+s.level},LEVEL[s.level])),
    h('div',{},s.remaining<0?`Po terminie o ${dur(s.remaining)}`:`Zostalo ${dur(s.remaining)}`,' (',deadlineWhen(s),')'),
    s.shortened?h('div',{class:'muted'},'Skrocone Twoim potwierdzeniem wczesniejszego terminu.'):null,
    s.claim==='official_unconfirmed'?h('div',{class:'muted'},'Termin oficjalny niepotwierdzony.'):null,
    (s.warnings||[]).map(w=>h('div',{class:'muted'},warnText(w))));
}
function gpsBlock(){
  const out=h('div',{class:'muted',id:'gpsOut'},A.gps||'');
  return h('div',{class:'card'},h('div',{class:'muted'},'Pozycja tylko na Twoje zadanie. Nie jest zapisywana ani wysylana.'),
    h('button',{type:'button',id:'gpsBtn',onclick:()=>{
      if(!navigator.geolocation){A.gps='Ten telefon nie udostepnia lokalizacji. Aplikacja dziala bez niej.';out.textContent=A.gps;return;}
      out.textContent='Szukam pozycji...';
      navigator.geolocation.getCurrentPosition(p=>{A.gps=`Pozycja: dokladnosc ok. ${Math.round(p.coords.accuracy)} m, pobrana ${new Date(p.timestamp).toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit'})}. Do nawigacji uzyj przyciskow Nawiguj przy celu.`;out.textContent=A.gps;},
        e=>{A.gps=e.code===1?'Odmowa dostepu do lokalizacji. Aplikacja dziala dalej bez GPS (etap wybierasz recznie).':e.code===3?'Nie udalo sie ustalic pozycji na czas. Sprobuj na zewnatrz.':'Pozycja niedostepna.';out.textContent=A.gps;},
        {enableHighAccuracy:false,timeout:10000,maximumAge:60000});}},'Gdzie jestem (GPS)'),out);
}

function viewDay(root){
  const sel=currentDay();const day=sel.day||A.pkg.days[0];
  root.append(h('label',{for:'daySel'},'Dzien'),h('select',{id:'daySel',onchange:e=>{A.viewDay=e.target.value;render();}},A.pkg.days.map(d=>h('option',{value:d.id,selected:d.id===day.id},`${d.date} ${d.title}`))));
  root.append(h('h2',{},day.title),day.hard_summary?h('p',{class:'muted'},day.hard_summary):null);
  const progs=A.pkg.programs.filter(p=>p.day_id===day.id);
  const ctx=ctxFor(day),ap=activeProgram(A.pkg,day,A.state);
  if(progs.length){
    root.append(h('div',{class:'card'},h('strong',{},'Program dnia'),h('div',{class:'row'},progs.map(p=>{
      const adm=programAdmissibility(A.pkg,p,ctx);
      return h('button',{type:'button','aria-pressed':String(ap.program?.id===p.id),onclick:()=>commit(st=>{st.active_program=st.active_program||{};st.active_program[day.id]={program_id:p.id,rev:p.rev??1};})},p.label+(adm.admissible===false?' (niedopuszczalny)':adm.admissible==='unknown'?' (sprawdz wymagania)':''));
    })),ap.stale?h('div',{class:'muted'},'Poprzedni wybor programu stracil wazność po aktualizacji.'):null));
  }
  const list=visibleActivities(A.pkg,day,A.state).sort((a,b)=>(a.order??99)-(b.order??99));
  root.append(h('ul',{class:'plain'},list.map(a=>activityRow(a,{full:true}))));
}

const TRIG=[['weather','Pogoda'],['transport','Transport'],['delay','Opoznienie']];
function viewPlanB(root){
  const sel=currentDay();const day=sel.day||today().day;
  if(!day){root.append(h('div',{class:'card warn'},'Wybierz dzien w zakladce Dzis.'));return;}
  const ctx=ctxFor(day);
  root.append(h('h2',{},'Plan B: '+day.title),h('p',{class:'muted'},'To rekomendacje. Nic nie zmieni sie samo.'));
  root.append(h('div',{class:'card'},h('strong',{},'Co sie dzieje?'),h('div',{class:'row'},TRIG.map(([k,l])=>h('button',{type:'button','aria-pressed':String(A.trigger===k),onclick:()=>{A.trigger=A.trigger===k?null:k;render();}},l))),
    A.trigger==='delay'?h('input',{type:'number',id:'delayIn',min:'0',max:'600',placeholder:'opoznienie w minutach',value:A.delay,oninput:e=>{A.delay=e.target.value;}}):null,
    A.trigger==='delay'?h('button',{type:'button',onclick:()=>render()},'Przelicz'):null));
  const delay=A.trigger==='delay'&&A.delay!==''?Number(A.delay):undefined;
  const res=selectPlanB(ctx,A.trigger,delay);
  root.append(h('h2',{},'Rekomendacja'));
  if(res.primary)root.append(recCard(res.primary,day,true));else root.append(h('div',{class:'card'},'Brak pasujacej reguly na podstawie znanych danych.'));
  if(res.matches.length>1){root.append(h('h3',{},'Inne pasujace'));for(const m of res.matches.slice(1))root.append(recCard(m,day,false));}
  if(res.rejected.length)root.append(h('div',{class:'card bad'},h('strong',{},'Odrzucone (wariant niedopuszczalny):'),h('ul',{},res.rejected.map(r=>h('li',{},r.rule.recommendation.decision)))));
  if(res.needs_check.length){
    root.append(h('h3',{},'Do sprawdzenia (brak swiezych danych)'));
    for(const n of res.needs_check)root.append(h('div',{class:'card warn'},h('strong',{},n.rule.recommendation.decision),h('div',{class:'muted'},'Brakuje: '+n.missing.map(missingText).join(', '))));
  }
  root.append(h('h2',{},'Potwierdz sytuacje'),signalPanel(day));
}
const missingText=m=>m==='phase'?'faza dnia':m==='stage'?'etap':m==='deadline_time'?'czas do terminu':m.startsWith('family_energy')?'energia rodziny (swieza)':m.startsWith('live:')?'sygnal LIVE ('+m.split(':').slice(1).join(' ')+')':m.startsWith('travel_estimate')?'aktualny czas dojazdu':m;
function recCard(m,day,primary){
  const r=m.rule.recommendation;
  const titles=ids=>(ids||[]).map(i=>act(i)?.title||i).join(', ');
  const link=r.action_link_id?A.pkg.hub_links.find(l=>l.id===r.action_link_id):null;
  const prog=r.switch_to_program_id?A.pkg.programs.find(p=>p.id===r.switch_to_program_id):null;
  return h('div',{class:'card '+(primary?'warn':'')},h('div',{class:primary?'big':''},r.decision),
    m.planning_estimate?h('div',{class:'muted'},'Uzyto szacunku planistycznego, nie biezacych danych.'):null,
    r.keep_activity_ids?.length?h('div',{},'Zostaw: '+titles(r.keep_activity_ids)):null,r.drop_activity_ids?.length?h('div',{},'Odpusc: '+titles(r.drop_activity_ids)):null,
    r.protect_deadline_ids?.length?h('div',{},'Chron: '+r.protect_deadline_ids.map(i=>A.pkg.deadlines.find(d=>d.id===i)?.label||i).join(', ')):null,
    link?extLink(link.label,link.url):null,
    prog?h('button',{type:'button',class:'primary',onclick:()=>commit(st=>{st.active_program=st.active_program||{};st.active_program[day.id]={program_id:prog.id,rev:prog.rev??1};})},'Przelacz na: '+prog.label+(m.program?.admissible==='unknown'?' (sprawdz wymagania)':'')):null);
}
function signalPanel(day){
  const rules=A.pkg.plan_b_rules.filter(r=>!r.day_id||r.day_id===day.id);
  const box=h('div',{});
  if(rules.some(r=>r.when?.family_energy_is!==undefined)){
    const set=l=>commit(st=>{st.family_energy={level:l,at:nowIso(),day_id:day.id};});
    box.append(h('div',{class:'card'},h('strong',{},'Energia rodziny teraz'),h('div',{class:'row'},h('button',{type:'button',onclick:()=>set('low')},'Niska'),h('button',{type:'button',onclick:()=>set('ok')},'W porzadku'))));
  }
  const seen=new Set();
  for(const r of rules)for(const s of r.when?.live_signals||[]){
    const key=s.source_id?`${s.signal}:${s.source_id}`:s.signal;if(seen.has(key+(r.when.route_id||'')+(r.stage_id||'')))continue;seen.add(key+(r.when.route_id||'')+(r.stage_id||''));
    const set=v=>commit(st=>{st.live_signals=st.live_signals||{};const e={state:v,at:nowIso(),day_id:day.id};if(s.scope==='route'&&r.when.route_id)e.route_id=r.when.route_id;if(s.scope==='stage'&&r.stage_id)e.stage_id=r.stage_id;st.live_signals[key]=e;});
    box.append(h('div',{class:'card'},h('strong',{},SIGNAL[s.signal]||s.signal),r.when.route_id&&s.scope==='route'?h('div',{class:'muted'},'dotyczy trasy: '+r.when.route_id):null,
      h('div',{class:'row'},h('button',{type:'button',onclick:()=>set('confirmed')},'Tak, potwierdzone'),h('button',{type:'button',onclick:()=>set('denied')},'Nie'))));
  }
  const routes=[...new Set(rules.filter(r=>r.when?.travel_min_over!==undefined).map(r=>r.when.route_id))];
  for(const rid of routes){
    const rt=A.pkg.routes.find(x=>x.id===rid);const inp=h('input',{type:'number',min:'0',max:'1440',placeholder:'minuty dojazdu'});
    box.append(h('div',{class:'card'},h('strong',{},'Aktualny czas dojazdu (min)'),h('div',{class:'muted'},rid),inp,
      h('button',{type:'button',onclick:()=>{const v=Number(inp.value);if(!Number.isFinite(v)||inp.value==='')return;commit(st=>{st.travel_estimates=st.travel_estimates||{};st.travel_estimates[rid]={minutes:Math.round(v),at:nowIso(),rev:rt?.rev??1};});}},'Zapisz')));
  }
  return box;
}
const SIGNAL={transport_unavailable:'Transport niedostepny?',road_blocked:'Droga zablokowana?',delay_reported:'Zgloszono opoznienie?',weather_alert:'Alert pogodowy?',other:'Inny sygnal?'};

// ---------- SOS ----------
const SCEN={miss_departure:'Spoznienie na odjazd',medical:'Pomoc medyczna',no_internet:'Brak internetu',lost_documents:'Utrata dokumentow',other:'Inne'};
function viewSOS(root){
  root.append(h('button',{type:'button',onclick:()=>{A.sos=false;render();}},'Wroc'),h('h2',{},'Awaria / pomoc'),h('p',{class:'muted'},'Numery pochodza z pakietu. Aplikacja nie podaje numeru, gdy nie wie, gdzie jestes.'));
  const day=(currentDay().day||today().day)||A.pkg.days[0];const phase=A.state.day_phase?.[day.id]||'';
  const country=A.sosCountry||undefined;
  const scenarios=[...new Set(A.pkg.emergency.map(e=>e.scenario))];
  for(const sc of scenarios){
    const r=selectEmergency(A.pkg,day,phase,sc,{country});
    root.append(h('h3',{},SCEN[sc]||sc));
    if(r.type==='needs_choice'){
      root.append(h('div',{class:'card warn'},h('div',{},'Gdzie jestes? Wybierz kraj:'),h('div',{class:'row'},r.options.countries.map(c=>h('button',{type:'button',onclick:()=>{A.sosCountry=c;render();}},c)))));continue;
    }
    for(const e of r.items)root.append(h('div',{class:'card'},h('ol',{},e.steps.map(s=>h('li',{},s))),(e.contacts||[]).map(c=>{const src=A.pkg.sources.find(s=>s.id===c.source_id);return h('div',{},extLink(`${c.label}: ${c.tel.replace('tel:','')}`,c.tel,'btn primary'),src?h('div',{class:'muted'},'zrodlo: '+src.label+(src.evidence==='verified'?' (zweryfikowane)':' (niezweryfikowane)')):null);})));
  }
  if(A.sosCountry)root.append(h('button',{type:'button',onclick:()=>{A.sosCountry=null;render();}},'Zmien kraj'));
  const hub=A.pkg.hub_links.filter(l=>l.contexts.includes('emergency'));
  if(hub.length)root.append(h('h3',{},'Skroty'),h('div',{},hub.map(l=>hubItem(l))));
}
function hubItem(l){return h('div',{class:'card'},extLink(l.label,l.url,'btn primary'),h('div',{class:'muted'},({internet_required:'wymaga internetu',works_offline:'dziala offline',local_wifi_only:'tylko lokalne Wi-Fi',unconfirmed:'dostepnosc niepotwierdzona'})[l.availability]||''),h('div',{class:'muted'},l.manual_launch));}

// ---------- More ----------
function viewMore(root){
  if(A.pending)return viewPending(root);
  root.append(h('h2',{},'Wiecej'));
  if(!storage.persistent)root.append(h('div',{class:'card bad'},'Pamiec lokalna jest niedostepna: dane zniknął po zamknieciu. Rob eksport postepu.'));
  root.append(importCard());
  if(A.pkg){
    root.append(timeCard(),manualCard(),addressCard(),readinessCard(),hubCard(),backupCard());
  }
  root.append(prefCard(),helpCard());
}
function importCard(){
  const msg=A.importMsg?h('div',{class:'card '+(A.importMsg.bad?'bad':'ok'),id:'importMsg'},A.importMsg.text,A.importMsg.list?h('ul',{},A.importMsg.list.map(x=>h('li',{},x))):null):null;
  const inp=h('input',{type:'file',id:'pkgFile',accept:'.json,application/json',onchange:e=>onPackageFile(e.target.files[0])});
  return h('div',{class:'card'},h('strong',{},'Import pakietu podrozy'),h('p',{class:'muted'},'Wybierz plik pakietu z Dysku lub pamieci telefonu. Plik jest czytany tylko na tym telefonie i nigdzie nie jest wysylany.'),
    h('label',{for:'pkgFile'},'Plik pakietu (.json)'),inp,msg,
    A.pkg&&hasPrevious(storage,A.tripId)?h('button',{type:'button',class:'danger',id:'rollbackBtn',onclick:onRollback},'Cofnij ostatni import'):null);
}
async function onPackageFile(file){
  A.importMsg=null;if(!file)return;
  if(file.size>MAX_BYTES){A.importMsg={bad:true,text:'Plik jest za duzy.'};return render();}
  let text;try{text=await file.text();}catch{A.importMsg={bad:true,text:'Nie udalo sie odczytac pliku.'};return render();}
  const r=validatePackage(text);
  if(!r.ok){A.importMsg={bad:true,text:`Pakiet odrzucony (${r.errors.length} bledow). Nic nie zostalo zmienione.`,list:r.errors.slice(0,10)};return render();}
  const pkg=JSON.parse(text);
  const same=A.pkg&&A.pkg.trip_id===pkg.trip_id;
  const oldIds=new Set(same?A.pkg.activities.map(a=>a.id):[]),newIds=new Set(pkg.activities.map(a=>a.id));
  A.pending={kind:'package',text,pkg,same,added:[...newIds].filter(i=>!oldIds.has(i)).length,removed:[...oldIds].filter(i=>!newIds.has(i)).length,older:same&&pkg.revision<=A.pkg.revision,other:A.pkg&&!same,confirmOlder:false};
  render();
}
function viewPending(root){
  const p=A.pending;
  if(p.kind==='backup'){
    root.append(h('h2',{},'Odtworzenie z kopii'),h('div',{class:'card warn'},h('p',{},`Kopia podrozy: ${p.v.pkg.title}, wersja ${p.v.pkg.revision}.`),h('p',{},'Zastapi aktywny pakiet i postep tej podrozy na tym telefonie (poprzednia wersja zostaje do cofniecia).'),
      h('button',{type:'button',class:'primary',id:'confirmRestore',onclick:async()=>{try{const r=await restoreBackup(storage,p.raw);const ad=getLocal(storage,'addresses',{});setLocal(storage,'addresses',{...ad,...r.addresses});setLocal(storage,'current_trip',p.v.pkg.trip_id);A.pending=null;A.importMsg={text:'Kopia odtworzona.'};A.notice='Kopia odtworzona.';await load();}catch(e){A.importMsg={bad:true,text:'Odtworzenie nie powiodlo sie: '+e.message};A.pending=null;}render();}},'Odtworz'),
      h('button',{type:'button',onclick:()=>{A.pending=null;render();}},'Anuluj')));return;
  }
  root.append(h('h2',{},'Podglad importu'),h('div',{class:'card'},h('strong',{},p.pkg.title),h('p',{},`Wersja pakietu: ${p.pkg.revision}. Dni: ${p.pkg.days.length}, czynnosci: ${p.pkg.activities.length}.`),
    p.same?h('p',{},`Ta sama podroz. Dodane czynnosci: ${p.added}, usuniete: ${p.removed}. Postep zostanie zachowany.`):h('p',{},p.other?'To INNA podroz niz aktywna: stanie sie aktywna (poprzednia pozostaje zapisana).':'Nowa podroz.'),
    p.older?h('div',{class:'card warn'},h('label',{},h('input',{type:'checkbox',id:'olderOk',onchange:e=>{p.confirmOlder=e.target.checked;}}),' To starsza lub ta sama wersja: potwierdzam import')):null,
    h('button',{type:'button',class:'primary',id:'confirmImport',onclick:async()=>{
      if(p.older&&!p.confirmOlder){A.importMsg={bad:true,text:'Zaznacz potwierdzenie starszej wersji.'};A.pending=null;render();return;}
      try{
        const before=p.same?A.state:emptyState(p.pkg);
        const r=await commitPackage(storage,p.pkg,p.text,before,{prevPkg:p.same?A.pkg:null});
        setLocal(storage,'current_trip',p.pkg.trip_id);A.pending=null;A.viewDay=null;
        A.importMsg={text:`Import zakonczony. Zachowane: ${r.report.kept.length}, nowe: ${r.report.added.length}, osierocone: ${r.report.orphaned.length}, uniewaznione potwierdzenia: ${r.report.invalidated.length}.`+(r.report.conflicts.length?` Konflikty do przejrzenia: ${r.report.conflicts.length}.`:'')};
        A.notice=A.importMsg.text;await load();
      }catch(e){A.importMsg={bad:true,text:'Import przerwany, poprzednia wersja pozostaje aktywna. '+e.message};A.pending=null;}
      render();}},'Importuj'),
    h('button',{type:'button',onclick:()=>{A.pending=null;render();}},'Anuluj')));
}
async function onRollback(){
  try{const r=await rollbackPackage(storage,A.tripId);await load();A.importMsg={text:`Cofnieto do poprzedniej wersji. Postep zachowany (osierocone: ${r.report.orphaned.length}).`};}catch(e){A.importMsg={bad:true,text:'Nie mozna cofnac: '+e.message};}
  render();
}
function timeCard(){
  const hasShip=A.pkg.stages.some(s=>s.time_basis==='ship_manual');if(!hasShip)return h('div',{});
  const inp=h('input',{type:'time',id:'shipTime'});
  const anchor=A.state.time_anchors?.ship;
  return h('div',{class:'card'},h('strong',{},'Czas statku'),h('p',{class:'muted'},'Podaj aktualna godzine na statku (wazne 12 h). Bez niej nie odliczam terminow na statku.'),inp,
    h('button',{type:'button',class:'primary',id:'shipSet',onclick:()=>{if(!inp.value)return;const d=wallClock(Date.now(),'UTC');void d;
      const shipDay=A.pkg.days.find(x=>A.pkg.stages.some(s=>s.time_basis==='ship_manual'&&x.stage_ids.includes(s.id)&&wallClock(Date.now(),x.timezone)?.date===x.date))||today().day||A.pkg.days[0];
      const date=wallClock(Date.now(),shipDay.timezone)?.date||shipDay.date;
      commit(st=>{st.time_anchors=st.time_anchors||{};st.time_anchors.ship={wall:`${date}T${inp.value}`,confirmed_epoch_ms:Date.now()};});}},'Zapisz czas statku'),
    h('button',{type:'button',id:'shipChanged',onclick:()=>commit(st=>{st.ship_time_change_epoch_ms=Date.now();})},'Armator zmienil czas statku'),
    anchor?h('div',{class:'muted'},'Zapisano: '+anchor.wall):null);
}
function manualCard(){
  const offs=A.pkg.deadlines.filter(d=>d.kind==='official');if(!offs.length)return h('div',{});
  const sel=h('select',{id:'manSel'},offs.map(d=>h('option',{value:d.id},d.label)));const inp=h('input',{type:'time',id:'manTime'});
  return h('div',{class:'card'},h('strong',{},'Termin z aplikacji organizatora'),h('p',{class:'muted'},'Jesli organizator podal wczesniejsza godzine, wpisz ja. Skraca bezpieczny cel; nie zmienia pakietu.'),sel,inp,
    h('button',{type:'button',id:'manSet',onclick:()=>{if(!inp.value)return;const d=offs.find(x=>x.id===sel.value);commit(st=>{st.manual_deadlines=st.manual_deadlines||{};st.manual_deadlines[d.id]={time:inp.value,basis:d.basis||'zone',how:'carrier_app',confirmed_at:nowIso(),rev:d.rev??1};});}},'Zapisz'),
    Object.keys(A.state.manual_deadlines||{}).length?h('div',{class:'muted'},'Zapisane: '+Object.entries(A.state.manual_deadlines).map(([k,v])=>`${A.pkg.deadlines.find(d=>d.id===k)?.label||k} ${v.time}`).join('; ')):null);
}
function addressCard(){
  const slots=A.pkg.places.filter(p=>p.kind==='lodging');if(!slots.length)return h('div',{});
  const ad=getLocal(storage,'addresses',{});
  return h('div',{class:'card'},h('strong',{},'Adresy lokalne'),h('p',{class:'muted'},'Adres noclegu wpisujesz tylko tutaj. Zostaje na tym telefonie (jest w pelnej kopii, ktora trzymasz sam).'),
    slots.map(p=>{const inp=h('input',{type:'text',id:'addr-'+p.local_address_slot,maxlength:'300',value:ad[p.local_address_slot]||'',placeholder:'adres'});
      return h('div',{},h('label',{for:'addr-'+p.local_address_slot},p.name+(p.stay?` (${p.stay.from} - ${p.stay.to})`:'')),inp,h('button',{type:'button',onclick:()=>{setLocal(storage,'addresses',{...getLocal(storage,'addresses',{}),[p.local_address_slot]:inp.value.trim()});A.notice='Adres zapisany lokalnie.';render();}},'Zapisz'));}));
}
function readinessCard(){
  const items=A.pkg.readiness||[];if(!items.length)return h('div',{});
  return h('div',{class:'card'},h('strong',{},'Gotowosc do podrozy'),h('ul',{class:'plain'},items.map(r=>{const c=!!A.state.readiness?.[r.id]?.checked;
    return h('li',{},h('label',{},h('input',{type:'checkbox',checked:c,onchange:e=>commit(st=>{st.readiness=st.readiness||{};st.readiness[r.id]={checked:e.target.checked,at:nowIso()};})}),' '+r.label),h('div',{class:'muted'},r.how_to_verify||''));})));
}
function hubCard(){
  const day=(currentDay().day||today().day);const stage=day?currentStage(A.pkg,day,A.state.day_phase?.[day.id]||''):null;
  const links=A.pkg.hub_links.filter(l=>!stage||l.contexts.includes(stage.context));if(!links.length)return h('div',{});
  return h('div',{class:'card'},h('strong',{},'Skroty kontekstowe'),links.map(hubItem));
}
const dl=(name,obj)=>{const blob=new Blob([typeof obj==='string'?obj:JSON.stringify(obj,null,1)],{type:'application/json'});const u=URL.createObjectURL(blob);const a=h('a',{href:u,download:name});document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);};
const stamp=()=>new Date().toISOString().slice(0,10);
function backupCard(){
  const inp=h('input',{type:'file',id:'backupFile',accept:'.json,application/json',onchange:async e=>{const f=e.target.files[0];if(!f)return;const raw=await f.text();const v=await verifyBackup(raw);
    if(!v.ok){A.importMsg={bad:true,text:'Kopia odrzucona. Nic nie zmieniono.',list:v.errors.slice(0,8)};return render();}A.pending={kind:'backup',raw,v};render();}});
  return h('div',{class:'card'},h('strong',{},'Kopie i przenoszenie'),
    h('p',{class:'muted'},'Pliki zawieraja prywatne dane podrozy i NIE sa szyfrowane. Trzymaj je tylko w swoim prywatnym miejscu.'),
    h('button',{type:'button',class:'primary',id:'expBackup',onclick:async()=>{dl(`travel-kopia-${stamp()}.json`,await buildBackup(storage,A.tripId,{addresses:getLocal(storage,'addresses',{})}));}},'Pelna kopia (pakiet + postep)'),
    h('button',{type:'button',id:'expState',onclick:()=>dl(`travel-postep-${stamp()}.json`,A.state)},'Eksport samego postepu'),
    h('button',{type:'button',id:'expPkg',onclick:()=>dl(`travel-pakiet-${stamp()}.json`,A.text)},'Eksport samego pakietu'),
    h('label',{for:'backupFile'},'Odtworz z kopii (drugi telefon lub po awarii)'),inp,
    h('p',{class:'muted'},'Dwa telefony nie synchronizuja sie: kazdy ma wlasny postep.'));
}
function prefCard(){
  const th=getLocal(storage,'theme','auto');
  const set=v=>{setLocal(storage,'theme',v);applyTheme();render();};
  return h('div',{class:'card'},h('strong',{},'Motyw'),h('div',{class:'row'},[['auto','Auto'],['light','Jasny'],['dark','Ciemny']].map(([k,l])=>h('button',{type:'button','aria-pressed':String(th===k),onclick:()=>set(k)},l))));
}
function helpCard(){
  return h('div',{class:'card'},h('strong',{},'O aplikacji'),h('p',{class:'muted'},`Wersja ${APP_VERSION}. Dane tylko na tym telefonie, brak telemetrii. Pamiec lokalna nie jest szyfrowana: nie zastepuje bezpiecznego sejfu na dokumenty.`),
    h('p',{class:'muted'},'Jesli aplikacja nie dziala: uzyj niezaleznego prywatnego przewodnika awaryjnego.'));
}

// ---------- shell ----------
const TABS=[['today','Dzis'],['day','Dzien'],['planb','Plan B'],['more','Wiecej']];
function go(t){A.tab=t;A.sos=false;render();}
function applyTheme(){const t=getLocal(storage,'theme','auto');if(t==='auto')document.documentElement.removeAttribute('data-theme');else document.documentElement.dataset.theme=t;}
function render(){
  const root=clear($('view')),nav=clear($('nav')),ban=clear($('banners'));
  if(A.notice){ban.append(h('div',{class:'card warn',id:'notice'},A.notice,' ',h('button',{type:'button',onclick:()=>{A.notice=null;render();}},'OK')));}
  if(A.updateReady)ban.append(h('div',{class:'card'},'Dostepna nowa wersja aplikacji. Zastosuje sie po zamknieciu i ponownym otwarciu; plan i postep sie nie zmienia.'));
  $('title').textContent=A.pkg?A.pkg.title:'Travel Assistant';
  if(!A.pkg){
    root.append(h('div',{class:'card'},h('h2',{},'Zacznij od importu pakietu'),h('p',{},'Wybierz plik pakietu podrozy z Dysku lub pamieci telefonu.')));
    A.pending?viewPending(root):(root.append(importCard()),root.append(restoreOnly()),root.append(prefCard()));
    $('sosBtn').hidden=true;return;
  }
  $('sosBtn').hidden=false;
  if(A.sos){viewSOS(root);}
  else{({today:viewToday,day:viewDay,planb:viewPlanB,more:viewMore})[A.tab](root);}
  for(const [k,l] of TABS)nav.append(h('button',{type:'button',id:'tab-'+k,'aria-current':A.tab===k&&!A.sos?'page':false,onclick:()=>go(k)},l));
}
function restoreOnly(){
  const inp=h('input',{type:'file',id:'backupFile',accept:'.json,application/json',onchange:async e=>{const f=e.target.files[0];if(!f)return;const raw=await f.text();const v=await verifyBackup(raw);
    if(!v.ok){A.importMsg={bad:true,text:'Kopia odrzucona. Nic nie zmieniono.',list:v.errors.slice(0,8)};return render();}A.pending={kind:'backup',raw,v};render();}});
  return h('div',{class:'card'},h('strong',{},'Odtworz z kopii'),h('label',{for:'backupFile'},'Plik kopii (.json)'),inp);
}
$('sosBtn').addEventListener('click',()=>{A.sos=true;render();});

// ---------- boot ----------
(async()=>{
  applyTheme();
  try{await load();}catch(e){A.notice='Nie udalo sie wczytac danych lokalnych.';}
  render();
  if('serviceWorker' in navigator){
    try{
      const reg=await navigator.serviceWorker.register('sw.js');
      const check=()=>{if(reg.waiting&&navigator.serviceWorker.controller){A.updateReady=true;render();}};
      reg.addEventListener('updatefound',()=>{const w=reg.installing;w&&w.addEventListener('statechange',()=>{if(w.state==='installed')check();});});
      check();reg.update().catch(()=>{});
    }catch{}
  }
})();
