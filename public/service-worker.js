const CACHE_NAME = "negosyodepot-shell-v20";
const SHELL = [
  "/",
  "/index.html",
  "/styles-fulfillment.css?v=4",
  "/design-system.css?v=16",
  "/app-fulfillment.js?v=7",
  "/extras-fulfillment.js?v=1",
  "/redesign.js?v=14",
  "/fulfillment-by-msmes.css?v=4",
  "/fulfillment-by-msmes.js?v=4",
  "/franchise-guides.js?v=1",
  "/information-architecture.js?v=1",
  "/home-experience.css?v=1",
  "/home-experience.js?v=1",
  "/senior-friendly-theme.css?v=1",
  "/senior-friendly.js?v=1",
  "/profile-sync.css?v=1",
  "/profile-sync-layout-fix.css?v=1",
  "/profile-sync.js?v=1",
  "/official-branding.css?v=1",
  "/official-branding.js?v=1",
  "/brand-owner-journey.css?v=1",
  "/brand-owner-journey.js?v=1",
  "/hub-operator-journey.css?v=1",
  "/hub-operator-journey.js?v=1",
  "/logistics-journey.css?v=1",
  "/logistics-journey.js?v=1",
  "/b2b-directory.css?v=1",
  "/b2b-directory.js?v=1",
  "/business-acquisition.css?v=1",
  "/business-acquisition.js?v=1",
  "/transaction-workspace.css?v=1",
  "/mobile-quality.css?v=1",
  "/transaction-workspace.js?v=1",
  "/fulfillment-admin.js?v=1",
  "/mobile-quality.js?v=1",
  "/pwa.js?v=2",
  "/ecosystem-footer.js?v=1",
  "/ecosystem-footer.css?v=1",
  "/manifest.webmanifest",
  "/assets/app-icon-192.png",
  "/assets/app-icon-512.png",
  "/assets/negosyodepot-logo-360.webp",
  "/assets/hero-msme-owner-640.webp",
  "/assets/hero-msme-owner-1200.webp",
  "/assets/negosyodepot-mark.png",
  "/assets/business-paths-atlas.webp",
  "/assets/flameph-logo.webp",
  "/assets/flameph-icon.webp",
  "/assets/mobile-nav-home.webp",
  "/assets/mobile-nav-find.webp",
  "/assets/mobile-nav-fulfillment.webp",
  "/assets/mobile-nav-workspace.webp",
  "/assets/mobile-nav-more.webp"
];
const STATIC_PATHS = new Set([
  "/", "/index.html", "/styles-fulfillment.css", "/design-system.css",
  "/app-fulfillment.js", "/extras-fulfillment.js", "/redesign.js", "/fulfillment-by-msmes.css", "/fulfillment-by-msmes.js", "/franchise-guides.js", "/information-architecture.js", "/home-experience.css", "/home-experience.js", "/senior-friendly-theme.css", "/senior-friendly.js", "/profile-sync.css", "/profile-sync-layout-fix.css", "/profile-sync.js", "/official-branding.css", "/official-branding.js", "/brand-owner-journey.css", "/brand-owner-journey.js", "/hub-operator-journey.css", "/hub-operator-journey.js", "/logistics-journey.css", "/logistics-journey.js", "/b2b-directory.css", "/b2b-directory.js", "/business-acquisition.css", "/business-acquisition.js", "/transaction-workspace.css", "/transaction-workspace.js", "/fulfillment-admin.js", "/pwa.js", "/ecosystem-footer.js", "/ecosystem-footer.css",
  "/manifest.webmanifest", "/assets/app-icon-192.png", "/assets/app-icon-512.png",
  "/assets/negosyodepot-logo-360.webp", "/assets/negosyodepot-mark-192.webp", "/assets/business-paths-atlas.webp", "/assets/flameph-logo.webp", "/assets/flameph-icon.webp", "/assets/hero-msme-owner-640.webp", "/assets/hero-msme-owner-1200.webp",
  "/assets/mobile-nav-home.webp", "/assets/mobile-nav-find.webp", "/assets/mobile-nav-fulfillment.webp", "/assets/mobile-nav-workspace.webp", "/assets/mobile-nav-more.webp"
]);
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("negosyodepot-shell-") && key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await caches.match("/index.html"))));
    return;
  }
  if (STATIC_PATHS.has(url.pathname)) {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      return response;
    })));
  }
});
