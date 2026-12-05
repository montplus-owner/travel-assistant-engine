// Builds the distribution folder (whitelist only) + release-manifest.json (SHA-256 per file) and adds Subresource Integrity
// for the two entry scripts. Output is what would go to a separate public distribution repo, MANUALLY and only for an approved release.
// usage: node scripts/build-release.mjs [outDir=dist]   (never publishes anything)
import {readFileSync,writeFileSync,mkdirSync,rmSync,copyFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {execSync} from 'node:child_process';
const ROOT=resolve(new URL('..',import.meta.url).pathname);
export const WHITELIST=['app/index.html','app/boot.js','app/main.js','app/dom.js','app/storage.js','app/version.js','app/styles.css','app/manifest.webmanifest','app/icon.svg','app/icon-192.png','app/icon-512.png','app/sw.js',
  'src/tz.mjs','src/time.mjs','src/next.mjs','src/migrate.mjs','src/store.mjs','src/backup.mjs',
  'tools/schema-lite.mjs','tools/schemas.mjs','tools/validate-package.mjs','tools/validate-state.mjs'];
const sri=buf=>'sha384-'+createHash('sha384').update(buf).digest('base64');
const sha=buf=>createHash('sha256').update(buf).digest('hex');
export function buildRelease(out,{commit}={}){
  rmSync(out,{recursive:true,force:true});
  for(const f of WHITELIST){mkdirSync(dirname(join(out,f)),{recursive:true});copyFileSync(join(ROOT,f),join(out,f));}
  // SRI: main.js hash goes into boot.js, boot.js hash into index.html (order matters)
  const mainSri=sri(readFileSync(join(out,'app/main.js')));
  let boot=readFileSync(join(out,'app/boot.js'),'utf8');
  if(!boot.includes("s.src='main.js';"))throw new Error('boot.js shape changed');
  boot=boot.replace("s.src='main.js';","s.src='main.js';s.integrity='"+mainSri+"';s.crossOrigin='anonymous';");
  writeFileSync(join(out,'app/boot.js'),boot);
  let html=readFileSync(join(out,'app/index.html'),'utf8');
  html=html.replace('<script src="boot.js"></script>','<script src="boot.js" integrity="'+sri(readFileSync(join(out,'app/boot.js')))+'" crossorigin="anonymous"></script>');
  writeFileSync(join(out,'app/index.html'),html);
  writeFileSync(join(out,'index.html'),'<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=app/index.html"><title>Travel Assistant</title></head><body><a href="app/index.html">Travel Assistant</a></body></html>\n');
  writeFileSync(join(out,'README.md'),'# Travel Assistant PWA (distribution)\n\nStatic build of the Travel Assistant engine. Contains no trip data: the user imports a private package file on the phone. Built from the private developer repository; do not edit by hand.\nVerify with `release-manifest.json` (SHA-256 per file).\n');
  const files=[...WHITELIST,'index.html','README.md'].sort();
  const manifest={format:1,app_version:/APP_VERSION='([^']+)'/.exec(readFileSync(join(out,'app/version.js'),'utf8'))[1],source_commit:commit||null,files:Object.fromEntries(files.map(f=>[f,sha(readFileSync(join(out,f)))]))};
  writeFileSync(join(out,'release-manifest.json'),JSON.stringify(manifest,null,1)+'\n');
  return manifest;
}
if(process.argv[1]===new URL(import.meta.url).pathname){
  let commit=null;try{commit=execSync('git rev-parse HEAD',{cwd:ROOT}).toString().trim();}catch{}
  const m=buildRelease(resolve(process.argv[2]||'dist'),{commit});console.log(`built ${Object.keys(m.files).length} files, version ${m.app_version}`);
}
