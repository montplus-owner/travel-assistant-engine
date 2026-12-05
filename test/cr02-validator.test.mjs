// Change Request 02: regression tests for every case named by the reviewer (validator side).
import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePackage} from '../tools/validate-package.mjs';
import {validateState} from '../tools/validate-state.mjs';
import {load,clone} from './helpers.mjs';

const ex=load('TRIP_PACKAGE_EXAMPLE.json');
const run=mut=>{const p=clone(ex);mut(p);return validatePackage(JSON.stringify(p));};
const rejects=(name,mut,match)=>test('CR02 odrzuca: '+name,()=>{const r=run(mut);assert.equal(r.ok,false,name);if(match)assert.ok(r.errors.some(e=>match.test(e)),r.errors.join(' | '));});
const accepts=(name,mut)=>test('CR02 akceptuje: '+name,()=>{const r=run(mut);assert.deepEqual(r.errors,[],name);});
const act=(p,id)=>p.activities.find(a=>a.id===id),dl=(p,id)=>p.deadlines.find(d=>d.id===id),rule=(p,id)=>p.plan_b_rules.find(r=>r.id===id);

// A) trzy przypadki terminow wskazane przez recenzenta
rejects('A1 cel planistyczny dl-d0-leave 16:00 w strefie America/Chicago (rzeczywista chwila po terminie official 18:30 Warszawa - bufor)',p=>{const d=dl(p,'dl-d0-leave');d.time='16:00';d.timezone='America/Chicago';},/pozniejszy niz termin|podstawa|chwil/);
rejects('A2 cel planistyczny z inna data (2030-05-10) niz termin official dnia d0',p=>{const d=dl(p,'dl-d0-leave');d.time='08:00';d.date='2030-05-10';},/pozniejszy|dzien po terminie/);
rejects('A3 relates_to dl-d3-allaboard z innej podstawy czasu (czas portu/strefa vs czas statku)',p=>{dl(p,'dl-d0-leave').relates_to='dl-d3-allaboard';},/podstawa|dzien|chwil/);
accepts('A4 poprawny cel planistyczny w strefie Chicago przed official (08:00 CDT = 15:00 Warszawa)',p=>{const d=dl(p,'dl-d0-leave');d.time='08:00';d.timezone='America/Chicago';});

// D) unikalnosc faz miedzy etapami i referencje
rejects('D1 to samo ID fazy w dwoch etapach',p=>{p.stages.find(s=>s.id==='st-ship').phases.push({id:'ph-home',label:'duplikat'});},/faz/);
rejects('D2 to samo ID fazy dwa razy w etapie',p=>{p.stages.find(s=>s.id==='st-city').phases.push({id:'ph-out',label:'duplikat'});},/faz/);
rejects('D3 a-d0-checkin z deadline_id dl-d3-aboard (termin innego dnia i etapu)',p=>{act(p,'a-d0-checkin').deadline_id='dl-d3-aboard';},/deadline_id|dnia|etap/);
rejects('D4 regula przelaczajaca program bez day_id',p=>{delete rule(p,'pb-d1-energy').day_id;},/day_id/);
rejects('D5 termin official confirmed ze zrodlem niezweryfikowanym',p=>{dl(p,'dl-d0-checkin').source_id='src-public';},/confirmed/);

// B) HARD w kazdym programie, zaleznosci poza wariantem, opcjonalne nie blokuja
rejects('B1 usuniecie a-d1-return z obu programow (HARD musi byc w kazdym)',p=>{for(const pr of p.programs)pr.activity_ids=pr.activity_ids.filter(x=>x!=='a-d1-return');},/HARD/);
rejects('B2 usuniecie a-d1-return tylko z programu podstawowego',p=>{const m=p.programs.find(x=>x.kind==='main');m.activity_ids=m.activity_ids.filter(x=>x!=='a-d1-return');},/HARD/);
rejects('B3 HARD zalezy od opcjonalnej atrakcji',p=>{act(p,'a-d1-return').depends_on=['a-d1-museum'];},/nieobowiazkowej|opcjonalna/);
rejects('B4 HARD zalezy od opcjonalnej przez depends_on_settled (rowniez zabronione)',p=>{act(p,'a-d1-return').depends_on_settled=['a-d1-museum'];},/nieobowiazkowej|opcjonalna|HARD/);

