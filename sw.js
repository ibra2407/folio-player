const version='folio-1'
self.oninstall=e=>e.waitUntil(caches.open(version).then(c=>c.addAll(['./','./index.html','./style.css','./player.js','./manifest.webmanifest','./icon.png'])))
self.onactivate=e=>e.waitUntil(self.clients.claim())
self.onfetch=e=>{
  if(new URL(e.request.url).origin===self.location.origin)
    e.respondWith(caches.open(version).then(c=>c.match(e.request)).then(hit=>hit||fetch(e.request)))
}
