// Offline support: serve the app shell from the cache, refresh it in the background.
// Bump VERSION whenever any cached file changes.
const VERSION = 'money-atlas-0.27.4';
const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'src/app.js', 'src/db.js', 'src/budget.js', 'src/recurring.js', 'src/charts.js', 'src/icons.js', 'src/quick.js', 'src/calc.js', 'src/model.js', 'src/i18n.js', 'src/import/expensebook.js',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

// The fonts (about 3 MB, mostly Japanese) keep their own cache, so an app update doesn't fetch them again.
// Change FONTS only when the font files change.
const FONTS = 'money-atlas-fonts-1';
const FONT_FILES = ['Manrope-400', 'Manrope-500', 'Manrope-600', 'Manrope-700', 'ZenKakuGothicNew-400', 'ZenKakuGothicNew-500', 'ZenKakuGothicNew-700'].map((f) => `fonts/${f}.woff2`);

self.addEventListener('install', (e) => {
  e.waitUntil(Promise.all([
    caches.open(VERSION).then((c) => c.addAll(SHELL)),
    // A font that fails to download now is fetched when the page asks for it.
    caches.open(FONTS).then(async (c) => { for (const f of FONT_FILES) if (!(await c.match(f))) await c.add(f).catch(() => {}); }),
  ]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== FONTS).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Online: the app's own code and pages come from the network first, so a new deploy shows on the
// next launch. Offline (or slow network): the cached copy. Fonts and icons rarely change: cache first.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (/\/fonts\//.test(url.pathname)) {
    // Cache first, and no time limit: a large font on a slow line still arrives.
    e.respondWith(caches.open(FONTS).then(async (cache) => (await cache.match(e.request, { ignoreSearch: true }))
      ?? fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; })));
    return;
  }
  const staticAsset = /\/icons\//.test(url.pathname);
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const cached = await cache.match(e.request, { ignoreSearch: true });
    if (staticAsset && cached) return cached;
    try {
      const res = await Promise.race([
        fetch(e.request, { cache: 'no-cache' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000)),
      ]);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      if (cached) return cached;
      throw err;
    }
  }));
});
