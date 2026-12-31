const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUBLIC = path.join(__dirname, '../public');
const SITE = 'https://www.blockdays.net';
const read = (file) => fs.readFileSync(path.join(PUBLIC, file), 'utf8');

// Runs sw.js with a stand-in for the browser's cache, and for the site, which answers with `site.version`.
// `site.broken` has the files that can't be reached, `site.stuck` the ones that never arrive, and `site.changed` the
// versions of single files. `site.hasNewWorker` is whether there's a newer sw.js.
function createWorker() {
  const listeners = {};
  const saved = new Map(); // this worker's copy, by path
  const stores = new Map(); // every copy, by name
  const site = { online: true, slow: false, broken: [], stuck: [], changed: {}, status: 200, version: 'first', hasNewWorker: false };
  const pathOf = (request) => new URL(request.url ?? request, SITE).pathname;
  const answer = (request) => {
    if (!site.online || site.broken.includes(pathOf(request))) throw new TypeError('Failed to fetch');
    const { status } = site;
    const version = site.changed[pathOf(request)] ?? site.version;
    return { status, version, headers: new Map([['etag', version]]) };
  };
  const cache = {
    // As in a browser, one that fails leaves everything as it was.
    addAll: async (requests) => {
      const answers = await Promise.all(requests.map((request) => [pathOf(request), answer(request)]));
      if (site.status !== 200) throw new TypeError('Bad status');
      answers.forEach(([file, response]) => saved.set(file, response));
    },
  };
  const registration = {
    installing: null, waiting: null,
    update: () => {
      if (!site.online) return Promise.reject(new TypeError('Failed to fetch'));
      if (site.hasNewWorker) registration.installing = {};
      return Promise.resolve();
    },
  };
  const context = vm.createContext({
    URL, location: new URL(`${SITE}/sw.js`), setTimeout: setImmediate,
    fetch: (request) => new Promise((resolve) => {
      if (!site.slow && !site.stuck.includes(pathOf(request))) resolve(answer(request));
    }),
    Request: class { constructor(file) { this.url = SITE + file; } },
    registration,
    caches: {
      open: (name) => { stores.set(name, cache); return cache; },
      match: (request) => saved.get(pathOf(request)),
      keys: () => Promise.resolve([...stores.keys()]),
      delete: (name) => Promise.resolve(stores.delete(name)),
    },
    clients: { claim: async () => {} }, skipWaiting: async () => {},
    addEventListener: (type, listener) => { listeners[type] = listener; },
  });
  vm.runInContext(read('sw.js'), context);

  // Resolves to the worker's answer, or to null if it leaves the request to the browser.
  async function send(type, event = {}) {
    const waits = [];
    let response = null;
    listeners[type]({ ...event, waitUntil: (wait) => waits.push(wait), respondWith: (value) => { response = value; } });
    const answered = await response;
    await Promise.all(waits);
    return answered;
  }
  // Opens a page, which is a refresh of the page `from` if there is one.
  const open = (page, { address = '/', from = '' } = {}) => send('fetch', {
    request: { url: SITE + address, method: 'GET', mode: 'navigate', destination: 'document' }, clientId: from, resultingClientId: page,
  });
  // Gets a file for an open page.
  const get = (page, address, { method = 'GET', destination = 'script' } = {}) => send('fetch', {
    request: { url: new URL(address, SITE).href, method, mode: 'no-cors', destination }, clientId: page, resultingClientId: '',
  });
  const finish = (page) => send('message', { data: 'loaded', source: { id: page } });
  const versions = () => [...new Set([...saved.values()].map(({ version }) => version))];
  return { send, open, get, finish, versions, saved, stores, site };
}

