// Everything a player can do to the pieces, however they do it. input.js calls these.
// Each one changes the state, saves it, and has the scene show it.
//
// `state` is described in game.js. `onSolved` is called once the board has shown off a solved puzzle.
function createMoves(state, view, timer, onSolved) {
  const { PIECES, turnRight, turnLeft, flipSideways, flipOver } = Puzzle;
  const { $ } = Page;

  let pivot = null; // what a piece on the board is being turned around: { piece, at, spot }, spot being where that put it
  let lastSpots = []; // where each piece last was on the board, to hold it there again

  let known; // the puzzle as this tab last opened or saved it
  // Without the first solve, which signing in can change too.
  function savedCopy() {
    const { first: _, ...day } = Store.day(state.key) ?? {};
    return JSON.stringify(day);
  }
  function save() {
    Store.setDay(state.key, state.game);
    known = savedCopy();
  }
  // Whether another tab has gone on with this puzzle since. Not if all it did was clear it.
  function isBehind() {
    Store.refresh();
    const day = Store.day(state.key);
    return Boolean(day?.order.length || day?.elapsed) && savedCopy() !== known;
  }
  // Every move is saved right away, so between moves there's only the time to save. That isn't worth
  // undoing another tab's moves for.
  function saveTime() {
    if (!isBehind()) save();
  }

  // Signing in can change whose the first solve is.
  Account.onChange(() => { state.game.first = Store.day(state.key)?.first ?? state.game.first; });

  // --- Drawing the state --------------------------------------------------------------
  function show(options = {}) {
    const held = state.drag?.lifted ? state.drag.piece : state.carried ? state.carried.piece : -1;
    const heldAt = state.drag?.lifted ? state.drag.at : state.carried?.at;
    view.sync(state.game.pieces, { held, heldAt, selected: state.selected, ...options });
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
  // The piece that the buttons are for.
  const activePiece = () => (state.drag?.lifted ? state.drag.piece : state.carried ? state.carried.piece : state.selected);

  // There's always a piece out of the row to play next. When it's placed, or a piece on the board
  // is let go of, the first one in the row takes over.
  function selectNext() {
    if (state.selected < 0 || state.game.pieces[state.selected].at) state.selected = state.game.pieces.findIndex((p) => !p.at);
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
    view.showGhost(piece, null, null);
    if (state.game.order.length === PIECES.length) finish();
    save();
    show();
  }

  function pick(piece) {
    dropCarried();
    state.selected = piece;
    show();
  }

  // Goes to the next piece that isn't on the board, in the order they're lined up, and around at the ends.
  function pickBeside(by) {
    const waiting = state.game.pieces.flatMap((p, i) => (p.at ? [] : [i]));
    if (waiting.length > 1) pick(waiting[(waiting.indexOf(state.selected) + by + waiting.length) % waiting.length]);
  }

  // Shakes whatever is in the way of a piece.
  const shakeBlockers = (piece, at) => view.shake(Rules.blockers(state, piece, at));

  // --- Dragging ---------------------------------------------------------------------------
  // The pointer has started to move the piece it's on.
  function lift() {
    state.drag.lifted = true;
    state.drag.before = { at: state.game.pieces[state.drag.piece].at, order: state.game.order, selected: state.selected };
    document.body.classList.add('dragging');
    if (state.carried) lastSpots[state.carried.piece] = state.carried.at;
    state.carried = null;
    takeOff(state.drag.piece);
  }

  // Undoes a drag that was interrupted, such as by a pinch that began on a placed piece.
  // Returns whether it could: the piece may have come from below the board, or been turned since.
  function undoLift(piece, { at, order, selected }) {
    if (!at || !Rules.fits(state, piece, state.game.pieces[piece].o, at)) return false;
    state.game.pieces[piece].at = at;
    state.game.order = order;
    state.selected = selected;
    save();
    show();
    return true;
  }

  // Brings the dragged piece to where the pointer is.
  function moveDrag() {
    const p = view.pointAt(state.drag.x, state.drag.y);
    if (!p) return;
    state.drag.at = { x: p.x + state.drag.grip.x, y: p.y + state.drag.grip.y + (state.drag.touch ? 0.9 : 0) };
    const { o } = state.game.pieces[state.drag.piece];
    state.drag.spot = Rules.closestFit(state, state.drag.piece, o, view.dropPoint(state.drag.at));
    view.showGhost(state.drag.piece, o, state.drag.spot);
  }

  // --- Holding a piece over the board, without a pointer ------------------------------------
  function dropCarried() {
    if (!state.carried) return;
    view.showGhost(state.carried.piece, null, null);
    lastSpots[state.carried.piece] = state.carried.at;
    state.carried = null;
    save();
    show();
  }

  // Holds the selected piece over the board, where it last was or else in the middle, and moves it by whole squares.
  function carry(dx, dy) {
    if (!state.carried) {
      const { o, at } = state.game.pieces[state.selected];
      state.carried = { piece: state.selected, at: at ?? Rules.lineUp(state.selected, o, lastSpots[state.selected] ?? { x: 0, y: 0 }) };
      takeOff(state.selected);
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
      save();
      show();
    }
  }

  // Puts a hovering piece down. If it doesn't fit, it stays where it is.
  function place() {
    if (!overBoard()) return;
    if (!state.carried) {
      selectNext();
      show();
      return;
    }
    const { piece, at } = state.carried;
    if (Rules.fits(state, piece, state.game.pieces[piece].o, at)) {
      state.carried = null;
      put(piece, at);
    } else {
      shakeBlockers(piece, at);
    }
  }

  function toggleHover() {
    if (overBoard()) backToStage();
    else carry(0, 0);
  }

  // --- Turning and flipping ----------------------------------------------------------------
  // Each button's change, and what that does to where a piece is being held. Flips also have the axis
  // they roll around: to the right, or forward (away from the player).
  const TURNS = {
    'turn-left': { change: turnLeft, grip: ({ x, y }) => ({ x: -y, y: x }) },
    'turn-right': { change: turnRight, grip: ({ x, y }) => ({ x: y, y: -x }) },
    'flip-sideways': { change: flipSideways, grip: ({ x, y }) => ({ x: -x, y }), axis: [0, 1, 0] },
    'flip-over': { change: flipOver, grip: ({ x, y }) => ({ x, y: -y }), axis: [-1, 0, 0] },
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
    save();
  }

  // Flipping backward ends up the same as forward, but rolls the other way.
  function reorient(name, { piece = activePiece(), backward = false } = {}) {
    if (piece < 0 || state.game.done || !state.playing) return;
    if (state.carried && state.carried.piece !== piece) dropCarried();
    const target = state.game.pieces[piece];
    target.o = TURNS[name].change(target.o);
    if (state.drag?.lifted) {
      // Keep the same part of the piece under the pointer.
      state.drag.grip = TURNS[name].grip(state.drag.grip);
      moveDrag();
    } else if (state.carried || target.at) {
      turnOnBoard(piece);
    } else {
      state.selected = piece;
      save();
    }
    const { axis } = TURNS[name];
    show({ flip: axis && { piece, axis, angle: backward ? -Math.PI : Math.PI } });
  }

  // --- The whole game ------------------------------------------------------------------------
  // Starts from a saved or new game.
  function begin(game) {
    state.game = game;
    known = savedCopy();
    state.selected = -1;
    selectNext();
    state.drag = state.carried = null;
    document.body.classList.remove('dragging');
    lastSpots = [];
    view.showGhost(0, null, null);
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
    save();
    show();
    view.nudge(blame);
    view.shake({ pieces: [blame], tiles: [] });
  }

  // Sends every piece home the way it started. The clock and hint count carry on,
  // unless the puzzle was solved, in which case this is a new attempt.
  function resetGame() {
    if (!state.playing || state.drag) return;
    dropCarried();
    lastSpots = [];
    const { pieces, order } = Rules.blank();
    state.game = state.game.done ? { ...Rules.blank(), first: state.game.first } : { ...state.game, pieces, order };
    state.selected = -1;
    selectNext();
    save();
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
    const on = Store.today();
    // With hints, it only counts as a solution found, and leaves the day's result to a later solve without any.
    // Each player who shares this browser has a first solve of their own.
    const isFirst = !first || (first.uid && first.uid !== uid) || (first.hints > 0 && !hints);
    Account.record({ key: state.key, owner, time, hints, on, daily: isFirst && !hints && state.key === on });
    state.game.first = isFirst ? { time, hints, on, ...(uid && { uid }) } : first;
    const puzzle = state.key;
    // Let the last piece land and the board reach the middle of the screen before the ripple.
    setTimeout(() => {
      if (!state.playing || state.key !== puzzle || !state.game.done) return;
      const wait = view.celebrate();
      setTimeout(() => { if (state.playing && state.key === puzzle && state.game.done && !document.querySelector('dialog[open]')) onSolved(); }, wait);
    }, Math.max(350, frameBoard()));
  }

  return {
    TURNS, save, saveTime, isBehind, show, frameBoard, selectNext, put, pick, pickBeside, shakeBlockers, lift, undoLift, moveDrag,
    dropCarried, carry, overBoard, backToStage, place, toggleHover, reorient, begin, hint, resetGame,
  };
}
