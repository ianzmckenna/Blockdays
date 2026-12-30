const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const Dates = require('../public/js/dates.js');

// Every test starts at noon on December 22, 2026.
beforeEach(() => mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 22, 12) }));
afterEach(() => mock.timers.reset());

test('dates turn into keys and back', () => {
  assert.equal(Dates.today(), '2026-12-22');
  assert.equal(Dates.keyFor(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(Dates.keyFor(Dates.dateFor('2024-02-29')), '2024-02-29');
});

test('shift moves over the ends of months and years, and the changes of the clock', () => {
  assert.equal(Dates.shift('2026-12-31', 1), '2027-01-01');
  assert.equal(Dates.shift('2024-03-01', -1), '2024-02-29');
  assert.equal(Dates.shift('2026-03-08', 1), '2026-03-09');
  assert.equal(Dates.shift('2026-11-01', 1), '2026-11-02');
});

test('only dates that exist are real', () => {
  assert.ok(Dates.isReal('2024-02-29'));
  assert.ok(!Dates.isReal('2026-02-29'));
  assert.ok(!Dates.isReal('2026-13-01'));
  assert.ok(!Dates.isReal('2026-06-31'));
});

test('a date’s day counts months from 0, as the puzzle does', () => {
  assert.equal(Dates.dayOf('2026-12-22'), '12-22');
  assert.deepEqual(Dates.monthAndDay('12-22'), { month: 11, day: 22 });
  assert.deepEqual(Dates.monthAndDay('01-05'), { month: 0, day: 5 });
});

test('the months have 366 days together', () => {
  const months = Array.from({ length: 12 }, (_, month) => Dates.daysOf(month));
  assert.equal(new Set(months.flat()).size, 366);
  assert.deepEqual([months[1][0], months[1].at(-1), months[11].at(-1)], ['02-01', '02-29', '12-31']);
});

test('puzzles are numbered the same in any year, with February 29 last', () => {
  const days = ['01-01', '02-28', '03-01', '07-04', '12-31'];
  const numbers = (year) => days.map((day) => Dates.numberFor(`${year}-${day}`));
  assert.deepEqual(numbers(2026), [1, 59, 60, 185, 365]);
  assert.deepEqual(numbers(2024), numbers(2026));
  assert.equal(Dates.numberFor('2024-02-29'), 366);
  const all = Array.from({ length: 366 }, (_, i) => Dates.numberFor(Dates.shift('2024-01-01', i)));
  assert.equal(new Set(all).size, 366);
});

test('dates are written out in full, with or without the year', () => {
  assert.equal(Dates.textOf('2026-07-04'), 'July 4, 2026');
  assert.equal(Dates.dayTextOf('2026-07-04'), 'July 4');
});

test('the days around a day go on over the new year, and include February 29', () => {
  assert.equal(Dates.near('12-31', 1), '01-01');
  assert.equal(Dates.near('01-03', -5), '12-29');
  assert.equal(Dates.near('02-28', 1), '02-29');
  assert.equal(Dates.near('03-01', -1), '02-29');
  assert.equal(Dates.near('12-22', 0), '12-22');
});
