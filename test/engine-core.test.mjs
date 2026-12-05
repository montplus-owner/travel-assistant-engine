import test from 'node:test';
import assert from 'node:assert/strict';
import {wallClock,anchorClock,selectDay,resolveClock,deadlineStatus,toMinutes,ANCHOR_MAX_MS} from '../src/time.mjs';
import {nextAction,selectPlanB,visibleActivities,ruleOrder} from '../src/next.mjs';
import {load,clone} from './helpers.mjs';

const pkg=load('TRIP_PACKAGE_EXAMPLE.json');
const T=iso=>Date.parse(iso);
const day=id=>pkg.days.find(d=>d.id===id),dl=id=>pkg.deadlines.find(d=>d.id===id),stage=id=>pkg.stages.find(s=>s.id===id);
const ctx=(dayId,iso,state={},phase,over={})=>({pkg,day:day(dayId),nowMs:T(iso),state:{activities:{},...state},phase,deviceZone:'Europe/Warsaw',...over});
const DS=(id,c)=>deadlineStatus(dl(id),c);

// ---------- czas ----------
test('ta sama chwila: rozne daty w roznych strefach, polnoc w strefie dnia',()=>{
  assert.equal(wallClock(T('2030-05-10T03:30:00Z'),'America/Chicago').date,'2030-05-09');
  assert.equal(wallClock(T('2030-05-10T03:30:00Z'),'Europe/Warsaw').date,'2030-05-10');
  const a=wallClock(T('2030-05-10T04:59:00Z'),'America/Chicago'),b=wallClock(T('2030-05-10T05:00:00Z'),'America/Chicago');
  assert.deepEqual([a.date,a.minute,b.date,b.minute],['2030-05-09',1439,'2030-05-10',0]);
  assert.equal(wallClock(NaN,'Europe/Warsaw'),null);assert.equal(wallClock(1,'Nie/Ma'),null);
});
test('dzien biezacy wg strefy dnia, wielostrefowy dzien d0, poza podroza, podglad',()=>{
  assert.equal(selectDay(pkg,T('2030-05-10T03:30:00Z')).mode,'outside');
  assert.equal(selectDay(pkg,T('2030-05-09T17:00:00Z')).day.id,'d0');
  assert.equal(selectDay(pkg,T('2030-05-10T15:00:00Z')).day.id,'d1');
  const p=selectDay(pkg,T('2030-05-10T15:00:00Z'),'2030-05-12');assert.deepEqual([p.mode,p.day.id],['preview','d3']);
  assert.equal(selectDay(pkg,T('2030-05-10T15:00:00Z'),'2030-05-10').mode,'today');
  assert.equal(selectDay(pkg,T('2030-05-10T15:00:00Z'),'2031-01-01').mode,'today');
});
test('kotwica czasu: wazna 12 h, wygasla, cofniety zegar, smieci',()=>{
  const a={wall:'2030-05-12T10:00',confirmed_epoch_ms:T('2030-05-12T15:00:00Z')};
  assert.deepEqual(anchorClock(a,a.confirmed_epoch_ms+30*60e3).clock,{date:'2030-05-12',minute:630});
  assert.equal(anchorClock(a,a.confirmed_epoch_ms+ANCHOR_MAX_MS+1).invalid,'expired');
  assert.equal(anchorClock(a,a.confirmed_epoch_ms-1).invalid,'rolled_back');
  assert.equal(anchorClock({wall:'2030-02-31T10:00',confirmed_epoch_ms:1},2).invalid,'bad');
  assert.equal(anchorClock(undefined,1).invalid,'bad');
});
test('resolveClock: statek bez potwierdzenia => brak zegara i ostrzezenie, nie zgadujemy',()=>{
  const r=resolveClock(stage('st-ship'),day('d3'),T('2030-05-12T15:00:00Z'),{},null);
  assert.equal(r.clock,null);assert.deepEqual(r.warnings,['ship_time_unknown']);
});
test('resolveClock: czas statku z kotwicy, wygasniecie i cofniecie zegara urzadzenia',()=>{
  const st={time_anchors:{ship:{wall:'2030-05-12T10:00',confirmed_epoch_ms:T('2030-05-12T15:00:00Z')}}};
  assert.equal(resolveClock(stage('st-ship'),day('d3'),T('2030-05-12T15:20:00Z'),st).clock.minute,620);
  assert.deepEqual(resolveClock(stage('st-ship'),day('d3'),T('2030-05-13T04:00:00Z'),st).warnings,['ship_time_expired']);
  const rb=resolveClock(stage('st-ship'),day('d3'),T('2030-05-12T14:00:00Z'),st);assert.equal(rb.clock,null);assert.deepEqual(rb.warnings,['device_clock_rolled_back']);
});
test('resolveClock: czas portu (strefa) niezalezny od czasu statku; telefon w innej strefie nie zmienia wyniku',()=>{
  const c=resolveClock(stage('st-terminal'),day('d2'),T('2030-05-11T15:00:00Z'),{},'Asia/Tokyo');
  assert.deepEqual(c.clock,{date:'2030-05-11',minute:600});
});
test('resolveClock: zegar urzadzenia niezgodny z kotwica strefowa => kotwica wygrywa + ostrzezenie',()=>{
  const st={time_anchors:{'America/Chicago':{wall:'2030-05-11T10:00',confirmed_epoch_ms:T('2030-05-11T15:00:00Z')}}};
  const r=resolveClock(stage('st-terminal'),day('d2'),T('2030-05-11T15:00:00Z')+40*60e3,st);
  assert.equal(r.clock.minute,640);assert.deepEqual(r.warnings,[]); // zgodne
  const bad={time_anchors:{'America/Chicago':{wall:'2030-05-11T10:00',confirmed_epoch_ms:T('2030-05-11T15:00:00Z')}}};
  // urzadzenie "skoczylo" do przodu o 3 h wzgledem kotwicy + 40 min uplywu? kotwica liczy delta z epoch, wiec konflikt wymaga innego zrodla: symulujemy kotwice potwierdzona przy innym czasie scennym
  const st2={time_anchors:{'America/Chicago':{wall:'2030-05-11T07:00',confirmed_epoch_ms:T('2030-05-11T15:00:00Z')}}};
  const r2=resolveClock(stage('st-terminal'),day('d2'),T('2030-05-11T15:10:00Z'),st2);
  assert.equal(r2.clock.minute,7*60+10);assert.deepEqual(r2.warnings,['device_clock_mismatch']);void bad;
  const rb=resolveClock(stage('st-terminal'),day('d2'),T('2030-05-11T14:00:00Z'),st2);assert.equal(rb.clock,null);assert.deepEqual(rb.warnings,['device_clock_rolled_back']);
});
test('resolveClock: device_local wymaga strefy urzadzenia; stage none => brak zegara',()=>{
  assert.equal(resolveClock({time_basis:'device_local'},day('d1'),T('2030-05-10T15:00:00Z'),{},null).clock,null);
  assert.ok(resolveClock({time_basis:'device_local'},day('d1'),T('2030-05-10T15:00:00Z'),{},'Europe/Warsaw').clock);
  assert.equal(resolveClock(stage('st-prep'),day('d1'),1,{},null).clock,null);
});

