// Local storage wrapper: localStorage when usable, otherwise memory with an explicit "not persistent" flag (UI warns).
export function makeStorage(){
  let ls=null;
  try{ls=globalThis.localStorage;const k='ta:__probe';ls.setItem(k,'1');ls.removeItem(k);}catch{ls=null;}
  if(ls)return {persistent:true,get length(){return ls.length;},key:i=>ls.key(i),getItem:k=>ls.getItem(k),setItem:(k,v)=>ls.setItem(k,v),removeItem:k=>ls.removeItem(k)};
  const m=new Map();
  return {persistent:false,get length(){return m.size;},key:i=>[...m.keys()][i]??null,getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>{m.set(k,String(v));},removeItem:k=>{m.delete(k);}};
}
export const LOCAL='ta:local:';
export const getLocal=(s,k,d)=>{try{const v=s.getItem(LOCAL+k);return v==null?d:JSON.parse(v);}catch{return d;}};
export const setLocal=(s,k,v)=>s.setItem(LOCAL+k,JSON.stringify(v));
