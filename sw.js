const CACHE = "wishlist-cc81da07ec";
const INDEX_HTML = "<!doctype html>\n<html lang=\"ru\" class=\"dark\">\n  <head>\n    <meta charset=\"UTF-8\" />\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\" />\n    <title>Wishlist</title>\n    <meta name=\"description\" content=\"Список желаний: покупки, поездки, накопления — всё на этом устройстве.\" />\n    <script>\n      (function () {\n        try {\n          var t = localStorage.getItem(\"wishlist-theme\");\n          var dark =\n            t === \"light\"\n              ? false\n              : t === \"dark\"\n                ? true\n                : window.matchMedia(\"(prefers-color-scheme: dark)\").matches;\n          var r = document.documentElement;\n          r.classList.toggle(\"light\", !dark);\n          r.classList.toggle(\"dark\", dark);\n          r.style.colorScheme = dark ? \"dark\" : \"light\";\n          var theme = document.querySelector('meta[name=\"theme-color\"]');\n          if (theme) theme.setAttribute(\"content\", dark ? \"#090b12\" : \"#e7eef8\");\n        } catch (e) {}\n      })();\n    </script>\n    <meta name=\"theme-color\" content=\"#090b12\" />\n    <meta name=\"apple-mobile-web-app-capable\" content=\"yes\" />\n    <meta name=\"mobile-web-app-capable\" content=\"yes\" />\n    <meta name=\"apple-mobile-web-app-status-bar-style\" content=\"black-translucent\" />\n    <meta name=\"apple-mobile-web-app-title\" content=\"Wishlist\" />\n    <link rel=\"icon\" type=\"image/svg+xml\" href=\"./favicon.svg\" />\n    <link rel=\"manifest\" href=\"./manifest.webmanifest\" />\n    <link rel=\"apple-touch-icon\" href=\"./apple-touch-icon.png\" />\n    <style>\n      /* Instant shell paint before JS — no white flash while IndexedDB opens. */\n      html,\n      body,\n      #root {\n        margin: 0;\n        height: 100%;\n        background: #090b12;\n        color: #f5f7fb;\n      }\n      body {\n        overflow: hidden;\n      }\n      .boot-shell {\n        position: fixed;\n        inset: 0;\n        min-height: 100lvh;\n        min-height: -webkit-fill-available;\n        display: flex;\n        flex-direction: column;\n        background:\n          radial-gradient(900px 520px at 12% -8%, rgba(255, 154, 112, 0.35), transparent 58%),\n          radial-gradient(760px 480px at 100% 0%, rgba(88, 118, 196, 0.32), transparent 52%),\n          linear-gradient(180deg, #24304a 0%, #121826 38%, #0b0e16 100%);\n      }\n      .boot-shell__bar {\n        height: 4.15rem;\n        margin: auto 0.5rem calc(10px + env(safe-area-inset-bottom, 0px));\n        border-radius: 1.4rem;\n        background: rgba(16, 18, 28, 0.55);\n        border: 1px solid rgba(255, 255, 255, 0.14);\n      }\n    </style>\n    <script type=\"module\" crossorigin src=\"./assets/index-DduBHXXV.js\"></script>\n    <link rel=\"stylesheet\" crossorigin href=\"./assets/index-DzTweQaG.css\">\n  </head>\n  <body>\n    <div id=\"root\">\n      <div class=\"boot-shell\" aria-hidden=\"true\">\n        <div class=\"boot-shell__bar\"></div>\n      </div>\n    </div>\n  </body>\n</html>\n";
const FILES = ["./","index.html","apple-touch-icon.png?h=f50e5cd214","assets/CosmicUniverse3D-BSD8U0_N.js?h=7d8d0a2d2f","assets/guest-share-JVdLv3Ez.js?h=e3cabd2536","assets/index-DduBHXXV.js?h=39741a45f7","assets/index-DzTweQaG.css?h=da6b6e6425","assets/onest-cyrillic-wght-normal-DayYxulF.woff2?h=0b4bfaa142","assets/onest-latin-ext-wght-normal-QAhDxQuo.woff2?h=4d76dc3243","assets/onest-latin-wght-normal-Dun_Rd-l.woff2?h=44aca66be9","assets/share-api-By8U0Cs3.js?h=7eaefb183b","assets/wishlist-app-9EUgAkU7.css?h=c1333e04f0","assets/wishlist-app-BNERp3l8.js?h=86a6d6ba6c","favicon.svg?h=2609fdea0d","icon-192.png?h=b2ed224c70","icon-512.png?h=b52025a1ad","icon-maskable-512.png?h=7066fe2142","manifest.webmanifest?h=0a19a5c719","placeholder-event.svg?h=62e09f3df8","placeholder-place.svg?h=09ae45ba23","placeholder-purchase.svg?h=1788fbda0e","placeholder-trip.svg?h=442426229b","placeholder-venue.svg?h=3f4382155b"];

function shellResponse() {
  return new Response(INDEX_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

async function fresh(response) {
  if (!response.redirected && response.type !== "opaqueredirect") return response;
  return new Response(await response.blob(), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

async function fill(cache, file) {
  if (file === "./" || file === "index.html") return cache.put(file, shellResponse());
  if (file.includes("?h=")) {
    const old = await caches.match(file);
    if (old) return cache.put(file, old);
  }
  const path = file.split("?")[0];
  const response = await fetch(path);
  if (!response.ok) throw new Error(path);
  return cache.put(file, await fresh(response));
}

self.addEventListener("install", (event) => {
  // Wait for «Обновить»: the open version keeps its cache until the user confirms.
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.all(FILES.map((file) => fill(cache, file)))));
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith("wishlist-") && key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  const scopePath = new URL("./", self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  // Never cache the worker itself.
  if (url.pathname.endsWith("/sw.js")) return;

  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(event.request, { ignoreSearch: true, ignoreVary: true }).then((hit) => {
        if (hit) return hit;
        return fetch(event.request)
          .then((response) => {
            if (response.ok && url.pathname.includes("/assets/")) cache.put(event.request, response.clone());
            return response;
          })
          .catch(() => (event.request.mode === "navigate" ? cache.match("./") : Response.error()));
      }),
    ),
  );
});
