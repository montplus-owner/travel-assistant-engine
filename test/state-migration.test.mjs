import test from 'node:test';
import assert from 'node:assert/strict';
import {validateState} from '../tools/validate-state.mjs';
import {migrateState} from '../src/migrate.mjs';
import {commitPackage,rollbackPackage,loadActive,sha256} from '../src/store.mjs';
import {load,clone} from './helpers.mjs';

const ex=load('TRIP_PACKAGE_EXAMPLE.json');
const rev4=(()=>{const p=clone(ex);p.revision=4;return p;})();
const rev3=(()=>{const p=clone(rev4);p.revision=3;
  p.activities=p.activities.filter(a=>!['a-d1-alt-cafe','a-d1-alt-walk'].includes(a.id));
  p.programs=[];
  p.plan_b_rules=p.plan_b_rules.filter(r=>!(r.recommendation.switch_to_program_id));
  return p;})();
const text=p=>JSON.stringify(p);
const baseState=(over={})=>({state_version:'1.0',trip_id:'demo-northport-2030',package_revision:3,updated_at:'2030-05-09T10:00:00Z',activities:{},...over});
class Mem{constructor(){this.m=new Map();this.sets=0;this.failAt=null;}
  getItem(k){return this.m.has(k)?this.m.get(k):null;}
  setItem(k,v){this.sets++;if(this.failAt!==null&&this.sets>=this.failAt)throw new Error('QuotaExceeded (symulacja)');this.m.set(k,v);}
  removeItem(k){this.m.delete(k);}}

test('przykladowy stan jest poprawny wzgledem schematu i pakietu',()=>{
  const r=validateState(load('TRIP_STATE_EXAMPLE.json'),ex);assert.deepEqual(r.errors,[]);
});
test('stan: bledy semantyczne wzgledem pakietu',()=>{
  const st=load('TRIP_STATE_EXAMPLE.json');
  const bad=(mut,re)=>{const s=clone(st);mut(s);const r=validateState(s,ex);assert.equal(r.ok,false);assert.ok(r.errors.some(e=>re.test(e)),r.errors.join('|'));};
  bad(s=>{s.activities['nie-ma']={status:'done',at:'2030-05-10T15:00:00Z'};},/spoza pakietu/);
  bad(s=>{s.orphaned['a-d1-museum']={status:'done',at:'2030-05-10T15:00:00Z',orphan_reason:'removed_by_import',package_revision:3};},/orphaned/);
  bad(s=>{s.manual_deadlines['dl-d1-return']={time:'10:00',basis:'zone',how:'staff',confirmed_at:'2030-05-10T15:00:00Z'};},/official/);
  bad(s=>{s.travel_estimates['rt-nie-ma']={minutes:5,at:'2030-05-10T15:00:00Z'};},/trasa/);
  bad(s=>{s.active_program.d2={program_id:'prog-d1-alt',rev:1};},/active_program/);
  bad(s=>{s.package_revision=9;},/nowszej/);
  bad(s=>{s.trip_id='inna-podroz';},/trip_id/);
});
test('stan: schemat odrzuca zle statusy, polskie klucze proto i nieznane pola',()=>{
  const st=load('TRIP_STATE_EXAMPLE.json');
  let s=clone(st);s.activities['a-d1-museum'].status='done-ish';assert.equal(validateState(s).ok,false);
  s=clone(st);s.live_signals['road_blocked']={state:'maybe',at:'2030-05-10T15:00:00Z'};assert.equal(validateState(s).ok,false);
  s=clone(st);s.manual_deadlines['dl-d2-slot'].how='rumor';assert.equal(validateState(s).ok,false);
  assert.equal(validateState(JSON.stringify(st).replace('"activities":','"__proto__":{"x":1},"activities":')).ok,false);
  s=clone(st);s.extra=1;assert.equal(validateState(s).ok,false);
});

