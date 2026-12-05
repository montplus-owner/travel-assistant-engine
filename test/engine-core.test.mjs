import test from 'node:test';
import assert from 'node:assert/strict';
import {wallClock,anchorNow,nowOn,selectDay,resolveClock,deadlineStatus,toMinutes,ANCHOR_MAX_MS,MISMATCH_MS} from '../src/time.mjs';
import {nextAction,selectPlanB,selectEmergency,visibleActivities,ruleOrder,checkState,fresh,programAdmissibility} from '../src/next.mjs';
import {load,clone} from './helpers.mjs';

const pkg=load('TRIP_PACKAGE_EXAMPLE.json');
const T=iso=>Date.parse(iso);
const day=id=>pkg.days.find(d=>d.id===id),dl=id=>pkg.deadlines.find(d=>d.id===id),stage=id=>pkg.stages.find(s=>s.id===id);
const ctx=(dayId,iso,state={},phase,over={})=>({pkg,day:day(dayId),nowMs:T(iso),state:{activities:{},...state},phase,deviceZone:'Europe/Warsaw',...over});
const DS=(id,c)=>deadlineStatus(dl(id),c);
const SHIP={ship:{wall:'2030-05-12T10:00',confirmed_epoch_ms:T('2030-05-12T15:00:00Z')}};

// ---------- czas ----------
test('ta sama chwila: rozne daty w roznych strefach, polnoc w strefie dnia',()=>{
  assert.equal(wallClock(T('2030-05-10T03:30:00Z'),'America/Chicago').date,'2030-05-09');
  assert.equal(wallClock(T('2030-05-10T03:30:00Z'),'Europe/Warsaw').date,'2030-05-10');
  const a=wallClock(T('2030-05-10T04:59:00Z'),'America/Chicago'),b=wallClock(T('2030-05-10T05:00:00Z'),'America/Chicago');
  assert.deepEqual([a.date,a.minute,b.date,b.minute],['2030-05-09',1439,'2030-05-10',0]);
  assert.equal(wallClock(NaN,'Europe/Warsaw'),null);assert.equal(wallClock(1,'Nie/Ma'),null);
});
test('dzien biezacy: wg strefy dnia, poza podroza, podglad; zegar telefonu nie wybiera dnia sam',()=>{
  assert.equal(selectDay(pkg,T('2030-05-10T03:30:00Z')).mode,'outside');
  assert.equal(selectDay(pkg,T('2030-05-09T17:00:00Z')).day.id,'d0');
  assert.equal(selectDay(pkg,T('2030-05-10T15:00:00Z')).day.id,'d1');
  const p=selectDay(pkg,T('2030-05-10T15:00:00Z'),{overrideDate:'2030-05-12'});assert.deepEqual([p.mode,p.day.id],['preview','d3']);
  assert.equal(selectDay(pkg,T('2030-05-10T15:00:00Z'),{overrideDate:'2030-05-10'}).mode,'today');
  assert.equal(selectDay(pkg,T('2030-05-10T15:00:00Z'),{overrideDate:'2031-01-01'}).mode,'today');
});
test('niejednoznaczny dzien (dwa dni pasuja do tej samej chwili): brak wyboru "na oko", wybor uzytkownika rozstrzyga',()=>{
  const p=clone(pkg);const d4=p.days.find(d=>d.id==='d4');d4.date='2030-05-12';
  const now=T('2030-05-12T15:00:00Z');
  const r=selectDay(p,now);assert.deepEqual([r.mode,r.day,r.candidates.map(d=>d.id).sort()],['ambiguous',null,['d3','d4']]);
  assert.equal(selectDay(p,now,{state:{current_day_id:'d4'}}).day.id,'d4');
  assert.equal(selectDay(p,now,{state:{current_day_id:'d1'}}).mode,'ambiguous'); // wybor spoza kandydatow nie pomaga
});
test('reczna korekta dnia, gdy zegar nie pasuje do zadnego dnia',()=>{
  const r=selectDay(pkg,T('2030-05-10T03:30:00Z'),{state:{current_day_id:'d1'}});assert.deepEqual([r.mode,r.day.id],['manual','d1']);
});
test('kotwica czasu: wazna 12 h, wygasla, cofniety zegar, smieci',()=>{
  const a=SHIP.ship;
  assert.equal(anchorNow(a,a.confirmed_epoch_ms+30*60e3,null).instant,Date.UTC(2030,4,12,10,30));
  assert.equal(anchorNow(a,a.confirmed_epoch_ms+ANCHOR_MAX_MS+1,null).invalid,'expired');
  assert.equal(anchorNow(a,a.confirmed_epoch_ms-1,null).invalid,'rolled_back');
  assert.equal(anchorNow({wall:'2030-02-31T10:00',confirmed_epoch_ms:1},2,null).invalid,'bad');
  assert.equal(anchorNow(undefined,1,null).invalid,'bad');
});
test('resolveClock: statek bez potwierdzenia => brak zegara i ostrzezenie, nie zgadujemy',()=>{
  const r=resolveClock(stage('st-ship'),day('d3'),T('2030-05-12T15:00:00Z'),{},null);
  assert.equal(r.clock,null);assert.deepEqual(r.warnings,['ship_time_unknown']);
});
test('resolveClock: czas statku z kotwicy, wygasniecie i cofniecie zegara urzadzenia',()=>{
  const st={time_anchors:SHIP};
  assert.equal(resolveClock(stage('st-ship'),day('d3'),T('2030-05-12T15:20:00Z'),st).clock.minute,620);
  assert.deepEqual(resolveClock(stage('st-ship'),day('d3'),T('2030-05-13T04:00:00Z'),st).warnings,['ship_time_expired']);
  const rb=resolveClock(stage('st-ship'),day('d3'),T('2030-05-12T14:00:00Z'),st);assert.equal(rb.clock,null);assert.deepEqual(rb.warnings,['device_clock_rolled_back']);
});
test('resolveClock: czas portu (strefa) niezalezny od czasu statku i od strefy telefonu',()=>{
  assert.deepEqual(resolveClock(stage('st-terminal'),day('d2'),T('2030-05-11T15:00:00Z'),{},'Asia/Tokyo').clock,{date:'2030-05-11',minute:600});
});
test('zegar urzadzenia niezgodny z kotwica strefowa => kotwica wygrywa + ostrzezenie; cofniety zegar => brak zegara',()=>{
  const st2={time_anchors:{'America/Chicago':{wall:'2030-05-11T07:00',confirmed_epoch_ms:T('2030-05-11T15:00:00Z')}}};
  const r2=resolveClock(stage('st-terminal'),day('d2'),T('2030-05-11T15:10:00Z'),st2);
  assert.equal(r2.clock.minute,7*60+10);assert.deepEqual(r2.warnings,['device_clock_mismatch']);
  const rb=resolveClock(stage('st-terminal'),day('d2'),T('2030-05-11T14:00:00Z'),st2);assert.equal(rb.clock,null);assert.deepEqual(rb.warnings,['device_clock_rolled_back']);
  const ok={time_anchors:{'America/Chicago':{wall:'2030-05-11T10:00',confirmed_epoch_ms:T('2030-05-11T15:00:00Z')}}};
  assert.deepEqual(resolveClock(stage('st-terminal'),day('d2'),T('2030-05-11T15:40:00Z'),ok).warnings,[]);
  assert.ok(MISMATCH_MS>0);
});
test('skok zegara urzadzenia w obie strony (>5 min): brak odliczania, jawne ostrzezenie',()=>{
  for(const skew of [+20*60e3,-20*60e3]){
    const r=nowOn({basis:'zone',tz:'America/Chicago'},T('2030-05-10T15:00:00Z'),{},skew);
    assert.deepEqual([r.instant,r.warnings],[null,['device_clock_jumped']]);
    const s=DS('dl-d1-return',ctx('d1','2030-05-10T15:00:00Z',{},'ph-out',{skewMs:skew}));
    assert.deepEqual([s.state,s.reason],['needs_check','clock_unknown']);assert.ok(s.warnings.includes('device_clock_jumped'));
  }
  assert.equal(DS('dl-d1-return',ctx('d1','2030-05-10T15:00:00Z',{},'ph-out',{skewMs:60e3})).state,'countdown'); // maly dryf toleruje
});
test('resolveClock: device_local wymaga strefy urzadzenia; stage none => brak zegara',()=>{
  assert.equal(resolveClock({time_basis:'device_local'},day('d1'),T('2030-05-10T15:00:00Z'),{},null).clock,null);
  assert.ok(resolveClock({time_basis:'device_local'},day('d1'),T('2030-05-10T15:00:00Z'),{},'Europe/Warsaw').clock);
  assert.equal(resolveClock(stage('st-prep'),day('d1'),1,{},null).clock,null);
});

