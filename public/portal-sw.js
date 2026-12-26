/*
 * Client portal service worker (registered with scope /portal by
 * src/components/application/pwa/install-app.tsx).
 *
 * It caches NOTHING that belongs to a client: portal pages, files and data always
 * come from the network, so a shared or lost phone never holds a copy of anyone's
 * books. It shows a friendly "You're offline" page when a portal page cannot load,
 * instead of the browser's error screen, and receives phone alerts (push-alerts.js).
 *
 * Bump VERSION when portal-offline.html or the icons change.
 */
importScripts("/push-alerts.js");

const VERSION = "v1";
const CACHE = `tallo-portal-shell-${VERSION}`;
const SHELL = ["/portal-offline.html", "/app-icons/icon-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("tallo-portal-shell-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Page loads only. Everything else (data, files, uploads) goes to the network untouched.
  if (request.mode !== "navigate") return;
  event.respondWith(
    fetch(request).catch(() => caches.match("/portal-offline.html").then((page) => page ?? Response.error())),
  );
});
