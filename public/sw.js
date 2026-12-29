const mapPath = "/labs/citypulse";

self.addEventListener("push", (e) => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title || "CityPulse", { body: d.body, tag: d.tag, icon: "/icon.svg", data: { url: d.url || mapPath } }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // Old notifications still contain /?insight=… . Keep their insight, but
  // never navigate a different experiment away from a running session.
  const url = new URL(mapPath, self.location.origin);
  const id = new URL(e.notification.data?.url || mapPath, self.location.origin).searchParams.get("insight");
  if (id) url.searchParams.set("insight", id);
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(async (windows) => {
    const map = windows.find((client) => new URL(client.url).pathname === mapPath);
    if (!map) return self.clients.openWindow(url.href);
    const next = await map.navigate(url.href);
    if (next) await next.focus();
  }));
});