// ---------- terminy ----------
test('official bez godziny: potrzeba sprawdzenia, brak odliczania (brak falszywej precyzji)',()=>{
  const r=DS('dl-d3-allaboard',ctx('d3','2030-05-12T15:00:00Z',{time_anchors:SHIP},'ph-ashore'));
  assert.deepEqual([r.state,r.reason,r.claim],['needs_check','time_unknown','official_unknown_time']);assert.equal(r.remaining,undefined);
});
test('claim: niepotwierdzony official zostaje official; potwierdzony ma wlasny; cel to plan_target',()=>{
  assert.equal(DS('dl-d2-slot',ctx('d2','2030-05-11T14:00:00Z',{},'ph-out')).claim,'official_unconfirmed');
  assert.equal(DS('dl-d0-checkin',ctx('d0','2030-05-09T14:00:00Z',{},'ph-home')).claim,'official_confirmed');
  assert.equal(DS('dl-d1-return',ctx('d1','2030-05-10T15:00:00Z',{},'ph-out')).claim,'plan_target');
});
test('multistrefowy dzien: termin odprawy liczony na rzeczywistej chwili w strefie Warszawy',()=>{
  const r=DS('dl-d0-checkin',ctx('d0','2030-05-09T14:00:00Z',{},'ph-home')); // 16:00 w Warszawie, termin 18:30
  assert.deepEqual([r.target_instant,r.remaining],[T('2030-05-09T16:30:00Z'),150]);
  assert.equal(r.level,'soon');
});
test('cel planistyczny liczony od terminu oficjalnego; bufor odjety RAZ',()=>{
  const r=DS('dl-d2-leave',ctx('d2','2030-05-11T14:00:00Z',{},'ph-out')); // 09:00 Chicago; official 12:00 - 90 = 10:30
  assert.deepEqual([r.target_instant,r.remaining,r.via],[T('2030-05-11T15:30:00Z'),90,'official']);
});
test('bufor a prog ostrzezenia to dwie rozne wartosci: warn_min zmienia poziom, nie cel',()=>{
  const a=clone(dl('dl-d0-leave'));a.warn_min=10;const b=clone(dl('dl-d0-leave'));b.warn_min=120;
  const c=ctx('d0','2030-05-09T13:30:00Z',{},'ph-home'); // cel 17:00 Warszawa = 15:00Z => zostalo 90
  const ra=deadlineStatus(a,c),rb=deadlineStatus(b,c);
  assert.equal(ra.target_instant,rb.target_instant);assert.equal(ra.remaining,90);
  assert.equal(ra.level,'soon');assert.equal(rb.level,'critical');
});
test('official niepotwierdzony/nieznany + cel planistyczny: cel zostaje, ostrzezenie, bez udawania dokladnosci',()=>{
  const c=ctx('d3','2030-05-12T15:00:00Z',{time_anchors:SHIP},'ph-ashore');
  const r=DS('dl-d3-aboard',c);
  assert.equal(r.state,'countdown');assert.equal(r.remaining,300);assert.ok(r.warnings.includes('official_needs_confirmation'));assert.equal(r.via,'plan');
});
test('reczne wczesniejsze potwierdzenie skraca bezpieczny cel (bufor raz), dowod pakietu bez zmian',()=>{
  const before=JSON.stringify(pkg);
  const man={manual_deadlines:{'dl-d2-slot':{time:'11:00',basis:'zone',timezone:'America/Chicago',how:'carrier_app',confirmed_at:'2030-05-10T12:00:00Z',rev:1}}};
  const c=ctx('d2','2030-05-11T14:00:00Z',man,'ph-out');
  const leave=DS('dl-d2-leave',c);assert.deepEqual([leave.target_instant,leave.shortened,leave.via],[T('2030-05-11T14:30:00Z'),true,'manual']);
  const slot=DS('dl-d2-slot',c);assert.deepEqual([slot.target_instant,slot.shortened,slot.claim],[T('2030-05-11T16:00:00Z'),true,'official_unconfirmed']);
  assert.equal(JSON.stringify(pkg),before);
});
test('reczny pozniejszy termin nie wydluza celu; reczny z innej daty nie skraca',()=>{
  const late={manual_deadlines:{'dl-d2-slot':{time:'13:00',basis:'zone',how:'staff',confirmed_at:'2030-05-10T12:00:00Z',rev:1}}};
  assert.equal(DS('dl-d2-leave',ctx('d2','2030-05-11T14:00:00Z',late,'ph-out')).target_instant,T('2030-05-11T15:30:00Z'));
  const other={manual_deadlines:{'dl-d2-slot':{time:'09:00',date:'2030-05-12',basis:'zone',how:'staff',confirmed_at:'2030-05-10T12:00:00Z',rev:1}}};
  assert.equal(DS('dl-d2-slot',ctx('d2','2030-05-11T14:00:00Z',other,'ph-out')).target_instant,T('2030-05-11T17:00:00Z'));
});
test('reczne potwierdzenie ze starej rewizji terminu jest uniewaznione (znaczenie sie zmienilo)',()=>{
  const p=clone(pkg);p.deadlines.find(d=>d.id==='dl-d2-slot').rev=2;
  const man={manual_deadlines:{'dl-d2-slot':{time:'11:00',basis:'zone',how:'carrier_app',confirmed_at:'2030-05-10T12:00:00Z',rev:1}}};
  const c={...ctx('d2','2030-05-11T14:00:00Z',man,'ph-out'),pkg:p};
  const r=deadlineStatus(p.deadlines.find(d=>d.id==='dl-d2-slot'),c);
  assert.equal(r.target_instant,T('2030-05-11T17:00:00Z'));assert.ok(r.warnings.includes('manual_confirmation_stale'));
});
test('reczny czas dla official bez godziny: znany termin; cel planistyczny skrocony (czas statku)',()=>{
  const st={time_anchors:SHIP,manual_deadlines:{'dl-d3-allaboard':{time:'14:00',basis:'ship_manual',how:'carrier_app',confirmed_at:'2030-05-12T15:00:00Z',rev:1}}};
  const c=ctx('d3','2030-05-12T15:00:00Z',st,'ph-ashore');
  const r=DS('dl-d3-allaboard',c);assert.deepEqual([r.state,r.remaining,r.claim],['countdown',14*60-600,'official_unknown_time']);
  const aboard=DS('dl-d3-aboard',c);assert.deepEqual([aboard.remaining,aboard.shortened,aboard.via],[14*60-30-600,true,'manual']);
});
test('zmiana czasu statku przez armatora: stare reczne potwierdzenie wymaga ponownego potwierdzenia',()=>{
  const st={time_anchors:SHIP,ship_time_change_epoch_ms:T('2030-05-12T16:00:00Z'),manual_deadlines:{'dl-d3-allaboard':{time:'14:00',basis:'ship_manual',how:'carrier_app',confirmed_at:'2030-05-12T15:00:00Z',rev:1}}};
  const c=ctx('d3','2030-05-12T17:00:00Z',{...st,time_anchors:{ship:{wall:'2030-05-12T12:00',confirmed_epoch_ms:T('2030-05-12T17:00:00Z')}}},'ph-ashore');
  const r=DS('dl-d3-allaboard',c);assert.deepEqual([r.state,r.reason],['needs_check','reconfirm_after_ship_time_change']);
  const ok=ctx('d3','2030-05-12T17:00:00Z',{...st,ship_time_change_epoch_ms:T('2030-05-12T14:00:00Z'),time_anchors:{ship:{wall:'2030-05-12T12:00',confirmed_epoch_ms:T('2030-05-12T17:00:00Z')}}},'ph-ashore');
  assert.equal(DS('dl-d3-allaboard',ok).state,'countdown');
});
test('statek bez czasu: cel planistyczny w czasie statku => sprawdz zegar, bez odliczania',()=>{
  const r=DS('dl-d3-aboard',ctx('d3','2030-05-12T15:00:00Z',{},'ph-ashore'));
  assert.deepEqual([r.state,r.reason],['needs_check','clock_unknown']);
});
test('terminy: fazy, inna data, poziomy, strefa terminu',()=>{
  const c=(m,ph='ph-out')=>ctx('d1','2030-05-10T15:00:00Z',{},ph,{nowMs:T('2030-05-10T05:00:00Z')+m*60e3}); // 00:00 Chicago + m
  assert.equal(DS('dl-d1-return',c(0,'ph-hotel')),null);
  assert.equal(DS('dl-d1-return',c(0,'')).applies,'unknown_phase');
  assert.equal(DS('dl-d1-return',c(11*60)).level,'ok');assert.equal(DS('dl-d1-return',c(13*60)).level,'soon');
  assert.equal(DS('dl-d1-return',c(14*60+10)).level,'critical');assert.equal(DS('dl-d1-return',c(15*60+1)).level,'passed');
  assert.equal(DS('dl-d1-return',ctx('d1','2030-05-11T15:00:00Z',{},'ph-out')),null);
  const d={...dl('dl-d1-return'),timezone:'Europe/Warsaw',id:'x'};
  assert.equal(deadlineStatus(d,ctx('d1','2030-05-10T10:00:00Z',{},'ph-out')).remaining,15*60-12*60);
});
test('toMinutes',()=>{assert.equal(toMinutes('24:00'),null);assert.equal(toMinutes('9:00'),null);assert.equal(toMinutes('09:05'),545);});

