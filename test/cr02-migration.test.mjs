// CR02: rollback/migration of linked state (manual deadlines, programs, phases, signals, estimates, check results).
import test from 'node:test';
import assert from 'node:assert/strict';
import {migrateState} from '../src/migrate.mjs';
import {validateState} from '../tools/validate-state.mjs';
import {load,clone} from './helpers.mjs';

const v5=load('TRIP_PACKAGE_EXAMPLE.json');
const st0=()=>clone(load('TRIP_STATE_EXAMPLE.json'));
const bump=(mut)=>{const p=clone(v5);p.revision=6;mut(p);return p;};
const kinds=r=>r.invalidated.map(x=>`${x.kind}:${x.key}:${x.why}`).sort();

test('import: powiazany stan bez zmian znaczenia pozostaje wazny',()=>{
  const {state,report}=migrateState(st0(),bump(()=>{}),{});
  assert.deepEqual(report.invalidated,[]);assert.ok(state.manual_deadlines['dl-d2-slot']&&state.check_results['chk-ride-safety']&&state.active_program.d1);
});
test('zmiana rewizji obiektu uniewaznia powiazane potwierdzenia (reczny termin, trasa, kontrola, program), nic nie znika bez sladu',()=>{
  const p=bump(q=>{q.deadlines.find(d=>d.id==='dl-d2-slot').rev=2;q.routes.find(r=>r.id==='rt-d1-museum').rev=2;q.checks.find(c=>c.id==='chk-ride-safety').rev=2;q.programs.find(x=>x.id==='prog-d1-alt').rev=2;});
  const {state,report}=migrateState(st0(),p,{});
  assert.deepEqual(kinds(report),['active_program:d1:meaning_changed','check_result:chk-ride-safety:meaning_changed','manual_deadline:dl-d2-slot:meaning_changed','travel_estimate:rt-d1-museum:meaning_changed']);
  assert.equal(state.manual_deadlines['dl-d2-slot'],undefined);assert.equal(state.active_program.d1,undefined);
  assert.equal(state.check_results['chk-ride-safety'],undefined);assert.equal(state.travel_estimates['rt-d1-museum'],undefined);
  assert.ok(state.check_results['chk-museum-open']); // nietkniete
  const kept=state.stale_confirmations.map(s=>s.kind).sort();assert.ok(kept.includes('manual_deadline')&&kept.includes('active_program'));
  assert.ok(state.stale_confirmations.filter(s=>s.key!=='chk-old-check').every(s=>s.entry&&s.package_revision===6));
  assert.deepEqual(validateState(state,p).errors,[]);
});
test('usuniecie obiektu: termin, trasa, kontrola, program => uniewazniane z powodem object_removed',()=>{
  const p=bump(q=>{q.deadlines=q.deadlines.filter(d=>!['dl-d2-slot','dl-d2-leave'].includes(d.id));q.activities.find(a=>a.id==='a-d2-checkin').deadline_id=undefined;delete q.activities.find(a=>a.id==='a-d2-checkin').deadline_id;q.activities.find(a=>a.id==='a-d2-transfer').deadline_id=undefined;delete q.activities.find(a=>a.id==='a-d2-transfer').deadline_id;q.plan_b_rules=q.plan_b_rules.filter(r=>r.id!=='pb-d2-late');q.checks=q.checks.filter(c=>c.id!=='chk-museum-open');q.activities.find(a=>a.id==='a-d1-museum').conditions=[];});
  const {report}=migrateState(st0(),p,{});
  assert.ok(kinds(report).includes('manual_deadline:dl-d2-slot:object_removed'));assert.ok(kinds(report).includes('check_result:chk-museum-open:object_removed'));
});
test('usuniecie dnia: sygnaly LIVE, energia rodziny, faza i biezacy dzien z tego dnia => scope_removed',()=>{
  const p=bump(q=>{q.days=q.days.filter(d=>d.id!=='d1');q.activities=q.activities.filter(a=>a.day_id!=='d1');q.deadlines=q.deadlines.filter(d=>d.day_id!=='d1');q.programs=[];q.plan_b_rules=q.plan_b_rules.filter(r=>r.day_id!=='d1');q.routes=q.routes.filter(r=>r.id!=='rt-d1-museum');q.stages.find(s=>s.id==='st-city');});
  const {state,report}=migrateState(st0(),p,{});
  const k=kinds(report);
  assert.ok(k.includes('live_signal:road_blocked:src-traffic:scope_removed'));assert.ok(k.includes('family_energy:family_energy:scope_removed'));
  assert.ok(k.includes('day_phase:d1:scope_removed'));assert.ok(k.includes('current_day:current_day_id:scope_removed'));
  assert.equal(state.current_day_id,undefined);assert.equal(state.family_energy,undefined);
});
test('rollback do poprzedniego pakietu przywraca potwierdzenia, ktorych znaczenie znowu sie zgadza (revalidated)',()=>{
  const p6=bump(q=>{q.deadlines.find(d=>d.id==='dl-d2-slot').rev=2;});
  const a=migrateState(st0(),p6,{});assert.equal(a.state.manual_deadlines['dl-d2-slot'],undefined);
  const prev=clone(v5);
  const b=migrateState(a.state,prev,{action:'rollback',prevPkg:p6});
  assert.deepEqual(b.report.revalidated,[{kind:'manual_deadline',key:'dl-d2-slot'}]);
  assert.equal(b.state.manual_deadlines['dl-d2-slot'].time,'11:00');assert.equal(b.state.stale_confirmations.some(s=>s.key==='dl-d2-slot'),false);
});
test('powod pominiecia (skip_reason) jest niezalezny od powodu osierocenia i wraca po przywroceniu',()=>{
  const st=st0();st.activities['a-d1-alt-cafe']={status:'skipped',at:'2030-05-10T15:00:00Z',reason:'zmeczenie grupy'};
  const gone=bump(q=>{q.activities=q.activities.filter(a=>a.id!=='a-d1-alt-cafe');for(const pr of q.programs)pr.activity_ids=pr.activity_ids.filter(x=>x!=='a-d1-alt-cafe');q.activities.find(a=>a.id==='a-d1-alt-walk').depends_on_settled=[];});
  const a=migrateState(st,gone,{});
  assert.deepEqual([a.state.orphaned['a-d1-alt-cafe'].orphan_reason,a.state.orphaned['a-d1-alt-cafe'].skip_reason],['removed_by_import','zmeczenie grupy']);
  const back=migrateState(a.state,bump(()=>{}),{});
  assert.deepEqual(back.state.activities['a-d1-alt-cafe'],{status:'skipped',at:'2030-05-10T15:00:00Z',reason:'zmeczenie grupy'});
});
test('migracja nie mutuje wejscia i jest idempotentna po drugim zastosowaniu tego samego pakietu',()=>{
  const st=st0(),before=JSON.stringify(st);const p=bump(q=>{q.deadlines.find(d=>d.id==='dl-d2-slot').rev=2;});
  const a=migrateState(st,p,{});assert.equal(JSON.stringify(st),before);
  const b=migrateState(a.state,p,{});assert.deepEqual(b.report.invalidated,[]);assert.deepEqual(b.state.stale_confirmations,a.state.stale_confirmations);
});
