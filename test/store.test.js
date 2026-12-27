const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');

const PATH = require.resolve('../public/js/store.js');
const KEY = 'save-the-date';

// Loads store.js as a page would, with these things saved in the browser.
function openStore(saved) {
  const items = new Map(saved === undefined ? [] : [[KEY, typeof saved === 'string' ? saved : JSON.stringify(saved)]]);
  globalThis.localStorage = {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
  };
  return reopenStore();
}
// Loads it again, as when the page is refreshed.
function reopenStore() {
  delete require.cache[PATH];
  return require(PATH);
}
const savedData = () => JSON.parse(localStorage.getItem(KEY));

const setToday = (y, m, d) => mock.timers.setTime(new Date(y, m - 1, d, 12).getTime());
const solvedOn = (on, { time = 60, hints = 0 } = {}) => ({ pieces: [], order: [3], elapsed: time, hints, done: true, first: { time, hints, on } });
const solved = solvedOn('2026-12-22');
// Unfinished puzzles used to be saved, and may still be there.
const unfinished = { ...solved, done: false, first: undefined };

// Every test starts at noon on December 22, 2026.
beforeEach(() => {
  mock.timers.enable({ apis: ['Date'] });
  setToday(2026, 12, 22);
});
afterEach(() => {
  mock.timers.reset();
  delete globalThis.localStorage;
  delete globalThis.sessionStorage;
});

