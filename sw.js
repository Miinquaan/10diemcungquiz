// Network first. Cache only the public shell, never auth redirects, quizzes or API responses.
const cacheName = "vocab-shell-v2";
const shell = ["index.html", "css/style.css", "css/exam.css", "css/dashboard.css", "js/app.js", "js/session.js", "js/study.js", "js/folders.js", "js/dashboard.js", "js/outline.js"];
const sdk = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
const urls = shell.map(path => new URL(path, self.registration.scope).href);
self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(cacheName);
  await cache.addAll(urls.map(url => new Request(url, {cache:"reload"})));
  await cache.add(new Request(sdk, { mode: "no-cors" })).catch(() => {});
  await self.skipWaiting();
})()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const path = url.origin + url.pathname;
  const key = path === self.registration.scope ? urls[0] : path;
  if (!urls.includes(key) && req.url !== sdk) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(req, {cache:"no-cache"});
      const versionedAsset = key !== urls[0] && /^\?v=\d+$/.test(url.search);
      if (response.ok && (!url.search || versionedAsset) && !response.redirected) {
        await cache.put(key, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      return (await cache.match(key)) || Response.error();
    }
  })());
});
