/* Push-only service worker: it does not cache authenticated finance data. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("push", event => {
  let message = { title: "dailywise reminder", body: "Open dailywise to review your finances.", url: "/", tag: "dailywise" };
  try { if (event.data) message = { ...message, ...event.data.json() }; } catch { /* Always show a visible fallback notification. */ }
  event.waitUntil(self.registration.showNotification(String(message.title).slice(0, 100), {
    body: String(message.body).slice(0, 220),
    icon: "/icons/dailywise-192.png",
    badge: "/icons/dailywise-192.png",
    tag: String(message.tag || "dailywise").slice(0, 60),
    data: { url: typeof message.url === "string" && message.url.startsWith("/") && !message.url.startsWith("//") ? message.url : "/" },
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) { await existing.navigate(target.href); return existing.focus(); }
    return self.clients.openWindow(target.href);
  })());
});
