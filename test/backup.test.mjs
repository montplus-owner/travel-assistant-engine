import test from 'node:test';
import assert from 'node:assert/strict';
import {commitPackage,loadActive,saveState,listTrips,rollbackPackage} from '../src/store.mjs';
import {buildBackup,verifyBackup,restoreBackup} from '../src/backup.mjs';
import {load,clone} from './helpers.mjs';

const pkg=load('TRIP_PACKAGE_EXAMPLE.json'),text=JSON.stringify(pkg);
class Mem{constructor(){this.m=new Map();}get length(){return this.m.size;}key(i){return [...this.m.keys()][i]??null;}
  getItem(k){return this.m.has(k)?this.m.get(k):null;}setItem(k,v){this.m.set(k,v);}removeItem(k){this.m.delete(k);}}
const empty=()=>({state_version:'1.0',trip_id:pkg.trip_id,package_revision:pkg.revision,updated_at:'2030-05-09T10:00:00Z',activities:{}});
const seed=async()=>{const s=new Mem();await commitPackage(s,pkg,text,empty(),{now:'2030-05-09T10:00:00Z'});return s;};

test('saveState zapisuje postep pod aktywnym wskaznikiem; listTrips widzi podroz',async()=>{
  const s=await seed();const cur=await loadActive(s,pkg.trip_id);
  const st=clone(cur.state);st.activities['a-d1-breakfast']={status:'done',at:'2030-05-10T14:00:00Z'};saveState(s,pkg.trip_id,st);
  assert.equal((await loadActive(s,pkg.trip_id)).state.activities['a-d1-breakfast'].status,'done');assert.deepEqual(listTrips(s),[pkg.trip_id]);
  assert.throws(()=>saveState(s,'nie-ma',st),/brak aktywnej/);
});
test('backup -> odtworzenie na pustym "drugim urzadzeniu": pakiet, postep i adresy identyczne',async()=>{
  const s=await seed();const cur=await loadActive(s,pkg.trip_id);const st=clone(cur.state);
  st.activities['a-d1-breakfast']={status:'done',at:'2030-05-10T14:00:00Z'};st.day_phase={d1:'ph-out'};saveState(s,pkg.trip_id,st);
  const file=JSON.stringify(await buildBackup(s,pkg.trip_id,{addresses:{'lodging-a':'Adres testowy 1'},now:'2030-05-10T15:00:00Z'}));
  const s2=new Mem();const r=await restoreBackup(s2,file,{now:'2030-05-10T16:00:00Z'});
  const got=await loadActive(s2,pkg.trip_id);
  assert.equal(got.packageText,text);assert.equal(got.state.activities['a-d1-breakfast'].status,'done');assert.equal(got.state.day_phase.d1,'ph-out');
  assert.deepEqual(r.addresses,{'lodging-a':'Adres testowy 1'});
});
test('backup uszkodzony / zmodyfikowany / zla wersja / niepelny jest odrzucony, nic nie jest zapisane',async()=>{
  const s=await seed();const good=await buildBackup(s,pkg.trip_id);
  const bad=[['niepoprawny JSON','{'],['wersja',JSON.stringify({...good,backup_version:'9'})],['niekompletna',JSON.stringify({backup_version:'1.0'})],
    ['suma',JSON.stringify({...good,package_text:good.package_text.replace('Northport','Nowy')})],
    ['stan obcy',JSON.stringify({...good,state:{...good.state,trip_id:'inna'}})],
    ['adresy',JSON.stringify({...good,local:{addresses:{x:5}}})]];
  for(const [n,f] of bad){const t=new Mem();assert.equal((await verifyBackup(f)).ok,false,n);await assert.rejects(()=>restoreBackup(t,f),/odrzucona|kopia/,n);assert.equal(t.length,0,n);}
  assert.equal((await verifyBackup(JSON.stringify(good))).ok,true);
});
test('odtworzenie nad istniejaca podroza: poprzednia wersja zostaje, mozna ja cofnac',async()=>{
  const s=await seed();const file=JSON.stringify(await buildBackup(s,pkg.trip_id));
  const p2=clone(pkg);p2.revision=6;p2.title='DEMO zmieniony';await commitPackage(s,p2,JSON.stringify(p2),(await loadActive(s,pkg.trip_id)).state,{prevPkg:pkg});
  await restoreBackup(s,file);assert.equal((await loadActive(s,pkg.trip_id)).package.revision,pkg.revision);
  await rollbackPackage(s,pkg.trip_id);assert.equal((await loadActive(s,pkg.trip_id)).package.revision,6);
});