// ---------- swiezosc ----------
test('fresh: granice wieku, przyszlosc, smieci',()=>{
  const n=T('2030-05-10T15:00:00Z');
  assert.equal(fresh('2030-05-10T14:30:00Z',n,30),true);assert.equal(fresh('2030-05-10T14:29:00Z',n,30),false);
  assert.equal(fresh('2030-05-10T15:03:00Z',n,30),true);assert.equal(fresh('2030-05-10T15:10:00Z',n,30),false); // zegar w tyl/przyszlosc
  assert.equal(fresh('x',n,30),false);assert.equal(fresh(undefined,n,30),false);
});
test('check: wynik tylko jawny, swiezy i zgodny rewizyjnie; inaczej UNKNOWN',()=>{
  const mk=(res,at='2030-05-10T14:50:00Z',rev=1)=>ctx('d1','2030-05-10T15:00:00Z',{check_results:{'chk-museum-open':{result:res,at,rev}}},'ph-out');
  assert.equal(checkState('chk-museum-open',mk('met')).result,'met');
  assert.equal(checkState('chk-museum-open',mk('unmet')).result,'unmet');
  assert.deepEqual([checkState('chk-museum-open',mk('met','2030-05-10T10:00:00Z')).result,checkState('chk-museum-open',mk('met','2030-05-10T10:00:00Z')).why],['unknown','stale']);
  assert.equal(checkState('chk-museum-open',mk('met',undefined,2)).why,'stale_revision');
  assert.equal(checkState('chk-museum-open',ctx('d1','2030-05-10T15:00:00Z',{},'ph-out')).why,'missing');
  assert.equal(checkState('chk-nie-ma',mk('met')).why,'no_such_check');
});

