const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const Puzzle = require('../public/js/puzzle.js');

const {
  MONTHS, ROW_LENGTHS, squares, PIECES, turnRight, turnLeft, flipSideways, flipOver, orientedCells, firstLike, covered,
  dateSquares, solve, countSolutions, listSolutions, locate,
} = Puzzle;
const upright = { turns: 0, flipped: false };
const ORIENTATIONS = [false, true].flatMap((flipped) => [0, 1, 2, 3].map((turns) => ({ turns, flipped })));
const labels = (indexes) => indexes.map((i) => squares[i].label);
const sorted = (cells) => cells.map(String).sort();

// Every square the placements cover, checking that each piece is on the board.
const allCovered = (placements) => placements.flatMap(({ piece, o, at }) => {
  const cells = covered(piece, o, at);
  assert.ok(cells, `${PIECES[piece].name} is off the board`);
  return cells;
});
function assertSolves(placements, month, day) {
  assert.deepEqual(placements.map((p) => p.piece).sort(), PIECES.map((_, i) => i), 'each piece is used once');
  const cells = [...allCovered(placements), ...dateSquares(month, day)];
  assert.equal(cells.length, squares.length);
  assert.equal(new Set(cells).size, squares.length, 'nothing overlaps');
}

test('the calendar has 12 months, then 31 days', () => {
  assert.equal(squares.length, 43);
  assert.equal(ROW_LENGTHS.reduce((a, b) => a + b), 43);
  assert.deepEqual(labels([0, 11, 12, 42]), ['Jan', 'Dec', '1', '31']);
  assert.deepEqual(squares.map((s) => s.index), squares.map((_, i) => i));
  assert.equal(MONTHS.length, 12);
});

test('a date leaves its own month and day uncovered', () => {
  assert.deepEqual(labels(dateSquares(0, 1)), ['Jan', '1']);
  assert.deepEqual(labels(dateSquares(11, 31)), ['Dec', '31']);
});

test('the pieces fill the calendar except for two squares', () => {
  assert.equal(PIECES.length, 8);
  assert.equal(PIECES.reduce((sum, p) => sum + p.cells.length, 0), squares.length - 2);
});

test('the arrangement in the photo solves January 1', () => {
  assertSolves(PIECES.map((p, piece) => ({ piece, o: upright, at: p.photoAt })), 0, 1);
});

test('the rows used to build each model match its cells', () => {
  for (const { name, rows, cells } of PIECES) {
    const top = (rows.length - 1) / 2;
    const left = (rows[0].length - 1) / 2;
    const fromRows = rows.flatMap((row, y) => row.flatMap((filled, x) => (filled ? [[x - left, top - y]] : [])));
    assert.deepEqual(sorted(fromRows), sorted(cells), name);
  }
});

test('turning right goes clockwise', () => {
  const [x, y] = PIECES[1].cells[0];
  const [turnedX, turnedY] = orientedCells(1, turnRight(upright))[0];
  assert.deepEqual([turnedX, turnedY], [y, -x]);
});

test('turns and flips undo themselves', () => {
  for (const o of ORIENTATIONS) {
    assert.deepEqual(turnLeft(turnRight(o)), o);
    assert.deepEqual(turnRight(turnRight(turnRight(turnRight(o)))), o);
    assert.deepEqual(flipSideways(flipSideways(o)), o);
    assert.deepEqual(flipOver(flipOver(o)), o);
  }
});

test('flips mirror a piece as it looks now, however it was turned', () => {
  // Adding 0 turns -0 into 0.
  const mirror = (cells, sx, sy) => sorted(cells.map(([x, y]) => [x * sx + 0, y * sy + 0]));
  const plain = (cells) => mirror(cells, 1, 1);
  PIECES.forEach(({ name }, piece) => {
    for (const o of ORIENTATIONS) {
      const now = orientedCells(piece, o);
      assert.deepEqual(plain(orientedCells(piece, flipSideways(o))), mirror(now, -1, 1), `${name} sideways`);
      assert.deepEqual(plain(orientedCells(piece, flipOver(o))), mirror(now, 1, -1), `${name} over`);
    }
  });
});

