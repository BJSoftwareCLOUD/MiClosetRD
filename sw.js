// Solo red, con un aviso cuando no hay conexión. No se guarda nada, así el stock nunca queda viejo.
self.addEventListener("fetch", e => {
  if (e.request.mode === "navigate") e.respondWith(fetch(e.request).catch(() =>
    new Response("Sin conexión. Revisa tu internet e inténtalo otra vez.", { headers: { "Content-Type": "text/plain; charset=utf-8" } })));
});
