import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePackage,urlProblem,ENGINE_VERSION} from '../tools/validate-package.mjs';
import {validate,checkSchemaKeywords} from '../tools/schema-lite.mjs';
import {wallToEpoch,isValidZone,isRealDate} from '../src/tz.mjs';
import {load,clone} from './helpers.mjs';

const ex=load('TRIP_PACKAGE_EXAMPLE.json');
const run=(mut,opts)=>{const p=clone(ex);mut(p);return validatePackage(JSON.stringify(p),opts);};
const rejects=(name,mut,match)=>test('odrzuca: '+name,()=>{const r=run(mut);assert.equal(r.ok,false,name);assert.ok(r.errors.length>0);if(match)assert.ok(r.errors.some(e=>match.test(e)),r.errors.join(' | '));});
const accepts=(name,mut)=>test('akceptuje: '+name,()=>{const r=run(mut);assert.deepEqual(r.errors,[],name);});
const act=(p,id)=>p.activities.find(a=>a.id===id),dl=(p,id)=>p.deadlines.find(d=>d.id===id),place=(p,id)=>p.places.find(x=>x.id===id);

test('przyklad jest poprawny',()=>{const r=validatePackage(JSON.stringify(ex));assert.deepEqual(r.errors,[]);assert.equal(r.ok,true);});
test('schematy uzywaja tylko obslugiwanych slow kluczowych',()=>{for(const n of ['TRIP_PACKAGE_SCHEMA.json','TRIP_STATE_SCHEMA.json','TRIP_FEEDBACK_SCHEMA.json'])assert.deepEqual(checkSchemaKeywords(load(n)),[]);});

// --- 12 przypadkow z Change Request 01 (przechodzily walidacje formalna) ---
rejects('CR01-1 zduplikowane ID',p=>{p.activities[1].id=p.activities[0].id;},/duplikat/);
rejects('CR01-2 nieistniejace referencje',p=>{act(p,'a-d1-museum').place_id='nie-ma';},/brak odwolania/);
rejects('CR01-3 cykl zaleznosci',p=>{act(p,'a-d1-alt-cafe').depends_on_settled=['a-d1-alt-walk'];act(p,'a-d1-alt-walk').depends_on=['a-d1-alt-cafe'];},/cykl/);
rejects('CR01-4 nieistniejaca data kalendarzowa',p=>{p.days[0].date='2030-02-31';},/data/);
rejects('CR01-5 fikcyjna strefa czasowa',p=>{p.days[1].timezone='Mars/Olympus';},/strefa/);
rejects('CR01-6 warunek bez wymaganego parametru',p=>{delete act(p,'a-d3-excursion').conditions[0].phase;},/warunek/);
rejects('CR01-7a potwierdzony termin oficjalny bez zrodla',p=>{delete dl(p,'dl-d0-checkin').source_id;},/confirmed/);
rejects('CR01-7b potwierdzony termin oficjalny bez godziny',p=>{delete dl(p,'dl-d0-checkin').time;},/confirmed/);
rejects('CR01-8 HARD w drop_activity_ids',p=>{const r=p.plan_b_rules.find(x=>x.id==='pb-d1-weather').recommendation;r.keep_activity_ids=[];r.drop_activity_ids=['a-d1-return'];},/HARD/);
rejects('CR01-9 URL HTTPS bez hosta',p=>{p.hub_links[0].url='https://';},/url/);
rejects('CR01-10 geo z blednymi wspolrzednymi',p=>{p.hub_links[1].url='geo:95.0,-90.0';},/url/);
rejects('CR01-11 HTTPS w polu numeru telefonu (kontakt)',p=>{p.emergency[0].contacts[0].tel='https://example.invalid/call';});
rejects('CR01-11b HTTPS w hubie typu phone',p=>{p.hub_links[3].url='https://example.invalid/call';},/phone/);
rejects('CR01-12 wspolrzedne prywatnego noclegu',p=>{place(p,'pl-lodging-a').lat=29.1;place(p,'pl-lodging-a').lon=-90.1;},/prywatnosci/);

