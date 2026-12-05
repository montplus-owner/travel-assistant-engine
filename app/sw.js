// Service worker: versioned shell cache, installed atomically, never auto-activated under a running page.
// - No skipWaiting: a new version waits until every tab is closed, so a running session never mixes versions.
// - Each worker serves ONLY from its own cache version; old caches are removed on activation.
// - Same-origin GET only; there is no network logic for private data (nothing is ever sent).
const VERSION='0.1.0-mvp1';
const CACHE='ta-shell-'+VERSION;
const ASSETS=['./','index.html','boot.js','main.js','dom.js','storage.js','version.js','styles.css','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png',
  '../src/tz.mjs','../src/time.mjs','../src/next.mjs','../src/migrate.mjs','../src/store.mjs','../src/backup.mjs',
  '../tools/schema-lite.mjs','../tools/schemas.mjs','../tools/validate-package.mjs','../tools/validate-state.mjs'];
self.addEventListener('install',e=>{
  e.waitUntil((async()=>{const c=await caches.open(CACHE);await c.addAll(ASSETS.map(a=>new Request(new URL(a,self.location).href,{cache:'reload'})));})());
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('ta-shell-')&&k!==CACHE)await caches.delete(k);await self.clients.claim();})());
});
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET'||new URL(req.url).origin!==self.location.origin)return;
  e.respondWith((async()=>{
    const c=await caches.open(CACHE);
    const hit=await c.match(req,{ignoreSearch:true})||(req.mode==='navigate'?await c.match(new URL('index.html',self.location).href):null);
    return hit||fetch(req);
  })());
});
