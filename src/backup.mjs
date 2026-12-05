// Backup = ONE self-contained JSON file the user keeps (Drive/phone): package text + progress + local addresses.
// Verified before any restore (SHA-256, schema, semantics). Restoring never deletes: the previous generation stays rollback-able.
// The file contains private trip data and is NOT encrypted; the UI says so.
import {loadActive,commitPackage,sha256} from './store.mjs';
import {validatePackage} from '../tools/validate-package.mjs';
import {validateState} from '../tools/validate-state.mjs';
export const BACKUP_VERSION='1.0';
export async function buildBackup(storage,tripId,{addresses={},now=new Date().toISOString()}={}){
  const cur=await loadActive(storage,tripId);if(!cur)throw new Error('brak danych do kopii');
  return {backup_version:BACKUP_VERSION,created_at:now,trip_id:tripId,package_sha256:cur.sha,package_text:cur.packageText,state:cur.state,local:{addresses}};
}
/** -> {ok,errors,pkg?,state?} (messages never echo content) */
export async function verifyBackup(raw){
  let b;try{b=typeof raw==='string'?JSON.parse(raw):raw;}catch{return {ok:false,errors:['niepoprawny JSON']};}
  const errors=[];
  if(!b||typeof b!=='object'||b.backup_version!==BACKUP_VERSION)return {ok:false,errors:['to nie jest kopia zapasowa tej aplikacji (wersja)']};
  if(typeof b.package_text!=='string'||!b.state||typeof b.state!=='object')return {ok:false,errors:['kopia niekompletna']};
  if(await sha256(b.package_text)!==b.package_sha256)errors.push('suma kontrolna pakietu nie zgadza sie (plik uszkodzony)');
  const pr=validatePackage(b.package_text);
  if(!pr.ok)errors.push(...pr.errors.map(e=>'pakiet: '+e));
  let pkg=null;try{pkg=JSON.parse(b.package_text);}catch{}
  if(pkg){
    if(b.trip_id!==pkg.trip_id)errors.push('trip_id kopii rozni sie od pakietu');
    const sr=validateState(b.state,pkg);if(!sr.ok)errors.push(...sr.errors.map(e=>'stan: '+e));
  }
  const ad=b.local?.addresses;
  if(ad!==undefined&&(typeof ad!=='object'||ad===null||Object.values(ad).some(v=>typeof v!=='string'||v.length>300)))errors.push('adresy lokalne w zlym formacie');
  return errors.length?{ok:false,errors}:{ok:true,errors:[],pkg,state:b.state,addresses:ad||{},trip_id:b.trip_id};
}
/** Restore after verifyBackup: two-phase commit through the normal store (previous generation kept). */
export async function restoreBackup(storage,raw,{now}={}){
  const v=await verifyBackup(raw);if(!v.ok)throw new Error('kopia odrzucona: '+v.errors[0]);
  const b=typeof raw==='string'?JSON.parse(raw):raw;
  const prev=await loadActive(storage,v.trip_id);
  const r=await commitPackage(storage,v.pkg,b.package_text,v.state,{action:'import',prevPkg:prev?.package||null,now});
  return {...r,addresses:v.addresses};
}
