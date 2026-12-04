import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePackage,ENGINE_VERSION} from '../tools/validate-package.mjs';
import {validate,checkSchemaKeywords} from '../tools/schema-lite.mjs';
import {load,clone} from './helpers.mjs';

const ex=load('TRIP_PACKAGE_EXAMPLE.json');
const run=(mut,opts)=>{const p=clone(ex);mut(p);return validatePackage(JSON.stringify(p),opts);};
const rejects=(name,mut,opts)=>test('odrzuca: '+name,()=>{const r=run(mut,opts);assert.equal(r.ok,false,name);assert.ok(r.errors.length>0);});

test('przyklad jest poprawny',()=>{const r=validatePackage(JSON.stringify(ex));assert.deepEqual(r.errors,[]);assert.equal(r.ok,true);});
test('schematy uzywaja tylko obslugiwanych slow kluczowych',()=>{
  for(const n of ['TRIP_PACKAGE_SCHEMA.json','TRIP_STATE_SCHEMA.json'])assert.deepEqual(checkSchemaKeywords(load(n)),[]);
});
rejects('zly schemat URL',p=>{p.hub_links[0].url='javascript:alert(1)';});
rejects('data: URL',p=>{p.hub_links[0].fallback_url='data:text/html,<b>x</b>';});
rejects('http bez TLS',p=>{p.sources[0].url='http://example.invalid/x';});
rejects('dodatkowe pole html',p=>{p.activities[0].html='<img src=x onerror=1>';});
rejects('nieznana wersja schematu',p=>{p.schema_version='2.0';});
rejects('wymaga nowszego silnika',p=>{p.min_engine_version='9.0.0';});
rejects('duplikat id',p=>{p.activities[1].id=p.activities[0].id;});
rejects('cykl zaleznosci',p=>{p.activities[1].depends_on=['a-d1-return'];});
rejects('samozaleznosc',p=>{p.activities[0].depends_on=[p.activities[0].id];});
rejects('brakujaca zaleznosc',p=>{p.activities[1].depends_on=['nie-ma'];});
rejects('Plan B odpuszcza HARD',p=>{p.plan_b_rules[1].recommendation.drop_activity_ids=['a-d1-return'];p.plan_b_rules[1].recommendation.keep_activity_ids=[];});
rejects('Plan B keep i drop to samo',p=>{p.plan_b_rules[1].recommendation.keep_activity_ids=['a-d1-museum'];});
rejects('nieznana faza',p=>{p.deadlines[0].applies_in_phases=['faza-x'];});
rejects('official bez zrodla',p=>{delete p.activities.find(a=>a.id==='a-d2-muster').source_id;});
rejects('czas zakonczenia przed startem',p=>{p.activities[0].end='07:00';});
rejects('zla godzina',p=>{p.activities[0].start='25:99';});
rejects('niemozliwa data',p=>{p.days[0].date='2030-02-31';});
rejects('lat bez lon',p=>{delete p.places[1].lon;});
rejects('e-mail w pakiecie',p=>{p.title='kontakt '+'a'+'@'+'b.pl';});
rejects('dluga sekwencja cyfr',p=>{p.activities[0].detail='nr '+'1234567'+'89012';});
rejects('za dlugi tekst',p=>{p.activities[0].title='x'.repeat(601);});
rejects('za duzo czynnosci',p=>{const a=p.activities[0];p.activities=Array.from({length:801},(_,i)=>({...a,id:'a-gen-'+i}));});
test('odrzuca __proto__ (prototype pollution)',()=>{
  const raw=JSON.stringify(ex).replace('"title":','"__proto__":{"polluted":true},"title":');
  const r=validatePackage(raw);assert.equal(r.ok,false);assert.equal({}.polluted,undefined);
});
test('odrzuca constructor jako klucz',()=>{const r=validatePackage(JSON.stringify(ex).replace('"title":','"constructor":{},"title":'));assert.equal(r.ok,false);});
test('odrzuca niepoprawny JSON i za duzy plik',()=>{
  assert.equal(validatePackage('{').ok,false);
  assert.equal(validatePackage(' '.repeat(2*1024*1024+1)).ok,false);
});
test('komunikaty bledow nie zawieraja tresci pakietu',()=>{
  const secret='SEKRET-TRESC-XYZ';const r=run(p=>{p.activities[0].priority=secret;});
  assert.equal(r.ok,false);assert.ok(!JSON.stringify(r.errors).includes(secret));
});
test('stan: przyklad poprawny, zle statusy odrzucone',()=>{
  const S=load('TRIP_STATE_SCHEMA.json');
  const st={state_version:'1.0',trip_id:'demo-northport-2030',package_revision:3,updated_at:'2030-05-10T08:00:00Z',activities:{'a-d1-museum':{status:'skipped',at:'2030-05-10T09:00:00Z',reason:'pogoda'}},day_phase:{d1:'ph-out'}};
  assert.deepEqual(validate(S,st),[]);
  const bad=clone(st);bad.activities['a-d1-museum'].status='done-ish';assert.ok(validate(S,bad).length>0);
  const bad2=clone(st);bad2.extra=1;assert.ok(validate(S,bad2).length>0);
});
test('wersja silnika jest zgodna z przykladem',()=>{assert.ok(ex.min_engine_version.split('.')[0]===ENGINE_VERSION.split('.')[0]);});
