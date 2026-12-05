// Static guarantees for the PWA shell (no browser): SW asset list covers the import graph, versions agree, no innerHTML, CSP, no network APIs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {resolve,dirname,relative} from 'node:path';

const root=new URL('..',import.meta.url).pathname;
const app=f=>readFileSync(resolve(root,'app',f),'utf8');
const sw=app('sw.js');
const assets=[...sw.matchAll(/'([^']+)'/g)].map(m=>m[1]).filter(x=>/\.(js|mjs|json|html|css|png|svg|webmanifest)$|^\.\/$/.test(x));
const listed=new Set(assets.map(a=>a==='./'?'app/index.html':relative(root,resolve(root,'app',a))));

function graph(entry,seen=new Set()){
  if(seen.has(entry))return seen;seen.add(entry);
  const src=readFileSync(resolve(root,entry),'utf8');
  for(const m of src.matchAll(/(?:import|export)[^'"`;]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]/g)){
    const spec=m[1]||m[2];if(!spec.startsWith('.'))continue;
    graph(relative(root,resolve(root,dirname(entry),spec)),seen);
  }
  return seen;
}
test('lista zasobow service workera pokrywa caly graf importow aplikacji',()=>{
  const g=graph('app/main.js');
  for(const f of g)assert.ok(listed.has(f),'brak w sw.js: '+f);
  for(const f of listed)assert.ok(existsSync(resolve(root,f)),'sw.js wskazuje nieistniejacy plik '+f);
  for(const f of ['app/index.html','app/boot.js','app/styles.css','app/manifest.webmanifest','app/icon-192.png','app/icon-512.png'])assert.ok(listed.has(f),f);
});
test('wersja SW zgodna z wersja aplikacji',()=>{
  assert.equal(/const VERSION='([^']+)'/.exec(sw)[1],/APP_VERSION='([^']+)'/.exec(app('version.js'))[1]);
});
test('SW nie uzywa skipWaiting (nowa wersja czeka do zamkniecia aplikacji) i nie wysyla danych',()=>{
  assert.ok(!/skipWaiting\(/.test(sw));assert.ok(!/\bPOST\b|sendBeacon|XMLHttpRequest/.test(sw));
});
test('kod aplikacji nie uzywa innerHTML/eval/document.write ani zewnetrznych adresow ani fetch',()=>{
  for(const f of readdirSync(resolve(root,'app')).filter(x=>x.endsWith('.js')&&x!=='sw.js')){
    const s=app(f);
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(s),f);
    assert.ok(!/\bfetch\(|sendBeacon|XMLHttpRequest|WebSocket|EventSource/.test(s),f+': siec');
    assert.ok(!/https?:\/\//.test(s.replace(/\/\/.*$/gm,'')),f+': zewnetrzny adres');
  }
});
test('CSP: brak connect-src innego niz none, brak unsafe-inline/eval, brak zewnetrznych zrodel',()=>{
  const html=app('index.html');const csp=/Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp,/connect-src 'none'/);assert.match(csp,/script-src 'self'(;|$)/);assert.ok(!/unsafe-|\*|https?:/.test(csp));assert.match(csp,/form-action 'none'/);assert.match(csp,/base-uri 'none'/);
  assert.ok(!/<script[^>]*>[^<]/.test(html),'brak skryptow inline');assert.ok(!/ on\w+=/.test(html),'brak handlerow inline');
});
test('manifest jest poprawny dla instalacji (nazwa, start_url, ikony 192 i 512)',()=>{
  const m=JSON.parse(app('manifest.webmanifest'));assert.equal(m.display,'standalone');assert.ok(m.start_url&&m.scope);
  assert.ok(m.icons.some(i=>i.sizes==='192x192')&&m.icons.some(i=>i.sizes==='512x512'));
});
test('tools/schemas.mjs jest aktualne wzgledem contract/*.json (npm run gen)',async()=>{
  const m=await import('../tools/schemas.mjs');const rd=n=>JSON.parse(readFileSync(resolve(root,'contract',n),'utf8'));
  assert.deepEqual(m.PACKAGE_SCHEMA,rd('TRIP_PACKAGE_SCHEMA.json'));assert.deepEqual(m.STATE_SCHEMA,rd('TRIP_STATE_SCHEMA.json'));assert.deepEqual(m.FEEDBACK_SCHEMA,rd('TRIP_FEEDBACK_SCHEMA.json'));
});
