// Runs the page's own scripts for the tests, with stand-ins for the page, the browser, and Firebase.
// It only has what those scripts use. Nothing here reaches a real account.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUBLIC = path.join(__dirname, '../public');
// The page's own scripts, in the order that it loads them, without what draws the scene.
const IN_SCENE = ['shapes', 'layout', 'paints', 'lighting', 'rendering', 'camera', 'flatRendering', 'flatCamera', 'resetKey', 'motion', 'crossing', 'scene'];
const SCRIPTS = [...fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').matchAll(/<script src="js\/(\w+)\.js"/g)]
  .map(([, name]) => name).filter((name) => !IN_SCENE.includes(name));
const scriptsWithout = (...names) => SCRIPTS.filter((name) => !names.includes(name));

const DIALOGS = ['help', 'hint-prompt', 'results', 'stats', 'login', 'profile', 'settings', 'archive'];

// Lets everything that's waiting for an answer go on.
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(setImmediate); };

function createDocument() {
  const document = { activeElement: null, hidden: false };
  class Element {
    constructor() {
      Object.assign(this, { children: [], dataset: {}, attributes: {}, listeners: {} });
      Object.assign(this, { hidden: false, open: false, own: '', offsetHeight: 0 });
      this.style = { setProperty(name, value) { this[name] = value; } };
      const names = new Set();
      this.names = names;
      this.classList = {
        add: (name) => names.add(name), remove: (name) => names.delete(name), contains: (name) => names.has(name),
        toggle: (name, on = !names.has(name)) => { if (on) names.add(name); else names.delete(name); },
      };
    }

    get className() { return [...this.names].join(' '); }
    set className(value) {
      this.names.clear();
      value.split(' ').filter(Boolean).forEach((name) => this.names.add(name));
    }

    get textContent() { return this.own + this.children.map((child) => child.textContent).join(''); }
    set textContent(value) { this.replaceChildren(); this.own = String(value); }
    append(child) { this.children.push(child); child.onload?.(); }
    replaceChildren() {
      if (this.children.includes(document.activeElement)) document.activeElement = null;
      this.children = [];
      this.own = '';
    }

    contains(other) { return this === other || this.children.some((child) => child.contains(other)); }
    // Only takes a class, and only looks at the element's own children.
    querySelector(selector) {
      return this.children.find((child) => child.classList.contains(selector.slice(1))) ?? null;
    }

    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
    click() { this.listeners.click?.forEach((listener) => listener({ target: this })); }
    focus() { document.activeElement = this; }
    scrollIntoView() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0 }; }
    showModal() { this.open = true; }
    close() {
      if (!this.open) return;
      this.open = false;
      this.listeners.close?.forEach((listener) => listener({ target: this }));
    }
  }
  const byId = new Map();
  document.getElementById = (id) => byId.get(id) ?? byId.set(id, new Element()).get(id);
  document.createElement = () => new Element();
  const dialogs = () => DIALOGS.map(document.getElementById);
  document.querySelector = (selector) => {
    if (selector === 'dialog[open]') return dialogs().find(({ open }) => open) ?? null;
    return new Element();
  };
  document.querySelectorAll = (selector) => {
    if (!selector.startsWith('dialog')) return [];
    return dialogs().filter(({ open }) => open || selector === 'dialog');
  };
  document.listeners = {};
  document.addEventListener = Element.prototype.addEventListener;
  document.documentElement = new Element();
  document.head = new Element();
  document.body = new Element();
  return document;
}

