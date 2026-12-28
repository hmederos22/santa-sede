/* ⚜ Santa Sede · el trabajador de la aplicación: guarda la cáscara para que abra sin conexión y las letras de la Sede.
   La interfaz y los datos no pasan por aquí: los guarda app.js en el almacén del móvil. Cambiar CASCARA hace que el móvil se traiga la nueva. */
const CASCARA = 'cascara-2026-12-28-1';
const LETRAS = 'letras-1';
const ARCHIVOS = ['./', './index.html', './app.js', './manifest.webmanifest', './iconos/icono-192.png', './iconos/icono-512.png',
  './iconos/icono-enmascarable-192.png', './iconos/icono-enmascarable-512.png', './iconos/icono-180.png', './iconos/icono-32.png'];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(CASCARA).then(c => c.addAll(ARCHIVOS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CASCARA && k !== LETRAS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', ev => { if (ev.data === 'saltar') self.skipWaiting(); });

self.addEventListener('fetch', ev => {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) {
    // La cáscara: primero lo guardado (abre al instante y sin red); por detrás se pide la nueva para la próxima vez
    ev.respondWith(caches.open(CASCARA).then(c => c.match(req, { ignoreSearch: true }).then(guardado => {
      const red = fetch(req).then(r => { if (r && r.ok && r.type === 'basic') c.put(req.mode === 'navigate' ? './' : req, r.clone()); return r; }).catch(() => null);
      return guardado || red.then(r => r || c.match('./'));
    })));
    return;
  }
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    // Las letras de la Sede: lo guardado al momento, y se renueva por detrás
    ev.respondWith(caches.open(LETRAS).then(c => c.match(req).then(guardado => {
      const red = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()); return r; }).catch(() => guardado);
      return guardado || red;
    })));
  }
});