// ---------- terminy ----------
test('official bez godziny: potrzeba sprawdzenia, brak odliczania',()=>{
  const r=DS('dl-d3-allaboard',ctx('d3','2030-05-12T15:00:00Z',{time_anchors:{ship:{wall:'2030-05-12T10:00',confirmed_epoch_ms:T('2030-05-12T15:00:00Z')}}},'ph-ashore'));
  assert.deepEqual([r.state,r.reason,r.claim],['needs_check','time_unknown','official_unknown_time']);assert.equal(r.remaining,undefined);
});
test('official niepotwierdzony pozostaje official (nie cel planistyczny); potwierdzony ma wlasny claim',()=>{
  const c=ctx('d2','2030-05-11T14:00:00Z',{},'ph-out');
  assert.equal(DS('dl-d2-slot',c).claim,'official_unconfirmed');
  assert.equal(DS('dl-d0-checkin',ctx('d0','2030-05-09T14:00:00Z',{},'ph-home')).claim,'official_confirmed');
  assert.equal(DS('dl-d1-return',ctx('d1','2030-05-10T15:00:00Z',{},'ph-out')).claim,'plan_target');
});
test('multistrefowy dzien: termin odprawy liczony w strefie Warszawy',()=>{
  const r=DS('dl-d0-checkin',ctx('d0','2030-05-09T14:00:00Z',{},'ph-home')); // 16:00 w Warszawie
  assert.deepEqual([r.effective_target,r.remaining,r.level],[18*60+30,150,'soon']);
});
test('cel planistyczny liczony od terminu oficjalnego; bufor odjety raz',()=>{
  const r=DS('dl-d2-leave',ctx('d2','2030-05-11T14:00:00Z',{},'ph-out')); // 09:00 Chicago; official 12:00 - 90
  assert.deepEqual([r.effective_target,r.remaining,r.via],[10*60+30,90,'official']);
});
test('reczne wczesniejsze potwierdzenie skraca bezpieczny cel (bufor raz), dowod pakietu bez zmian',()=>{
  const before=JSON.stringify(pkg);
  const man={manual_deadlines:{'dl-d2-slot':{time:'11:00',basis:'zone',how:'carrier_app',confirmed_at:'2030-05-10T12:00:00Z'}}};
  const c=ctx('d2','2030-05-11T14:00:00Z',man,'ph-out');
  const leave=DS('dl-d2-leave',c);assert.deepEqual([leave.effective_target,leave.shortened,leave.via],[11*60-90,true,'manual']);
  const slot=DS('dl-d2-slot',c);assert.deepEqual([slot.effective_target,slot.shortened,slot.claim],[11*60,true,'official_unconfirmed']);
  assert.equal(JSON.stringify(pkg),before);
});
test('reczny pozniejszy termin nie wydluza celu; reczny z innej daty jest ignorowany',()=>{
  const late={manual_deadlines:{'dl-d2-slot':{time:'13:00',basis:'zone',how:'staff',confirmed_at:'2030-05-10T12:00:00Z'}}};
  assert.equal(DS('dl-d2-leave',ctx('d2','2030-05-11T14:00:00Z',late,'ph-out')).effective_target,10*60+30);
  const other={manual_deadlines:{'dl-d2-slot':{time:'09:00',date:'2030-05-12',basis:'zone',how:'staff',confirmed_at:'2030-05-10T12:00:00Z'}}};
  assert.equal(DS('dl-d2-slot',ctx('d2','2030-05-11T14:00:00Z',other,'ph-out')).effective_target,12*60);
});
test('reczny czas dla official bez godziny daje znany termin (oryginal nadal "nieznany" w pakiecie)',()=>{
  const st={time_anchors:{ship:{wall:'2030-05-12T10:00',confirmed_epoch_ms:T('2030-05-12T15:00:00Z')}},manual_deadlines:{'dl-d3-allaboard':{time:'14:00',basis:'ship_manual',how:'carrier_app',confirmed_at:'2030-05-12T14:00:00Z'}}};
  const r=DS('dl-d3-allaboard',ctx('d3','2030-05-12T15:00:00Z',st,'ph-ashore'));
  assert.deepEqual([r.state,r.effective_target,r.remaining,r.claim],['countdown',14*60,14*60-600,'official_unknown_time']);
  const aboard=DS('dl-d3-aboard',ctx('d3','2030-05-12T15:00:00Z',st,'ph-ashore'));
  assert.deepEqual([aboard.effective_target,aboard.shortened],[14*60-30,true]);
});
test('statek bez czasu: cel planistyczny w czasie statku => sprawdz zegar, bez odliczania',()=>{
  const r=DS('dl-d3-aboard',ctx('d3','2030-05-12T15:00:00Z',{},'ph-ashore'));
  assert.deepEqual([r.state,r.reason],['needs_check','clock_unknown']);
});
test('terminy: fazy, inna data, poziomy, strefa terminu',()=>{
  const c=(m,ph='ph-out')=>ctx('d1','2030-05-10T15:00:00Z',{},ph,{nowMs:T('2030-05-10T05:00:00Z')+m*60e3}); // 00:00 Chicago + m
  assert.equal(DS('dl-d1-return',c(0,'ph-hotel')),null);                                   // inna faza
  assert.equal(DS('dl-d1-return',c(0,'')).applies,'unknown_phase');                  // nieznana faza => warunkowo
  assert.equal(DS('dl-d1-return',c(6*60)).level,'ok');assert.equal(DS('dl-d1-return',c(13*60)).level,'soon');
  assert.equal(DS('dl-d1-return',c(14*60+10)).level,'critical');assert.equal(DS('dl-d1-return',c(15*60+1)).level,'passed');
  assert.equal(DS('dl-d1-return',ctx('d1','2030-05-11T15:00:00Z',{},'ph-out')),null);        // zegar z innej daty
  const d={...dl('dl-d1-return'),timezone:'Europe/Warsaw',id:'x'};
  assert.equal(deadlineStatus(d,ctx('d1','2030-05-10T10:00:00Z',{},'ph-out')).remaining,15*60-12*60); // 12:00 w Warszawie
});
test('toMinutes',()=>{assert.equal(toMinutes('24:00'),null);assert.equal(toMinutes('9:00'),null);assert.equal(toMinutes('09:05'),545);});

