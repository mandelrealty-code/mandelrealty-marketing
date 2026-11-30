/* Appointment setter portal: new-lead browser alerts (Web Push). Registered with scope /team/. */
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = { title: "New lead", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "New lead";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "Tap to call.",
      icon: "/mrg-logo.png",
      badge: "/favicon-48.png",
      tag: data.leadId ? `lead-${data.leadId}` : "new-lead",
      renotify: true,
      requireInteraction: true,
      data: { url: data.url || "/team/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/team/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (w.url.includes("/team/") && "focus" in w) {
          w.postMessage({ type: "open-lead", url });
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