test('dates turn into keys and back', () => {
  const Store = openStore();
  assert.equal(Store.today(), '2026-12-22');
  assert.equal(Store.keyFor(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(Store.keyFor(Store.dateFor('2024-02-29')), '2024-02-29');
});

test('shift moves over the ends of months and years, and the changes of the clock', () => {
  const Store = openStore();
  assert.equal(Store.shift('2026-12-31', 1), '2027-01-01');
  assert.equal(Store.shift('2024-03-01', -1), '2024-02-29');
  assert.equal(Store.shift('2026-03-08', 1), '2026-03-09');
  assert.equal(Store.shift('2026-11-01', 1), '2026-11-02');
});

test('puzzles are numbered the same in any year, with February 29 last', () => {
  const Store = openStore();
  const numbers = (year) => ['01-01', '02-28', '03-01', '07-04', '12-31'].map((day) => Store.numberFor(`${year}-${day}`));
  assert.deepEqual(numbers(2026), [1, 59, 60, 185, 365]);
  assert.deepEqual(numbers(2024), numbers(2026));
  assert.equal(Store.numberFor('2024-02-29'), 366);
  const all = Array.from({ length: 366 }, (_, i) => Store.numberFor(Store.shift('2024-01-01', i)));
  assert.equal(new Set(all).size, 366);
});

test('a solved puzzle is kept when the page is opened again', () => {
  openStore().setDay('2026-12-22', solved);
  assert.deepEqual(reopenStore().day('2026-12-22'), solved);
});

test('damaged data counts as nothing saved', () => {
  const Store = openStore('{oops');
  assert.equal(Store.day('2026-12-22'), undefined);
  assert.equal(Store.seenHelp, false);
  assert.deepEqual(Store.pending(), []);
});

test('data saved before a field was added still works', () => {
  const Store = openStore({ days: { '2026-12-22': solved } });
  assert.deepEqual(Store.pending(), []);
  assert.equal(Store.foundCount('2026-12-22'), 0);
  assert.deepEqual(Store.day('2026-12-22'), solved);
});

test('the game still works with storage turned off', () => {
  const off = () => { throw new Error('Storage is off'); };
  globalThis.localStorage = { getItem: off, setItem: off };
  const Store = reopenStore();
  Store.setDay('2026-12-22', solved);
  assert.deepEqual(Store.day('2026-12-22'), solved);
});

test('seeing the help is remembered', () => {
  openStore().seenHelp = true;
  assert.equal(reopenStore().seenHelp, true);
});

test('lastDate opens today when it is today’s puzzle', () => {
  const Store = openStore({ days: { '2025-12-22': solvedOn('2025-12-22') } });
  assert.equal(Store.lastDate('12-22'), '2026-12-22');
});

test('lastDate prefers the latest year that was solved', () => {
  const Store = openStore({ days: {
    '2023-07-04': solvedOn('2023-07-04'), '2024-07-04': solvedOn('2024-07-04'), '2025-07-04': unfinished,
  } });
  assert.equal(Store.lastDate('07-04'), '2024-07-04');
});

test('lastDate falls back to the last time the day came around', () => {
  const Store = openStore();
  assert.equal(Store.lastDate('12-21'), '2026-12-21');
  assert.equal(Store.lastDate('12-23'), '2025-12-23');
  assert.equal(Store.lastDate('02-29'), '2024-02-29');
});

test('streaks run up to today', () => {
  const Store = openStore();
  assert.deepEqual(Store.streaks(new Set()), { streak: 0, longest: 0 });
  assert.deepEqual(Store.streaks(new Set(['2026-12-20', '2026-12-21', '2026-12-22'])), { streak: 3, longest: 3 });
});

test('a streak lasts until today is over', () => {
  const Store = openStore();
  const solved = new Set(['2026-12-20', '2026-12-21']);
  assert.equal(Store.streaks(solved).streak, 2);
  setToday(2026, 12, 23);
  assert.deepEqual(Store.streaks(solved), { streak: 0, longest: 2 });
});

test('the longest streak can be an old one, over a new year', () => {
  const Store = openStore();
  const solved = new Set(['2025-12-30', '2025-12-31', '2026-01-01', '2026-12-22']);
  assert.deepEqual(Store.streaks(solved), { streak: 1, longest: 3 });
});

test('the same solution counts once, in any year', () => {
  const Store = openStore();
  Store.addSolution('2025-12-22', 'a');
  assert.equal(Store.foundCount('2026-12-22'), 1);
  Store.addSolution('2026-12-22', 'a');
  assert.equal(Store.foundCount('2026-12-22'), 1);
  Store.addSolution('2026-12-22', 'b');
  assert.equal(Store.foundCount('2024-12-22'), 2);
  assert.equal(Store.foundCount('2026-12-23'), 0);
});

test('solves wait to be uploaded, each of them once', () => {
  const Store = openStore();
  const solve = { key: '2026-12-22', board: 'a', daily: true };
  Store.queue(solve);
  Store.queue({ ...solve, daily: false });
  Store.queue({ ...solve, board: 'b' });
  assert.deepEqual(reopenStore().pending().map((s) => s.board), ['a', 'b']);
  assert.equal(savedData().pending.length, 2);
});

test('uploading a solve takes only that one out of the queue', () => {
  const Store = openStore();
  for (const board of ['a', 'b']) Store.queue({ key: '2026-12-22', board });
  Store.unqueue({ key: '2026-12-22', board: 'a' });
  assert.deepEqual(reopenStore().pending().map((s) => s.board), ['b']);
});

test('pending gives out a copy, so solves can be removed while going through it', () => {
  const Store = openStore();
  Store.queue({ key: '2026-12-22', board: 'a' });
  Store.pending().pop();
  assert.equal(Store.pending().length, 1);
});

// Closes the tab, which drops what the browser kept for it, and opens the game in a new one.
function reopenInNewTab() {
  delete globalThis.sessionStorage;
  return reopenStore();
}
function useSessionStorage() {
  const items = new Map();
  globalThis.sessionStorage = { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, String(value)) };
}
const solveToday = (Store) => { // without an account
  Store.addSolve({ dateKey: '2026-12-22', solvedOn: '2026-12-22', hints: 0 });
  Store.addSolution('2026-12-22', 'a');
  Store.queue({ key: '2026-12-22', board: 'a', daily: true });
  Store.setDay('2026-12-22', solvedOn('2026-12-22'));
};
const everything = (Store) => [Boolean(Store.day('2026-12-22')?.first), Store.foundCount('2026-12-22'), Store.pending().length, Store.solves.length];

test('a solve made while signed out lasts until the tab is closed', () => {
  const Store = openStore();
  useSessionStorage();
  Store.setSignedOut(true);
  solveToday(Store);
  assert.deepEqual(everything(Store), [true, 1, 1, 1]);
  assert.deepEqual(everything(reopenStore()), [true, 1, 1, 1], 'after a refresh');
  const reopened = reopenInNewTab();
  assert.deepEqual(everything(reopened), [false, 0, 0, 0]);
  assert.equal(reopened.day('2026-12-22'), undefined);
});

test('signing in before the tab is closed keeps the solve', () => {
  const Store = openStore();
  useSessionStorage();
  Store.setSignedOut(true);
  solveToday(Store);
  Store.setSignedOut(false);
  // From then on, the calendar has it from the account.
  assert.deepEqual(everything(Store), [true, 1, 1, 0]);
  assert.deepEqual(everything(reopenInNewTab()), [true, 1, 1, 0]);
});

test('signed-in solves outlast the tab, but not in the calendar', () => {
  const Store = openStore();
  useSessionStorage();
  solveToday(Store);
  Store.setSignedOut(false, 'ann');
  assert.deepEqual(everything(reopenInNewTab()), [true, 1, 1, 0]);
});

for (const next of [undefined, 'bob']) {
  test(`an account’s solves leave the browser with it, except to be sent later: then ${next ?? 'nobody'} signs in`, () => {
    const Store = openStore();
    useSessionStorage();
    solveToday(Store);
    Store.setSignedOut(false, 'ann');
    Store.setSignedOut(!next, next);
    assert.deepEqual(everything(Store), [false, 0, 1, 0]);
    assert.deepEqual(Store.pending().map(({ uid }) => uid), ['ann']);
    assert.deepEqual([savedData().days, savedData().found], [{}, {}]);
  });
}

test('solves made without an account stay when someone else’s leave', () => {
  const [mine, anns] = [solvedOn('2025-12-22'), solvedOn('2026-12-20')];
  anns.first.uid = 'ann';
  const Store = openStore({ days: { '2025-12-22': mine, '2026-12-20': anns }, found: { '12-22': ['a'], '12-20': ['b'] }, pending: [] });
  useSessionStorage();
  Store.setSignedOut(true);
  assert.deepEqual(savedData().days, { '2025-12-22': mine });
  assert.deepEqual(savedData().found, { '12-22': ['a'] });
});

test('solves saved before signed-out ones were dropped are still there', () => {
  const Store = openStore({ days: { '2026-12-20': solvedOn('2026-12-20') }, found: { '12-20': ['a'] }, pending: [{ key: '2026-12-20', board: 'a' }] });
  useSessionStorage();
  Store.setSignedOut(true);
  Store.setDay('2026-12-20', solvedOn('2026-12-20'));
  const reopened = reopenInNewTab();
  assert.ok(reopened.day('2026-12-20').done);
  assert.equal(reopened.foundCount('2026-12-20'), 1);
  assert.equal(reopened.pending().length, 1);
});

test('uploading takes a signed-out solve out of the queue too', () => {
  const Store = openStore();
  useSessionStorage();
  Store.setSignedOut(true);
  solveToday(Store);
  Store.unqueue({ key: '2026-12-22', board: 'a', daily: true });
  assert.deepEqual(Store.pending(), []);
});

test('solving a date again while signed out leaves the earlier solve once the tab is closed', () => {
  const Store = openStore();
  useSessionStorage();
  Store.setSignedOut(false);
  solveToday(Store);
  Store.setSignedOut(true);
  Store.addSolution('2026-12-22', 'b');
  Store.setDay('2026-12-22', { ...solved, elapsed: 20 });
  assert.equal(Store.day('2026-12-22').elapsed, 20);
  const reopened = reopenInNewTab();
  assert.deepEqual(reopened.day('2026-12-22'), solved);
  assert.equal(reopened.foundCount('2026-12-22'), 1);
});

test('tabs keep each other’s solves', () => {
  const one = openStore();
  const two = reopenStore();
  solveToday(one);
  two.setDay('2026-12-21', solvedOn('2026-12-21'));
  const reopened = reopenStore();
  assert.ok(reopened.day('2026-12-21').done);
  assert.deepEqual(reopened.day('2026-12-22'), solved);
  assert.equal(reopened.pending().length, 1);
});

test('a solve that was uploaded in one tab doesn’t come back from another', () => {
  const one = openStore();
  solveToday(one);
  const two = reopenStore();
  one.unqueue(one.pending()[0]);
  two.setDay('2026-12-21', solvedOn('2026-12-21'));
  assert.deepEqual(reopenStore().pending(), []);
});

test('signing in while the browser is out of space keeps the solve for the tab', () => {
  let Store = openStore();
  useSessionStorage();
  Store.setSignedOut(true);
  solveToday(Store);
  const { setItem } = localStorage;
  localStorage.setItem = () => { throw new Error('full'); };
  Store.setSignedOut(false);
  assert.deepEqual(everything(Store), [true, 1, 1, 1]);
  Store = reopenStore();
  assert.deepEqual(everything(Store), [true, 1, 1, 1], 'after a refresh');
  localStorage.setItem = setItem;
  Store.setSignedOut(false);
  assert.deepEqual(everything(reopenInNewTab()), [true, 1, 1, 0]);
});

test('the day’s result waits next to the same board found with hints', () => {
  const Store = openStore();
  const solve = { key: '2026-12-22', board: 'a' };
  Store.queue({ ...solve, daily: false, hints: 2 });
  Store.queue({ ...solve, daily: true, hints: 0 });
  Store.queue({ ...solve, daily: false, hints: 0 });
  assert.deepEqual(Store.pending().map(({ daily }) => daily), [false, true]);
  Store.unqueue({ ...solve, daily: false });
  assert.deepEqual(Store.pending().map(({ daily }) => daily), [true]);
});

test('the first solve without hints takes the place of one with hints', () => {
  const Store = openStore();
  Store.setDay('2026-12-22', solvedOn('2026-12-22', { hints: 2 }));
  Store.setDay('2026-12-22', solvedOn('2026-12-22', { time: 50 }));
  Store.setDay('2026-12-22', solvedOn('2026-12-22', { time: 10, hints: 1 }));
  assert.deepEqual(Store.day('2026-12-22').first, { time: 50, hints: 0, on: '2026-12-22' });
});