// ---------- Next Action ----------
const done=(...ids)=>({activities:Object.fromEntries(ids.map(i=>[i,{status:'done',at:'x'}]))});
test('NEXT: kolejnosc harmonogramu, a zaleznosc done != skipped',()=>{
  const c=(st)=>ctx('d0','2030-05-09T12:00:00Z',st,'ph-home');
  assert.equal(nextAction(c({})).activity.id,'a-d0-checkin');
  const skipped={activities:{'a-d0-checkin':{status:'skipped',at:'x'}}};
  const r=nextAction(c(skipped));assert.equal(r.type,'blocked');assert.deepEqual(r.blocked[0],{id:'a-d0-flight',reason:'depends_on',on:['a-d0-checkin']});
  assert.equal(nextAction(c(done('a-d0-checkin'))).activity.id,'a-d0-flight');
});
test('NEXT: depends_on_settled odblokowuje po skipped',()=>{
  const st={activities:{'a-d1-breakfast':{status:'done'},'a-d1-museum':{status:'skipped'}}};
  assert.equal(nextAction(ctx('d1','2030-05-10T15:00:00Z',st,'ph-out')).activity.id,'a-d1-return');
  assert.equal(nextAction(ctx('d1','2030-05-10T15:00:00Z',done('a-d1-breakfast'),'ph-out')).activity.id,'a-d1-museum');
});
test('NEXT: niespelniony warunek nie jest gotowy; nieznany => needs_check z lista; fallback',()=>{
  const c=(phase,st={})=>ctx('d3','2030-05-12T15:00:00Z',st,phase);
  const onboard=nextAction(c('ph-onboard'));assert.equal(onboard.type,'activity');assert.equal(onboard.activity.id,'a-d3-return'); // spacer: phase_is false
  const unknownPhase=nextAction(c(''));assert.equal(unknownPhase.type,'needs_check');assert.equal(unknownPhase.activity.id,'a-d3-excursion');assert.ok(unknownPhase.checks.length>=1);assert.equal(unknownPhase.fallback.id,'a-d3-return');
  const noRemaining=nextAction(c('ph-ashore'));assert.equal(noRemaining.type,'needs_check'); // brak zegara statku => remaining nieznany
});
test('NEXT: warunek live_check rozstrzyga tylko jawny user_flag',()=>{
  const p=clone(pkg);p.activities.find(a=>a.id==='a-d1-museum').conditions=[{type:'live_check',label:'godziny',flag:'museum-open'}];
  const mk=flags=>({pkg:p,day:day('d1'),nowMs:T('2030-05-10T15:00:00Z'),state:{activities:{'a-d1-breakfast':{status:'done'}},user_flags:flags},phase:'ph-out'});
  assert.equal(nextAction(mk({})).type,'needs_check');
  assert.equal(nextAction(mk({'museum-open':true})).activity.id,'a-d1-museum');
  const closed=nextAction(mk({'museum-open':false}));assert.equal(closed.type,'blocked'); // powrot czeka na rozliczenie muzeum (done/skipped)
  assert.deepEqual(closed.blocked.map(b=>[b.id,b.reason]),[['a-d1-museum','condition_false'],['a-d1-return','depends_on']]);
});
test('NEXT: krytyczny termin ma pierwszenstwo, nieznane terminy official trafiaja do alertow, nic nie jest zmieniane',()=>{
  const st={activities:{}},before=JSON.stringify(st);
  const r=nextAction(ctx('d1','2030-05-10T15:00:00Z',st,'ph-out',{nowMs:T('2030-05-10T05:00:00Z')+14*60*60e3+20*60e3}));
  assert.deepEqual([r.type,r.suggest_plan_b],['deadline',true]);assert.equal(JSON.stringify(st),before);
  const d3=nextAction(ctx('d3','2030-05-12T15:00:00Z',{time_anchors:{ship:{wall:'2030-05-12T10:00',confirmed_epoch_ms:T('2030-05-12T15:00:00Z')}}},'ph-ashore'));
  assert.ok(d3.alerts.some(a=>a.id==='dl-d3-allaboard'&&a.reason==='time_unknown'));
});
test('NEXT: programy: domyslnie podstawowy, aktywny alternatywny podmienia zestaw',()=>{
  const ids=st=>visibleActivities(pkg,day('d1'),st).map(a=>a.id).sort();
  assert.deepEqual(ids({}),['a-d1-breakfast','a-d1-museum','a-d1-return']);
  assert.deepEqual(ids({active_program:{d1:'prog-d1-alt'}}),['a-d1-alt-cafe','a-d1-alt-walk','a-d1-breakfast','a-d1-return']);
  assert.equal(nextAction(ctx('d1','2030-05-10T15:00:00Z',{active_program:{d1:'prog-d1-alt'},...done('a-d1-breakfast')},'ph-out')).activity.id,'a-d1-alt-cafe');
});
test('NEXT: wszystko zalatwione => all_done',()=>{
  const ids=pkg.activities.filter(a=>a.day_id==='d1').map(a=>a.id);
  assert.equal(nextAction(ctx('d1','2030-05-10T15:00:00Z',done(...ids),'ph-out')).type,'all_done');
});

