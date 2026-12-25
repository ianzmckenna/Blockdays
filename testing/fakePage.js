// Runs the page's own scripts for the tests, with stand-ins for the page, the browser, and Firebase.
// It only has what those scripts use. Nothing here reaches a real account.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const JS = path.join(__dirname, '../public/js');
const SCRIPTS = ['puzzle', 'store', 'account', 'rules', 'page', 'board', 'calendars', 'results', 'profileMotion', 'profile', 'moves'];

// Lets everything that's waiting for an answer go on.
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(setImmediate); };

function createDocument() {
  const document = { activeElement: null, hidden: false };
  class Element {
    constructor() {
      Object.assign(this, { children: [], dataset: {}, attributes: {}, listeners: {}, hidden: false, open: false, own: '', offsetHeight: 0 });
      this.style = { setProperty(name, value) { this[name] = value; } };
      const names = this.names = new Set();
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
    querySelector(selector) { return this.children.find((child) => child.classList.contains(selector.slice(1))) ?? null; }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
    click() { this.listeners.click?.forEach((listener) => listener({ target: this })); }
    focus() { document.activeElement = this; }
    scrollIntoView() {}
  }
  const byId = new Map();
  document.getElementById = (id) => byId.get(id) ?? byId.set(id, new Element()).get(id);
  document.createElement = () => new Element();
  document.querySelector = (selector) => (selector === 'dialog[open]' ? null : new Element());
  document.head = new Element();
  document.body = new Element();
  return document;
}

// An account's records, which can be added but never changed, as in firestore.rules.
function createFirebase() {
  const records = new Map(); // by path
  const server = { records, online: true, refuses: null, hold: null, user: null }; // `refuses` is a part of the paths that can't be added to
  const reach = async () => {
    await server.hold;
    if (!server.online) throw Object.assign(new Error('offline'), { code: 'unavailable' });
  };
  const stamp = (date) => ({ toDate: () => date, toMillis: () => date.getTime() });
  const snapshot = (data) => ({ exists: Boolean(data), data: () => data });
  const collection = (at) => ({
    doc: (id) => ({
      collection: (name) => collection(`${at}/${id}/${name}`),
      get: async () => { await reach(); return snapshot(records.get(`${at}/${id}`)); },
      set: async (data) => {
        await reach();
        if (records.has(`${at}/${id}`) || (server.refuses && at.includes(server.refuses))) throw new Error('permission-denied');
        records.set(`${at}/${id}`, { ...data, completedAt: stamp(new Date()) });
      },
    }),
    orderBy: (field) => ({
      get: async ({ source } = {}) => {
        const found = [...records].filter(([key]) => key.startsWith(`${at}/`) && !key.slice(at.length + 1).includes('/')).map(([, data]) => data);
        if (!server.online && source !== 'server') return { docs: [] }; // Firestore does this, instead of failing.
        await reach();
        return { docs: found.sort((a, b) => (a[field] < b[field] ? -1 : 1)).map(snapshot) };
      },
    }),
  });
  let tell;
  server.signIn = async (uid) => { server.user = uid ? { uid, displayName: uid } : null; tell(server.user); await settle(); };
  const firestore = Object.assign(() => ({ collection }), { FieldValue: { serverTimestamp: () => null } });
  server.firebase = { initializeApp() {}, firestore, auth: () => ({ onAuthStateChanged: (listener) => { tell = listener; listener(server.user); } }) };
  return server;
}

// Opens the page. `date` is the puzzle's, such as '2026-12-22'. `before` is the page this one is a refresh of.
async function openPage({ date, before }) {
  const document = createDocument();
  const server = before?.server ?? createFirebase();
  const storage = () => {
    const items = new Map();
    return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) };
  };
  const storages = before?.storages ?? { localStorage: storage(), sessionStorage: storage() };
  const listeners = {};
  const fire = async (type) => { listeners[type]?.forEach((listener) => listener()); await settle(); };
  const timers = []; // { run, delay }, which only run when a test does it
  const context = vm.createContext({
    document, firebase: server.firebase, location: { protocol: 'https:', hostname: 'test' }, navigator: {},
    ...storages, matchMedia: () => ({ matches: false }),
    addEventListener: (type, listener) => { (listeners[type] ??= []).push(listener); },
    Settings: { dark: false, calm: true, colorsOf: () => ({}) }, Image: class {}, console: { warn() {} },
    Date, structuredClone, setTimeout: (run, delay) => timers.push({ run, delay }), clearTimeout: (id) => { if (id) timers[id - 1].isCleared = true; },
  });
  for (const name of SCRIPTS) vm.runInContext(fs.readFileSync(path.join(JS, `${name}.js`), 'utf8'), context, { filename: `${name}.js` });
  const page = vm.runInContext('({ Puzzle, Store, Account, Rules, createProfile, createResults, createMoves })', context);
  await fire('load');

  const $ = document.getElementById;
  $('month-key').hidden = true; // as in index.html
  const [, month, day] = date.split('-').map(Number);
  const state = { key: date, month: month - 1, day, game: page.Rules.blank(), playing: true, selected: -1, drag: null, carried: null };
  const dialogs = { open: (id) => { for (const other of ['profile', 'results', 'stats']) $(other).open = other === id; } };
  const profile = page.createProfile(state, dialogs);
  const results = page.createResults(state, dialogs, profile);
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
  return { ...page, $, document, server, storages, timers, fire, state, moves, profile, results, play };
}

module.exports = { openPage, settle };