// An account's records, which can be added but never changed, as in firestore.rules, except that a day's result can
// be replaced by a faster one.
function createFirebase() {
  const records = new Map(); // by path
  const server = { records, online: true, refuses: null, hold: null, user: null, isSlow: false, isBlocked: false, reads: 0 };
  // `refuses` is a part of the paths that can't be added to. `isSlow` leaves out who's signed in, until signIn.
  // `isBlocked` keeps Firebase's own scripts from loading.
  const reach = async () => {
    await server.hold;
    if (!server.online) throw Object.assign(new Error('offline'), { code: 'unavailable' });
  };
  const stamp = (date) => ({ toMillis: () => date.getTime() });
  const snapshot = (data, id) => ({ id, exists: Boolean(data), data: () => data, metadata: { hasPendingWrites: false } });
  // The records right in a collection, with a query's `where` and `orderBy`. `reads` counts what Firestore would charge.
  const query = (at, isWanted, field) => ({
    where: (name, operator, value) => {
      // Dates are compared as times, and text as it is.
      const passes = (data) => {
        const [a, b] = value.getTime ? [data[name]?.toMillis(), value.getTime()] : [data[name], value];
        return operator === '>=' ? a >= b : operator === '<=' && a <= b;
      };
      return query(at, (data) => isWanted(data) && passes(data), field);
    },
    orderBy: (name) => query(at, isWanted, name),
    get: async ({ source } = {}) => {
      const isIn = (key) => key.startsWith(`${at}/`) && !key.slice(at.length + 1).includes('/');
      const found = [...records].filter(([key, data]) => isIn(key) && isWanted(data));
      if (!server.online && source !== 'server') return { docs: [] }; // Firestore does this, instead of failing.
      await reach();
      server.reads += Math.max(1, found.length);
      return {
        docs: found.sort(([, a], [, b]) => (a[field] < b[field] ? -1 : 1))
          .map(([key, data]) => snapshot(data, key.slice(at.length + 1))),
      };
    },
  });
  const collection = (at) => ({
    doc: (id) => ({
      collection: (name) => collection(`${at}/${id}/${name}`),
      get: async () => {
        await reach();
        return snapshot(records.get(`${at}/${id}`));
      },
      set: async (data) => {
        await reach();
        const saved = records.get(`${at}/${id}`);
        const isFaster = at.endsWith('/dailyResults') && data.durationMs < saved?.durationMs;
        if ((saved && !isFaster) || (server.refuses && at.includes(server.refuses))) throw new Error('permission-denied');
        records.set(`${at}/${id}`, { ...data, completedAt: stamp(new Date()) });
      },
    }),
    ...query(at, () => true),
  });
  let tell; // the page who's signed in
  server.signIn = async (uid) => {
    server.user = uid ? { uid, displayName: uid } : null;
    tell(server.user);
    await settle();
  };
  const auth = () => ({
    onAuthStateChanged(listener) {
      tell = listener;
      if (!server.isSlow) listener(server.user);
    },
  });
  const firestore = Object.assign(() => ({ collection }), { FieldValue: { serverTimestamp: () => null } });
  server.firebase = { initializeApp() {}, firestore, auth };
  return server;
}

const createStorage = () => {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) };
};
const runScripts = (context, names) => {
  for (const name of names) {
    const code = fs.readFileSync(path.join(PUBLIC, 'js', `${name}.js`), 'utf8');
    vm.runInContext(code, context, { filename: `${name}.js` });
  }
};

// Runs some of the page's scripts by themselves, with three.js and as little else as they need, on a tall screen unless
// `standIns` says otherwise. Returns everything they share.
function runAlone(names, standIns = {}) {
  const context = vm.createContext({ matchMedia: () => ({ matches: false }), Settings: { calm: false }, ...standIns });
  context.window = context; // where three.min.js puts THREE
  vm.runInContext(fs.readFileSync(path.join(PUBLIC, 'vendor/three.min.js'), 'utf8'), context);
  runScripts(context, ['puzzle', 'shapes', ...names]);
  return { ...context, Puzzle: vm.runInContext('Puzzle', context) };
}

