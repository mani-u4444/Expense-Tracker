/* Push-only service worker: it does not cache authenticated finance data. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

function safePath(value, fallback = "/") {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : fallback;
}

self.addEventListener("push", event => {
  let message = {
    title: "dailywise reminder",
    body: "Open dailywise to review your finances.",
    url: "/",
    tag: "dailywise",
  };
  try {
    if (event.data) message = { ...message, ...event.data.json() };
  } catch {
    /* Always show a visible fallback notification. */
  }

  const defaultUrl = safePath(message.url, "/");
  const rawActions = Array.isArray(message.actions) ? message.actions.slice(0, 2) : [];
  const actions = rawActions
    .filter(a => a && typeof a.action === "string" && typeof a.title === "string")
    .map(a => ({ action: String(a.action).slice(0, 24), title: String(a.title).slice(0, 28) }));
  const actionUrls = {};
  for (const a of rawActions) {
    if (a && typeof a.action === "string" && typeof a.url === "string") {
      actionUrls[a.action] = safePath(a.url, defaultUrl);
    }
  }

  const options = {
    body: String(message.body || "").slice(0, 240),
    icon: "/icons/dailywise-192.png",
    badge: "/icons/dailywise-badge.png",
    tag: String(message.tag || "dailywise").slice(0, 60),
    renotify: true,
    requireInteraction: Boolean(message.requireInteraction),
    timestamp: typeof message.timestamp === "number" && Number.isFinite(message.timestamp) ? message.timestamp : Date.now(),
    data: { url: defaultUrl, actionUrls, kind: String(message.kind || "reminder") },
  };
  if (Array.isArray(message.vibrate) && message.vibrate.length) {
    options.vibrate = message.vibrate.slice(0, 6).map(n => Math.max(0, Math.min(500, Number(n) || 0)));
  }
  if (actions.length) options.actions = actions;

  event.waitUntil(self.registration.showNotification(String(message.title || "dailywise").slice(0, 100), options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  if (event.action === "dismiss") return;
  const data = event.notification.data || {};
  const chosenPath = (event.action && data.actionUrls && data.actionUrls[event.action]) || data.url || "/";
  const target = new URL(safePath(chosenPath, "/"), self.location.origin);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.navigate(target.href);
      return existing.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});
