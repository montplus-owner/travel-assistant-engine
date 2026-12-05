// Real-browser integration test of the PWA (Chromium via Playwright), fictional package only.
// Run: node e2e/run.mjs   (needs a global Playwright; not part of `npm test`).
// Proves what a headless Chromium can prove. It does NOT replace a test on a real Android phone.
import http from 'node:http';
import {readFileSync,writeFileSync,mkdtempSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve,extname,join} from 'node:path';
import {tmpdir} from 'node:os';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const REPO=resolve(new URL('..',import.meta.url).pathname);
const ROOT=process.env.E2E_ROOT?resolve(process.env.E2E_ROOT):REPO; // E2E_ROOT=dist tests the release build
const MIME={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
let swVersion='0.1.0-mvp1';const hits=[];
const PREFIX=process.env.E2E_PREFIX||''; // e.g. /travel-assistant-pwa: proves the app works under a project-page subpath
const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x');if(PREFIX){if(!u.pathname.startsWith(PREFIX+'/')){res.writeHead(404);return res.end('nf');}u.pathname=u.pathname.slice(PREFIX.length);}hits.push(u.pathname);
  let p=resolve(ROOT,'.'+decodeURIComponent(u.pathname));if(u.pathname.endsWith('/'))p=join(p,'index.html');
  if(!p.startsWith(ROOT)||!existsSync(p)||/\.git|node_modules|e2e|test/.test(u.pathname)&&!u.pathname.startsWith('/app')&&!u.pathname.startsWith('/src')&&!u.pathname.startsWith('/tools')&&!u.pathname.startsWith('/contract')){res.writeHead(404);return res.end('nf');}
  let body=readFileSync(p);
  if(u.pathname==='/app/sw.js'||u.pathname==='/app/version.js')body=Buffer.from(body.toString().replace(/0\.1\.0-mvp1/g,swVersion));
  res.writeHead(200,{'content-type':MIME[extname(p)]||'application/octet-stream','cache-control':'no-store'});res.end(body);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const BASE=`http://localhost:${server.address().port}${PREFIX}/app/index.html`;
const tmp=mkdtempSync(join(tmpdir(),'ta-e2e-'));
const pkg=JSON.parse(readFileSync(resolve(REPO,'contract/TRIP_PACKAGE_EXAMPLE.json'),'utf8'));
const file=(name,obj)=>{const f=join(tmp,name);writeFileSync(f,typeof obj==='string'?obj:JSON.stringify(obj));return f;};
const F={rev5:file('rev5.json',pkg),
  rev6:file('rev6.json',{...pkg,revision:6,title:'DEMO v6 (zaktualizowany)',activities:[...pkg.activities,{id:'a-d1-new',day_id:'d1',stage_id:'st-city',order:9,title:'Nowa czynnosc v6',priority:'OPTIONAL',time_kind:'plan_target'}]}),
  corrupt:file('corrupt.json','{"schema_version":"1.0",'),badver:file('badver.json',{...pkg,schema_version:'2.0'}),
  xss:file('xss.json',{...pkg,revision:7,activities:pkg.activities.map(a=>a.id==='a-d1-breakfast'?{...a,title:'<img src=x onerror=window.__xss=1> sniadanie'}:a)})};
const D1='2030-05-10T15:00:00Z',D2='2030-05-11T13:00:00Z',D3='2030-05-12T15:00:00Z';
const results=[];let browser;
async function check(name,fn){try{await fn();results.push([true,name]);console.log('PASS',name);}catch(e){results.push([false,name,e.message]);console.log('FAIL',name,'\n   ',String(e.message).split('\n')[0]);}}
const eq=(a,b,m)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw new Error(`${m||'eq'}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);};
const ok=(c,m)=>{if(!c)throw new Error(m||'assertion');};
const text=p=>p.locator('body').innerText();
async function newCtx(opts={}){
  const ctx=await browser.newContext({locale:'pl-PL',timezoneId:'Europe/Warsaw',acceptDownloads:true,serviceWorkers:'allow',...opts});
  const reqs=[];ctx.on('request',r=>reqs.push(r.url()));return {ctx,reqs};
}
async function open(ctx,time=D1){const p=await ctx.newPage();await p.clock.setFixedTime(new Date(time));await p.goto(BASE);await p.waitForSelector('#view *');return p;}
async function importFile(p,f,{confirm=true}={}){
  if(!await p.locator('#pkgFile').count())await p.click('#tab-more');
  await p.setInputFiles('#pkgFile',f);
  if(confirm){await p.waitForSelector('#confirmImport');await p.click('#confirmImport');}
}
const ls=(p,key)=>p.evaluate(k=>localStorage.getItem(k),key);
const lsAll=p=>p.evaluate(()=>Object.fromEntries(Object.keys(localStorage).map(k=>[k,localStorage.getItem(k)])));
const stateOf=async p=>{const all=await lsAll(p);const act=JSON.parse(all['ta:demo-northport-2030:active']);return JSON.parse(all[`ta:demo-northport-2030:state:${act.current.state_id}`]);};

browser=await chromium.launch();
let A,pA,reqA;
try{
  ({ctx:A,reqs:reqA}=await newCtx());pA=await open(A);

  await check('A. PWA: manifest, ikony i service worker zainstalowane i kontroluja strone po przeladowaniu',async()=>{
    await pA.evaluate(()=>navigator.serviceWorker.ready);await pA.reload();await pA.waitForSelector('#view *');
    ok(await pA.evaluate(()=>!!navigator.serviceWorker.controller),'SW nie kontroluje');
    const m=await pA.evaluate(async()=>{const l=document.querySelector('link[rel=manifest]').href;return fetch?.name?null:null;}).catch(()=>null);void m;
    for(const u of ['/app/manifest.webmanifest','/app/icon-192.png','/app/icon-512.png'])ok(hits.includes(u),'brak zapytania o '+u);
    eq(await pA.evaluate(()=>caches.keys()),['ta-shell-0.1.0-mvp1'],'cache');
  });
  await check('CSP: strona nie moze nawiazac polaczenia sieciowego (connect-src none)',async()=>{
    const r=await pA.evaluate(()=>fetch('https://example.invalid/x').then(()=>'ALLOWED',()=>'BLOCKED'));eq(r,'BLOCKED');
  });
  await check('B+C. Import pliku (podglad -> zatwierdzenie) bez ZADNEGO ruchu sieciowego',async()=>{
    const before=reqA.length;await importFile(pA,F.rev5);await pA.waitForSelector('#notice');
    ok(/Import zakonczony/.test(await text(pA)),'brak potwierdzenia importu');
    eq(reqA.length-before,0,'liczba zapytan sieciowych podczas importu');
  });
  await check('D. Wyswietlenie wlasciwego dnia (zegar -> d1) bez wyboru uzytkownika',async()=>{
    await pA.click('#tab-today');const t=await text(pA);ok(/Dzien w Northport/.test(t),'zly dzien');ok(/Co robimy teraz\?/.test(t)&&/Ile mamy czasu\?/.test(t)&&/Co jest obowiazkowe\?/.test(t)&&/Co zrobic przy problemie\?/.test(t),'brak czterech pytan');
  });
  await check('F. Zmiana fazy zapisuje sie w stanie',async()=>{
    await pA.click('button:has-text("Wyszedlem")').catch(()=>{});
    const ph=pkg.stages.find(s=>s.id==='st-city').phases.find(p=>p.id==='ph-out').label;
    await pA.click(`button:has-text("${ph}")`);eq((await stateOf(pA)).day_phase.d1,'ph-out');
  });
  await check('E. Wykonanie czynnosci (Dzien): status zapisany pod stabilnym ID',async()=>{
    await pA.click('#tab-day');
    await pA.locator('li',{hasText:'Sniadanie blisko noclegu'}).getByRole('button',{name:'Zrobione'}).click();
    eq((await stateOf(pA)).activities['a-d1-breakfast'].status,'done');
  });
  await check('G. Plan B w jednym dotknieciu z Dzis; pogoda => rekomendacja; energia niska => program alternatywny',async()=>{
    await pA.click('#tab-today');await pA.click('button:has-text("Plan B")');
    await pA.click('button:has-text("Pogoda")');ok(/Zostan blisko noclegu/.test(await text(pA)),'brak rekomendacji pogodowej');
    await pA.click('button:has-text("Niska")');ok(/Energia niska/.test(await text(pA)),'brak reguly energii');
    await pA.locator('button',{hasText:'Przelacz na'}).first().click();
    eq((await stateOf(pA)).active_program.d1,{program_id:'prog-d1-alt',rev:1});
  });
  await check('H. Odmowa GPS: komunikat, aplikacja dziala dalej',async()=>{
    await pA.click('#tab-today');await pA.click('#gpsBtn');await pA.waitForFunction(()=>/Odmowa|niedostepn/.test(document.getElementById('gpsOut').textContent));
    ok(/Odmowa/.test(await pA.locator('#gpsOut').innerText()));ok(/Dzien w Northport/.test(await text(pA)));
  });
  await check('N. Eksport postepu i pelna kopia (pobieranie plikow)',async()=>{
    await pA.click('#tab-more');
    const [d1]=await Promise.all([pA.waitForEvent('download'),pA.click('#expState')]);const st=JSON.parse(readFileSync(await d1.path(),'utf8'));
    eq(st.activities['a-d1-breakfast'].status,'done');
    const [d2]=await Promise.all([pA.waitForEvent('download'),pA.click('#expBackup')]);const b=JSON.parse(readFileSync(await d2.path(),'utf8'));
    eq(b.backup_version,'1.0');ok(b.package_sha256.length===64);F.backup=file('backup.json',JSON.stringify(b));F.state=await d1.path();
  });
  await check('I+J. Tryb samolotowy: przeladowanie i NOWA karta w trybie offline dzialaja, postep zachowany',async()=>{
    await A.setOffline(true);await pA.reload();await pA.waitForSelector('#view *');ok(/Dzien w Northport/.test(await text(pA)),'offline reload');
    const p2=await open(A);ok(/Dzien w Northport/.test(await text(p2)),'offline nowa karta');
    await p2.click('#tab-day');ok(/done|Cofnij/.test(await p2.locator('li',{hasText:'Sniadanie blisko noclegu'}).innerText()),'postep');await p2.close();await A.setOffline(false);
  });
  await check('K+L. Aktualizacja pakietu v6: podglad, postep zachowany, nowa czynnosc widoczna',async()=>{
    await pA.click('#tab-more');await importFile(pA,F.rev6,{confirm:false});await pA.waitForSelector('#confirmImport');
    ok(/Ta sama podroz\. Dodane czynnosci: 1/.test(await text(pA)),'podglad');await pA.click('#confirmImport');await pA.waitForSelector('#importMsg');
    const s=await stateOf(pA);eq(s.activities['a-d1-breakfast'].status,'done');eq(s.package_revision,6);
    await pA.click('#tab-day');ok(/Nowa czynnosc v6/.test(await text(pA)),'nowa czynnosc v6 niewidoczna');
  });
  await check('M. Cofniecie importu: wraca v5, postep zachowany',async()=>{
    await pA.click('#tab-more');await pA.click('#rollbackBtn');await pA.waitForSelector('#importMsg');
    eq((await stateOf(pA)).package_revision,5);eq((await stateOf(pA)).activities['a-d1-breakfast'].status,'done');
    ok(/DEMO: Northport/.test(await pA.locator('#title').innerText()),'tytul po cofnieciu');
  });
  await check('Import: uszkodzony JSON, zla wersja schematu => odrzucone, stan nietkniety',async()=>{
    const before=await lsAll(pA);await pA.click('#tab-more');
    await pA.setInputFiles('#pkgFile',F.corrupt);await pA.waitForSelector('#importMsg');ok(/odrzucony/.test(await pA.locator('#importMsg').innerText()));
    await pA.setInputFiles('#pkgFile',F.badver);await pA.waitForFunction(()=>/odrzucony/.test(document.getElementById('importMsg')?.textContent||''));
    eq(await lsAll(pA),before,'localStorage zmieniony przez odrzucony import');
  });
  await check('Import przerwany w polowie (awaria zapisu wskaznika): poprzednia wersja pozostaje aktywna',async()=>{
    await pA.click('#tab-more');const before=await lsAll(pA);
    await pA.setInputFiles('#pkgFile',F.rev6);await pA.waitForSelector('#confirmImport');
    await pA.evaluate(()=>{const o=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(/:active$/.test(k))throw new Error('QuotaExceeded');return o.call(this,k,v);};});
    await pA.click('#confirmImport');await pA.waitForSelector('#importMsg');ok(/przerwany/.test(await pA.locator('#importMsg').innerText()),'komunikat');
    const after=await lsAll(pA);eq(after['ta:demo-northport-2030:active'],before['ta:demo-northport-2030:active'],'wskaznik zmieniony');
    await pA.reload();await pA.waitForSelector('#view *');eq((await stateOf(pA)).package_revision,5);
  });
  await check('XSS: tytul z HTML jest wyswietlony jako tekst, skrypt sie nie wykonuje',async()=>{
    await pA.click('#tab-more');await importFile(pA,F.xss);await pA.waitForSelector('#importMsg');
    await pA.click('#tab-day');ok(/<img src=x onerror=window.__xss=1> sniadanie/.test(await text(pA)),'tekst literalny');
    eq(await pA.evaluate(()=>window.__xss),undefined);eq(await pA.locator('main img').count(),0);
    await pA.click('#tab-more');await pA.click('#rollbackBtn');
  });
  await check('Strefa czasowa telefonu (Tokio) nie zmienia wybranego dnia (plan liczy wg stref planu)',async()=>{
    const st=await A.storageState();const {ctx}=await newCtx({storageState:st,timezoneId:'Asia/Tokyo'});const p=await open(ctx);
    ok(/Dzien w Northport/.test(await text(p)),'dzien');
    await ctx.close();
  });
  await check('O. Odtworzenie na drugim urzadzeniu (czysty kontekst) z pliku kopii',async()=>{
    const {ctx,reqs}=await newCtx();const p=await open(ctx);
    ok(/Zacznij od importu/.test(await text(p)),'czysty start');
    const n=reqs.length;await p.setInputFiles('#backupFile',F.backup);await p.waitForSelector('#confirmRestore');await p.click('#confirmRestore');await p.waitForSelector('#notice');
    eq(reqs.length-n,0,'ruch sieciowy przy odtwarzaniu');
    const s=await stateOf(p);eq(s.activities['a-d1-breakfast'].status,'done');
    await p.click('#tab-today');ok(/Dzien w Northport/.test(await text(p)));await ctx.close();
  });
  await check('Uszkodzona kopia zapasowa jest odrzucona na drugim urzadzeniu (nic nie zapisane)',async()=>{
    const bad=JSON.parse(readFileSync(F.backup,'utf8'));bad.package_text=bad.package_text.replace('Northport','Zmieniony');const f=file('badbackup.json',bad);
    const {ctx}=await newCtx();const p=await open(ctx);await p.setInputFiles('#backupFile',f);await p.waitForSelector('#importMsg');
    ok(/odrzucona/.test(await text(p)));eq(Object.keys(await lsAll(p)).filter(k=>k.startsWith('ta:demo')),[]);await ctx.close();
  });
  await check('Pamiec lokalna niedostepna: ostrzezenie, import dziala w pamieci',async()=>{
    const {ctx}=await newCtx();await ctx.addInitScript(()=>{Object.defineProperty(window,'localStorage',{get(){throw new Error('denied');}});});
    const p=await open(ctx);await p.click('#tab-more').catch(()=>{});
    await importFile(p,F.rev5);await p.waitForSelector('#notice');await p.click('#tab-more');ok(/Pamiec lokalna jest niedostepna/.test(await text(p)),'ostrzezenie');await ctx.close();
  });
  await check('Nieznany czas statku (d3): brak odliczania, prosba o potwierdzenie czasu',async()=>{
    const {ctx}=await newCtx();const p=await open(ctx,D3);await importFile(p,F.rev5);await p.waitForSelector('#notice');
    await p.click('#tab-today');ok(/Port Isla Demo/.test(await text(p)),'dzien d3');
    await p.click('button:has-text("Na ladzie")').catch(()=>{});
    const ph=pkg.stages.find(s=>s.id==='st-ship').phases.find(x=>x.id==='ph-ashore').label;await p.click(`button:has-text("${ph}")`);
    const t=await text(p);ok(/Nie znam aktualnego czasu|Godzina nieznana/.test(t),'brak ostrzezenia o czasie');ok(!/Zostalo \d+ h \d+ min \(15:00 \(czas statku\)/.test(t),'falszywe odliczanie');
    await ctx.close();
  });
  await check('Wczesniejszy termin oficjalny (d2): reczne 11:00 skraca cel, pakiet bez zmian',async()=>{
    const {ctx}=await newCtx();const p=await open(ctx,D2);await importFile(p,F.rev5);await p.waitForSelector('#notice');
    const ph=pkg.stages.find(s=>s.id==='st-city').phases.find(x=>x.id==='ph-hotel').label;await p.click('#tab-today');await p.click(`button:has-text("${ph}")`);
    const before=await text(p);await p.click('#tab-more');await p.selectOption('#manSel','dl-d2-slot');await p.fill('#manTime','11:00');await p.click('#manSet');
    await p.click('#tab-today');const after=await text(p);ok(/Skrocone/.test(after),'brak oznaczenia skrocenia');ok(before!==after,'bez zmiany');
    ok(/09:30/.test(after),'cel 11:00-90 min = 09:30');await ctx.close();
  });
  await check('Migracja service workera i cache: nowa wersja czeka, dziala stara; po zamknieciu aktywuje sie nowa, stan zachowany, stary cache usuniety',async()=>{
    const {ctx}=await newCtx();let p=await open(ctx);await p.evaluate(()=>navigator.serviceWorker.ready);await p.reload();await importFile(p,F.rev5);await p.waitForSelector('#notice');
    await p.click('#tab-day');await p.locator('li',{hasText:'Sniadanie blisko noclegu'}).getByRole('button',{name:'Zrobione'}).click();
    swVersion='0.1.0-mvp2';
    await p.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
    await p.waitForFunction(()=>navigator.serviceWorker.getRegistration().then(r=>!!r.waiting),null,{timeout:10000});
    eq((await p.evaluate(()=>caches.keys())).sort(),['ta-shell-0.1.0-mvp1','ta-shell-0.1.0-mvp2'],'oba cache');
    await p.reload();await p.waitForSelector('#view *');await p.click('#tab-more');ok(/Wersja 0\.1\.0-mvp1/.test(await text(p)),'dziala stara wersja do zamkniecia');
    await p.close();await new Promise(r=>setTimeout(r,1500));p=await open(ctx);
    await p.waitForFunction(()=>navigator.serviceWorker.controller&&true);
    await p.reload();await p.waitForSelector('#view *');await p.click('#tab-more');
    ok(/Wersja 0\.1\.0-mvp2/.test(await text(p)),'nowa wersja po ponownym otwarciu');
    eq(await p.evaluate(()=>caches.keys()),['ta-shell-0.1.0-mvp2'],'stary cache usuniety');
    eq((await stateOf(p)).activities['a-d1-breakfast'].status,'done','postep po migracji');
    swVersion='0.1.0-mvp1';await ctx.close();
  });
}catch(e){results.push([false,'KRYTYCZNY',e.stack]);console.log('CRITICAL',e.stack);}
await browser.close();server.close();
const failed=results.filter(r=>!r[0]);
console.log(`\n${results.length-failed.length}/${results.length} PASS`);
process.exit(failed.length?1:0);
