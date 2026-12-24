const test = require('node:test');
const assert = require('node:assert/strict');
const Puzzle = require('../public/js/puzzle.js');

globalThis.Puzzle = Puzzle; // rules.js finds it on the page.
const Rules = require('../public/js/rules.js');

const { PIECES, solve, covered } = Puzzle;
const RED = 0;
const upright = { turns: 0, flipped: false };

// July 4, with these placements on the board.
function stateWith(placed = []) {
  const game = Rules.blank();
  for (const { piece, o, at } of placed) {
    game.pieces[piece] = { o, at };
    game.order.push(piece);
  }
  return { month: 6, day: 4, game };
}
const solution = solve(6, 4);

test('a new game has every piece off the board', () => {
  const { pieces, order, done } = Rules.blank();
  assert.equal(pieces.length, PIECES.length);
  assert.ok(pieces.every((p) => p.at === null));
  assert.deepEqual(order, []);
  assert.equal(done, false);
});

test('new games don’t share anything', () => {
  Rules.blank().pieces[0].o.turns = 3;
  assert.notEqual(Rules.blank().pieces[0].o.turns, 3);
});

test('a piece fits on free squares only', () => {
  const [first, second] = solution;
  assert.ok(Rules.fits(stateWith(), first.piece, first.o, first.at));
  assert.ok(Rules.fits(stateWith([first]), second.piece, second.o, second.at));
  assert.ok(!Rules.fits(stateWith([first]), second.piece, second.o, { x: 20, y: 0 }), 'off the board');
  assert.ok(!Rules.fits(stateWith(), RED, upright, { x: -2, y: 2.5 }), 'over July');
  const red = { piece: RED, o: upright, at: { x: 1, y: 2.5 } };
  const cream = PIECES.findIndex((p) => p.name === 'Cream');
  assert.ok(Rules.fits(stateWith(), cream, upright, { x: 0.5, y: 2.5 }));
  assert.ok(!Rules.fits(stateWith([red]), cream, upright, { x: 0.5, y: 2.5 }), 'over another piece');
});

test('a piece doesn’t get in its own way', () => {
  const [first] = solution;
  assert.ok(Rules.fits(stateWith([first]), first.piece, first.o, first.at));
});

test('a piece let go near a free spot snaps to it', () => {
  const { piece, o, at } = solution[0];
  const near = { x: at.x + 0.3, y: at.y - 0.3 };
  assert.deepEqual(Rules.lineUp(piece, o, near), at);
  assert.deepEqual(Rules.closestFit(stateWith(), piece, o, near), at);
  assert.equal(Rules.closestFit(stateWith(), piece, o, { x: 20, y: 20 }), null);
});

test('keepOnBoard brings a piece back from every side', () => {
  assert.deepEqual(Rules.keepOnBoard(RED, upright, { x: 9, y: 9 }), { x: 2, y: 2.5 });
  assert.deepEqual(Rules.keepOnBoard(RED, upright, { x: -9, y: -9 }), { x: -2, y: -2.5 });
  assert.deepEqual(Rules.keepOnBoard(RED, upright, { x: 0, y: 0.5 }), { x: 0, y: 0.5 });
});

test('blockers finds the pieces and date tiles in the way', () => {
  const red = { piece: RED, o: upright, at: { x: 1, y: 2.5 } };
  const cream = PIECES.findIndex((p) => p.name === 'Cream');
  const state = stateWith([red]);
  state.game.pieces[cream].o = upright;
  assert.deepEqual(Rules.blockers(state, cream, { x: 0.5, y: 2.5 }), { pieces: [RED], tiles: [] });
  state.game.pieces[RED] = { o: upright, at: null };
  assert.deepEqual(Rules.blockers(state, RED, { x: -2, y: 2.5 }), { pieces: [], tiles: [0] }); // July
});

test('hints lead to a solution', () => {
  const state = stateWith();
  for (let i = 0; i < PIECES.length; i++) {
    const { piece, o, at } = Rules.hint(state).place;
    assert.ok(Rules.fits(state, piece, o, at));
    state.game.pieces[piece] = { o, at };
    state.game.order.push(piece);
  }
  assert.equal(Rules.owners(state).filter((owner) => owner === '.').length, 2);
});

test('a hint blames the piece that has to go', () => {
  // Red leaves January alone in its corner. The other piece is fine where it is.
  const red = { piece: RED, o: upright, at: { x: -1, y: 2.5 } };
  const fine = solution.find((p) => p.piece !== RED && !covered(p.piece, p.o, p.at).some((c) => covered(RED, upright, red.at).includes(c)));
  assert.deepEqual(Rules.hint(stateWith([red, fine])), { blame: RED });
});

test('owners says which piece is on each square', () => {
  const [first] = solution;
  const owners = Rules.owners(stateWith([first]));
  const cells = covered(first.piece, first.o, first.at);
  assert.equal(owners.length, 43);
  owners.forEach((owner, i) => assert.equal(owner, cells.includes(i) ? first.piece : '.'));
});
