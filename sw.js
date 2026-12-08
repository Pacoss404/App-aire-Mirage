// Service worker: guarda la interfaz para que abra rápido y sin red.
// La API nunca se guarda: el estado del aire siempre viene en vivo.
const VERSION = "brisa-v7";
const ARCHIVOS = [
  "./", "index.html", "app.css", "app.js", "manifest.webmanifest",
  "icono.svg", "icono-192.png", "icono-512.png",
  "js/midea.js", "js/protocolo.js", "js/cripto.js", "js/md5.js", "js/servicio.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api")) return;
  // Red primero (para recibir cambios), caché si no hay red.
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then((r) => {
        const copia = r.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copia));
        return r;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match("index.html"))),
  );
});
