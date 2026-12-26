/*
 * Staff app service worker (registered with scope /app by
 * src/components/application/pwa/install-app.tsx). It only receives phone alerts: it does
 * not touch page loads and keeps nothing on the device.
 */
importScripts("/push-alerts.js");

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
