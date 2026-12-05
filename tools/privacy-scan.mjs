// Privacy/publication scanner. Generic patterns only; concrete private strings live OUTSIDE the repo:
//   PRIVACY_DENYLIST_FILE=/path/to/list.txt  (one case-insensitive string per line)
// Findings print file:line and rule id only, never the matched text (CI logs are public).
// Usage: node tools/privacy-scan.mjs [dir=.]   (git repo: scans tracked files + commit metadata)
import {readFileSync,readdirSync,statSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const OK_EMAIL=/(@users\.noreply\.github\.com$|^noreply@(anthropic|github)\.com$|@example\.(invalid|com|org)|@[\w.-]*\.invalid)$/i;
// Built from fragments so this file does not match its own rule.
const CHILD_RE=new RegExp('\\b('+['3[- ]?la'+'tek','3[- ]?year[- ]o'+'ld','car ?se'+'at','fote'+'lik\\w*','dzie'+'cko','dzie'+'cka','dzie'+'cku'].join('|')+')\\b','i');
export const RULES=[
  {id:'email',test:l=>(l.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)||[]).some(e=>!OK_EMAIL.test(e))},
  {id:'long-digits',test:l=>/(?<![\w.:+-])\d{9,}(?![\w])/.test(l.replace(/tel:\+?\d+/g,'').replace(/\b[0-9a-f]{64}\b/gi,'').replace(/"\w*_ms"\s*:\s*\d+/g,''))},
  {id:'booking-code',test:l=>/\b(rezerwacj\w*|booking|reservation|confirmation|pnr|paszport\w*|passport|karta|card)\b\W{0,12}(no\.?|nr|number|numer|#)?\W{0,4}(?=[A-Z0-9-]*\d)[A-Z0-9-]{5,}\b/i.test(l)&&/\d/.test(l)},
  {id:'street-address',test:l=>/\b\d{1,5}\s+(?:[A-Z][a-z]+\.?\s+){1,3}(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Ct|Way|Ln|Lane)\b/.test(l)||/\bul\.\s+[A-ZŁŚŻŹĆ][\w-]+\s+\d+/.test(l)},
  {id:'secret',test:l=>/(AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(password|passwd|secret|token)\s*[:=]\s*['"][^'"\s]{6,})/i.test(l)},
  {id:'child-or-family-detail',test:l=>CHILD_RE.test(l)},
];
const SKIP_DIR=new Set(['.git','node_modules']);
const isText=buf=>!buf.subarray(0,4096).includes(0);
export function listFiles(root){
  if(existsSync(join(root,'.git'))){
    try{return execFileSync('git',['-C',root,'ls-files','-z','--cached','--others','--exclude-standard'],{encoding:'utf8'}).split('\0').filter(Boolean);}catch{}
  }
  const out=[];(function walk(d){for(const n of readdirSync(d)){if(SKIP_DIR.has(n))continue;const p=join(d,n),s=statSync(p);if(s.isDirectory())walk(p);else out.push(relative(root,p));}})(root);return out;
}
export function loadDenylist(){
  const f=process.env.PRIVACY_DENYLIST_FILE;if(!f)return [];
  return readFileSync(f,'utf8').split('\n').map(s=>s.trim().toLowerCase()).filter(Boolean);
}
export function scanDir(root,{denylist=loadDenylist()}={}){
  const findings=[];
  for(const rel of listFiles(root)){
    let buf;try{buf=readFileSync(join(root,rel));}catch{continue;}
    if(!isText(buf))continue;
    const lines=buf.toString('utf8').split('\n');
    lines.forEach((line,i)=>{
      for(const r of RULES)if(r.test(line))findings.push({file:rel,line:i+1,rule:r.id});
      const low=line.toLowerCase();if(denylist.some(w=>low.includes(w)))findings.push({file:rel,line:i+1,rule:'local-denylist'});
    });
  }
  return findings;
}
export function scanCommitMetadata(root){
  if(!existsSync(join(root,'.git')))return [];
  let out;try{out=execFileSync('git',['-C',root,'log','--all','--format=%ae%n%ce'],{encoding:'utf8'});}catch{return [];}
  const bad=[...new Set(out.split('\n').filter(Boolean))].filter(e=>!OK_EMAIL.test(e));
  return bad.map(()=>({file:'(git metadata)',line:0,rule:'commit-email'}));
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const root=process.argv[2]||'.';
  const f=[...scanDir(root),...scanCommitMetadata(root)];
  for(const x of f)console.log(`${x.file}:${x.line} ${x.rule}`);
  console.log(f.length?`PRIVACY SCAN FAIL: ${f.length} finding(s)`:'PRIVACY SCAN OK');
  process.exit(f.length?1:0);
}