// --- dodatkowe: prywatnosc noclegow ---
rejects('nocleg z nav_query',p=>{place(p,'pl-lodging-a').nav_query='Hotel Demo';},/prywatnosci/);
rejects('nocleg bez local_address_slot',p=>{delete place(p,'pl-lodging-b').local_address_slot;},/local_address_slot/);
rejects('dwa noclegi z tym samym slotem',p=>{place(p,'pl-lodging-b').local_address_slot='lodging-a';},/powtorzony/);
rejects('nakladajace sie pobyty',p=>{place(p,'pl-lodging-b').stay={from:'2030-05-10',to:'2030-05-12'};},/nakladajace/);
rejects('slot adresu na miejscu nie bedacym noclegiem',p=>{place(p,'pl-museum').local_address_slot='lodging-x';},/tylko dla noclegu/);

// --- model czasu: wiele stref, port vs statek ---
accepts('lot z Europy do USA: koniec pozniej niz start po przeliczeniu stref',()=>{});
accepts('start 20:00 Chicago, koniec 10:00 Warszawa nastepnego dnia',p=>{const a=act(p,'a-d0-flight');a.timezone='America/Chicago';a.start='20:00';a.end_date='2030-05-10';a.end_timezone='Europe/Warsaw';a.end='10:00';});
rejects('koniec wczesniejszy niz start w absolutnym czasie mimo pozniejszej godziny scennej',p=>{const a=act(p,'a-d0-flight');a.timezone='America/Chicago';a.start='14:00';a.end_timezone='Europe/Warsaw';a.end='15:30';},/po przeliczeniu stref/);
rejects('end <= start w tej samej strefie',p=>{const a=act(p,'a-d1-museum');a.end='09:00';});
rejects('data czynnosci inna niz data dnia',p=>{act(p,'a-d1-museum').date='2030-05-11';},/date rozni/);
rejects('fikcyjna strefa konca czynnosci',p=>{act(p,'a-d0-flight').end_timezone='Nie/Ma';},/strefa/);
rejects('etap statku ze strefowa podstawa czasu (czas portu i statku zmieszane)',p=>{p.stages.find(s=>s.id==='st-ship').time_basis='zone';p.stages.find(s=>s.id==='st-ship').timezone='America/Cancun';},/statku/);
rejects('ship_manual poza kontekstem ship',p=>{p.stages.find(s=>s.id==='st-terminal').time_basis='ship_manual';},/ship_manual/);
rejects('termin w etapie statku bez basis ship_manual',p=>{delete dl(p,'dl-d3-allaboard').basis;},/statku/);
rejects('basis ship_manual w etapie portu',p=>{dl(p,'dl-d2-slot').basis='ship_manual';},/ship_manual/);

// --- konflikty etap / dzien / faza / kontekst ---
rejects('czynnosc w etapie spoza etapow dnia',p=>{act(p,'a-d1-breakfast').stage_id='st-terminal';},/spoza etapow dnia/);
rejects('termin w etapie spoza etapow dnia',p=>{dl(p,'dl-d1-return').stage_id='st-ship';},/spoza etapow dnia/);
rejects('faza terminu nie nalezy do jego etapu',p=>{dl(p,'dl-d1-return').applies_in_phases=['ph-ashore'];},/faza/);
rejects('faza warunku nie nalezy do etapu czynnosci',p=>{act(p,'a-d3-excursion').conditions[0].phase='ph-hotel';},/faza/);
rejects('regula Plan B z faza spoza etapu reguly',p=>{const r=p.plan_b_rules.find(x=>x.id==='pb-d3-late');r.stage_id='st-ship';r.when.phase_in=['ph-hotel'];},/faza/);
rejects('regula Plan B z etapem spoza etapow dnia',p=>{p.plan_b_rules.find(r=>r.id==='pb-d1-weather').stage_id='st-ship';},/spoza etapow dnia/);

