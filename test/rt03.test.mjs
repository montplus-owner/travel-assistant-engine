// RT03 (Travel Architect CR03): six executor defects, each reproduced on a fixture that first passes validation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePackage} from '../tools/validate-package.mjs';
import {resolveClock,deadlineStatus} from '../src/time.mjs';
import {nextAction,selectPlanB,deadlineClosed} from '../src/next.mjs';
import {load,clone} from './helpers.mjs';

const base=load('TRIP_PACKAGE_EXAMPLE.json');
const T=iso=>Date.parse(iso);
/** Build a fixture, require that it validates, return it. */
function fixture(mut){const p=clone(base);mut(p);const r=validatePackage(JSON.stringify(p));assert.deepEqual(r.errors,[],'fixture musi przechodzic walidacje');return p;}
const act=(p,id)=>p.activities.find(a=>a.id===id),rule=(p,id)=>p.plan_b_rules.find(r=>r.id===id);
const C=(pkg,dayId,iso,state={},phase,over={})=>({pkg,day:pkg.days.find(d=>d.id===dayId),nowMs:T(iso),state:{activities:{},...state},phase,deviceZone:'Europe/Warsaw',...over});
const st=(o)=>({activities:Object.fromEntries(Object.entries(o).map(([k,v])=>[k,{status:v,at:'2030-05-09T15:00:00Z'}]))});

// ---- RT03-01 ----
test('RT03-01 odprawa zakonczona: termin nie blokuje kolejnej czynnosci (wynik: activity a-d0-flight, brak alertu passed)',()=>{
  const p=fixture(()=>{});
  const r=nextAction(C(p,'d0','2030-05-09T17:00:00Z',st({'a-d0-checkin':'done','a-d0-flight':'pending'}),'ph-gate'));
  assert.equal(r.type,'activity');assert.equal(r.activity.id,'a-d0-flight');
  assert.ok(!r.alerts.some(a=>a.id==='dl-d0-checkin'));assert.equal(deadlineClosed('dl-d0-checkin',C(p,'d0','2030-05-09T17:00:00Z',st({'a-d0-checkin':'done'}),'')),true);
});
test('RT03-01 negatyw: odprawa NIE wykonana po terminie => nadal alarm passed (upyw czasu nie oznacza wykonania)',()=>{
  const p=fixture(()=>{});
  const r=nextAction(C(p,'d0','2030-05-09T17:00:00Z',st({'a-d0-checkin':'pending'}),'ph-gate'));
  assert.deepEqual([r.type,r.deadline.id,r.deadline.level],['deadline','dl-d0-checkin','passed']);
  assert.equal(nextAction(C(p,'d0','2030-05-09T17:00:00Z',st({'a-d0-checkin':'skipped'}),'ph-gate')).type,'deadline'); // pominiecie nie zamyka
});
test('RT03-01 termin chroniacy kilka obowiazkow nie zamyka sie po wykonaniu jednego',()=>{
  const p=fixture(q=>{q.activities.push({id:'a-d0-bag',day_id:'d0',stage_id:'st-airport',order:2,title:'Nadanie bagazu',priority:'HARD',time_kind:'plan_target',deadline_id:'dl-d0-checkin'});});
  const c=st({'a-d0-checkin':'done','a-d0-flight':'pending','a-d0-bag':'pending'});
  const r=nextAction(C(p,'d0','2030-05-09T17:00:00Z',c,'ph-gate'));assert.deepEqual([r.type,r.deadline.id],['deadline','dl-d0-checkin']);
  const all=st({'a-d0-checkin':'done','a-d0-flight':'pending','a-d0-bag':'done'});
  assert.equal(nextAction(C(p,'d0','2030-05-09T17:00:00Z',all,'ph-gate')).type,'activity');
});
test('RT03-01 cel planistyczny powiazany z zamknietym official tez jest zamkniety; Plan B time_short nie odpala dla zamknietego terminu',()=>{
  const p=fixture(()=>{});const c=C(p,'d0','2030-05-09T14:00:00Z',st({'a-d0-checkin':'done'}),'ph-home');
  assert.equal(deadlineClosed('dl-d0-leave',c),true);
  assert.equal(nextAction(c).activity.id,'a-d0-flight');
  const q=fixture(z=>{z.plan_b_rules.push({id:'pb-d0-late',day_id:'d0',trigger:'time_short',priority:80,relative_to_deadline_id:'dl-d0-checkin',when:{remaining_min_at_most:400},recommendation:{decision:'Spiesz sie.',protect_deadline_ids:['dl-d0-checkin']}});});
  assert.equal(selectPlanB(C(q,'d0','2030-05-09T14:00:00Z',st({'a-d0-checkin':'pending'}),'ph-home')).primary.rule.id,'pb-d0-late');
  assert.equal(selectPlanB(C(q,'d0','2030-05-09T14:00:00Z',st({'a-d0-checkin':'done'}),'ph-home')).matches.length,0);
});

