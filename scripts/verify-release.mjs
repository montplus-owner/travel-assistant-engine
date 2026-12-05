// Verifies a distribution folder: exact whitelist, hashes, SRI, no forbidden content, privacy scan. Exit 1 on any problem.
// usage: node scripts/verify-release.mjs dist
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve,relative} from 'node:path';
import {WHITELIST} from './build-release.mjs';
export function verifyRelease(dir){
  const errors=[];const all=[];
  (function walk(d){for(const n of readdirSync(d)){const p=join(d,n);statSync(p).isDirectory()?walk(p):all.push(relative(dir,p));}})(dir);
  const m=JSON.parse(readFileSync(join(dir,'release-manifest.json'),'utf8'));
  const expect=new Set([...WHITELIST,'index.html','README.md','release-manifest.json']);
  for(const f of all)if(!expect.has(f))errors.push('plik spoza listy: '+f);
  for(const f of expect)if(!all.includes(f))errors.push('brak pliku: '+f);
  const hashed=new Set(Object.keys(m.files||{}));
  for(const f of expect)if(f!=='release-manifest.json'&&!hashed.has(f))errors.push('brak sumy w manifescie: '+f);
  for(const f of hashed)if(!expect.has(f)||f==='release-manifest.json')errors.push('nadmiarowy wpis w manifescie: '+f);
  for(const [f,h] of Object.entries(m.files)){try{if(createHash('sha256').update(readFileSync(join(dir,f))).digest('hex')!==h)errors.push('hash sie nie zgadza: '+f);}catch{errors.push('nie mozna odczytac '+f);}}
  const sri=b=>'sha384-'+createHash('sha384').update(b).digest('base64');
  const boot=readFileSync(join(dir,'app/boot.js'));const html=readFileSync(join(dir,'app/index.html'),'utf8');
  if(!html.includes('integrity="'+sri(boot)+'"'))errors.push('SRI boot.js niezgodne');
  if(!boot.toString().includes(sri(readFileSync(join(dir,'app/main.js')))))errors.push('SRI main.js niezgodne');
  for(const f of all.filter(x=>/\.(js|mjs|html|json|css|md|webmanifest)$/.test(x))){
    const s=readFileSync(join(dir,f),'utf8');
    if(/TRIP_PACKAGE_EXAMPLE|demo-northport|sourceMappingURL/.test(s)&&f!=='release-manifest.json')errors.push('zabroniona tresc w '+f);
    if(/[\w.+-]+@[\w-]+(\.[\w-]+)+/.test(s))errors.push('adres e-mail w '+f);
  }
  const sw=readFileSync(join(dir,'app/sw.js'),'utf8');
  if(/skipWaiting\(/.test(sw))errors.push('sw.js uzywa skipWaiting');
  if(!/connect-src 'none'/.test(html))errors.push('CSP bez connect-src none');
  return errors;
}
if(process.argv[1]===new URL(import.meta.url).pathname){
  const e=verifyRelease(resolve(process.argv[2]||'dist'));console.log(e.length?'FAIL:\n - '+e.join('\n - '):'RELEASE OK');process.exit(e.length?1:0);
}