test('migracja: postep po ID, nie po tekscie; dodane czynnosci sa oczekujace',()=>{
  const st=baseState({activities:{'a-d1-museum':{status:'skipped',at:'2030-05-10T15:00:00Z'},'a-d1-breakfast':{status:'done',at:'2030-05-10T14:00:00Z'}}});
  const p=clone(rev4);act(p,'a-d1-museum').title='Zupelnie inny opis muzeum';act(p,'a-d1-museum').start='11:00';
  const {state,report}=migrateState(st,p,{prevPkg:rev3,now:'2030-05-10T16:00:00Z'});
  assert.equal(state.activities['a-d1-museum'].status,'skipped');
  assert.deepEqual(report.kept.sort(),['a-d1-breakfast','a-d1-museum']);
  assert.ok(report.added.includes('a-d1-alt-cafe'));assert.equal(state.package_revision,4);
});
function act(p,id){return p.activities.find(a=>a.id===id);}
test('migracja: usunieta czynnosc trafia do orphaned z ID i powodem, wraca po przywroceniu',()=>{
  const st=baseState({package_revision:4,activities:{'a-d1-alt-cafe':{status:'done',at:'2030-05-10T10:00:00Z'},'a-d1-museum':{status:'done',at:'2030-05-10T11:00:00Z'}}});
  const a=migrateState(st,rev3,{action:'import',now:'2030-05-10T16:00:00Z'});
  assert.deepEqual(a.state.orphaned['a-d1-alt-cafe'],{status:'done',at:'2030-05-10T10:00:00Z',orphan_reason:'removed_by_import',package_revision:3});
  assert.equal(a.state.activities['a-d1-alt-cafe'],undefined);assert.deepEqual(a.report.orphaned,['a-d1-alt-cafe']);
  const b=migrateState(a.state,rev4,{action:'import'});
  assert.equal(b.state.activities['a-d1-alt-cafe'].status,'done');assert.equal(b.state.orphaned['a-d1-alt-cafe'],undefined);assert.deepEqual(b.report.restored,['a-d1-alt-cafe']);
});
test('migracja: istotna zmiana czynnosci po odhaczeniu zglaszana jako konflikt, status nietkniety',()=>{
  const st=baseState({activities:{'a-d1-museum':{status:'done',at:'2030-05-10T11:00:00Z'}}});
  const p=clone(rev4);act(p,'a-d1-museum').priority='HARD';
  const {state,report}=migrateState(st,p,{prevPkg:rev4});
  assert.equal(report.conflicts.length,1);assert.equal(state.activities['a-d1-museum'].status,'done');
});
test('migracja: replaces daje tylko sugestie transferu, nie przenosi statusu',()=>{
  const st=baseState({activities:{'a-stare':{status:'done',at:'2030-05-10T11:00:00Z'}}});
  const p=clone(rev4);act(p,'a-d1-museum').replaces=['a-stare'];
  const {state,report}=migrateState(st,p,{});
  assert.deepEqual(report.transfer_suggestions,[{from:'a-stare',to:'a-d1-museum',status:'done'}]);
  assert.equal(state.activities['a-d1-museum'],undefined);assert.ok(state.orphaned['a-stare']);
});
test('migracja: aktywny program znikajacy z pakietu jest czyszczony i zglaszany',()=>{
  const st=baseState({package_revision:4,active_program:{d1:{program_id:'prog-d1-alt',rev:1}}});
  const {state,report}=migrateState(st,rev3,{action:'rollback'});
  assert.equal(state.active_program.d1,undefined);assert.deepEqual(report.dropped_programs,['d1']);
});
test('migracja: nie mutuje wejscia, odrzuca inny trip_id',()=>{
  const st=baseState({activities:{'a-d1-museum':{status:'done',at:'2030-05-10T11:00:00Z'}}}),before=JSON.stringify(st);
  migrateState(st,rev3,{});assert.equal(JSON.stringify(st),before);
  assert.throws(()=>migrateState({...st,trip_id:'inny-trip'},rev3,{}),/trip_id/);
});