// --- terminy: oficjalny vs cel, bufor, okno ---
accepts('oficjalny termin bez znanej godziny (potrzeba sprawdzenia)',()=>{});
rejects('bufor na terminie oficjalnym (podwojne odejmowanie)',p=>{dl(p,'dl-d2-slot').buffer_min=30;},/bufor/);
rejects('relates_to na terminie oficjalnym',p=>{dl(p,'dl-d2-slot').relates_to='dl-d0-checkin';},/relates_to/);
rejects('relates_to wskazuje cel planistyczny zamiast oficjalnego',p=>{dl(p,'dl-d2-leave').relates_to='dl-d1-return';},/official/);
rejects('cel planistyczny pozniejszy niz termin oficjalny minus bufor',p=>{dl(p,'dl-d2-leave').time='11:00';},/pozniejszy niz termin/);
accepts('cel planistyczny wczesniejszy niz oficjalny minus bufor',p=>{dl(p,'dl-d2-leave').time='10:00';});
rejects('cel planistyczny bez godziny i bez wyliczalnego terminu',p=>{delete dl(p,'dl-d3-aboard').time;},/bez godziny/);
rejects('cel planistyczny z bufferem bez relates_to',p=>{dl(p,'dl-d1-return').buffer_min=20;},/relates_to/);
rejects('cel planistyczny oznaczony jako confirmed',p=>{dl(p,'dl-d1-return').confirmed=true;},/confirmed/);
rejects('okno odprawy odwrocone',p=>{dl(p,'dl-d0-checkin').window_start='19:00';},/okno/);
rejects('okno odprawy na celu planistycznym',p=>{dl(p,'dl-d0-leave').window_start='10:00';},/okno/);
rejects('nieistniejaca data terminu',p=>{dl(p,'dl-d0-checkin').date='2030-13-01';},/data/);

// --- zaleznosci: done != skipped ---
rejects('depends_on_settled wskazuje czynnosc HARD',p=>{act(p,'a-d1-alt-walk').depends_on_settled=['a-d1-return'];},/HARD/);
rejects('to samo ID w depends_on i depends_on_settled',p=>{act(p,'a-d1-alt-walk').depends_on=['a-d1-alt-cafe'];},/jednoczesnie/);
rejects('samozaleznosc',p=>{act(p,'a-d1-museum').depends_on=['a-d1-museum'];},/siebie/);
rejects('brakujaca zaleznosc settled',p=>{act(p,'a-d1-return').depends_on_settled=['nie-ma'];},/brak odwolania/);

// --- programy alternatywne ---
rejects('program alternatywny pomija czynnosc HARD',p=>{p.programs[1].activity_ids=['a-d1-alt-cafe'];},/HARD/);
rejects('dwa programy podstawowe w dniu',p=>{p.programs[1].kind='main';},/wiecej niz jeden/);
rejects('dzien z programem alternatywnym bez podstawowego',p=>{p.programs.splice(0,1);},/brak programu podstawowego/);
rejects('program zawiera czynnosc z innego dnia',p=>{p.programs[1].activity_ids.push('a-d0-flight');},/innego dnia/);
rejects('regula przelacza na program podstawowy zamiast alternatywnego',p=>{p.plan_b_rules.find(r=>r.id==='pb-d1-far').recommendation.switch_to_program_id='prog-d1-main';},/alternatywnego/);
rejects('regula przelacza na program z innego dnia',p=>{p.programs.push({id:'prog-d2-main',day_id:'d2',label:'x',kind:'main',activity_ids:['a-d2-transfer']},{id:'prog-d2-alt',day_id:'d2',label:'y',kind:'alternate',activity_ids:['a-d2-transfer','a-d2-checkin','a-d2-muster']});p.plan_b_rules.find(r=>r.id==='pb-d1-far').recommendation.switch_to_program_id='prog-d2-alt';},/innego dnia/);

