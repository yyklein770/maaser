// Keeps only the empty app shell for quick opening. Records are never stored here.
const C='maaser-1',F=['./','backend.js','manifest.webmanifest','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)));self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!=C&&x.startsWith('maaser-')).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!='GET'||u.origin!=location.origin)return;
 const key=e.request.mode=='navigate'?'./':e.request;
 e.respondWith(caches.open(C).then(async c=>{const net=fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok)c.put(key,r.clone());return r});const old=await c.match(key);if(!old)return net;
  return Promise.race([net.catch(()=>old),new Promise(r=>setTimeout(()=>r(old),1500))])}))});