test('rollback zachowuje biezacy stan: postep po imporcie nie jest cofany',async()=>{
  const s=new Mem();
  await commitPackage(s,rev3,text(rev3),baseState(),{now:'2030-05-09T10:00:00Z'});
  const at4=await commitPackage(s,rev4,text(rev4),(await loadActive(s,rev4.trip_id)).state,{prevPkg:rev3,now:'2030-05-10T08:00:00Z'});
  assert.ok(at4.report.added.includes('a-d1-alt-cafe'));
  // uzytkownik wykonuje czynnosci PO imporcie rev4: jedna z rev3, jedna dodana w rev4
  const cur=await loadActive(s,rev4.trip_id);const st=clone(cur.state);
  st.activities['a-d1-breakfast']={status:'done',at:'2030-05-10T14:00:00Z'};st.activities['a-d1-alt-cafe']={status:'done',at:'2030-05-10T15:00:00Z'};
  st.active_program={d1:{program_id:'prog-d1-alt',rev:1}};
  s.setItem(`ta:${rev4.trip_id}:state:${cur.sha.slice(0,12)}-2`,JSON.stringify(st)); // zapis stanu biezacego (UI)
  const rb=await rollbackPackage(s,rev4.trip_id,{now:'2030-05-10T16:00:00Z'});
  const after=await loadActive(s,rev4.trip_id);
  assert.equal(after.package.revision,3);
  assert.equal(after.state.activities['a-d1-breakfast'].status,'done');           // postep zachowany
  assert.equal(after.state.activities['a-d1-alt-cafe'],undefined);                 // nie istnieje w rev3
  assert.deepEqual(after.state.orphaned['a-d1-alt-cafe'],{status:'done',at:'2030-05-10T15:00:00Z',orphan_reason:'removed_by_rollback',package_revision:3});
  assert.equal(after.state.active_program.d1,undefined);
  assert.equal(after.state.import_history.at(-1).action,'rollback');
  assert.deepEqual(rb.report.orphaned,['a-d1-alt-cafe']);
  assert.equal(validateState(after.state,after.package).ok,true);
  // ponowne przejscie na rev4 przywraca osierocony wpis
  const fwd=await rollbackPackage(s,rev4.trip_id,{now:'2030-05-10T17:00:00Z'});
  const again=await loadActive(s,rev4.trip_id);
  assert.equal(again.package.revision,4);assert.equal(again.state.activities['a-d1-alt-cafe'].status,'done');assert.deepEqual(fwd.report.restored,['a-d1-alt-cafe']);
});

test('przerwanie zapisu w kazdym kroku: poprzednia wersja pozostaje aktywna i nienaruszona (fault injection)',async()=>{
  for(let failAt=1;failAt<=3;failAt++){
    const s=new Mem();
    await commitPackage(s,rev3,text(rev3),baseState({activities:{'a-d1-breakfast':{status:'done',at:'2030-05-10T14:00:00Z'}}}),{now:'2030-05-09T10:00:00Z'});
    const before=await loadActive(s,rev3.trip_id);
    s.sets=0;s.failAt=failAt;
    await assert.rejects(()=>commitPackage(s,rev4,text(rev4),before.state,{prevPkg:rev3,now:'2030-05-10T08:00:00Z'}),/Quota/);
    s.failAt=null;
    const after=await loadActive(s,rev3.trip_id);
    assert.equal(after.package.revision,3,'krok '+failAt);
    assert.deepEqual(after.state,before.state,'krok '+failAt);
  }
});
test('uszkodzony aktywny pakiet: odczyt wraca do poprzedniej kopii (weryfikacja SHA-256)',async()=>{
  const s=new Mem();
  await commitPackage(s,rev3,text(rev3),baseState(),{now:'2030-05-09T10:00:00Z'});
  const c=await commitPackage(s,rev4,text(rev4),(await loadActive(s,rev4.trip_id)).state,{prevPkg:rev3});
  s.setItem(`ta:${rev4.trip_id}:pkg:${c.sha}`,text(rev4).replace('Northport','Hacked'));
  const a=await loadActive(s,rev4.trip_id);assert.equal(a.package.revision,3);assert.equal(a.usedPrevious,true);
});
test('rollback bez poprzedniej wersji lub z uszkodzona kopia jest odrzucony',async()=>{
  const s=new Mem();await commitPackage(s,rev3,text(rev3),baseState(),{});
  await assert.rejects(()=>rollbackPackage(s,rev3.trip_id),/brak poprzedniej/);
  const c=await commitPackage(s,rev4,text(rev4),(await loadActive(s,rev4.trip_id)).state,{prevPkg:rev3});
  s.setItem(`ta:${rev3.trip_id}:pkg:${await sha256(text(rev3))}`,'{}');
  await assert.rejects(()=>rollbackPackage(s,rev3.trip_id),/uszkodzona/);
  assert.equal((await loadActive(s,rev3.trip_id)).package.revision,4,'aktywny pakiet nietkniety po nieudanym rollbacku');void c;
});
test('przechowywane sa tylko dwie generacje pakietu',async()=>{
  const s=new Mem();let st=baseState();const mk=n=>{const p=clone(rev4);p.revision=n;return p;};
  for(const n of [3,4,5,6]){const p=mk(n);await commitPackage(s,p,text(p),(await loadActive(s,p.trip_id))?.state||st,{});}
  const pkgKeys=[...s.m.keys()].filter(k=>k.includes(':pkg:'));assert.equal(pkgKeys.length,2);
});