// ---- RT03-02 ----
const crossDay=()=>fixture(q=>{act(q,'a-d1-return').depends_on=['a-d0-checkin'];});
test('RT03-02 zaleznosc miedzydzienna: brak done odprawy blokuje powrot (nie jest ignorowana)',()=>{
  const p=crossDay();const s=(x)=>st({'a-d1-breakfast':'done','a-d1-museum':'done',...x});
  const c=(x)=>C(p,'d1','2030-05-10T12:00:00Z',s(x),'ph-out');
  const pending=nextAction(c({}));assert.equal(pending.type,'blocked');assert.deepEqual(pending.blocked[0],{id:'a-d1-return',reason:'depends_on',on:['a-d0-checkin']});
  assert.equal(nextAction(c({'a-d0-checkin':'skipped'})).type,'blocked'); // skipped != done
  assert.equal(nextAction(c({'a-d0-checkin':'done'})).activity.id,'a-d1-return');
});
test('RT03-02 odroznienie: opcjonalna czynnosc tego samego dnia nieobecna w wariancie nadal jest ignorowana',()=>{
  const p=fixture(q=>{act(q,'a-d1-alt-walk').depends_on_settled=['a-d1-museum'];});
  const c=C(p,'d1','2030-05-10T12:00:00Z',{...st({'a-d1-breakfast':'done','a-d1-alt-cafe':'done'}),active_program:{d1:{program_id:'prog-d1-alt',rev:1}}},'ph-out');
  const r=nextAction(c);assert.equal(r.activity.id,'a-d1-alt-walk');assert.deepEqual(r.ignored_dependencies,['a-d1-museum']);
});

// ---- RT03-03 ----
const SHIP={ship:{wall:'2030-05-12T10:00',confirmed_epoch_ms:T('2030-05-12T15:00:00Z')}};
test('RT03-03 zmiana czasu statku po kotwicy: kotwica niewazna, brak zegara i odliczania',()=>{
  const state={time_anchors:SHIP,ship_time_change_epoch_ms:T('2030-05-12T16:00:00Z')};
  const ship=base.stages.find(s=>s.id==='st-ship'),d3=base.days.find(d=>d.id==='d3');
  const r=resolveClock(ship,d3,T('2030-05-12T17:00:00Z'),state,null);
  assert.equal(r.clock,null);assert.deepEqual(r.warnings,['ship_time_reconfirm_needed']);
  const ds=deadlineStatus(base.deadlines.find(d=>d.id==='dl-d3-aboard'),C(base,'d3','2030-05-12T17:00:00Z',state,'ph-ashore'));
  assert.deepEqual([ds.state,ds.reason],['needs_check','clock_unknown']);assert.ok(ds.warnings.includes('ship_time_reconfirm_needed'));
});
test('RT03-03 pozytyw: nowa kotwica potwierdzona po zmianie jest wazna; stary reczny termin wymaga ponownego potwierdzenia',()=>{
  const state={time_anchors:{ship:{wall:'2030-05-12T12:00',confirmed_epoch_ms:T('2030-05-12T17:00:00Z')}},ship_time_change_epoch_ms:T('2030-05-12T16:00:00Z'),
    manual_deadlines:{'dl-d3-allaboard':{time:'14:00',basis:'ship_manual',how:'carrier_app',confirmed_at:'2030-05-12T15:00:00Z',rev:1}}};
  const ship=base.stages.find(s=>s.id==='st-ship'),d3=base.days.find(d=>d.id==='d3');
  assert.equal(resolveClock(ship,d3,T('2030-05-12T17:10:00Z'),state,null).clock.minute,12*60+10);
  const ds=deadlineStatus(base.deadlines.find(d=>d.id==='dl-d3-allaboard'),C(base,'d3','2030-05-12T17:10:00Z',state,'ph-ashore'));
  assert.deepEqual([ds.state,ds.reason],['needs_check','reconfirm_after_ship_time_change']);
});
test('RT03-03 wygasanie kotwicy po 12 h i skok zegara urzadzenia nadal wylaczaja odliczanie',()=>{
  const ship=base.stages.find(s=>s.id==='st-ship'),d3=base.days.find(d=>d.id==='d3');
  assert.deepEqual(resolveClock(ship,d3,T('2030-05-13T03:01:00Z'),{time_anchors:SHIP},null).warnings,['ship_time_expired']);
  assert.deepEqual(resolveClock(ship,d3,T('2030-05-12T15:30:00Z'),{time_anchors:SHIP},null,20*60e3).warnings,['device_clock_jumped']);
});

