import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanDir} from '../tools/privacy-scan.mjs';

// Fixtures are assembled at runtime so this file itself stays clean for the scanner.
const at='@',dot='.';
const cases={
  email:'kontakt: jan'+at+'poczta'+dot+'pl',
  'long-digits':'numer 12345'+'6789012',
  'booking-code':'Rezerwacja nr AB'+'12345',
  'street-address':'Hotel przy 123 '+'Palm Street',
  secret:'pass'+'word'+' = "hunter22xyz"',
  'child-or-family-detail':'fote'+'lik dla malucha',
};
function withFile(content,fn){const d=mkdtempSync(join(tmpdir(),'ps-'));try{writeFileSync(join(d,'a.txt'),content);return fn(d);}finally{rmSync(d,{recursive:true,force:true});}}

for(const [rule,text] of Object.entries(cases))
  test('wykrywa: '+rule,()=>withFile(text+'\n',d=>{const f=scanDir(d,{denylist:[]});assert.ok(f.some(x=>x.rule===rule),JSON.stringify(f));}));
test('czysty tekst i dozwolone adresy przechodza',()=>withFile(
  'Dane fikcyjne.\nContact: noreply'+at+'anthropic'+dot+'com\nid+1'+at+'users.noreply.github'+dot+'com\ntel:+10000000000\nhttps://example.invalid/x\n',
  d=>assert.deepEqual(scanDir(d,{denylist:[]}),[])));
test('hash SHA-256 i znaczniki czasu _ms nie sa wyciekiem, ale gole dlugie numery tak',()=>withFile('"sha256": "'+'0'.repeat(64)+'"\n"confirmed_epoch_ms": 1904000000000\n',d=>{assert.deepEqual(scanDir(d,{denylist:[]}),[]);}));
test('lokalna denylista dziala i nie wypisuje trefionego tekstu',()=>withFile('Przy ulicy Tajnej\n',d=>{
  const f=scanDir(d,{denylist:['tajnej']});assert.equal(f.length,1);assert.equal(f[0].rule,'local-denylist');assert.ok(!JSON.stringify(f).toLowerCase().includes('tajnej'));}));
test('pomija pliki binarne',()=>{const d=mkdtempSync(join(tmpdir(),'ps-'));try{writeFileSync(join(d,'b.bin'),Buffer.concat([Buffer.from([0,1,2]),Buffer.from(cases.email)]));assert.deepEqual(scanDir(d,{denylist:[]}),[]);}finally{rmSync(d,{recursive:true,force:true});}});