// ---------- Next Action ----------
const done=(...ids)=>({activities:Object.fromEntries(ids.map(i=>[i,{status:'done',at:'x'}]))});
test('NEXT: kolejnosc harmonogramu, a zaleznosc done != skipped',()=>{
  const c=(st)=>ctx('d0','2030-05-09T12:00:00Z',st,'ph-home');
  assert.equal(nextAction(c({})).activity.id,'a-d0-checkin');
  const skipped={activities:{'a-d0-checkin':{status:'skipped',at:'x'}}};
  const r=nextAction(c(skipped));assert.equal(r.type,'blocked');assert.deepEqual(r.blocked[0],{id:'a-d0-flight',reason:'depends_on',on:['a-d0-checkin']});
  assert.equal(nextAction(c(done('a-d0-checkin'))).activity.id,'a-d0-flight');
});
test('NEXT: depends_on_settled odblokowuje po skipped (wariant alternatywny)',()=>{
  const alt={active_program:{d1:{program_id:'prog-d1-alt',rev:1}}};
  const st=(cafe)=>({...alt,activities:{'a-d1-breakfast':{status:'done'},'a-d1-alt-cafe':{status:cafe}}});
  const c=s=>ctx('d1','2030-05-10T15:00:00Z',s,'ph-out',{nowMs:T('2030-05-10T12:00:00Z')});
  assert.equal(nextAction(c(st('skipped'))).activity.id,'a-d1-alt-walk');
  assert.equal(nextAction(c(st('pending'))).activity.id,'a-d1-alt-cafe');
});
test('NEXT: zaleznosc od czynnosci spoza wybranego wariantu nie blokuje i nie pomija automatycznie',()=>{
  const p=clone(pkg);p.activities.find(a=>a.id==='a-d1-alt-walk').depends_on_settled=['a-d1-museum']; // museum tylko w programie podstawowym
  const st={active_program:{d1:{program_id:'prog-d1-alt',rev:1}},activities:{'a-d1-breakfast':{status:'done'},'a-d1-alt-cafe':{status:'done'}}};
  const c={...ctx('d1','2030-05-10T12:00:00Z',st,'ph-out'),pkg:p};const before=JSON.stringify(st);
  const r=nextAction(c);assert.equal(r.activity.id,'a-d1-alt-walk');assert.deepEqual(r.ignored_dependencies,['a-d1-museum']);
  assert.equal(JSON.stringify(st),before); // nic nie oznaczono jako pominiete
  // w wariancie podstawowym ta sama zaleznosc nie istnieje (alt-walk niewidoczna), a powrot (HARD) nie czeka na muzeum
  const main=nextAction({...ctx('d1','2030-05-10T12:00:00Z',done('a-d1-breakfast'),'ph-out'),pkg:p});
  assert.notEqual(main.type,'blocked');
});
test('NEXT: opcjonalna czynnosc o nieznanym warunku nie przeslania HARD (bezpieczenstwo przed atrakcja)',()=>{
  const r=nextAction(ctx('d1','2030-05-10T12:00:00Z',done('a-d1-breakfast'),'ph-out')); // muzeum: kontrola LIVE nieznana
  assert.equal(r.type,'activity');assert.equal(r.activity.id,'a-d1-return');assert.equal(r.pending_checks.activity_id,'a-d1-museum');
});
test('NEXT: kontrola LIVE: met => gotowa, unmet => zablokowana, stary wynik => sprawdz',()=>{
  const mk=(res,at='2030-05-10T11:50:00Z')=>ctx('d1','2030-05-10T12:00:00Z',{...done('a-d1-breakfast'),check_results:{'chk-museum-open':{result:res,at,rev:1}}},'ph-out');
  assert.equal(nextAction(mk('met')).activity.id,'a-d1-museum');
  assert.equal(nextAction(mk('unmet')).activity.id,'a-d1-return');
  assert.equal(nextAction(mk('met','2030-05-10T08:00:00Z')).pending_checks.activity_id,'a-d1-museum');
});
test('NEXT: wymaganie blokujace decyduje wynik kontroli; sam tekst nie czyni czynnosci gotowa',()=>{
  const base=(res,at='2030-05-11T12:50:00Z',rev=1)=>ctx('d2','2030-05-11T13:00:00Z',res?{check_results:{'chk-ride-safety':{result:res,at,rev}}}:{},'ph-hotel');
  const none=nextAction(base(null));assert.equal(none.type,'needs_check');assert.equal(none.activity.id,'a-d2-transfer');assert.equal(none.checks[0].type,'requirement');
  assert.equal(nextAction(base('met')).activity.id,'a-d2-transfer');
  const unmet=nextAction(base('unmet'));assert.equal(unmet.type,'blocked');assert.equal(unmet.blocked[0].reason,'requirement_unmet');
  assert.equal(nextAction(base('met','2030-05-10T01:00:00Z')).type,'needs_check'); // stary wynik (>12 h)
  assert.equal(nextAction(base('met',undefined,9)).type,'needs_check');               // inna rewizja kontroli
});
test('NEXT: warunek remaining_min_at_least liczony wzgledem wskazanego terminu; brak zegara statku => sprawdz',()=>{
  const none=nextAction(ctx('d3','2030-05-12T15:00:00Z',{},'ph-ashore'));assert.equal(none.activity.id,'a-d3-return');assert.equal(none.pending_checks.activity_id,'a-d3-excursion'); // spacer czeka na sprawdzenie, HARD gotowa
  const withShip=nextAction(ctx('d3','2030-05-12T15:00:00Z',{time_anchors:SHIP},'ph-ashore')); // zostalo 300 min >= 120
  assert.equal(withShip.activity.id,'a-d3-excursion');
  const late=nextAction(ctx('d3','2030-05-12T19:00:00Z',{time_anchors:{ship:{wall:'2030-05-12T13:00',confirmed_epoch_ms:T('2030-05-12T19:00:00Z')}}},'ph-ashore')); // 13:00 statku, zostalo 120... 
  assert.ok(['activity','deadline'].includes(late.type));
});
test('NEXT: krytyczny termin ma pierwszenstwo, nieznane terminy official trafiaja do alertow, nic nie jest zmieniane',()=>{
  const st={activities:{}},before=JSON.stringify(st);
  const r=nextAction(ctx('d1','2030-05-10T15:00:00Z',st,'ph-out',{nowMs:T('2030-05-10T05:00:00Z')+14*60*60e3+20*60e3}));
  assert.deepEqual([r.type,r.suggest_plan_b],['deadline',true]);assert.equal(JSON.stringify(st),before);
  const d3=nextAction(ctx('d3','2030-05-12T15:00:00Z',{time_anchors:SHIP},'ph-ashore'));
  assert.ok(d3.alerts.some(a=>a.id==='dl-d3-allaboard'&&a.reason==='time_unknown'));
});
test('NEXT: programy: domyslnie podstawowy; aktywny alternatywny podmienia zestaw; zmieniona rewizja programu => powrot do podstawowego z ostrzezeniem',()=>{
  const ids=st=>visibleActivities(pkg,day('d1'),st).map(a=>a.id).sort();
  assert.deepEqual(ids({}),['a-d1-breakfast','a-d1-museum','a-d1-return']);
  assert.deepEqual(ids({active_program:{d1:{program_id:'prog-d1-alt',rev:1}}}),['a-d1-alt-cafe','a-d1-alt-walk','a-d1-breakfast','a-d1-return']);
  assert.deepEqual(ids({active_program:{d1:{program_id:'prog-d1-alt',rev:7}}}),['a-d1-breakfast','a-d1-museum','a-d1-return']);
  const n=nextAction(ctx('d1','2030-05-10T12:00:00Z',{active_program:{d1:{program_id:'prog-d1-alt',rev:7}}},'ph-out'));assert.deepEqual(n.notes,['program_choice_stale']);
});
test('NEXT: wszystko zalatwione => all_done',()=>{
  const ids=pkg.activities.filter(a=>a.day_id==='d1').map(a=>a.id);
  assert.equal(nextAction(ctx('d1','2030-05-10T15:00:00Z',done(...ids),'ph-out')).type,'all_done');
});

