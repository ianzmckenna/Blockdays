const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.Dates = require('../public/js/dates.js');
const Records = require('../public/js/records.js');

const KEY = '2026-12-22';
const onTheDay = { dateKey: KEY, solvedOn: KEY };
const later = { dateKey: KEY, solvedOn: '2026-12-25' };
const withHints = (record) => ({ ...record, hints: 2 });

test('records are found by their day, in any year', () => {
  const records = [{ dateKey: '2025-12-22' }, { dateKey: '2026-12-21' }, { dateKey: '2026-12-22' }];
  assert.deepEqual(Records.onDay(records, '12-22'), [records[0], records[2]]);
});

test('older records are on time by when they were saved', () => {
  const savedAt = (...parts) => ({ dateKey: KEY, completedAt: new Date(...parts).getTime() });
  assert.ok(Records.isOnTime(onTheDay));
  assert.ok(!Records.isOnTime(later));
  assert.ok(Records.isOnTime(savedAt(2026, 11, 22, 23)));
  assert.ok(!Records.isOnTime(savedAt(2026, 11, 23, 1)));
  assert.ok(!Records.isOnTime({ dateKey: KEY }));
});

test('when a puzzle was solved only has the moment if it was saved on the same date', () => {
  const saved = new Date(2026, 11, 25, 8, 14);
  const completedAt = saved.getTime();
  assert.deepEqual(Records.whenSolved({ ...later, completedAt }), { on: '2026-12-25', at: saved });
  assert.deepEqual(Records.whenSolved({ ...onTheDay, completedAt }), { on: KEY, at: null });
  assert.deepEqual(Records.whenSolved({ dateKey: KEY, completedAt }), { on: '2026-12-25', at: saved });
  assert.deepEqual(Records.whenSolved({ dateKey: KEY, completedAt }, true), { on: KEY, at: null });
  // Ones that are still to be sent have a time that's later than any other.
  const unsent = { dateKey: KEY, completedAt: Number.MAX_SAFE_INTEGER };
  assert.deepEqual(Records.whenSolved({ ...unsent, solvedOn: KEY }), { on: KEY, at: null });
  assert.deepEqual(Records.whenSolved(unsent), { on: null, at: null });
});

test('the best time is in seconds, and leaves out records without one', () => {
  assert.equal(Records.bestTime([{ durationMs: 90000 }, { durationMs: 61500 }, {}, { durationMs: 0 }]), 61.5);
  assert.equal(Records.bestTime([{}]), null);
  assert.equal(Records.bestTime([]), null);
});

test('a day looks like the best of its solutions', () => {
  const look = (...records) => Records.lookOfDay(records, false);
  assert.equal(look(), '');
  assert.equal(look(withHints(later)), 'beaten');
  assert.equal(look(later), 'beaten hintless');
  assert.equal(look(withHints(onTheDay)), 'beaten on-time');
  // Both, but not with the same solution.
  assert.equal(look(withHints(onTheDay), later), 'beaten hintless on-time');
  assert.equal(look(withHints(later), onTheDay), 'beaten hintless on-time starred');
  assert.equal(Records.lookOfDay([], true), 'beaten hintless on-time starred');
});

test('a solution’s badge only stays empty with hints on another day', () => {
  assert.equal(Records.lookOfSolution(1, false), '');
  assert.equal(Records.lookOfSolution(1, true), 'beaten on-time');
  assert.equal(Records.lookOfSolution(0, false), 'beaten hintless');
  assert.equal(Records.lookOfSolution(0, true), 'beaten hintless on-time starred');
});

test('every look has a text', () => {
  const looks = [[], [later], [withHints(later)], [onTheDay], [withHints(onTheDay)], [withHints(onTheDay), later]]
    .map((records) => Records.lookOfDay(records, false));
  for (const look of looks) assert.ok(Records.LOOK_TEXTS[look], look);
});
