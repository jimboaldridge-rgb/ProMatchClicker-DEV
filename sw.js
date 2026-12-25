const CACHE_NAME = "PMCDEV-v0.2.5-r35";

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
            .then(async cache => {
                const responses=await Promise.all(APP_FILES.map(async path=>{const request=new Request(new URL(path,self.registration.scope),{cache:"reload"});const response=await fetch(request);if(!response.ok)throw Error("Update download failed: "+path);return [path,response];}));
                for(const [path,response] of responses){if((path==="./"||path==="./index.html")&&!(await response.clone().text()).includes("PREVIEW R35"))throw Error("Update version mismatch");}
                await Promise.all(responses.map(([path,response])=>cache.put(new URL(path,self.registration.scope),response)));
            })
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
