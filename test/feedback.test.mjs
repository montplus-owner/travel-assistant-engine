import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFeedbackExport,validateFeedbackExport} from '../src/feedback.mjs';
import {load,clone} from './helpers.mjs';
const st=load('TRIP_STATE_EXAMPLE.json');
st.feedback.push({id:'fb-0002-demo',at:'2030-05-10T16:00:00Z',kind:'ergonomics',text:'Przycisk Plan B za maly.'});
test('eksport zawiera opis uzytego wariantu Plan B, powod i rezultat',()=>{
  const x=buildFeedbackExport(st,{exportedAt:'2030-05-11T00:00:00Z'});const e=x.entries.find(f=>f.id==='fb-0001-demo');
  assert.equal(e.plan_b_rule_id,'pb-d1-road');assert.equal(e.program_id,'prog-d1-alt');assert.equal(e.decision_reason,'Potwierdzona blokada drogi');assert.equal(e.outcome.result,'helped');
  assert.deepEqual(validateFeedbackExport(x).errors,[]);
});
test('uzytkownik moze wykluczyc i zredagowac wpisy przed eksportem; stan zrodlowy nietkniety',()=>{
  const before=JSON.stringify(st);
  const x=buildFeedbackExport(st,{exclude:['fb-0002-demo'],edits:{'fb-0001-demo':'[usuniete]'}});
  assert.equal(x.entries.length,1);assert.equal(x.entries[0].text,'[usuniete]');assert.equal(JSON.stringify(st),before);
});
test('eksport nie przechodzi walidacji ze wspolrzednymi GPS w polu i w tekscie',()=>{
  const x=buildFeedbackExport(st);x.entries[0].lat=29.1;assert.equal(validateFeedbackExport(x).ok,false);
  const y=buildFeedbackExport(st,{edits:{'fb-0001-demo':'bylem przy 29.12345, -90.12345'}});assert.equal(validateFeedbackExport(y).ok,false);
  const z=buildFeedbackExport(st,{edits:{'fb-0001-demo':'pisz do a'+'@'+'b.pl'}});assert.equal(validateFeedbackExport(z).ok,false);
});
test('filtr rodzajow, zla wersja i dodatkowe pola odrzucone',()=>{
  assert.equal(buildFeedbackExport(st,{kinds:['ergonomics']}).entries.length,1);
  const x=buildFeedbackExport(st);assert.equal(validateFeedbackExport({...x,feedback_version:'2'}).ok,false);assert.equal(validateFeedbackExport({...x,telemetry:true}).ok,false);
});
