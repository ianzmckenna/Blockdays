// Everything a player can do to the pieces, however they do it. input.js calls these.
// Each one changes the state, and has the scene show it. Only solved puzzles are saved.
//
// `state` is described in game.js. `onSolved` is called once the board has shown off a solved puzzle.
function createMoves(state, view, timer, onSolved) {
  const { PIECES, turnRight, turnLeft, flipSideways, flipOver } = Puzzle;
  const { $ } = Page;

  const SLIP = 0.6; // squares the pointer can move from where it went down without leaving that spot in the row

  let pivot = null; // what a piece on the board is being turned around: { piece, at, spot }, spot being where it is now
  let lastSpots = []; // where each piece last was on the board, to hold it there again

  let known; // the last solve of this puzzle, as this tab opened or saved it
  // Without the first solve, which signing in can change too.
  function savedCopy() {
    const { first: _, ...day } = Store.day(state.key) ?? {};
    return JSON.stringify(day);
  }
  // Whether another tab has solved this puzzle since, while there's nothing on the board here.
  function isBehind() {
    Store.refresh();
    return !state.game.order.length && Boolean(Store.day(state.key)?.done) && savedCopy() !== known;
  }

  // Signing in can change whose the first solve is.
  Account.onChange(() => { state.game.first = Store.day(state.key)?.first ?? state.game.first; });

  // What the player is holding, if anything: { piece, at }.
  const heldPiece = () => (state.drag?.lifted ? state.drag : state.carried);
  // The piece that the buttons are for.
  const activePiece = () => heldPiece()?.piece ?? state.selected;

  // --- Drawing the state --------------------------------------------------------------
  function show(options = {}) {
    const held = heldPiece();
    const { pieces, row } = state.game;
    view.sync(pieces, { row, held: held?.piece ?? -1, heldAt: held?.at, selected: state.selected, ...options });
    const nothing = state.game.done || activePiece() < 0;
    for (const id of Object.keys(TURNS)) $(id).disabled = nothing;
    document.body.classList.toggle('done', state.game.done);
  }

  // Makes room for the pieces below or beside the board, or centers the board once it's solved.
  // Returns how long that takes, in ms.
  const frameBoard = (options) => {
    const footer = document.querySelector('footer');
    return view.setView(state.game.done ? 'solved' : 'play', {
      top: document.querySelector('header').offsetHeight + 10,
      bottom: footer.offsetHeight,
      left: footer.offsetLeft,
      right: footer.offsetLeft,
    }, options);
  };

  // --- Picking, placing, and removing ---------------------------------------------------
  // There's always a piece out of the row to play next. When it's placed, or a piece on the board
  // is let go of, the first one in the row takes over.
  function selectNext() {
    const { pieces, row } = state.game;
    if (state.selected < 0 || pieces[state.selected].at) state.selected = row.find((i) => !pieces[i].at) ?? -1;
  }

  function takeOff(piece) {
    lastSpots[piece] = state.game.pieces[piece].at ?? lastSpots[piece];
    state.game.pieces[piece].at = null;
    state.game.order = state.game.order.filter((p) => p !== piece);
  }

  function put(piece, at) {
    takeOff(piece);
    state.game.pieces[piece].at = at;
    state.game.order.push(piece);
    selectNext();
    if (state.game.order.length === PIECES.length) finish();
    show();
  }

  function trade(a, b) {
    const others = { [a]: b, [b]: a };
    state.game.row = state.game.row.map((i) => others[i] ?? i);
  }

  // Selects a piece. If it was waiting in the row, the one on the stage takes its place there. `from` is where it was
  // on the board, if it was there.
  function select(piece, from = state.game.pieces[piece].at) {
    const { selected } = state;
    if (!from && selected >= 0 && !state.game.pieces[selected].at) trade(piece, selected);
    state.selected = piece;
  }

  function pick(piece) {
    dropCarried();
    select(piece);
    show();
  }

  // Goes to the next piece that isn't on the board, in the order they're lined up, and around at the ends. They keep
  // that order: if they traded places, the next one would always be the one before.
  function pickBeside(by) {
    const waiting = state.game.row.filter((i) => !state.game.pieces[i].at);
    const { length } = waiting;
    if (length < 2) return;
    dropCarried();
    state.selected = waiting[(waiting.indexOf(state.selected) + by + length) % length];
    show();
  }

  // Shakes whatever is in the way of a piece.
  const shakeBlockers = (piece, at) => view.shake(Rules.blockers(state, piece, at));

  // --- Dragging ---------------------------------------------------------------------------
  // The pointer has started to move the piece it's on.
  function lift() {
    const { piece } = state.drag;
    state.drag.lifted = true;
    state.drag.before = { at: state.game.pieces[piece].at, order: state.game.order, selected: state.selected };
    document.body.classList.add('dragging');
    if (state.carried) lastSpots[state.carried.piece] = state.carried.at;
    state.carried = null;
    takeOff(piece);
  }

  // Undoes a drag that was interrupted, such as by a pinch that began on a placed piece.
  // Returns whether it could: the piece may have come from below the board, or been turned since.
  function undoLift(piece, { at, order, selected }) {
    if (!at || !Rules.fits(state, piece, state.game.pieces[piece].o, at)) return false;
    state.game.pieces[piece].at = at;
    state.game.order = order;
    state.selected = selected;
    show();
    return true;
  }

  // Brings the dragged piece to where the pointer is, and looks for what it would land on there.
  function moveDrag() {
    const p = view.pointAt(state.drag.x, state.drag.y);
    if (!p) return;
    // A finger that slips while tapping a piece in the row still picks it, rather than trading it with its neighbor.
    const start = view.pointAt(state.drag.startX, state.drag.startY);
    state.drag.strayed ||= Math.hypot(p.x - start.x, p.y - start.y) > SLIP;
    state.drag.over = state.drag.strayed ? view.rowPieceAt(state.drag.x, state.drag.y) : -1;
    state.drag.at = { x: p.x + state.drag.grip.x, y: p.y + state.drag.grip.y };
    const { o } = state.game.pieces[state.drag.piece];
    state.drag.spot = Rules.closestFit(state, state.drag.piece, o, view.dropPoint(state.drag.at));
    view.showGhost(state.drag.piece, o, state.drag.spot);
  }

  // Puts a dragged piece in the row, in the place of the one it was let go of on. That one goes to where the dragged
  // piece came from, on the stage or in the row, or to the stage if it came from the board. If it was let go of where
  // it was in the row, `other` is the piece itself, and it just goes back. The last parameter is `drag.before`.
  function putInRow(piece, other, { at, selected }) {
    trade(piece, other);
    if (at || selected === piece) state.selected = other;
    show();
  }

  // --- Holding a piece over the board, without a pointer ------------------------------------
  function dropCarried() {
    if (!state.carried) return;
    view.showGhost(state.carried.piece, null, null);
    lastSpots[state.carried.piece] = state.carried.at;
    state.carried = null;
    show();
  }

  // Holds the selected piece over the board, where it last was or else in the middle, and moves it by whole squares.
  function carry(dx, dy) {
    if (!state.carried) {
      const { selected } = state;
      const { o, at } = state.game.pieces[selected];
      const from = at ?? Rules.lineUp(selected, o, lastSpots[selected] ?? { x: 0, y: 0 });
      state.carried = { piece: selected, at: from };
      takeOff(selected);
    }
    const { piece } = state.carried;
    const { o } = state.game.pieces[piece];
    state.carried.at = Rules.keepOnBoard(piece, o, { x: state.carried.at.x + dx, y: state.carried.at.y + dy });
    view.showGhost(piece, o, Rules.fits(state, piece, o, state.carried.at) ? state.carried.at : null);
    show();
  }

  // A selected piece on the board floats above its place, so it counts as hovering too.
  const overBoard = () => Boolean(state.carried || state.game.pieces[state.selected].at);

  // Sends a hovering piece back to the stage, still selected.
  function backToStage() {
    if (state.carried) dropCarried();
    else if (state.game.pieces[state.selected].at) {
      takeOff(state.selected);
      show();
    }
  }

  // Puts a hovering piece down, which makes it the newest on the board. If it doesn't fit, it stays where it is.
  function place() {
    if (!overBoard()) return;
    const { piece, at } = state.carried ?? { piece: state.selected, at: state.game.pieces[state.selected].at };
    if (Rules.fits(state, piece, state.game.pieces[piece].o, at)) {
      state.carried = null;
      put(piece, at);
    } else {
      shakeBlockers(piece, at);
    }
  }

  function liftOrPlace() {
    if (overBoard()) place();
    else carry(0, 0);
  }

  // Brings the hovering piece back to the stage, or else the newest one on the board. Again and again, that takes the
  // pieces off in the opposite order that they were placed in.
  function undo() {
    if (!overBoard()) {
      if (!state.game.order.length) return;
      select(state.game.order.at(-1));
    }
    backToStage();
  }

  // --- Turning and flipping ----------------------------------------------------------------
  // Each button's change, what that does to where a piece is being held, and which way it goes: an axis, and an angle
  // around it. Flips roll to the right, or forward (away from the player).
  const TURNS = {
    'turn-left': { change: turnLeft, grip: ({ x, y }) => ({ x: -y, y: x }), axis: [0, 0, 1], angle: Math.PI / 2 },
    'turn-right': { change: turnRight, grip: ({ x, y }) => ({ x: y, y: -x }), axis: [0, 0, 1], angle: -Math.PI / 2 },
    'flip-sideways': { change: flipSideways, grip: ({ x, y }) => ({ x: -x, y }), axis: [0, 1, 0], angle: Math.PI },
    'flip-over': { change: flipOver, grip: ({ x, y }) => ({ x, y: -y }), axis: [-1, 0, 0], angle: Math.PI },
  };

  // Turns a piece where it is on the board. Lining up with the squares can shift it by half a square, so
  // it keeps turning around the place it started from, or it would creep away.
  function turnOnBoard(piece) {
    const { o, at } = state.game.pieces[piece];
    const from = at ?? state.carried.at;
    if (pivot?.piece !== piece || pivot.spot.x !== from.x || pivot.spot.y !== from.y) pivot = { piece, at: from };
    const turned = Boolean(at || state.carried.turned);
    const free = Rules.closestFit(state, piece, o, pivot.at);
    const spot = free ?? Rules.keepOnBoard(piece, o, Rules.lineUp(piece, o, pivot.at));
    pivot.spot = spot;
    state.selected = piece;
    takeOff(piece);
    if (free && turned) {
      // It was already on the board, so it still is.
      state.carried = null;
      state.game.pieces[piece].at = spot;
      state.game.order.push(piece);
    } else {
      state.carried = { piece, at: spot, turned };
    }
    view.showGhost(piece, o, state.carried && free);
  }

  // Flipping backward ends up the same as forward, but rolls the other way.
  function reorient(name, { piece = activePiece(), backward = false } = {}) {
    if (piece < 0 || state.game.done || !state.playing) return;
    if (state.carried && state.carried.piece !== piece) dropCarried();
    const target = state.game.pieces[piece];
    const { change, grip, axis, angle } = TURNS[name];
    target.o = Puzzle.firstLike(piece, change(target.o));
    if (state.drag?.lifted) {
      // Keep the same part of the piece under the pointer.
      state.drag.grip = grip(state.drag.grip);
      moveDrag();
    } else if (state.carried || target.at) {
      turnOnBoard(piece);
    } else {
      select(piece);
    }
    show({ turned: { piece, axis, angle: backward ? -angle : angle } });
  }

  // --- The whole game ------------------------------------------------------------------------
  // Starts from an open, solved, or new game.
  function begin(game) {
    state.game = game;
    // Older solves were saved with pieces in any orientation.
    game.pieces.forEach((p, i) => { p.o = Puzzle.firstLike(i, p.o); });
    game.row ??= Rules.blank().row; // They were saved without this too.
    known = savedCopy();
    state.selected = -1;
    selectNext();
    state.drag = null;
    state.carried = null;
    document.body.classList.remove('dragging');
    lastSpots = [];
  }

  // Not during a drag, which has already looked for where its piece fits.
  function hint() {
    if (state.game.done || !state.playing || state.drag) return;
    dropCarried();
    state.game.hints++;
    const { place: next, blame } = Rules.hint(state);
    if (next) {
      state.game.pieces[next.piece].o = { ...next.o };
      put(next.piece, next.at);
      return;
    }
    state.selected = blame;
    show();
    view.nudge(blame);
    view.shake({ pieces: [blame], tiles: [] });
  }

  // Sends every piece home the way it started, with the row in its usual order. The clock and hint count carry on,
  // unless the puzzle was solved, in which case this is a new attempt.
  function resetGame() {
    if (!state.playing || state.drag) return;
    dropCarried();
    lastSpots = [];
    const { pieces, row, order } = Rules.blank();
    state.game = state.game.done
      ? { ...Rules.blank(), first: state.game.first }
      : { ...state.game, pieces, row, order };
    state.selected = -1;
    selectNext();
    frameBoard();
    show({ stagger: 0.03 });
    timer.tick();
  }

  function finish() {
    timer.tick();
    state.game.done = true;
    const owner = Rules.owners(state);
    Store.addSolution(state.key, owner.join(''));
    const { elapsed: time, hints } = state.game;
    const first = Store.day(state.key)?.first;
    const uid = Account.user?.uid;
    const on = Dates.today();
    // With hints, it only counts as a solution found, and leaves the day's result to a later solve without any.
    // Each player who shares this browser has a first solve of their own.
    const isFirst = !first || (first.uid && first.uid !== uid) || (first.hints > 0 && !hints);
    Account.record({ key: state.key, owner, time, hints, on, daily: isFirst && !hints && state.key === on });
    state.game.on = on;
    state.game.first = isFirst ? { time, hints, on, ...(uid && { uid }) } : first;
    if (!uid) Store.addSolve({ dateKey: state.key, solvedOn: on, hints });
    Store.setDay(state.key, state.game);
    known = savedCopy();
    const puzzle = state.key;
    // Let the last piece land and the board reach the middle of the screen before the ripple.
    const isStillSolved = () => state.playing && state.key === puzzle && state.game.done;
    setTimeout(() => {
      if (!isStillSolved()) return;
      const wait = view.celebrate();
      setTimeout(() => {
        if (isStillSolved() && !Page.isDialogOpen()) onSolved();
      }, wait);
    }, Math.max(350, frameBoard()));
  }

  return {
    TURNS, isBehind, show, frameBoard, selectNext, put, select, pick, pickBeside, shakeBlockers, lift, undoLift,
    moveDrag, putInRow, dropCarried, carry, overBoard, backToStage, place, liftOrPlace, undo, reorient, begin,
    hint, resetGame,
  };
}