// One that's missing would only be noticed without a connection.
test('sw.js keeps every file that the game needs, and no others', async () => {
  const { send, saved } = createWorker();
  await send('install');
  const NOT_NEEDED = /^(admin\/|icons\/|(index\.html|sw\.js|robots\.txt|sitemap\.xml|preview\.png|apple-touch-icon\.png)$)/;
  const files = fs.readdirSync(PUBLIC, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(PUBLIC, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .filter((file) => !NOT_NEEDED.test(file));
  assert.deepEqual([...saved.keys()].sort(), ['/', ...files.map((file) => `/${file}`)].sort());
});

test('the latest version comes from the site, and is what opens offline after that', async () => {
  const { send, open, get, finish, versions, site } = createWorker();
  await send('install');
  site.version = 'second';
  assert.equal((await open('a')).version, 'second');
  assert.equal((await get('a', '/js/game.js')).version, 'second');
  await finish('a');
  assert.deepEqual(versions(), ['second']);
  site.online = false;
  assert.equal((await open('b', { address: '/?date=2026-07-04' })).version, 'second');
  assert.equal((await get('b', '/js/game.js')).version, 'second');
  assert.equal((await open('c', { address: '/index.html?date=2026-07-05' })).version, 'second');
});

test('a page that stops loading partway leaves the copy as it was', async () => {
  const { send, open, get, finish, versions, site } = createWorker();
  await send('install');
  site.version = 'second';
  await open('a');
  await get('a', '/js/store.js');
  assert.deepEqual(versions(), ['first']);
  site.broken = ['/js/moves.js']; // Now it can't get everything.
  await finish('a');
  assert.deepEqual(versions(), ['first']);
  site.broken = [];
  await finish('a');
  assert.deepEqual(versions(), ['second']);
});

test('a page from the site never gets scripts or styles from the copy, but does get images', async () => {
  const { send, open, get, site } = createWorker();
  await send('install');
  site.version = 'second';
  await open('a');
  site.online = false;
  await assert.rejects(get('a', '/js/moves.js'));
  await assert.rejects(get('a', '/style.css', { destination: 'style' }));
  assert.equal((await get('a', '/pieces/red.png', { destination: 'image' })).version, 'first');
});

test('refreshing a page from the copy asks the site again', async () => {
  const { send, open, get, site } = createWorker();
  await send('install');
  site.online = false;
  assert.equal((await open('a')).version, 'first');
  Object.assign(site, { online: true, version: 'second' });
  assert.equal((await get('a', '/js/game.js')).version, 'first');
  assert.equal((await open('b', { from: 'a' })).version, 'second');
  assert.equal((await get('b', '/js/game.js')).version, 'second');
});

test('with a very slow connection, the copy opens instead, and is updated for the next time', async () => {
  const { send, open, get, finish, versions, site } = createWorker();
  await send('install');
  Object.assign(site, { slow: true, version: 'second' });
  assert.equal((await open('a')).version, 'first');
  assert.equal((await get('a', '/js/game.js')).version, 'first');
  await finish('a');
  assert.deepEqual(versions(), ['second']);
});

test('an error from the site is never kept', async () => {
  const { send, open, finish, versions, site } = createWorker();
  await send('install');
  Object.assign(site, { status: 503, version: 'error' });
  assert.equal((await open('a')).version, 'error');
  await finish('a');
  assert.deepEqual(versions(), ['first']);
});

// Answering these would break signing in, or give the game in place of something else.
test('sign-in, other addresses and everything that isn’t part of the game are left to the browser', async () => {
  const { send, open, get } = createWorker();
  await send('install');
  for (const address of ['/__/auth/handler?apiKey=1', '/__/auth/iframe', '/robots.txt', '/another-page']) {
    assert.equal(await open('a', { address }), null, address);
  }
  for (const address of [
    '/admin/panel.js', 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js', 'https://firestore.googleapis.com/',
  ]) assert.equal(await get('a', address), null, address);
  assert.equal(await get('a', '/', { method: 'POST' }), null);
});

test('the copies of earlier workers are removed', async () => {
  const { send, stores } = createWorker();
  await send('install');
  const [current] = stores.keys();
  stores.set('blockdays / /js/old.js', {});
  await send('activate');
  assert.deepEqual([...stores.keys()], [current]);
});

// This one doesn't know about any new files, so its copy of the new page might not work.
test('a worker leaves its copy alone once there’s a newer one', async () => {
  const { send, open, finish, versions, site } = createWorker();
  await send('install');
  Object.assign(site, { version: 'second', hasNewWorker: true });
  await open('a');
  await finish('a');
  assert.deepEqual(versions(), ['first']);
});

test('an image that only loads after the page still updates the copy', async () => {
  const { send, open, get, finish, saved, site } = createWorker();
  await send('install');
  site.changed['/pieces/red.png'] = 'second';
  await open('a');
  await finish('a');
  assert.equal(saved.get('/pieces/red.png').version, 'first');
  assert.equal((await get('a', '/pieces/red.png', { destination: 'image' })).version, 'second');
  assert.equal(saved.get('/pieces/red.png').version, 'second');
});

test('a page goes on with the copy if its scripts get stuck, as long as all it has is the same', async () => {
  const { send, open, get, site } = createWorker();
  await send('install');
  site.stuck = ['/js/moves.js'];
  await open('a');
  await get('a', '/js/store.js');
  assert.equal((await get('a', '/js/moves.js')).version, 'first');
  site.version = 'second'; // Whatever it asks for after that is from the copy too.
  assert.equal((await get('a', '/js/game.js')).version, 'first');
});

test('a page that has a newer script waits for the rest, instead of mixing in the copy', async () => {
  const { send, open, get, site } = createWorker();
  await send('install');
  site.changed['/js/store.js'] = 'second';
  await open('a');
  await get('a', '/js/store.js');
  site.stuck = ['/js/moves.js'];
  const wait = new Promise((resolve) => { setTimeout(resolve, 50, 'still waiting'); });
  assert.equal(await Promise.race([get('a', '/js/moves.js'), wait]), 'still waiting');
  site.stuck = [];
  site.broken = ['/js/moves.js'];
  await assert.rejects(get('a', '/js/moves.js'));
});

test('the manifest’s icons are there, in the sizes it says', () => {
  const { icons } = JSON.parse(read('manifest.webmanifest'));
  assert.equal(icons.length, 3);
  for (const { src, sizes } of icons) {
    const image = fs.readFileSync(path.join(PUBLIC, src));
    assert.equal(`${image.readUInt32BE(16)}x${image.readUInt32BE(20)}`, sizes, src);
  }
});

test('search engines are given one address everywhere', () => {
  assert.ok(read('index.html').includes(`<link rel="canonical" href="${SITE}/">`));
  assert.ok(read('sitemap.xml').includes(`<loc>${SITE}/</loc>`));
  assert.ok(read('robots.txt').includes(`Sitemap: ${SITE}/sitemap.xml`));
});
