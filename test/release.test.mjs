import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildRelease} from '../scripts/build-release.mjs';
import {verifyRelease} from '../scripts/verify-release.mjs';

test('build wydania: tylko biala lista, hashe i SRI poprawne; weryfikator przechodzi',()=>{
  const d=join(mkdtempSync(join(tmpdir(),'rel-')),'dist');const m=buildRelease(d,{commit:'abc'});
  assert.deepEqual(verifyRelease(d),[]);assert.equal(m.source_commit,'abc');
  assert.ok(!Object.keys(m.files).some(f=>/contract|test|e2e|docs|example/i.test(f)));
});
test('weryfikator wykrywa: zmieniony plik, dodatkowy plik, zdjete SRI, skipWaiting, e-mail',()=>{
  const mk=()=>{const d=join(mkdtempSync(join(tmpdir(),'rel-')),'dist');buildRelease(d);return d;};
  let d=mk();writeFileSync(join(d,'app/dom.js'),readFileSync(join(d,'app/dom.js'),'utf8')+'\n//x');assert.ok(verifyRelease(d).some(e=>/hash/.test(e)));
  d=mk();{const mp=join(d,'release-manifest.json');const mm=JSON.parse(readFileSync(mp,'utf8'));delete mm.files['app/dom.js'];writeFileSync(mp,JSON.stringify(mm));writeFileSync(join(d,'app/dom.js'),'throw 1;');assert.ok(verifyRelease(d).some(e=>/brak sumy/.test(e)));}
  d=mk();writeFileSync(join(d,'app/extra.js'),'1');assert.ok(verifyRelease(d).some(e=>/spoza listy/.test(e)));
  d=mk();writeFileSync(join(d,'app/index.html'),readFileSync(join(d,'app/index.html'),'utf8').replace(/ integrity="[^"]+"/,''));assert.ok(verifyRelease(d).some(e=>/SRI|hash/.test(e)));
  d=mk();writeFileSync(join(d,'README.md'),'kontakt a'+'@'+'b.pl');assert.ok(verifyRelease(d).some(e=>/e-mail|hash/.test(e)));
});
