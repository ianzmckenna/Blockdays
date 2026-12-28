const test = require('node:test');
const assert = require('node:assert/strict');
const { openGame, createFirebase, settle } = require('../testing/fakePage.js');

const NOON = new Date(2026, 11, 22, 12).getTime(); // on December 22

function open({ server } = {}) {
  const clock = { now: NOON };
  const game = openGame({ clock, server });
  const { $, state, hintPrompt } = game;
  $('help').open = false;
  return {
    ...game, clock,
    start: () => $('play').click(),
    // Asks for a hint, and returns whether the prompt opened.
    ask: () => {
      hintPrompt.request();
      return hintPrompt.isOpen;
    },
    answer: (id) => $(`hint-prompt-${id}`).click(),
    pick: (day) => {
      $('splash-archive').click();
      $('history-month').children[day - 1].click();
    },
    hints: () => state.game.hints,
  };
}

test('the first hint of a game asks, and only counts after a yes', () => {
  const game = open();
  game.start();
  assert.equal(game.ask(), true);
  assert.equal(game.hints(), 0);
  game.answer('no');
  assert.equal(game.hintPrompt.isOpen, false);
  assert.equal(game.hints(), 0);
  assert.equal(game.state.game.order.length, 0);
  assert.equal(game.ask(), true);
  game.answer('yes');
  assert.equal(game.hintPrompt.isOpen, false);
  assert.equal(game.hints(), 1);
  assert.equal(game.state.game.order.length, 1);
  // The rest of the game doesn't ask again, even after a reset.
  assert.equal(game.ask(), false);
  assert.equal(game.hints(), 2);
  game.moves.resetGame();
  assert.equal(game.ask(), false);
  assert.equal(game.hints(), 3);
});

test('a new game asks again after one with hints', () => {
  const game = open();
  game.start();
  game.ask();
  game.answer('yes');
  game.place(8);
  assert.equal(game.state.game.done, true);
  assert.equal(game.ask(), false); // There's nothing to hint at.
  game.moves.resetGame();
  assert.equal(game.ask(), true);
});

test('it stops asking once the day has its star', () => {
  const game = open();
  game.start();
  game.place(8);
  game.moves.resetGame();
  assert.equal(game.ask(), false);
  assert.equal(game.hints(), 1);
});

test('past dates ask too, even once solved without hints, since that isn’t a star', () => {
  const game = open();
  game.pick(20);
  assert.equal(game.state.key, '2026-12-20');
  assert.equal(game.ask(), true);
  assert.equal(game.$('hint-prompt-badge').className, 'badge beaten hintless');
  game.answer('no');
  game.place(8);
  game.moves.resetGame();
  assert.equal(game.ask(), true);
  game.pick(22);
  assert.equal(game.ask(), true);
  assert.equal(game.$('hint-prompt-badge').className, 'badge beaten hintless on-time starred');
});

test('the timer goes on while it asks, but not in other dialogs', () => {
  const game = open();
  game.start();
  game.wait(10);
  game.ask();
  game.wait(30);
  assert.equal(game.state.game.elapsed, 40);
  game.clock.now += 100; // closed between two ticks
  game.answer('no');
  game.wait(1);
  assert.ok(Math.abs(game.state.game.elapsed - 41.1) < 1e-6);
  game.ask();
  game.$('open-settings').click(); // which closes the prompt
  game.wait(30);
  assert.ok(Math.abs(game.state.game.elapsed - 41.1) < 1e-6);
});

test('a star in the account counts, on any date of that day', async () => {
  const server = createFirebase();
  server.user = { uid: 'ann', displayName: 'ann' };
  const completedAt = { toMillis: () => new Date(2025, 11, 20, 12).getTime() };
  server.records.set('users/ann/dailyResults/2025-12-20', { dateKey: '2025-12-20', durationMs: 60000, completedAt });
  const game = open({ server });
  game.fire('load');
  await settle();
  game.pick(20);
  assert.equal(game.ask(), false);
  game.pick(19);
  assert.equal(game.ask(), true);
});