// ---- RT03-04 ----
const roadFx=(sc)=>fixture(q=>{const r=rule(q,'pb-d1-road');r.when.route_id='rt-d1-museum';r.when.live_signals[0].scope='route';if(sc)Object.assign(r.when.live_signals[0],sc);});
const sig=(over)=>({live_signals:{'road_blocked:src-traffic':{state:'confirmed',at:'2030-05-10T14:50:00Z',day_id:'d1',...over}}});
const ids=r=>r.matches.map(m=>m.rule.id);
test('RT03-04 sygnal LIVE dla INNEJ trasy nie uruchamia reguly trasy (UNKNOWN, nie TRUE)',()=>{
  const p=roadFx();const r=selectPlanB(C(p,'d1','2030-05-10T15:00:00Z',sig({route_id:'rt-d2-terminal'}),'ph-out'));
  assert.ok(!ids(r).includes('pb-d1-road'));assert.match(r.needs_check.find(x=>x.rule.id==='pb-d1-road').missing[0],/other_route/);
});
test('RT03-04 pozytyw: ta sama trasa uruchamia; brak zakresu trasy => UNKNOWN; denied => nie',()=>{
  const p=roadFx(),run=o=>selectPlanB(C(p,'d1','2030-05-10T15:00:00Z',sig(o),'ph-out'));
  assert.ok(ids(run({route_id:'rt-d1-museum'})).includes('pb-d1-road'));
  const none=run({});assert.ok(!ids(none).includes('pb-d1-road'));assert.match(none.needs_check.find(x=>x.rule.id==='pb-d1-road').missing[0],/scope_unknown/);
  assert.ok(!ids(run({route_id:'rt-d1-museum',state:'denied'})).includes('pb-d1-road'));
});
test('RT03-04 indywidualny max_age_min sygnalu ma pierwszenstwo przed domyslnym (10 min stary wpis, limit 5)',()=>{
  const p=roadFx({max_age_min:5}),r=selectPlanB(C(p,'d1','2030-05-10T15:00:00Z',sig({route_id:'rt-d1-museum'}),'ph-out'));
  assert.ok(!ids(r).includes('pb-d1-road'));assert.match(r.needs_check.find(x=>x.rule.id==='pb-d1-road').missing[0],/stale/);
  const lax=roadFx({max_age_min:30});assert.ok(ids(selectPlanB(C(lax,'d1','2030-05-10T15:00:00Z',sig({route_id:'rt-d1-museum'}),'ph-out'))).includes('pb-d1-road'));
});

// ---- RT03-05 ----
const stageFx=()=>fixture(q=>{
  q.stages.find(s=>s.id==='st-terminal').phases=[{id:'ph-queue',label:'W kolejce w terminalu'}];
  q.plan_b_rules.push({id:'pb-d2-terminal',day_id:'d2',stage_id:'st-terminal',trigger:'live_signal',priority:70,
    when:{live_signals:[{signal:'transport_unavailable',source_id:'src-traffic',scope:'stage'}]},
    recommendation:{decision:'Terminal: zapytaj obsluge o alternatywny dojazd.',protect_deadline_ids:['dl-d2-slot']}});});
