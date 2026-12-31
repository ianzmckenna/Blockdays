// Keeps a copy of the game in the browser, so that it opens without a connection, or with a very slow one. Otherwise,
// every file still comes from the site, so a new version shows right away, and this file only has to change when files
// are added or removed.
const CACHE = 'blockdays-files';

const COLORS = ['blue', 'board', 'brown', 'cream', 'green', 'orange', 'purple', 'red', 'yellow'];
const SCRIPTS = [
  'account', 'board', 'bubbles', 'calendars', 'camera', 'crossing', 'dates', 'dayStrip', 'dialogs', 'flatCamera',
  'flatRendering', 'game', 'hintPrompt', 'input', 'layout', 'lighting', 'motion', 'moves', 'page', 'paints', 'profile',
  'profileMotion', 'puzzle', 'records', 'rendering', 'resetKey', 'results', 'rules', 'savedHistory', 'scene',
  'settings', 'shapes', 'store', 'swipes',
];
// Everything the page asks for. A test checks that nothing is missing.
const FILES = [
  '/',
  '/style.css',
  '/google-g.png',
  '/manifest.webmanifest',
  '/fonts/Franklin-Bold.ttf',
  '/fonts/KarnakCondensed-Bold.ttf',
  '/vendor/three.min.js',
  '/pieces/date.png',
  ...COLORS.flatMap((color) => [`/pieces/${color}.png`, `/pieces/${color}-dark.png`]),
  ...SCRIPTS.map((name) => `/js/${name}.js`),
];

// All of them or none, so that the copy is never a mix of two versions.
async function saveAll() {
  const cache = await caches.open(CACHE);
  // `no-cache` asks the site whether the browser's own copy is still the latest.
  await cache.addAll(FILES.map((file) => new Request(file, { cache: 'no-cache' })));
}

async function removeOld() {
  const cache = await caches.open(CACHE);
  const saved = await cache.keys();
  await Promise.all(saved
    .filter(({ url }) => !FILES.includes(new URL(url).pathname))
    .map((request) => cache.delete(request)));
}

const PATIENCE = 5000; // in ms; how long the page may take before the copy opens instead
const giveUp = () => new Promise((_, reject) => {
  setTimeout(() => reject(new Error('The connection is too slow')), PATIENCE);
});

// The pages that opened from the copy. Their other files come from there too, so that none of them waits for a
// connection again, and they're all from one version.
const copies = new Set();
// These have to be from the same version as the page. Without one, the page asks the player to refresh.
const VERSIONED = ['script', 'style'];

let isOutdated = false; // whether the site had something newer than the copy
function compare(saved, response) {
  const tag = response.headers.get('etag');
  if (!saved || !tag || tag !== saved.headers.get('etag')) isOutdated = true;
}

async function respond({ request, clientId, resultingClientId }, file) {
  const isPage = request.mode === 'navigate';
  const saved = await caches.match(file, { cacheName: CACHE });
  if (saved && !isPage && copies.has(clientId)) return saved;
  const latest = fetch(request);
  try {
    const response = await (saved && isPage ? Promise.race([latest, giveUp()]) : latest);
    if (response.status === 200) compare(saved, response);
    return response;
  } catch (error) {
    if (!saved || VERSIONED.includes(request.destination)) throw error;
    if (isPage) copies.add(resultingClientId);
    return saved;
  }
}

// Makes the copy again once a page has loaded, if there's something new. A page from the copy can't tell.
async function update(page) {
  if (!isOutdated && !copies.has(page.id)) return;
  try {
    await saveAll();
    isOutdated = false;
  } catch { /* There's no connection, or no room. The last copy stays. */ }
}

addEventListener('install', (e) => e.waitUntil(saveAll().then(() => skipWaiting())));
addEventListener('activate', (e) => e.waitUntil(removeOld().then(() => clients.claim())));
addEventListener('message', (e) => {
  if (e.data === 'loaded') e.waitUntil(update(e.source)); // from game.js
});
addEventListener('fetch', (e) => {
  const { request } = e;
  const { origin, pathname } = new URL(request.url);
  const file = pathname === '/index.html' ? '/' : pathname; // without ?date=
  // The browser handles everything else as usual, above all Google sign-in, under /__/auth/ and at other addresses.
  if (request.method !== 'GET' || origin !== location.origin || !FILES.includes(file)) return;
  e.respondWith(respond(e, file));
});
