// TRC Fretes RJ — Service Worker sem cache de páginas/API.
// Atualize a versão na URL de registro do index.html quando publicar mudanças.
const LEGACY_CACHES = [
  "trc-frete-v3",
  "trc-fretes-v1",
  "trc-fretes-v2"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // Remove somente caches conhecidos deste aplicativo.
    // Não apaga caches de outros sites hospedados na mesma origem.
    const existentes = await caches.keys();
    await Promise.all(
      existentes
        .filter((nome) => LEGACY_CACHES.includes(nome) || nome.startsWith("trc-fretes-"))
        .map((nome) => caches.delete(nome))
    );
    await self.clients.claim();
  })());
});

// Não intercepta fetch: index.html, OSRM e Nominatim seguem a estratégia
// normal do navegador/rede, evitando servir HTML ou respostas de rota antigas.
