// The rules: where pieces can go, and how to finish from any position.
// Nothing in here knows about the screen, or changes what it's given.
//
// `state` is the game being played, with at least these: { month, day, game: { pieces, row, order } }.
// See game.js for what they mean. A piece's `at` is null while it's off the board. A hint also looks at `selected`.
const Rules = (() => {
  // Puzzle is only read inside functions, so that game.js can still say so if puzzle.js didn't load.

  // A new game. The pieces start turned the way they are on the opening screen.
  const blank = () => ({
    pieces: Puzzle.locate(Puzzle.JUNE_31).map(({ o }) => ({ o, at: null })),
    row: Puzzle.PIECES.map((_, i) => i), order: [], elapsed: 0, hints: 0, done: false,
  });

  const placedPieces = ({ game }) => game.pieces.flatMap((p, piece) => (p.at ? [{ piece, ...p }] : []));

  function fits(state, piece, o, at) {
    const cells = Puzzle.covered(piece, o, at);
    if (!cells) return false;
    const taken = new Set(Puzzle.dateSquares(state.month, state.day));
    for (const other of placedPieces(state)) {
      if (other.piece !== piece) Puzzle.covered(other.piece, other.o, other.at).forEach((c) => taken.add(c));
    }
    return !cells.some((c) => taken.has(c));
  }

  // The closest spot that lines up with the squares, whether or not it's free.
  function lineUp(piece, o, at) {
    const [x, y] = Puzzle.orientedCells(piece, o)[0];
    return { x: Math.round(at.x + x) - x, y: Math.round(at.y + y) - y };
  }

  // The closest spot where the piece fits, if there's one within reach.
  function closestFit(state, piece, o, at) {
    const base = lineUp(piece, o, at);
    let best = null;
    let nearest = 0.85;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const spot = { x: base.x + dx, y: base.y + dy };
        const distance = Math.hypot(spot.x - at.x, spot.y - at.y);
        if (distance < nearest && fits(state, piece, o, spot)) {
          nearest = distance;
          best = spot;
        }
      }
    }
    return best;
  }

  // The closest spot that keeps the piece within the 7x7 area around the calendar.
  function keepOnBoard(piece, o, at) {
    const cells = Puzzle.orientedCells(piece, o);
    const clamp = (value, offsets) => Math.max(-3 - Math.min(...offsets), Math.min(3 - Math.max(...offsets), value));
    return { x: clamp(at.x, cells.map((c) => c[0])), y: clamp(at.y, cells.map((c) => c[1])) };
  }

  // What stops a piece from going somewhere: the other pieces, and the date's tiles (0 is the month, 1 is the day).
  function blockers(state, piece, at) {
    const { squares, orientedCells, covered, dateSquares } = Puzzle;
    const wanted = new Set(orientedCells(piece, state.game.pieces[piece].o).map(([x, y]) => `${x + at.x},${y + at.y}`));
    const inTheWay = (index) => wanted.has(`${squares[index].x},${squares[index].y}`);
    const others = placedPieces(state).filter((p) => p.piece !== piece);
    return {
      pieces: others.filter((p) => covered(p.piece, p.o, p.at).some(inTheWay)).map((p) => p.piece),
      tiles: [0, 1].filter((i) => inTheWay(dateSquares(state.month, state.day)[i])),
    };
  }

  // Where to place the selected piece, as { place: { piece, o, at } }, or the first one in the row if the
  // selected one is on the board. If there's no way to finish from here, it's one piece that's to blame instead,
  // as { blame: piece }.
  function hint(state) {
    const { month, day, game, selected } = state;
    const placed = placedPieces(state);
    const answer = Puzzle.solve(month, day, placed);
    if (!answer) {
      // Look at the newest first.
      const blame = [...game.order].reverse()
        .find((i) => Puzzle.solve(month, day, placed.filter((p) => p.piece !== i))) ?? game.order.at(-1);
      return { blame };
    }
    const piece = game.pieces[selected]?.at === null ? selected : game.row.find((i) => !game.pieces[i].at);
    // Lead to solution #001 for as long as the board agrees with it, and otherwise to any.
    const [first] = Puzzle.listSolutions(month, day);
    const followsFirst = placed.every((p) => (
      Puzzle.covered(p.piece, p.o, p.at).every((c) => first[c] === String(p.piece))));
    return { place: followsFirst ? { piece, ...Puzzle.locate(first)[piece] } : answer.find((p) => p.piece === piece) };
  }

  // Which piece is on each square, or "." where there's none.
  function owners(state) {
    const result = Array(Puzzle.squares.length).fill('.');
    for (const { piece, o, at } of placedPieces(state)) {
      for (const index of Puzzle.covered(piece, o, at)) result[index] = piece;
    }
    return result;
  }

  return { blank, fits, lineUp, closestFit, keepOnBoard, blockers, hint, owners };
})();

if (typeof module !== 'undefined') module.exports = Rules;
