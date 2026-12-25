const test = require('node:test');
const assert = require('node:assert/strict');
const { openGame } = require('../testing/fakePage.js');

const TODAY = '2026-12-22';
const at = (day, hour) => new Date(2026, 11, day, hour).getTime();
const savedDay = ({ localStorage }) => JSON.parse(localStorage.getItem('save-the-date')).days[TODAY];

// Two tabs of the same browser, opened in the morning and playing today's puzzle.
function openTabs() {
  const clock = { now: at(22, 8) };
  const one = openGame({ clock });
  const two = openGame({ clock, localStorage: one.localStorage });
  return { clock, one, two };
}

// --- The timer ------------------------------------------------------------------------

test('the timer leaves out the time the computer was asleep, even if the page wasn’t told', () => {
  const clock = { now: at(22, 8) };
  const game = openGame({ clock });
  game.$('play').click();
  game.wait(30);
  assert.equal(game.state.game.elapsed, 30);
  clock.now += 8 * 3600e3;
  game.tick();
  assert.ok(game.state.game.elapsed <= 32);
  game.wait(10);
  assert.ok(game.state.game.elapsed >= 40);
});

test('time is saved when the page is left, and none is counted while away', () => {
  const clock = { now: at(22, 8) };
  const game = openGame({ clock });
  game.$('play').click();
  game.wait(30);
  game.setHidden(true);
  assert.equal(savedDay(game).elapsed, 30);
  game.wait(60);
  game.setHidden(false);
  game.wait(1);
  assert.equal(game.state.game.elapsed, 31);
});

// --- More than one tab ------------------------------------------------------------------

for (const [name, count] of [['unfinished', 5], ['solved', 8]]) {
  test(`leaving an old tab keeps the ${name} puzzle of a newer one`, () => {
    const { one, two } = openTabs();
    for (const tab of [one, two]) tab.$('play').click();
    one.setHidden(true);
    two.wait(20);
    two.place(count);
    two.setHidden(true);
    // As if it hadn't been told about the other tab.
    one.fire('pagehide');
    assert.equal(savedDay(one).order.length, count);
    assert.equal(savedDay(one).done, count === 8);
    one.setHidden(false);
    assert.equal(one.state.game.order.length, count);
    assert.equal(one.state.game.done, count === 8);
    one.wait(5);
    one.setHidden(true);
    assert.equal(savedDay(one).elapsed, count === 8 ? 20 : 25);
  });
}

test('Play goes on from what another tab did since the opening screen was drawn', () => {
  const { one, two } = openTabs();
  two.$('play').click();
  two.place(3);
  one.$('play').click();
  assert.equal(one.state.game.order.length, 3);
  one.place(4);
  assert.equal(savedDay(one).order.length, 4);
});

test('a tab beside another one follows its moves, but not while a piece is held', () => {
  const { one, two } = openTabs();
  for (const tab of [one, two]) tab.$('play').click();
  two.wait(1);
  two.place(2);
  one.fire('storage');
  assert.equal(one.state.game.order.length, 2);
  one.state.drag = { piece: 5, id: 1, lifted: false };
  two.place(3);
  one.fire('storage');
  assert.equal(one.state.game.order.length, 2);
  one.state.drag = null;
  one.fire('storage');
  assert.equal(one.state.game.order.length, 3);
});

test('results close when another tab starts the puzzle again', () => {
  const { one, two } = openTabs();
  one.$('play').click();
  one.place(8);
  one.$('open-results').click();
  two.$('play').click();
  assert.equal(two.state.game.done, true);
  two.moves.resetGame();
  one.fire('storage');
  assert.equal(one.$('results').open, true, 'not before there are any moves');
  two.place(1);
  one.fire('storage');
  assert.equal(one.$('results').open, false);
  assert.equal(one.state.game.done, false);
});
