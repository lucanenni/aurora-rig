// Service worker da versão publicada (Android e navegador): abre sem internet com a última cópia baixada.
// Sempre tenta a rede primeiro, então uma versão nova chega na próxima abertura com internet.
// O app do Windows, do macOS e do Linux (servido em 127.0.0.1) não registra este arquivo.
const CACHE = "aurora-rig-v1";
// Tudo que o app usa, baixado já na instalação: quem instala e abre sem internet no show encontra o app inteiro
// (inclusive os módulos que só carregam depois, como o idioma e o relógio do metrônomo). O teste confere a lista.
const FILES = [
  "./", "index.html", "app.css", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png", "icon-maskable-512.png",
  "app.js", "cablib.js", "capture.js", "deck.js", "delaysync.js", "footctl.js", "i18n.js", "ir.js", "looper.js", "match.js", "metro-timer.js",
  "metronome.js", "midi.js", "nam.js", "nam-worker.js", "pad.js", "pitch.js", "pitch-worklet.js", "presets.js", "protocol.js", "recorder.js", "setlist.js", "share.js", "tuner.js", "update.js",
  "version.js", "i18n/en.js", "i18n/es.js", "i18n/it.js",
];
const WAIT_MS = 3000; // rede fraca (uma barra, Wi-Fi de hotel): passa a usar a cópia guardada em vez de ficar na abertura

self.addEventListener("install", (e) => {
  self.skipWaiting();
  // um arquivo que falhe não impede os outros (allSettled); no-cache = confere com o servidor, não pega cópia velha do navegador
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(FILES.map((f) => fetch(f, { cache: "no-cache" }).then((r) => r.ok && c.put(f, r))))));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return; // GitHub e outros: sem cache
  // no-cache: depois de publicar, index.html e os módulos vêm todos da versão nova (sem misturar com cópias do navegador)
  const net = fetch(req.mode === "navigate" ? req.url : req, { cache: "no-cache" }).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy))); }
    return res;
  });
  e.waitUntil(net.catch(() => {})); // mesmo depois de usar a cópia, a resposta da rede atualiza o cache
  const fallback = () => caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("./") : undefined));
  e.respondWith(new Promise((resolve) => {
    let done = false;
    const give = (r) => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => fallback().then(give), WAIT_MS);
    net.then(give, () => fallback().then((r) => { give(r); if (!done) { done = true; resolve(Response.error()); } }))
      .finally(() => clearTimeout(timer));
  }));
});
