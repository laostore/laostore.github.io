/* Lets the billing app open without internet. All files are kept in one cache named after the version below. */
const VERSION = '1490b5fc9c';
const CACHE = 'gcbill-' + VERSION;
const FILES = [
  "./",
  "index.html",
  "logic.js",
  "logo.js",
  "invoice.js",
  "localdb.js",
  "fonts.css",
  "manifest.webmanifest",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "vendor/qrcode.js",
  "vendor/jsQR.min.js",
  "fonts/archivo-latin-600-normal.woff2",
  "fonts/archivo-latin-700-normal.woff2",
  "fonts/archivo-latin-800-normal.woff2",
  "fonts/archivo-latin-900-normal.woff2",
  "fonts/ibm-plex-mono-latin-500-normal.woff2",
  "fonts/noto-sans-lao-lao-400-normal.woff2",
  "fonts/noto-sans-lao-lao-600-normal.woff2",
  "fonts/noto-sans-lao-lao-700-normal.woff2",
  "fonts/noto-sans-lao-latin-400-normal.woff2",
  "fonts/noto-sans-lao-latin-600-normal.woff2",
  "fonts/noto-sans-lao-latin-700-normal.woff2",
  "fonts/urbanist-latin-300-normal.woff2",
  "fonts/urbanist-latin-400-normal.woff2",
  "fonts/urbanist-latin-500-normal.woff2",
  "fonts/urbanist-latin-600-normal.woff2",
  "fonts/urbanist-latin-700-normal.woff2"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gcbill-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)));
});