// ---------- Plan B ----------
const ids=r=>r.matches.map(x=>x.rule.id),chk=r=>r.needs_check.map(x=>x.rule.id);
const NOW='2030-05-10T15:00:00Z',FR='2030-05-10T14:50:00Z',OLD='2030-05-10T09:00:00Z';
const D1=(st,phase='ph-out',iso=NOW)=>ctx('d1',iso,st,phase);
test('PB: przejazd > 75 min z SWIEZEGO wpisu uzytkownika => program alternatywny; szacunek pakietu to nie wynik biezacy',()=>{
  const r=selectPlanB(D1({travel_estimates:{'rt-d1-museum':{minutes:80,at:FR,rev:1}}}));assert.ok(ids(r).includes('pb-d1-far'));
  assert.equal(r.matches.find(x=>x.rule.id==='pb-d1-far').rule.recommendation.switch_to_program_id,'prog-d1-alt');
  assert.ok(!ids(selectPlanB(D1({travel_estimates:{'rt-d1-museum':{minutes:60,at:FR,rev:1}}}))).includes('pb-d1-far'));
  const noOwn=selectPlanB(D1({}));assert.ok(!ids(noOwn).includes('pb-d1-far'));assert.ok(chk(noOwn).includes('pb-d1-far')); // 40 z pakietu nie jest LIVE => sprawdz
});
test('PB: estymata planistyczna pakietu tylko gdy regula ja jawnie dopuszcza (accept_planning_estimate)',()=>{
  const p=clone(pkg);const r=p.plan_b_rules.find(x=>x.id==='pb-d1-far');r.when.accept_planning_estimate=true;r.when.travel_min_over=30;
  const out=selectPlanB({...D1({}),pkg:p});const m=out.matches.find(x=>x.rule.id==='pb-d1-far');assert.ok(m);assert.equal(m.planning_estimate,true);
});
test('PB: wpis trasy przeterminowany albo ze starej rewizji trasy => UNKNOWN (sprawdz), nie wynik',()=>{
  const stale=selectPlanB(D1({travel_estimates:{'rt-d1-museum':{minutes:90,at:OLD,rev:1}}}));
  assert.ok(!ids(stale).includes('pb-d1-far'));assert.ok(chk(stale).includes('pb-d1-far'));
  const rev=selectPlanB(D1({travel_estimates:{'rt-d1-museum':{minutes:90,at:FR,rev:2}}}));
  assert.ok(!ids(rev).includes('pb-d1-far'));assert.match(rev.needs_check.find(x=>x.rule.id==='pb-d1-far').missing[0],/stale_revision/);
});
test('PB: brak szacunku trasy (est_kind unknown) => do sprawdzenia, a nie ciche pominiecie',()=>{
  const p=clone(pkg);const r0=p.routes.find(r=>r.id==='rt-d1-museum');r0.est_kind='unknown';delete r0.est_minutes;
  const r=selectPlanB({...D1({}),pkg:p});assert.ok(chk(r).includes('pb-d1-far'));
  assert.match(r.needs_check.find(x=>x.rule.id==='pb-d1-far').missing[0],/^travel_estimate:rt-d1-museum/);
});
test('PB: LIVE: potwierdzony swiezy i z tego dnia => regula; denied => nie; brak/stary/inny dzien => UNKNOWN',()=>{
  const sig=(over={})=>({live_signals:{'road_blocked:src-traffic':{state:'confirmed',at:FR,day_id:'d1',...over}}});
  assert.ok(ids(selectPlanB(D1(sig()))).includes('pb-d1-road'));
  assert.ok(!ids(selectPlanB(D1(sig({state:'denied'})))).includes('pb-d1-road'));
  for(const [over,why] of [[{at:OLD},'stale'],[{day_id:'d2'},'other_day'],[{day_id:undefined},'scope_unknown']]){
    const r=selectPlanB(D1(sig(over)));assert.ok(!ids(r).includes('pb-d1-road'),why);assert.ok(chk(r).includes('pb-d1-road'),why);
    assert.match(r.needs_check.find(x=>x.rule.id==='pb-d1-road').missing[0],new RegExp(why));
  }
  const none=selectPlanB(D1({}));assert.ok(chk(none).includes('pb-d1-road'));
});
test('PB: energia rodziny: swieza low => regula; ok => nie; stara albo z innego dnia => UNKNOWN (nie "niska")',()=>{
  const fe=(over={})=>({family_energy:{level:'low',at:FR,day_id:'d1',...over}});
  assert.ok(ids(selectPlanB(D1(fe()))).includes('pb-d1-energy'));
  assert.ok(!ids(selectPlanB(D1(fe({level:'ok'})))).includes('pb-d1-energy'));
  for(const over of [{at:OLD},{day_id:'d2'},{at:'2030-05-09T15:00:00Z'}]){const r=selectPlanB(D1(fe(over)));assert.ok(!ids(r).includes('pb-d1-energy'));assert.ok(chk(r).includes('pb-d1-energy'));}
  assert.ok(chk(selectPlanB(D1({}))).includes('pb-d1-energy'));
});
test('PB: deterministyczne rozstrzyganie: klasa safety, priorytet, regula dniowa, liczba warunkow, id; niezalezne od kolejnosci w pakiecie',()=>{
  const st={family_energy:{level:'low',at:FR,day_id:'d1'},live_signals:{'road_blocked:src-traffic':{state:'confirmed',at:FR,day_id:'d1'}},travel_estimates:{'rt-d1-museum':{minutes:90,at:FR,rev:1}}};
  const base=selectPlanB(D1(st));assert.deepEqual(ids(base),['pb-d1-road','pb-d1-far','pb-d1-energy']);assert.equal(base.primary.rule.id,'pb-d1-road');
  for(let i=0;i<6;i++){const p=clone(pkg);p.plan_b_rules=[...p.plan_b_rules].sort(()=>Math.random()-0.5);assert.deepEqual(ids(selectPlanB({...D1(st),pkg:p})),ids(base));}
  const a={id:'r-b',priority:50,day_id:'d1',when:{a:1}},b={id:'r-a',priority:50,when:{a:1,b:2}},c={id:'r-c',priority:50,day_id:'d1',when:{a:1,b:2}},d={id:'r-d',priority:50,day_id:'d1',when:{a:1,b:2}};
  assert.deepEqual([a,b,c,d].sort(ruleOrder).map(r=>r.id),['r-c','r-d','r-b','r-a']);
});
test('PB: reguly bezpieczenstwa (rank_class safety) maja pierwszenstwo nad wyzszym priorytetem liczbowym',()=>{
  const hi={id:'r-hi',priority:100,rank_class:'normal'},lo={id:'r-lo',priority:1,rank_class:'safety'};
  assert.deepEqual([hi,lo].sort(ruleOrder).map(r=>r.id),['r-lo','r-hi']);
  const p=clone(pkg);p.plan_b_rules.find(r=>r.id==='pb-d1-energy').rank_class='safety'; // priorytet 55 < 75 (road)
  const st={family_energy:{level:'low',at:FR,day_id:'d1'},live_signals:{'road_blocked:src-traffic':{state:'confirmed',at:FR,day_id:'d1'}}};
  assert.equal(selectPlanB({...D1(st),pkg:p}).primary.rule.id,'pb-d1-energy');
});
test('PB: przelaczenie na program niedopuszczalny (blokujace wymaganie niespelnione) jest odrzucone; nieznane => oznaczone',()=>{
  const p=clone(pkg);p.activities.find(a=>a.id==='a-d1-alt-cafe').requirements=[{kind:'safety_equipment',text:'Fikcyjne wymaganie',check_id:'chk-ride-safety',blocking:true}];
  const st=(res)=>({family_energy:{level:'low',at:FR,day_id:'d1'},...(res?{check_results:{'chk-ride-safety':{result:res,at:FR,rev:1}}}:{})});
  const un=selectPlanB({...D1(st('unmet')),pkg:p});assert.ok(!ids(un).includes('pb-d1-energy'));assert.equal(un.rejected[0].reason,'program_not_admissible');
  const unk=selectPlanB({...D1(st(null)),pkg:p});assert.equal(unk.matches.find(x=>x.rule.id==='pb-d1-energy').program.admissible,'unknown');
  const ok=selectPlanB({...D1(st('met')),pkg:p});assert.equal(ok.matches.find(x=>x.rule.id==='pb-d1-energy').program.admissible,true);
  assert.equal(programAdmissibility(p,p.programs.find(x=>x.id==='prog-d1-main'),D1(st(null))).admissible,true);
});
test('PB: nieznany etap daje regule unknown_stage; wybrany etap nie',()=>{
  assert.ok(ids(selectPlanB(D1({},''))).includes('pb-unknown'));
  assert.ok(!ids(selectPlanB(D1({},'ph-out'))).includes('pb-unknown'));
});
test('PB: pogoda i transport tylko po wyborze uzytkownika',()=>{
  assert.ok(!ids(selectPlanB(D1({}))).includes('pb-d1-weather'));
  assert.ok(ids(selectPlanB(D1({}),'weather')).includes('pb-d1-weather'));
});
test('PB: czas krotki wzgledem wskazanego terminu; faza nieznana => sprawdz; czas statku z kotwicy',()=>{
  const at=(h,m=0)=>`2030-05-11T${String(h+5).padStart(2,'0')}:${String(m).padStart(2,'0')}:00Z`;
  const c=(h,m,ph)=>ctx('d2',at(h,m),{},ph);
  assert.ok(!ids(selectPlanB(c(8,0,'ph-out'))).includes('pb-d2-late'));
  assert.ok(ids(selectPlanB(c(9,45,'ph-out'))).includes('pb-d2-late'));
  assert.ok(ids(selectPlanB(c(11,30,'ph-out'))).includes('pb-d2-late'));
  assert.ok(!ids(selectPlanB(c(9,45,'ph-hotel'))).includes('pb-d2-late'));
  assert.ok(chk(selectPlanB(c(9,45,''))).includes('pb-d2-late'));
  assert.ok(chk(selectPlanB(ctx('d3','2030-05-12T15:00:00Z',{},'ph-ashore'))).includes('pb-d3-late'));
  const withShip=selectPlanB(ctx('d3','2030-05-12T20:30:00Z',{time_anchors:{ship:{wall:'2030-05-12T14:00',confirmed_epoch_ms:T('2030-05-12T20:00:00Z')}}},'ph-ashore'));
  assert.ok(ids(withShip).includes('pb-d3-late'));
});
test('PB: rekomendacja jest tylko doradcza i nie zmienia pakietu ani stanu',()=>{
  const st={family_energy:{level:'low',at:FR,day_id:'d1'}},b1=JSON.stringify(pkg),b2=JSON.stringify(st);
  const r=selectPlanB(D1(st));assert.equal(r.primary.advisory,true);assert.equal(JSON.stringify(pkg),b1);assert.equal(JSON.stringify(st),b2);
});

