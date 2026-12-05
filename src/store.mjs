// Two-phase package commit over an injectable key-value storage (localStorage-like: getItem/setItem/removeItem).
// Readers only ever follow the single `active` pointer, so a failure before the pointer write leaves the previous
// package and state untouched. This is verified by fault injection in tests; behavior of real browser storage when the
// process is killed mid-write is NOT verified here (needs a physical-device test).
import {migrateState} from './migrate.mjs';
const hex=buf=>[...new Uint8Array(buf)].map(x=>x.toString(16).padStart(2,'0')).join('');
export const sha256=async text=>hex(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)));
const K={active:t=>`ta:${t}:active`,pkg:(t,h)=>`ta:${t}:pkg:${h}`,state:(t,h)=>`ta:${t}:state:${h}`};
const read=(s,k)=>{const v=s.getItem(k);return v==null?null:v;};

export async function loadActive(storage,tripId){
  const ptr=read(storage,K.active(tripId));if(!ptr)return null;
  let p;try{p=JSON.parse(ptr);}catch{return null;}
  for(const slot of [p.current,p.previous]){
    if(!slot)continue;
    const text=read(storage,K.pkg(tripId,slot.sha));
    if(text&&await sha256(text)===slot.sha){
      const st=read(storage,K.state(tripId,slot.state_id));
      return {packageText:text,package:JSON.parse(text),state:st?JSON.parse(st):null,sha:slot.sha,usedPrevious:slot===p.previous};
    }
  }
  return null;
}
const stateId=(sha,n)=>`${sha.slice(0,12)}-${n}`;
/** Import a validated package: write package, write migrated state, verify readback, then switch the pointer. */
export async function commitPackage(storage,pkg,pkgText,stateBefore,{action='import',prevPkg=null,now}={}){
  const t=pkg.trip_id,sha=await sha256(pkgText);
  const {state,report}=migrateState(stateBefore,pkg,{action,prevPkg,now,sha256:sha});
  const old=read(storage,K.active(t));const oldPtr=old?JSON.parse(old):null;
  const sid=stateId(sha,(oldPtr?.n||0)+1);
  storage.setItem(K.pkg(t,sha),pkgText);
  storage.setItem(K.state(t,sid),JSON.stringify(state));
  if(read(storage,K.pkg(t,sha))!==pkgText||read(storage,K.state(t,sid))!==JSON.stringify(state))throw new Error('readback mismatch');
  const ptr={n:(oldPtr?.n||0)+1,current:{sha,state_id:sid},previous:oldPtr?.current||null};
  storage.setItem(K.active(t),JSON.stringify(ptr)); // single write = the commit point
  // cleanup of the generation before `previous` only after the commit
  const drop=oldPtr?.previous;if(drop&&drop.sha!==sha&&drop.sha!==ptr.previous?.sha){try{storage.removeItem(K.pkg(t,drop.sha));storage.removeItem(K.state(t,drop.state_id));}catch{}}
  return {report,sha};
}
/** Roll back to the previous package but migrate the CURRENT state against it (progress made since the import is kept). */
export async function rollbackPackage(storage,tripId,{now}={}){
  const cur=await loadActive(storage,tripId);if(!cur)throw new Error('nic do cofniecia');
  const ptr=JSON.parse(read(storage,K.active(tripId)));if(!ptr.previous)throw new Error('brak poprzedniej wersji');
  const prevText=read(storage,K.pkg(tripId,ptr.previous.sha));
  if(!prevText||await sha256(prevText)!==ptr.previous.sha)throw new Error('poprzednia kopia uszkodzona');
  return commitPackage(storage,JSON.parse(prevText),prevText,cur.state,{action:'rollback',prevPkg:cur.package,now});
}

/** Persist the CURRENT state (progress) of the active package. Single key write; validated first by the caller. */
export function saveState(storage,tripId,state){
  const ptr=JSON.parse(read(storage,K.active(tripId))||'null');if(!ptr)throw new Error('brak aktywnej podrozy');
  storage.setItem(K.state(tripId,ptr.current.state_id),JSON.stringify(state));
}
/** Trip ids known to this storage (by active pointers). */
export function listTrips(storage){
  const out=[];for(let i=0;i<(storage.length??0);i++){const k=storage.key(i);const m=/^ta:(.+):active$/.exec(k||'');if(m)out.push(m[1]);}
  return out.sort();
}
/** Is there a previous generation to roll back to? */
export function hasPrevious(storage,tripId){
  try{const p=JSON.parse(read(storage,K.active(tripId))||'null');return !!p?.previous;}catch{return false;}
}