// ---------- Plan B ----------
const ids=r=>r.matches.map(x=>x.rule.id),chk=r=>r.needs_check.map(x=>x.rule.id);
const D1=(st,phase='ph-out',iso='2030-05-10T15:00:00Z')=>ctx('d1',iso,st,phase);
test('PB: przejazd > 75 min (z wpisu uzytkownika) => program alternatywny; 60 i szacunek trasy 40 => nie',()=>{
  const r=selectPlanB(D1({travel_estimates:{'rt-d1-museum':{minutes:80,at:'x'}}}));assert.ok(ids(r).includes('pb-d1-far'));
  assert.equal(r.matches.find(x=>x.rule.id==='pb-d1-far').rule.recommendation.switch_to_program_id,'prog-d1-alt');
  assert.ok(!ids(selectPlanB(D1({travel_estimates:{'rt-d1-museum':{minutes:60,at:'x'}}}))).includes('pb-d1-far'));
  assert.ok(!ids(selectPlanB(D1({}))).includes('pb-d1-far')); // route.est_minutes=40 < 75
});
test('PB: brak szacunku trasy (est_kind unknown) => do sprawdzenia, a nie ciche pominiecie',()=>{
  const p=clone(pkg);const r0=p.routes.find(r=>r.id==='rt-d1-museum');r0.est_kind='unknown';delete r0.est_minutes;
  const r=selectPlanB({...D1({}),pkg:p});assert.ok(chk(r).includes('pb-d1-far'));
  assert.deepEqual(r.needs_check.find(x=>x.rule.id==='pb-d1-far').missing,['travel_estimate:rt-d1-museum']);
});
test('PB: LIVE tylko po potwierdzeniu uzytkownika; denied => brak; brak wpisu => sprawdz',()=>{
  const conf={live_signals:{'road_blocked:src-traffic':{state:'confirmed',at:'x'}}};
  assert.ok(ids(selectPlanB(D1(conf))).includes('pb-d1-road'));
  assert.ok(!ids(selectPlanB(D1({live_signals:{'road_blocked:src-traffic':{state:'denied',at:'x'}}}))).includes('pb-d1-road'));
  const r=selectPlanB(D1({}));assert.ok(chk(r).includes('pb-d1-road'));assert.deepEqual(r.needs_check.find(x=>x.rule.id==='pb-d1-road').missing,['live:road_blocked']);
  assert.ok(ids(selectPlanB(D1({live_signals:{road_blocked:{state:'confirmed',at:'x'}}}))).includes('pb-d1-road')); // sygnal bez zrodla tez liczy
});
test('PB: energia rodziny: low => regula, ok => nie, brak sygnalu => sprawdz',()=>{
  assert.ok(ids(selectPlanB(D1({family_energy:{level:'low',at:'x'}}))).includes('pb-d1-energy'));
  assert.ok(!ids(selectPlanB(D1({family_energy:{level:'ok',at:'x'}}))).includes('pb-d1-energy'));
  assert.ok(chk(selectPlanB(D1({}))).includes('pb-d1-energy'));
});
test('PB: deterministyczne rozstrzyganie: priorytet, potem regula dniowa, liczba warunkow, id; niezalezne od kolejnosci w pakiecie',()=>{
  const st={family_energy:{level:'low',at:'x'},live_signals:{'road_blocked:src-traffic':{state:'confirmed',at:'x'}},travel_estimates:{'rt-d1-museum':{minutes:90,at:'x'}}};
  const base=selectPlanB(D1(st));assert.deepEqual(ids(base),['pb-d1-road','pb-d1-far','pb-d1-energy']);assert.equal(base.primary.rule.id,'pb-d1-road');
  for(let i=0;i<6;i++){const p=clone(pkg);p.plan_b_rules=[...p.plan_b_rules].sort(()=>Math.random()-0.5);assert.deepEqual(ids(selectPlanB({...D1(st),pkg:p})),ids(base));}
  const a={id:'r-b',priority:50,day_id:'d1',when:{a:1}},b={id:'r-a',priority:50,when:{a:1,b:2}},c={id:'r-c',priority:50,day_id:'d1',when:{a:1,b:2}},d={id:'r-d',priority:50,day_id:'d1',when:{a:1,b:2}};
  assert.deepEqual([a,b,c,d].sort(ruleOrder).map(r=>r.id),['r-c','r-d','r-b','r-a']);
});
test('PB: nieznany etap daje regule unknown_stage; wybrany etap nie',()=>{
  assert.ok(ids(selectPlanB(D1({},''))).includes('pb-unknown'));
  assert.ok(!ids(selectPlanB(D1({},'ph-out'))).includes('pb-unknown'));
});
test('PB: pogoda i transport tylko po wyborze uzytkownika',()=>{
  assert.ok(!ids(selectPlanB(D1({}))).includes('pb-d1-weather'));
  assert.ok(ids(selectPlanB(D1({}),'weather')).includes('pb-d1-weather'));
});
test('PB: czas krotki liczony wzgledem wskazanego terminu; 08:00 nie, 11:30 tak; nieznany zegar => sprawdz',()=>{
  const at=(h,m=0)=>`2030-05-11T${String(h+5).padStart(2,'0')}:${String(m).padStart(2,'0')}:00Z`; // Chicago = UTC-5
  const c=(h,m,ph)=>ctx('d2',at(h,m),{},ph);
  assert.ok(!ids(selectPlanB(c(8,0,'ph-out'))).includes('pb-d2-late'));
  assert.ok(ids(selectPlanB(c(9,45,'ph-out'))).includes('pb-d2-late')); // cel wyjazdu 10:30, zostalo 45
  assert.ok(ids(selectPlanB(c(11,30,'ph-out'))).includes('pb-d2-late')); // po terminie
  assert.ok(!ids(selectPlanB(c(9,45,'ph-hotel'))).includes('pb-d2-late')); // faza spoza phase_in
  assert.ok(chk(selectPlanB(c(9,45,''))).includes('pb-d2-late')); // faza nieznana => sprawdz
  const d3=selectPlanB(ctx('d3','2030-05-12T15:00:00Z',{},'ph-ashore'));assert.ok(chk(d3).includes('pb-d3-late')); // brak zegara statku => sprawdz
  const withShip=selectPlanB(ctx('d3','2030-05-12T20:30:00Z',{time_anchors:{ship:{wall:'2030-05-12T14:00',confirmed_epoch_ms:T('2030-05-12T20:00:00Z')}}},'ph-ashore'));
  assert.ok(ids(withShip).includes('pb-d3-late')); // 14:30 statku, cel 15:00 (30 min)
});
test('PB: rekomendacja jest tylko doradcza i nie zmienia pakietu ani stanu',()=>{
  const st={family_energy:{level:'low',at:'x'}},b1=JSON.stringify(pkg),b2=JSON.stringify(st);
  const r=selectPlanB(D1(st));assert.equal(r.primary.advisory,true);assert.equal(JSON.stringify(pkg),b1);assert.equal(JSON.stringify(st),b2);
});