// ---------- Emergency ----------
test('EMERGENCY: numer wg etapu i kraju; dzien z jednym etapem rozstrzyga sam',()=>{
  const d1=selectEmergency(pkg,day('d1'),'','medical');assert.equal(d1.type,'matches');assert.deepEqual(d1.items.map(e=>e.id),['em-medical-us']);
  const air=selectEmergency(pkg,day('d0'),'ph-home','medical');assert.deepEqual(air.items.map(e=>e.id),['em-medical-pl']);
  const city=selectEmergency(pkg,day('d0'),'','medical',{stageId:'st-city'});assert.deepEqual(city.items.map(e=>e.id),['em-medical-us']);
});
test('EMERGENCY: kontekst nieznany (dzien wieloetapowy, brak fazy) => needs_choice, zero numerow; GPS nie jest uzywany',()=>{
  const r=selectEmergency(pkg,day('d2'),'','medical');
  assert.equal(r.type,'needs_choice');assert.equal(r.items,undefined);assert.deepEqual(r.options.countries,['PL','US']);
  const exp=selectEmergency(pkg,day('d2'),'','medical',{country:'PL'});assert.deepEqual(exp.items.map(e=>e.id),['em-medical-pl']);
  assert.equal(selectEmergency(pkg,day('d2'),'ph-out','medical').items[0].id,'em-medical-us');
});
test('EMERGENCY: scenariusz bez zakresu dziala bez wyboru; nieistniejacy scenariusz => none',()=>{
  assert.equal(selectEmergency(pkg,day('d2'),'','no_internet').type,'matches');
  assert.equal(selectEmergency(pkg,day('d2'),'','weather_alert').type,'none');
});
