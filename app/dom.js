// Tiny DOM helpers. Everything is rendered via createElement + text nodes (no HTML parsing of package data) (package data is untrusted).
export function h(tag,attrs,...kids){
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs||{})){
    if(v===undefined||v===null||v===false)continue;
    if(k==='class')e.className=v;else if(k==='onclick')e.addEventListener('click',v);else if(k==='onchange')e.addEventListener('change',v);
    else if(k==='oninput')e.addEventListener('input',v);else if(k==='text')e.textContent=v;else e.setAttribute(k,v===true?'':String(v));
  }
  for(const c of kids.flat())if(c!==undefined&&c!==null&&c!==false)e.append(c.nodeType?c:document.createTextNode(String(c)));
  return e;
}
export const clear=n=>{while(n.firstChild)n.removeChild(n.firstChild);return n;};
