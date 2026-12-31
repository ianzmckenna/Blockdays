// Keeps a copy of the game in the browser, so that it opens without a connection, or with a very slow one. Otherwise,
// every file still comes from the site, so a new version shows right away, and this file only has to change when files
// are added or removed.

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

// Each list of files has a copy of its own, so that a worker from before a file was added can't leave it out of the
// copy that the next worker uses.
const CACHE = `blockdays ${FILES.join(' ')}`;

// All of them or none, so that the copy is never a mix of two versions.
async function saveAll() {
  const cache = await caches.open(CACHE);
  // `no-cache` asks the site whether the browser's own copy is still the latest.
  await cache.addAll(FILES.map((file) => new Request(file, { cache: 'no-cache' })));
}

// The copies that earlier workers made.
async function removeOld() {
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
}

const PATIENCE = 5000; // in ms; how long a file may take before the one from the copy is used instead
const giveUp = () => new Promise((_, reject) => {
  setTimeout(() => reject(new Error('The connection is too slow')), PATIENCE);
});

// The pages that were opened since this worker started, by id: { isCopy, isNewer, hasLoaded }
//   isCopy = whether it's from the copy. Its other files come from there too, so that none of them waits for a
//     connection again, and they're all from one version.
//   isNewer = whether the site gave it something that isn't in the copy, which can't be used for its scripts then
const pages = new Map();
// These have to be from the same version as the page. Without one, the page asks the player to refresh.
const VERSIONED = ['document', 'script', 'style'];

let isOutdated = false; // whether the site had something newer than the copy
function isSame(saved, response) {
  const tag = response.headers.get('etag');
  return Boolean(saved && tag) && tag === saved.headers.get('etag');
}

function open(id) {
  pages.set(id, { isCopy: false, isNewer: false, hasLoaded: false });
  return id;
}

// The file from the site, or else from the copy if the site takes too long and the page can go on with the copy.
async function choose(request, saved, page) {
  const latest = fetch(request);
  if (!saved) return latest;
  try {
    const response = await Promise.race([latest, giveUp()]);
    return page?.isCopy ? saved : response; // It may have gone on with the copy in the meantime.
  } catch {
    if (!VERSIONED.includes(request.destination)) return saved;
    // All that the page has so far has to be the same as in the copy.
    if (!page || page.isNewer) return latest;
    page.isCopy = true;
    return saved;
  }
}

async function respond(e, file) {
  const { request, clientId, resultingClientId } = e;
  const page = pages.get(request.mode === 'navigate' ? open(resultingClientId) : clientId);
  const saved = await caches.match(file, { cacheName: CACHE });
  if (saved && page?.isCopy) return saved;
  const response = await choose(request, saved, page);
  if (response !== saved && response.status === 200 && !isSame(saved, response)) {
    isOutdated = true;
    if (page && VERSIONED.includes(request.destination)) page.isNewer = true;
    // Some images only load after the page has.
    if (!page || page.hasLoaded) e.waitUntil(update());
  }
  return response;
}

// Makes the copy again, unless there's a newer worker, which makes its own. If that doesn't work out, this copy is
// still whole.
async function remake() {
  try {
    await registration.update();
    if (registration.installing || registration.waiting) return;
    await saveAll();
    isOutdated = false;
  } catch { /* There's no connection, or no room. The last copy stays. */ }
}
let updating = null; // One at a time.
function update() {
  updating ??= remake().finally(() => { updating = null; });
  return updating;
}

// Once a page has loaded, the copy is made again if there's something new. A page from the copy can't tell.
async function finish(id) {
  const page = pages.get(id);
  if (page) page.hasLoaded = true;
  if (isOutdated || page?.isCopy) await update();
}

addEventListener('install', (e) => e.waitUntil(saveAll().then(() => skipWaiting())));
addEventListener('activate', (e) => e.waitUntil(removeOld().then(() => clients.claim())));
addEventListener('message', (e) => {
  if (e.data === 'loaded') e.waitUntil(finish(e.source.id)); // from game.js
});
addEventListener('fetch', (e) => {
  const { request } = e;
  const { origin, pathname } = new URL(request.url);
  const file = pathname === '/index.html' ? '/' : pathname; // without ?date=
  // The browser handles everything else as usual, above all Google sign-in, under /__/auth/ and at other addresses.
  if (request.method !== 'GET' || origin !== location.origin || !FILES.includes(file)) return;
  e.respondWith(respond(e, file));
});
