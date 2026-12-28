// The puzzle itself: the calendar, the eight pieces, and an exact-cover solver.
// Nothing in here knows about the screen.
//
// Coordinates: one unit per square, x to the right, y up, (0, 0) is the middle
// of the 7x7 area the calendar sits in.
const Puzzle = (() => {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  const ROW_LENGTHS = [6, 6, 7, 7, 7, 7, 3];

  const squares = [];
  ROW_LENGTHS.forEach((length, row) => {
    for (let col = 0; col < length; col++) {
      const index = squares.length;
      squares.push({
        index,
        x: col - 3,
        y: 3 - row,
        label: index < 12 ? MONTHS[index].slice(0, 3) : String(index - 11),
      });
    }
  });
  const indexByPosition = new Map(squares.map((s) => [`${s.x},${s.y}`, s.index]));
  const squareAt = (x, y) => indexByPosition.get(`${x},${y}`) ?? -1;

  // The shapes of the wooden set in inspo.jpg, in the colors of the original Blockdays.
  // `edge` is the darker outline and sides. `dark` has the colors for the dark theme.
  // `photo` is where each piece sits in that picture (a solution for January 1).
  const PIECES = [
    { name: 'Red', emoji: '🟥', color: '#ff7878', edge: '#ff3f3f', dark: { color: '#b8434a', edge: '#752530' }, photo: [[1, -1], [2, -1], [3, -1], [1, -2], [2, -2], [3, -2]] },
    { name: 'Blue', emoji: '🟦', color: '#a7e4ff', edge: '#1f9dff', dark: { color: '#3f7fb0', edge: '#22506f' }, photo: [[-3, 2], [-2, 2], [-2, 1], [-2, 0], [-1, 0]] },
    { name: 'Yellow', emoji: '🟨', color: '#ffec86', edge: '#bfac00', dark: { color: '#c9a52e', edge: '#7d6310' }, photo: [[-1, 2], [1, 2], [-1, 1], [0, 1], [1, 1]] },
    { name: 'Orange', emoji: '🟧', color: '#ffa557', edge: '#c97100', dark: { color: '#c4692a', edge: '#7a3d12' }, photo: [[-3, 0], [-3, -1], [-3, -2], [-3, -3], [-2, -3]] },
    { name: 'Green', emoji: '🟩', color: '#c8ffc2', edge: '#39b54a', dark: { color: '#4a9a5c', edge: '#295d37' }, photo: [[0, 0], [1, 0], [2, 0], [0, -1], [0, -2]] },
    { name: 'Purple', emoji: '🟪', color: '#e98aff', edge: '#953fff', dark: { color: '#8a55b8', edge: '#533078' }, photo: [[2, 3], [2, 2], [2, 1], [3, 1], [3, 0]] },
    { name: 'Brown', emoji: '🟫', color: '#dd8e00', edge: '#9f5900', dark: { color: '#7d5230', edge: '#4a2e18' }, photo: [[-2, -1], [-1, -1], [-2, -2], [-1, -2], [-1, -3]] },
    { name: 'Cream', emoji: '⬜', color: '#fffeea', edge: '#c7b299', dark: { color: '#c9c3ae', edge: '#857e69' }, photo: [[-2, 3], [-1, 3], [0, 3], [1, 3], [0, 2]] },
  ];
  for (const piece of PIECES) {
    const xs = piece.photo.map(([x]) => x);
    const ys = piece.photo.map(([, y]) => y);
    const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // Pieces turn around the middle of their bounding box.
    piece.photoAt = { x: (left + right) / 2, y: (bottom + top) / 2 };
    piece.wide = right - left > top - bottom;
    piece.cells = piece.photo.map(([x, y]) => [x - piece.photoAt.x, y - piece.photoAt.y]);
    // The same cells as rows of 1s and 0s from the top down, for building the model.
    piece.rows = Array.from({ length: top - bottom + 1 }, () => Array(right - left + 1).fill(0));
    for (const [x, y] of piece.photo) piece.rows[top - y][x - left] = 1;
  }

  // An orientation is { turns, flipped }: mirror left-right first if flipped,
  // then make that many clockwise quarter turns.
  const turnRight = (o) => ({ turns: (o.turns + 1) % 4, flipped: o.flipped });
  const turnLeft = (o) => ({ turns: (o.turns + 3) % 4, flipped: o.flipped });
  const flipSideways = (o) => ({ turns: (4 - o.turns) % 4, flipped: !o.flipped });
  const flipOver = (o) => ({ turns: (6 - o.turns) % 4, flipped: !o.flipped }); // top to bottom
  const ORIENTATIONS = [false, true].flatMap((flipped) => [0, 1, 2, 3].map((turns) => ({ turns, flipped })));
  function orientedCells(pieceIndex, o) {
    return PIECES[pieceIndex].cells.map((cell) => {
      let [x, y] = cell;
      if (o.flipped) x = -x;
      for (let i = 0; i < o.turns; i++) [x, y] = [y, -x];
      return [x, y];
    });
  }

  // Some pieces look the same in more than one orientation. The game only ever has them in the first of those, so that
  // two orientations are the same whenever they look it. This gives that one.
  const lookOf = (pieceIndex, o) => orientedCells(pieceIndex, o).map(String).sort().join(' ');
  function firstLike(pieceIndex, o) {
    const look = lookOf(pieceIndex, o);
    return { ...ORIENTATIONS.find((other) => lookOf(pieceIndex, other) === look) };
  }

  // Squares covered by a piece, or null if any part is off the calendar.
  function covered(pieceIndex, o, at) {
    const result = [];
    for (const [x, y] of orientedCells(pieceIndex, o)) {
      const index = squareAt(Math.round(x + at.x), Math.round(y + at.y));
      if (index < 0) return null;
      result.push(index);
    }
    return result;
  }

  const dateSquares = (month, day) => [month, 11 + day];

  // --- Solver ---------------------------------------------------------------
  // The 43 squares are split over two integers (22 + 21 bits). The search always
  // fills the first empty square, so each solution is found exactly once.
  const LOW_BITS = 22;
  const FULL_LOW = (1 << LOW_BITS) - 1;
  const FULL_HIGH = (1 << (squares.length - LOW_BITS)) - 1;
  const toMask = (indexes) => {
    let low = 0;
    let high = 0;
    for (const i of indexes) {
      if (i < LOW_BITS) low |= 1 << i;
      else high |= 1 << (i - LOW_BITS);
    }
    return [low, high];
  };

  // options[square][piece] = every placement whose first square is `square`.
  const options = squares.map(() => PIECES.map(() => []));
  PIECES.forEach((_, pieceIndex) => {
    const seen = new Set(); // Some pieces look the same in more than one orientation.
    for (const o of ORIENTATIONS) {
      const [firstX, firstY] = orientedCells(pieceIndex, o)[0];
      for (const s of squares) {
        const at = { x: s.x - firstX, y: s.y - firstY };
        const cells = covered(pieceIndex, o, at);
        if (!cells) continue;
        const [low, high] = toMask(cells);
        const key = `${low}/${high}`;
        if (seen.has(key)) continue;
        seen.add(key);
        options[Math.min(...cells)][pieceIndex].push({ low, high, piece: pieceIndex, o, at });
      }
    }
  });

  // Calls onSolution(placements) for each way to finish; return true to stop.
  function search(taken, usedPieces, onSolution) {
    const allUsed = (1 << PIECES.length) - 1;
    const chosen = [];
    const step = (low, high, used) => {
      if (used === allUsed) return onSolution(chosen);
      const emptyLow = ~low & FULL_LOW;
      const empty = emptyLow || (~high & FULL_HIGH);
      const first = 31 - Math.clz32(empty & -empty) + (emptyLow ? 0 : LOW_BITS);
      for (let p = 0; p < PIECES.length; p++) {
        if (used & (1 << p)) continue;
        for (const option of options[first][p]) {
          if ((option.low & low) || (option.high & high)) continue;
          chosen.push(option);
          if (step(low | option.low, high | option.high, used | (1 << p))) return true;
          chosen.pop();
        }
      }
      return false;
    };
    const [low, high] = toMask(taken);
    return step(low, high, usedPieces);
  }

  // `placed` is a list of { piece, o, at }. Returns the missing placements, or null.
  function solve(month, day, placed = []) {
    const taken = dateSquares(month, day);
    let used = 0;
    for (const p of placed) {
      taken.push(...covered(p.piece, p.o, p.at));
      used |= 1 << p.piece;
    }
    let found = null;
    search(taken, used, (chosen) => {
      found = chosen.map(({ piece, o, at }) => ({ piece, o, at }));
      return true;
    });
    return found;
  }

  // Every solution for a date, as the piece on each square, "." being the date's (the same as Rules.owners).
  // They're sorted, and a solution's place in the list is its number. Players share those numbers,
  // so a board has to keep the same one for good: don't change the order of the pieces or of this list.
  // The same list is given out every time, so it isn't to be changed.
  const lists = new Map();
  function listSolutions(month, day) {
    const date = `${month}/${day}`;
    if (!lists.has(date)) lists.set(date, findSolutions(month, day));
    return lists.get(date);
  }
  function findSolutions(month, day) {
    const solutions = [];
    search(dateSquares(month, day), 0, (chosen) => {
      const owners = Array(squares.length).fill('.');
      for (const { piece, o, at } of chosen) covered(piece, o, at).forEach((c) => { owners[c] = piece; });
      solutions.push(owners.join(''));
      return false;
    });
    return solutions.sort();
  }
  const countSolutions = (month, day) => listSolutions(month, day).length;

  // Where each piece of a solution is, as { o, at }, from the piece on each square.
  function locate(owners) {
    return PIECES.map((_, piece) => {
      const isOwn = (index) => owners[index] === String(piece);
      const cells = squares.filter((s) => isOwn(s.index));
      for (const o of ORIENTATIONS) {
        const [firstX, firstY] = orientedCells(piece, o)[0];
        for (const { x, y } of cells) {
          const at = { x: x - firstX, y: y - firstY };
          if (covered(piece, o, at)?.every(isOwn)) return { o: { ...o }, at };
        }
      }
      return null;
    });
  }

  // Solution #001 for January 1, for the help. Written out because listing them all takes a while.
  const JANUARY_1 = '.11666221667.211577223357400355740035444003';
  // Leaves out June 31, for the opening screen, so it doesn't give any date away.
  // No solution for a real date has more than three of its pieces in the same places.
  const JUNE_31 = '00066.000667333367735222745521274511144451.';

  return {
    MONTHS, ROW_LENGTHS, squares, PIECES, turnRight, turnLeft, flipSideways, flipOver, orientedCells, firstLike,
    covered, dateSquares, solve, countSolutions, listSolutions, locate, JANUARY_1, JUNE_31,
  };
})();

if (typeof module !== 'undefined') module.exports = Puzzle;