// C) swiezosc/zakres/warunki
rejects('C1 remaining_min_at_least bez terminu (ani deadline_id warunku, ani czynnosci)',p=>{act(p,'a-d1-museum').conditions=[{type:'remaining_min_at_least',minutes:30}];},/termin/);
rejects('C2 live_check bez check_id',p=>{act(p,'a-d1-museum').conditions=[{type:'live_check',label:'x'}];},/check_id/);
rejects('C3 live_check wskazuje kontrole requirement (zly rodzaj)',p=>{act(p,'a-d1-museum').conditions[0].check_id='chk-ride-safety';},/rodzaju/);
rejects('C4 regula globalna odwoluje sie do obiektow konkretnego dnia',p=>{const r=rule(p,'pb-d3-late');delete r.day_id;},/globalna|day_id/);
rejects('C5 sygnal o zakresie route bez route_id reguly',p=>{rule(p,'pb-d1-road').when.live_signals[0].scope='route';},/route/);

// F) wymagania bezpieczenstwa
rejects('F1 blocking bez check_id (tekst nie rozstrzyga)',p=>{delete act(p,'a-d2-transfer').requirements[0].check_id;},/check_id|blocking/);
rejects('F2 wymaganie wskazuje kontrole LIVE zamiast requirement',p=>{act(p,'a-d2-transfer').requirements[0].check_id='chk-museum-open';},/rodzaju/);
accepts('F3 wymaganie tekstowe bez blocking jest dopuszczone (nie decyduje o gotowosci)',p=>{act(p,'a-d1-museum').requirements=[{kind:'other',text:'Zabierz dokument (fikcyjny przyklad).'}];});

// E) emergency
rejects('E1 zakresy nakladaja sie z roznymi numerami',p=>{p.emergency.push({id:'em-medical-us2',scenario:'medical',steps:['x'],applies_to:{country_codes:['US']},contacts:[{label:'Inny numer',kind:'emergency_services',tel:'tel:999',source_id:'src-emergency-us'}]});},/zakres|nakladaj|rozn/);
rejects('E2 kraj etapu nieznany ISO (zly kod)',p=>{p.emergency[1].applies_to.country_codes=['usa'];});

// transport: route_id i podstawa kosztu
rejects('T1 route_id wskazuje nieistniejaca trase',p=>{act(p,'a-d2-transfer').route_id='rt-nie-ma';},/brak odwolania/);
rejects('T2 koszt bez podstawy (basis)',p=>{delete act(p,'a-d1-museum').cost.basis;});
rejects('T3 koszt z nieznana podstawa',p=>{act(p,'a-d1-museum').cost.basis='na_oko';});
accepts('T4 koszt na rodzine',p=>{act(p,'a-d1-museum').cost.basis='per_family';});

// stan: spojnosc epoki kotwicy czasu statku z przykladem
test('CR02 stan przykladowy: kotwica statku zgodna co do chwili (10:00 czasu statku, potwierdzona w jednej epoce z cala reszta stanu)',()=>{
  const st=load('TRIP_STATE_EXAMPLE.json');
  assert.equal(st.time_anchors.ship.confirmed_epoch_ms,Date.parse('2030-05-12T15:00:00Z'));
  assert.deepEqual(validateState(st,ex).errors,[]);
});
test('CR02 stan: kotwica z przyszlosci wzgledem updated_at jest odrzucona',()=>{
  const st=clone(load('TRIP_STATE_EXAMPLE.json'));st.time_anchors.ship.confirmed_epoch_ms=Date.parse('2031-01-01T00:00:00Z');
  const r=validateState(st,ex);assert.equal(r.ok,false);
});
