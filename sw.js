const CACHE_NAME = "PMCDEV-v0.2.5-r24";

const APP_FILES = [
    "./",
    "./index.html",
    "./style.css",
    "./database.js",
    "./app.js",
    "./wind.js",
    "./weather.js",
    "./guide.js",
    "./manifest.json",
    "./dev-icon.svg"
];

// Install and cache essential app files
self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_FILES))
            .then(() => self.skipWaiting())
    );
});

// Remove outdated app caches
self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(key =>
                        key.startsWith("PMCDEV-") &&
                        key !== CACHE_NAME
                    )
                    .map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

// Serve cached files when offline
self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;

    const url = new URL(event.request.url);

    if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;

    event.respondWith(
        caches.open(CACHE_NAME).then(cache => cache.match(event.request))
            .then(cachedResponse => {
                if (cachedResponse) {
                    return cachedResponse;
                }

                return fetch(event.request)
                    .catch(() => {
                        if (event.request.mode === "navigate") {
                            return caches.open(CACHE_NAME).then(cache => cache.match("./index.html"));
                        }

                        return new Response(
                            "Resource unavailable offline",
                            { status: 503 }
                        );
                    });
            })
    );
});