// --- Plan B: wymagane parametry ---
rejects('travel_time bez route_id i progu',p=>{const r=p.plan_b_rules.find(x=>x.id==='pb-d1-far');delete r.when.route_id;},/route_id/);
rejects('travel_min_over bez route_id',p=>{const r=p.plan_b_rules.find(x=>x.id==='pb-d1-far');r.trigger='delay';delete r.when.route_id;r.when.delay_min_at_least=5;},/travel_min_over/);
rejects('live_signal bez sygnalow',p=>{p.plan_b_rules.find(x=>x.id==='pb-d1-road').when={};},/live_signals/);
rejects('family_energy bez family_energy_is',p=>{p.plan_b_rules.find(x=>x.id==='pb-d1-energy').when={};},/family_energy_is/);
rejects('time_short bez progu',p=>{delete p.plan_b_rules.find(x=>x.id==='pb-d2-late').when.remaining_min_at_most;},/time_short/);
rejects('regula z nieistniejacym terminem odniesienia',p=>{p.plan_b_rules.find(x=>x.id==='pb-d2-late').relative_to_deadline_id='nie-ma';},/brak odwolania/);
rejects('Plan B keep i drop to samo',p=>{p.plan_b_rules[1].recommendation.keep_activity_ids=['a-d1-museum'];},/keep i drop/);
rejects('sygnal LIVE ze zrodlem spoza pakietu',p=>{p.plan_b_rules.find(x=>x.id==='pb-d1-road').when.live_signals[0].source_id='nie-ma';},/brak odwolania/);

// --- trasy, koszty, godziny ---
rejects('trasa unknown z est_minutes (wymyslony czas dojazdu)',p=>{p.routes[1].est_minutes=30;},/nie wymyslamy/);
rejects('trasa estimate bez est_minutes',p=>{delete p.routes[0].est_minutes;},/wymaga est_minutes/);
rejects('trasa miedzy nieistniejacymi miejscami',p=>{p.routes[0].to_place_id='nie-ma';},/brak odwolania/);
rejects('waluta w zlym formacie',p=>{act(p,'a-d1-museum').cost.currency='usd';});
rejects('godziny otwarcia: close <= open',p=>{place(p,'pl-museum').hours[0].close='09:00';},/godziny otwarcia/);
rejects('menu_url bez HTTPS',p=>{place(p,'pl-cafe').menu_url='tel:112';});
rejects('pobyt konczy sie przed startem',p=>{place(p,'pl-lodging-a').stay={from:'2030-05-11',to:'2030-05-09'};},/stay/);

// --- Travel Hub / Emergency ---
rejects('tel: w hubie niebedacym telefonem',p=>{p.hub_links[0].url='tel:+10000000000';},/tel:/);
rejects('aplikacja bez instrukcji recznego uruchomienia',p=>{delete p.hub_links[0].manual_launch;},/manual_launch/);
rejects('fallback_url bez HTTPS',p=>{p.hub_links[0].fallback_url='geo:1,2';});
rejects('numer alarmowy ze zrodlem niezweryfikowanym',p=>{p.emergency[1].contacts[0].source_id='src-public';},/verified/);
rejects('kontakt bez zrodla',p=>{delete p.emergency[0].contacts[0].source_id;});
rejects('numer telefonu nie jest numerem',p=>{p.emergency[0].contacts[0].tel='tel:abc';});
rejects('numer za krotki',p=>{p.emergency[0].contacts[0].tel='tel:+123';});
rejects('hub: availability spoza listy',p=>{p.hub_links[0].availability='maybe';});
rejects('zrodlo z URL z danymi logowania',p=>{p.sources[1].url='https://user:pw@example.invalid/x';},/credentials/);

// --- URL helper ---
test('urlProblem: macierz',()=>{
  assert.equal(urlProblem('https://example.invalid/a'),null);
  assert.ok(urlProblem('https://'));assert.ok(urlProblem('https:///path'));
  assert.equal(urlProblem('https://localhosty'),'no_host');
  assert.equal(urlProblem('http://example.invalid'),'scheme_not_allowed');
  assert.equal(urlProblem('javascript:alert(1)'),'scheme_not_allowed');
  assert.equal(urlProblem('data:text/html,x'),'scheme_not_allowed');
  assert.equal(urlProblem('geo:29.1,-90.1'),null);
  assert.equal(urlProblem('geo:91,0'),'geo_out_of_range');
  assert.equal(urlProblem('geo:1,181'),'geo_out_of_range');
  assert.equal(urlProblem('geo:abc'),'bad_geo');
  assert.equal(urlProblem('tel:+48123456789'),null);
  assert.equal(urlProblem('tel:112'),null);
  assert.equal(urlProblem('tel:1234'),'bad_tel');
  assert.equal(urlProblem('https://a.invalid',{allow:['geo']}),'scheme_not_allowed');
});

