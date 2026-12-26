/*
 * Phone alerts (Web Push), shared by both service workers: portal-sw.js (clients) and
 * staff-sw.js (staff). The message comes from src/lib/push/dispatch.ts and holds only
 * fixed wording and the page to open, never a client's name or an amount.
 *
 * Every message must show something: iPhones turn alerts off for an app that receives
 * one and stays silent.
 */
self.addEventListener("push", (event) => {
  let alert = {};
  try {
    alert = (event.data && event.data.json()) || {};
  } catch {}
  event.waitUntil(
    self.registration.showNotification(alert.title || "You have a new notification", {
      body: alert.body || "Tap to open it.",
      tag: alert.tag,
      icon: "/app-icons/icon-192.png",
      data: { url: alert.url },
    }),
  );
});

/** The alert's page on this site, inside the staff app or the portal; otherwise the home page. */
function pageToOpen(url) {
  try {
    const target = new URL(String(url), self.location.origin);
    if (target.origin === self.location.origin && /^\/(app|portal)(\/|$)/.test(target.pathname)) return target;
  } catch {}
  return new URL("/", self.location.origin);
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = pageToOpen(event.notification.data && event.notification.data.url);
  const part = target.pathname.split("/")[1];
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = part && windows.find((w) => new URL(w.url).pathname.split("/")[1] === part);
      if (open) {
        try {
          await open.focus();
          await open.navigate(target.href);
          return;
        } catch {}
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