// Opens the page. `date` is the puzzle's, such as '2026-12-22'. `before` is the page this one is a refresh of.
async function openPage({ date, before }) {
  const document = createDocument();
  const server = before?.server ?? createFirebase();
  const storages = before?.storages ?? { localStorage: createStorage(), sessionStorage: createStorage() };
  const listeners = {};
  const fire = async (type) => {
    listeners[type]?.forEach((listener) => listener());
    await settle();
  };
  const visualViewport = { scale: 1, addEventListener() {} };
  document.head.append = (script) => (server.isBlocked ? script.onerror() : script.onload());
  const timers = []; // { run, delay }, which only run when a test does it
  const context = vm.createContext({
    document, firebase: server.firebase, location: { protocol: 'https:', hostname: 'test' }, navigator: {},
    ...storages, matchMedia: () => ({ matches: false }), visualViewport,
    getComputedStyle: ({ style }) => ({ getPropertyValue: (name) => style[name] ?? '' }),
    addEventListener: (type, listener) => { (listeners[type] ??= []).push(listener); },
    Settings: { dark: false, calm: true, colorsOf: () => ({}) }, console: { warn() {} },
    Date, structuredClone,
    setTimeout: (run, delay) => timers.push({ run, delay }),
    clearTimeout: (id) => { if (id) timers[id - 1].isCleared = true; },
  });
  runScripts(context, scriptsWithout('settings', 'dialogs', 'hintPrompt', 'input', 'game'));
  const page = vm.runInContext(`({
    Puzzle, Store, Account, SavedHistory, Rules, createProfileMotion, createCalendar, createProfile, createArchive, createResults,
    createMoves,
  })`, context);
  await fire('load');

  const $ = document.getElementById;
  for (const id of ['month-key', 'day-bubble', 'results-bubble']) $(id).hidden = true; // as in index.html
  const [, month, day] = date.split('-').map(Number);
  const state = {
    key: date, month: month - 1, day, game: page.Rules.blank(), playing: true, selected: -1, drag: null, carried: null,
  };
  const dialogs = { open: (id) => { for (const other of DIALOGS) $(other).open = other === id; } };
  const motion = page.createProfileMotion();
  const calendar = page.createCalendar(state, motion);
  const profile = page.createProfile(state, dialogs, calendar, motion);
  const played = []; // the dates picked in the archive
  const archive = page.createArchive(state, dialogs, calendar, (key) => played.push(key));
  const results = page.createResults(state, dialogs, profile, motion);
  const view = { sync() {}, showGhost() {}, setView: () => 0 };
  const moves = page.createMoves(state, view, { tick() {}, restart() {} }, () => {});
  moves.begin(state.game);

  // Plays one of the date's solutions, from its place in the list.
  async function play(index, { hints = 0, time = 60 } = {}) {
    if (state.game.done) moves.resetGame();
    Object.assign(state.game, { hints, elapsed: time });
    const owners = page.Puzzle.listSolutions(state.month, state.day)[index];
    page.Puzzle.locate(owners).forEach(({ o, at }, piece) => {
      state.game.pieces[piece].o = o;
      moves.put(piece, at);
    });
    await settle();
  }
  return { ...page, $, document, server, storages, timers, fire, state, moves, profile, archive, played, results, play };
}

// Opens the whole game, with game.js, but without the 3D scene or accounts, in a tab of its own.
// `localStorage` is what it shares with the other tabs. `clock.now` is the time, in ms.
// With a `server` from createFirebase, it has accounts after all, once its `load` event is fired.
function openGame({ clock, localStorage = createStorage(), server }) {
  const document = createDocument();
  const listeners = {};
  let tick;
  let state;
  let view;
  let moves;
  let hintPrompt;
  const context = vm.createContext({
    document, localStorage, sessionStorage: createStorage(), location: { protocol: server ? 'https:' : 'file:', hostname: '', search: '' }, navigator: {},
    firebase: server?.firebase,
    requestAnimationFrame() {}, cancelAnimationFrame() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), visualViewport: { scale: 1, addEventListener() {} },
    console, structuredClone, URLSearchParams,
    addEventListener: (type, listener) => { (listeners[type] ??= []).push(listener); },
    Date: class extends Date { constructor(...parts) { super(...(parts.length ? parts : [clock.now])); } },
    performance: { now: () => clock.now },
    setInterval: (listener) => { tick = listener; }, setTimeout() {}, clearTimeout() {},
    THREE: {}, Shapes: {}, Sun: {},
    createLayout() {}, createPaints() {}, createRendering() {}, createCamera() {},
    createFlatRendering() {}, createFlatCamera() {}, createResetKey() {}, createMotion() {}, createCrossing() {},
    createScene: () => new Proxy({ isCrossing: false }, { get: (its, name) => its[name] ?? (() => 0) }),
    // What game.js makes for itself.
    createInput: (...parts) => { [state, view, moves, , hintPrompt] = parts; },
  });
  runScripts(context, scriptsWithout('input'));
  const { Puzzle, Settings } = vm.runInContext('({ Puzzle, Settings })', context);
  document.getElementById('help').open = false;
  return {
    $: document.getElementById, state, view, moves, hintPrompt, Settings, localStorage, tick: () => tick(),
    // Passes some time with the page open.
    wait(seconds) {
      for (let i = 0; i < seconds * 4; i++) {
        clock.now += 250;
        tick();
      }
    },
    setHidden(value) {
      document.hidden = value;
      document.listeners.visibilitychange.forEach((listener) => listener());
    },
    fire: (type) => listeners[type]?.forEach((listener) => listener()),
    // Places the first pieces of the date's first solution, up to this many.
    place(count) {
      const placements = Puzzle.locate(Puzzle.listSolutions(state.month, state.day)[0]);
      placements.slice(0, count).forEach(({ o, at }, piece) => {
        if (state.game.pieces[piece].at) return;
        state.game.pieces[piece].o = o;
        moves.put(piece, at);
      });
    },
  };
}

module.exports = { openPage, openGame, runAlone, createFirebase, settle };