// --- strukturalne i bezpieczenstwo ---
rejects('zly schemat URL',p=>{p.hub_links[0].url='javascript:alert(1)';});
rejects('dodatkowe pole html',p=>{p.activities[0].html='<img src=x onerror=1>';});
rejects('nieznana wersja schematu',p=>{p.schema_version='2.0';});
rejects('wymaga nowszego silnika',p=>{p.min_engine_version='9.0.0';});
rejects('zla godzina',p=>{p.activities[0].start='25:99';});
rejects('za dlugi tekst',p=>{p.activities[0].title='x'.repeat(601);});
rejects('za duzo czynnosci',p=>{const a=p.activities[0];p.activities=Array.from({length:801},(_,i)=>({...a,id:'a-gen-'+i}));});
rejects('e-mail w pakiecie',p=>{p.title='kontakt '+'a'+'@'+'b.pl';},/e-mail/);
rejects('dluga sekwencja cyfr',p=>{act(p,'a-d1-museum').detail='nr '+'1234567'+'89012';},/cyfr/);
rejects('wspolrzedne w tekscie swobodnym',p=>{act(p,'a-d1-museum').detail='przy '+'29.12345, -90.12345';},/wspolrzedne/);
accepts('numeryczne lat/lon miejsc publicznych nie sa traktowane jako wyciek',p=>{place(p,'pl-museum').lat=29.123456;place(p,'pl-museum').lon=-90.123456;});
test('odrzuca __proto__ (prototype pollution)',()=>{const r=validatePackage(JSON.stringify(ex).replace('"title":','"__proto__":{"polluted":true},"title":'));assert.equal(r.ok,false);assert.equal({}.polluted,undefined);});
test('odrzuca constructor jako klucz',()=>{assert.equal(validatePackage(JSON.stringify(ex).replace('"title":','"constructor":{},"title":')).ok,false);});
test('odrzuca niepoprawny JSON i za duzy plik',()=>{assert.equal(validatePackage('{').ok,false);assert.equal(validatePackage(' '.repeat(2*1024*1024+1)).ok,false);});
test('komunikaty bledow nie zawieraja tresci pakietu',()=>{
  const marker='SEKRET-TRESC-XYZ';let r=run(p=>{p.activities[0].priority=marker;});
  assert.equal(r.ok,false);assert.ok(!JSON.stringify(r.errors).includes(marker));
  r=run(p=>{act(p,'a-d1-museum').detail=marker+' 29.12345, -90.12345';});assert.ok(!JSON.stringify(r.errors).includes(marker));
});
test('tz: strefy, daty, wallToEpoch',()=>{
  assert.equal(isValidZone('Europe/Warsaw'),true);assert.equal(isValidZone('Mars/Olympus'),false);assert.equal(isValidZone('UTC'),true);assert.equal(isValidZone(5),false);
  assert.equal(isRealDate('2030-02-28'),true);assert.equal(isRealDate('2030-02-30'),false);
  assert.equal(wallToEpoch('2030-05-10','12:00','America/Chicago'),Date.parse('2030-05-10T17:00:00Z')); // CDT = UTC-5
  assert.equal(wallToEpoch('2030-01-10','12:00','America/Chicago'),Date.parse('2030-01-10T18:00:00Z')); // CST = UTC-6
  assert.equal(wallToEpoch('2030-05-10','12:00','Nie/Ma'),null);assert.equal(wallToEpoch('2030-05-10','24:00','UTC'),null);
});
test('wersja silnika jest zgodna z przykladem',()=>{assert.ok(ex.min_engine_version.split('.')[0]===ENGINE_VERSION.split('.')[0]);});
test('schemat odrzuca nieznana wersje stanu i dodatkowe pola (state)',()=>{
  const S=load('TRIP_STATE_SCHEMA.json');const st={state_version:'1.0',trip_id:'demo-northport-2030',package_revision:4,updated_at:'2030-05-10T08:00:00Z',activities:{}};
  assert.deepEqual(validate(S,st),[]);assert.ok(validate(S,{...st,state_version:'2'}).length>0);assert.ok(validate(S,{...st,extra:1}).length>0);
});
