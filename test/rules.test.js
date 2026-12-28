const test = require('node:test');
const assert = require('node:assert/strict');
const Puzzle = require('../public/js/puzzle.js');

globalThis.Puzzle = Puzzle; // rules.js finds it on the page.
const Rules = require('../public/js/rules.js');

const { PIECES, solve, covered, listSolutions, locate, firstLike } = Puzzle;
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

test('a new game has the pieces turned the way they are on the opening screen', () => {
  assert.deepEqual(Rules.blank().pieces.map((p) => p.o), locate(Puzzle.JUNE_31).map((p) => p.o));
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

// Follows hints until the board is full, selecting the last piece that's left each time.
function followHints(state) {
  while (state.game.order.length < PIECES.length) {
    state.selected = state.game.pieces.findLastIndex((p) => !p.at);
    const { piece, o, at } = Rules.hint(state).place;
    assert.equal(piece, state.selected);
    assert.ok(Rules.fits(state, piece, o, at));
    state.game.pieces[piece] = { o, at };
    state.game.order.push(piece);
  }
  return Rules.owners(state).join('');
}
// A solution's pieces, as placements.
const placementsOf = (owners) => locate(owners).map((place, piece) => ({ piece, ...place }));

test('hints lead to solution #001 from an empty board, and from any part of it', () => {
  const [first] = listSolutions(6, 4);
  assert.equal(followHints(stateWith()), first);
  for (const placement of placementsOf(first)) assert.equal(followHints(stateWith([placement])), first);
});

test('hints lead to some other solution when the board has left #001', () => {
  const [first, ...others] = listSolutions(6, 4);
  for (const other of others) {
    const placed = placementsOf(other)
      .filter(({ piece, o, at }) => covered(piece, o, at).some((c) => first[c] !== String(piece)));
    const end = followHints(stateWith(placed.slice(0, 1)));
    assert.ok(others.includes(end));
  }
});

test('a hint places the selected piece, or the first one left if that is on the board', () => {
  const [red, , yellow] = placementsOf(listSolutions(6, 4)[0]);
  assert.equal(Rules.hint({ ...stateWith([red]), selected: 5 }).place.piece, 5);
  assert.equal(Rules.hint({ ...stateWith([red]), selected: RED }).place.piece, 1);
  assert.equal(Rules.hint({ ...stateWith([red, yellow]), selected: -1 }).place.piece, 1);
});

test('a hint blames the piece that has to go', () => {
  // Red leaves January alone in its corner. The other piece is fine where it is.
  const red = { piece: RED, o: upright, at: { x: -1, y: 2.5 } };
  const underRed = covered(RED, upright, red.at);
  const fine = solution.find((p) => p.piece !== RED && !covered(p.piece, p.o, p.at).some((c) => underRed.includes(c)));
  assert.deepEqual(Rules.hint(stateWith([red, fine])), { blame: RED });
});

test('owners says which piece is on each square', () => {
  const [first] = solution;
  const owners = Rules.owners(stateWith([first]));
  const cells = covered(first.piece, first.o, first.at);
  assert.equal(owners.length, 43);
  owners.forEach((owner, i) => assert.equal(owner, cells.includes(i) ? first.piece : '.'));
});

test('solutions and new games only use the first orientation of each look', () => {
  const isFirst = ({ o }, piece) => assert.deepEqual(o, firstLike(piece, o));
  Rules.blank().pieces.forEach(isFirst);
  for (let month = 0; month < 12; month++) {
    locate(listSolutions(month, 28)[0]).forEach(isFirst);
    solve(month, 28).forEach((p) => isFirst(p, p.piece));
  }
});