const tsig={live_signals:{'transport_unavailable:src-traffic':{state:'confirmed',at:'2030-05-11T12:50:00Z',day_id:'d2',stage_id:'st-terminal'}}};
test('RT03-05 regula terminalowa nie odpala w potwierdzonym etapie miejskim mimo swiezego sygnalu LIVE',()=>{
  const p=stageFx(),c=(ph)=>C(p,'d2','2030-05-11T13:00:00Z',tsig,ph);
  const city=selectPlanB(c('ph-out'));assert.ok(!ids(city).includes('pb-d2-terminal'));assert.ok(!city.needs_check.some(x=>x.rule.id==='pb-d2-terminal')); // FALSE, nie "sprawdz"
});
test('RT03-05 pozytyw: w etapie terminalu odpala; etap nieznany (dzien wieloetapowy) => UNKNOWN z powodem stage',()=>{
  const p=stageFx(),c=(ph)=>C(p,'d2','2030-05-11T13:00:00Z',tsig,ph);
  assert.ok(ids(selectPlanB(c('ph-queue'))).includes('pb-d2-terminal'));
  const unk=selectPlanB(c(''));assert.ok(!ids(unk).includes('pb-d2-terminal'));assert.ok(unk.needs_check.find(x=>x.rule.id==='pb-d2-terminal').missing.includes('stage'));
  const wrong=stageFx();assert.equal(selectPlanB({...c('ph-queue'),state:{activities:{},live_signals:{'transport_unavailable:src-traffic':{...tsig.live_signals['transport_unavailable:src-traffic'],stage_id:'st-city'}}},pkg:wrong}).matches.some(m=>m.rule.id==='pb-d2-terminal'),false); // sygnal o innym etapie
});

// ---- RT03-06 ----
const energyFx=()=>fixture(q=>{const r=rule(q,'pb-d1-energy');r.when.remaining_min_at_most=15;r.relative_to_deadline_id='dl-d1-return';});
const low={family_energy:{level:'low',at:'2030-05-10T14:55:00Z',day_id:'d1'}};
test('RT03-06 energia low, do terminu 300 min, warunek <=15: regula NIE odpala (wszystkie warunki w AND)',()=>{
  const p=energyFx(),r=selectPlanB(C(p,'d1','2030-05-10T15:00:00Z',low,'ph-out'));
  assert.ok(!ids(r).includes('pb-d1-energy'));assert.ok(!r.needs_check.some(x=>x.rule.id==='pb-d1-energy'));
});
test('RT03-06 pozytyw: energia low i zostalo 10 min => odpala; energia ok => nie',()=>{
  const p=energyFx();
  assert.ok(ids(selectPlanB(C(p,'d1','2030-05-10T19:50:00Z',{family_energy:{...low.family_energy,at:'2030-05-10T19:45:00Z'}},'ph-out'))).includes('pb-d1-energy'));
  assert.ok(!ids(selectPlanB(C(p,'d1','2030-05-10T19:50:00Z',{family_energy:{level:'ok',at:'2030-05-10T19:45:00Z',day_id:'d1'}},'ph-out'))).includes('pb-d1-energy'));
});
test('RT03-06 UNKNOWN: energia low, ale czas terminu nieznany (skok zegara) => sprawdz, nie TRUE; brak energii => sprawdz',()=>{
  const p=energyFx();
  const r=selectPlanB(C(p,'d1','2030-05-10T19:50:00Z',{family_energy:{...low.family_energy,at:'2030-05-10T19:45:00Z'}},'ph-out',{skewMs:20*60e3}));
  assert.ok(!ids(r).includes('pb-d1-energy'));assert.ok(r.needs_check.find(x=>x.rule.id==='pb-d1-energy').missing.includes('deadline_time'));
  assert.ok(selectPlanB(C(p,'d1','2030-05-10T19:50:00Z',{},'ph-out')).needs_check.some(x=>x.rule.id==='pb-d1-energy'));
});
test('RT03-06 walidator odrzuca kombinacje, ktorych nie da sie ocenic',()=>{
  const bad=(mut,re)=>{const q=clone(base);mut(q);const r=validatePackage(JSON.stringify(q));assert.equal(r.ok,false);assert.ok(r.errors.some(e=>re.test(e)),r.errors.join('|'));};
  bad(q=>{rule(q,'pb-d1-energy').when.delay_min_at_least=5;},/delay_min_at_least tylko/);
  bad(q=>{const r=rule(q,'pb-d1-weather');r.when={route_id:'rt-d1-museum',travel_min_over:10};},/travel_min_over/);
});
