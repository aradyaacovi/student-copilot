/*
 * Service worker – makes the app installable and usable offline.
 *
 * Code and semester data: the network first (2.5s), falling back to the cache, so an update
 * is never a reload behind. Images: cache first, since they do not change under the same name.
 * Supabase requests are never cached – a stale deadline is worse than an offline message.
 */
const VERSION = "v106";
const SHELL = "shell-" + VERSION;
const RUNTIME = "runtime-" + VERSION;

// Files the app needs to start. Optional ones (personal data, cloud config) may not exist.
const REQUIRED = ["./", "./index.html", "./css/style.css", "./js/logic.js", "./js/app.js",
  "./vendor/fullcalendar/index.global.min.js", "./vendor/fullcalendar/he.global.min.js",
  "./data/sample-semester.js", "./manifest.webmanifest",
  "./fonts/rubik-hebrew.woff2", "./fonts/rubik-latin.woff2", "./fonts/space-grotesk-latin.woff2",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png",
  "./icons/icon.svg"];
const OPTIONAL = ["./data/my-semester.js", "./js/config.js"];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(REQUIRED);
    await Promise.all(OPTIONAL.map((u) => cache.add(u).catch(() => {})));
    // the new worker takes over only when the page asks, so a reload is never forced mid-use
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keep = [SHELL, RUNTIME];
    await Promise.all((await caches.keys()).filter((k) => !keep.includes(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// התראות דחיפה: השרת שולח { title, body, url, tag }
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* הודעה בלי תוכן */ }
  e.waitUntil(self.registration.showNotification(m.title || "Student Copilot", {
    body: m.body || "", tag: m.tag, dir: "rtl", lang: "he", icon: "./icons/icon-192.png", badge: "./icons/icon-192.png",
    data: { url: m.url || "./" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // בלי כתובת = ההתראה המקומית על משימה חדשה: ההתראות, ובלי להזיז דף שכבר פתוח
  const given = (e.notification.data || {}).url;
  const url = new URL(given || "./?tab=alerts", self.registration.scope).href;
  // רק כתובות של האפליקציה עצמה
  const target = url.startsWith(self.registration.scope) ? url : self.registration.scope;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const win = open.find((c) => c.url.startsWith(self.registration.scope));
    if (win) { if (given) await win.navigate(target).catch(() => {}); return win.focus(); }
    return self.clients.openWindow(target);
  })());
});

self.addEventListener("message", (e) => {
  if (e.data === "skipWaiting") self.skipWaiting();
});

const isShell = (url) =>
  url.origin === self.location.origin &&
  !url.pathname.includes("/docs/") &&
  (url.pathname.endsWith("/") || /\.(html|css|js|png|svg|webmanifest)$/.test(url.pathname));

// לחיצה על התראה פותחת את האפליקציה
self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // never cache the cloud: a stale deadline is worse than an offline message
  if (url.hostname.endsWith(".supabase.co")) return;

  if (isShell(url)) {
    // Code and data: the network first, with a short timeout, falling back to the cache.
    // Cache-first was serving yesterday's app after an update – and an app that shows the
    // wrong time or an old deadline is worse than one that waits a second for the network.
    // Images never change under the same name, so they stay cache-first.
    const isAsset = /\.(png|svg|webmanifest)$/.test(url.pathname);
    e.respondWith((async () => {
      const cached = await caches.match(request, { ignoreSearch: true });
      if (isAsset && cached) return cached;
      const fresh = fetch(request).then((res) => {
        if (res.ok) caches.open(SHELL).then((c) => c.put(request, res.clone()));
        return res;
      }).catch(() => null);
      const timeout = new Promise((r) => setTimeout(() => r(null), 2500));
      const res = cached ? await Promise.race([fresh, timeout]) : await fresh;
      return res || cached || new Response("offline", { status: 503 });
    })());
    return;
  }

  // fonts and anything else: network first, fall back to whatever was cached
  e.respondWith((async () => {
    try {
      const res = await fetch(request);
      if (res.ok && (url.hostname.includes("fonts.") || url.hostname.includes("jsdelivr"))) {
        const c = await caches.open(RUNTIME);
        c.put(request, res.clone());
      }
      return res;
    } catch {
      return (await caches.match(request)) || new Response("offline", { status: 503 });
    }
  })());
});