test('a piece has one orientation for each way it can look', () => {
  const lookOf = (piece, o) => sorted(orientedCells(piece, o)).join(' ');
  const counts = PIECES.map((_, piece) => {
    const used = new Map(); // by look
    for (const o of ORIENTATIONS) {
      const first = firstLike(piece, o);
      assert.equal(lookOf(piece, first), lookOf(piece, o));
      assert.deepEqual(used.get(lookOf(piece, o)) ?? first, first);
      used.set(lookOf(piece, o), first);
    }
    return used.size;
  });
  assert.deepEqual(counts, [2, 4, 4, 8, 4, 8, 8, 8]);
});

test('a piece that is partly off the calendar covers nothing', () => {
  assert.equal(covered(0, upright, { x: 10, y: 0 }), null);
  // The top row is only six squares long, so its seventh place isn't on the calendar.
  const red = PIECES[0];
  assert.ok(covered(0, upright, red.photoAt));
  assert.equal(covered(0, upright, { x: red.photoAt.x, y: 2.5 }), null);
});

test('solve finds a full solution for every date', () => {
  for (let month = 0; month < 12; month++) {
    const days = new Date(2024, month + 1, 0).getDate();
    for (let day = 1; day <= days; day++) assertSolves(solve(month, day), month, day);
  }
});

test('solve keeps the pieces that are already placed', () => {
  const placed = solve(6, 4).slice(0, 3);
  const rest = solve(6, 4, placed);
  assert.equal(rest.length, 5);
  assertSolves([...placed, ...rest], 6, 4);
});

test('solve returns null when the placed pieces leave no way to finish', () => {
  // On July 4 this leaves January alone in its corner.
  const blocked = { piece: 0, o: upright, at: { x: -1, y: 2.5 } };
  assert.deepEqual(labels(covered(0, upright, blocked.at)).sort(), ['Apr', 'Aug', 'Feb', 'Mar', 'Oct', 'Sep']);
  assert.equal(solve(6, 4, [blocked]), null);
});

test('solve does not change what it is given', () => {
  const placed = solve(6, 4).slice(0, 2);
  const before = structuredClone(placed);
  solve(6, 4, placed);
  assert.deepEqual(placed, before);
});

test('every date has at least seven solutions', () => {
  for (let month = 0; month < 12; month++) {
    const days = new Date(2024, month + 1, 0).getDate();
    for (let day = 1; day <= days; day++) {
      const count = countSolutions(month, day);
      assert.ok(count >= 7, `${MONTHS[month]} ${day} has ${count}`);
    }
  }
});

test('listSolutions only searches once for each date', () => {
  assert.equal(listSolutions(11, 25), listSolutions(11, 25));
});

test('listSolutions has every solution once, in order', () => {
  const solutions = listSolutions(11, 25);
  assert.equal(solutions.length, countSolutions(11, 25));
  assert.equal(new Set(solutions).size, solutions.length);
  assert.deepEqual(solutions, [...solutions].sort());
  const [month, day] = dateSquares(11, 25);
  for (const solution of solutions) {
    assert.equal(solution.length, squares.length);
    assert.ok(solution[month] === '.' && solution[day] === '.');
  }
});

// Players share these numbers. If this fails, the ones they've already shared have changed.
test('solutions keep their numbers', () => {
  const hash = createHash('sha256');
  for (let month = 0; month < 12; month++) {
    const days = new Date(2024, month + 1, 0).getDate();
    for (let day = 1; day <= days; day++) {
      const solutions = listSolutions(month, day);
      assert.ok(solutions.length < 1000, 'numbers have three digits');
      hash.update(`${month + 1}/${day}:${solutions.join()};`);
    }
  }
  assert.equal(hash.digest('hex'), '84c4b85cafec0d5b3dc5066773c5057fe680f27188bfffc8e74962fe98819aa1');
});

test('locate finds where every piece of a solution is', () => {
  for (const [month, day] of [[11, 25], [0, 1], [1, 29]]) {
    for (const owners of listSolutions(month, day)) {
      const found = Array(squares.length).fill('.');
      locate(owners).forEach(({ o, at }, piece) => covered(piece, o, at).forEach((c) => { found[c] = piece; }));
      assert.equal(found.join(''), owners);
    }
  }
});
