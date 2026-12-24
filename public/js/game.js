// Runs a game: input, rules, timer, and the page around the board.
(() => {
  const giveUp = (message) => {
    document.querySelector('.tagline').textContent = message;
    document.querySelector('.splash-buttons').remove();
  };
  if ([typeof THREE, typeof Puzzle, typeof Shapes, typeof createLayout, typeof createRendering, typeof createCamera, typeof createResetKey, typeof createMotion, typeof createScene, typeof Settings, typeof Store, typeof Account].includes('undefined')) {
    giveUp('Part of the game didn’t load. Refresh to try again.');
    return;
  }

  const { MONTHS, squares, PIECES, turnRight, turnLeft, flipSideways, flipOver, orientedCells, covered, dateSquares, solve, countSolutions } = Puzzle;
  const $ = (id) => document.getElementById(id);
  const canvas = $('scene');
  const upright = () => ({ turns: 0, flipped: false });

  let view;
  try {
    view = createScene(canvas);
  } catch (error) {
    console.error(error);
    giveUp('This game needs WebGL, which is turned off or missing in this browser.');
    return;
  }

  // --- State ----------------------------------------------------------------------
  let key; // the date being played, such as '2026-12-22'
  let month;
  let day;
  let game; // { pieces: [{ o, at }], order, elapsed, hints, done, first }
  let playing = false;
  let selected = -1;
  let drag = null; // a piece being dragged with a pointer
  let spin = null; // a drag that turns the opening screen: { id, x, lifted, trail }, trail being where it was lately
  let carried = null; // a piece hovering over the board without a pointer: { piece, at, turned }, turned if it was turned there
  let pivot = null; // what a piece on the board is being turned around: { piece, at, spot }, spot being where that put it
  let lastSpots = []; // where each piece last was on the board, to hold it there again

  const blank = () => ({
    // Wide pieces start on end so they stand neatly in the row.
    pieces: PIECES.map((p) => ({ o: { turns: p.wide ? 1 : 0, flipped: false }, at: null })),
    order: [], elapsed: 0, hints: 0, done: false,
  });
  const save = () => Store.setDay(key, game);
  const placedPieces = () => game.pieces.flatMap((p, piece) => (p.at ? [{ piece, ...p }] : []));

  function fits(piece, o, at) {
    const cells = covered(piece, o, at);
    if (!cells) return false;
    const taken = new Set(dateSquares(month, day));
    game.pieces.forEach((other, i) => {
      if (i !== piece && other.at) covered(i, other.o, other.at).forEach((c) => taken.add(c));
    });
    return !cells.some((c) => taken.has(c));
  }

  // The closest spot that lines up with the squares, whether or not it's free.
  function lineUp(piece, o, at) {
    const [x, y] = orientedCells(piece, o)[0];
    return { x: Math.round(at.x + x) - x, y: Math.round(at.y + y) - y };
  }

  // The closest spot where the piece fits, if there's one within reach.
  function closestFit(piece, o, at) {
    const base = lineUp(piece, o, at);
    let best = null;
    let nearest = 0.85;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const spot = { x: base.x + dx, y: base.y + dy };
        const distance = Math.hypot(spot.x - at.x, spot.y - at.y);
        if (distance < nearest && fits(piece, o, spot)) {
          nearest = distance;
          best = spot;
        }
      }
    }
    return best;
  }

  // Shakes whatever is in the way of a piece.
  function shakeBlockers(piece, at) {
    const wanted = new Set(orientedCells(piece, game.pieces[piece].o).map(([x, y]) => `${x + at.x},${y + at.y}`));
    const inTheWay = (index) => wanted.has(`${squares[index].x},${squares[index].y}`);
    view.shake({
      pieces: placedPieces().filter((p) => p.piece !== piece && covered(p.piece, p.o, p.at).some(inTheWay)).map((p) => p.piece),
      tiles: [0, 1].filter((i) => inTheWay(dateSquares(month, day)[i])),
    });
  }

  // --- Drawing the state --------------------------------------------------------------
  function show(options = {}) {
    const held = drag?.lifted ? drag.piece : carried ? carried.piece : -1;
    const heldAt = drag?.lifted ? drag.at : carried?.at;
    view.sync(game.pieces, { held, heldAt, selected, ...options });
    const nothing = game.done || activePiece() < 0;
    for (const id of Object.keys(TURNS)) $(id).disabled = nothing;
    document.body.classList.toggle('done', game.done);
  }

  // --- Moves ----------------------------------------------------------------------------
  const activePiece = () => (drag?.lifted ? drag.piece : carried ? carried.piece : selected);

  // There's always a piece out of the row to play next. When it's placed, or a piece on the board
  // is let go of, the first one in the row takes over.
  function selectNext() {
    if (selected < 0 || game.pieces[selected].at) selected = game.pieces.findIndex((p) => !p.at);
  }

  function takeOff(piece) {
    lastSpots[piece] = game.pieces[piece].at ?? lastSpots[piece];
    game.pieces[piece].at = null;
    game.order = game.order.filter((p) => p !== piece);
  }

  function put(piece, at) {
    takeOff(piece);
    game.pieces[piece].at = at;
    game.order.push(piece);
    selectNext();
    view.showGhost(piece, null, null);
    if (game.order.length === PIECES.length) finish();
    save();
    show();
  }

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
    const { o, at } = game.pieces[piece];
    const from = at ?? carried.at;
    if (pivot?.piece !== piece || pivot.spot.x !== from.x || pivot.spot.y !== from.y) pivot = { piece, at: from };
    const turned = Boolean(at || carried.turned);
    const free = closestFit(piece, o, pivot.at);
    const spot = free ?? keepOnBoard(piece, lineUp(piece, o, pivot.at));
    pivot.spot = spot;
    selected = piece;
    takeOff(piece);
    if (free && turned) {
      // It was already on the board, so it still is.
      carried = null;
      game.pieces[piece].at = spot;
      game.order.push(piece);
    } else {
      carried = { piece, at: spot, turned };
    }
    view.showGhost(piece, o, carried && free);
    save();
  }

  // Flipping backward ends up the same as forward, but rolls the other way.
  function reorient(name, { piece = activePiece(), backward = false } = {}) {
    if (piece < 0 || game.done || !playing) return;
    if (carried && carried.piece !== piece) dropCarried();
    const state = game.pieces[piece];
    state.o = TURNS[name].change(state.o);
    if (drag?.lifted) {
      // Keep the same part of the piece under the pointer.
      drag.grip = TURNS[name].grip(drag.grip);
      moveDrag();
    } else if (carried || state.at) {
      turnOnBoard(piece);
    } else {
      selected = piece;
      save();
    }
    const { axis } = TURNS[name];
    show({ flip: axis && { piece, axis, angle: backward ? -Math.PI : Math.PI } });
  }

  function hint() {
    if (game.done || !playing) return;
    dropCarried();
    const placed = placedPieces();
    const answer = solve(month, day, placed);
    game.hints++;
    if (answer) {
      const { piece, o, at } = answer.sort((a, b) => a.piece - b.piece)[0];
      game.pieces[piece].o = { ...o };
      put(piece, at);
      return;
    }
    // No way to finish from here. Look for one piece that's to blame, newest first.
    const blame = [...game.order].reverse()
      .find((i) => solve(month, day, placed.filter((p) => p.piece !== i))) ?? game.order.at(-1);
    selected = blame;
    save();
    show();
    view.nudge(blame);
  }

  // Sends every piece home the way it started. The clock and hint count carry on,
  // unless the puzzle was solved, in which case this is a new attempt.
  function resetGame() {
    if (!playing || drag) return;
    dropCarried();
    lastSpots = [];
    const { pieces, order } = blank();
    game = game.done ? { ...blank(), first: game.first } : { ...game, pieces, order };
    selected = -1;
    selectNext();
    save();
    frameBoard();
    show({ stagger: 0.03 });
    tick();
  }

  function finish() {
    tick();
    game.done = true;
    const owner = Array(squares.length).fill('.');
    game.pieces.forEach((p, i) => covered(i, p.o, p.at).forEach((c) => { owner[c] = i; }));
    game.isNew = Store.addSolution(key, owner.join('')).isNew;
    // Accounts have no way to mark a hint, and can't be corrected, so they only get solves without any.
    if (!game.hints) Account.record({ key, owner, time: game.elapsed, daily: !game.first && key === Store.today() });
    game.first ??= { time: game.elapsed, hints: game.hints, on: Store.today() };
    const puzzle = key;
    // Let the last piece land and the board reach the middle of the screen before the ripple.
    setTimeout(() => {
      if (!playing || key !== puzzle || !game.done) return;
      const wait = view.celebrate();
      setTimeout(() => { if (playing && key === puzzle && game.done && !document.querySelector('dialog[open]')) openStats(); }, wait);
    }, Math.max(350, frameBoard()));
  }

  // --- Pointer ------------------------------------------------------------------------------
  function moveDrag() {
    const p = view.pointAt(drag.x, drag.y);
    if (!p) return;
    drag.at = { x: p.x + drag.grip.x, y: p.y + drag.grip.y + (drag.touch ? 0.9 : 0) };
    const { o } = game.pieces[drag.piece];
    drag.spot = closestFit(drag.piece, o, view.dropPoint(drag.at));
    view.showGhost(drag.piece, o, drag.spot);
  }

  // How long before letting go counts toward the speed of a flick, in ms.
  const FLICK_MS = 80;

  function moveSpin(e) {
    if (e.pointerId !== spin.id) return;
    if (!spin.lifted) {
      if (Math.abs(e.clientX - spin.x) < 6) return;
      spin.lifted = true;
      spin.x = e.clientX;
      canvas.style.cursor = 'grabbing';
    }
    view.spinBy(e.clientX - spin.x);
    spin.x = e.clientX;
    spin.trail = [...spin.trail.filter(({ time }) => e.timeStamp - time < FLICK_MS), { x: e.clientX, time: e.timeStamp }];
  }

  function endSpin(e, cancelled) {
    if (e.pointerId !== spin.id) return;
    const { lifted, trail } = spin;
    spin = null;
    canvas.style.cursor = '';
    const from = trail.find(({ time }) => e.timeStamp - time < FLICK_MS);
    if (!lifted || cancelled || !from) return;
    view.flickSpin(((e.clientX - from.x) / Math.max(e.timeStamp - from.time, 16)) * 1000);
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!playing) {
      if (spin || e.button !== 0) return;
      spin = { id: e.pointerId, x: e.clientX, lifted: false, trail: [] };
      view.grabSpin();
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (game.done || drag || e.button !== 0) return;
    const piece = view.pieceAt(e.clientX, e.clientY, game.pieces);
    if (carried?.piece !== piece) dropCarried();
    if (piece < 0) {
      selectNext();
      show();
      return;
    }
    const p = view.pointAt(e.clientX, e.clientY, view.piecePosition(piece).z);
    const center = view.piecePosition(piece);
    const scale = view.pieceScale(piece);
    drag = {
      piece, id: e.pointerId, touch: e.pointerType === 'touch',
      startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
      grip: { x: (center.x - p.x) / scale, y: (center.y - p.y) / scale },
      lifted: false, spot: null,
    };
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (spin) moveSpin(e);
    if (!playing) return;
    if (!drag) {
      const hovering = !game.done && e.pointerType !== 'touch' && view.pieceAt(e.clientX, e.clientY, game.pieces) >= 0;
      canvas.style.cursor = hovering ? 'grab' : '';
      return;
    }
    if (e.pointerId !== drag.id) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (!drag.lifted) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 6) return;
      drag.lifted = true;
      if (carried) lastSpots[carried.piece] = carried.at;
      carried = null;
      takeOff(drag.piece);
      canvas.style.cursor = 'grabbing';
    }
    moveDrag();
    show();
  });

  function endDrag(e, cancelled) {
    if (spin) endSpin(e, cancelled);
    if (!drag || e.pointerId !== drag.id) return;
    const { piece, lifted, spot, at } = drag;
    drag = null;
    canvas.style.cursor = '';
    if (!lifted) {
      if (cancelled) return;
      if (carried) {
        place();
        return;
      }
      if (selected === piece) selectNext();
      else selected = piece;
      show();
      return;
    }
    view.showGhost(piece, null, null);
    if (spot && !cancelled) put(piece, spot);
    else {
      if (at && !cancelled) shakeBlockers(piece, lineUp(piece, game.pieces[piece].o, view.dropPoint(at)));
      selected = piece;
      save();
      show();
    }
  }
  canvas.addEventListener('pointerup', (e) => endDrag(e, false));
  canvas.addEventListener('pointercancel', (e) => endDrag(e, true));
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!playing || game.done) return;
    const piece = drag?.lifted ? drag.piece : view.pieceAt(e.clientX, e.clientY, game.pieces);
    if (piece >= 0 && !(drag && !drag.lifted)) reorient('flip-sideways', { piece });
  });

  // --- Keyboard -------------------------------------------------------------------------------
  function keepOnBoard(piece, at) {
    const cells = orientedCells(piece, game.pieces[piece].o);
    const clamp = (value, offsets) => Math.max(-3 - Math.min(...offsets), Math.min(3 - Math.max(...offsets), value));
    return { x: clamp(at.x, cells.map((c) => c[0])), y: clamp(at.y, cells.map((c) => c[1])) };
  }

  function dropCarried() {
    if (!carried) return;
    view.showGhost(carried.piece, null, null);
    lastSpots[carried.piece] = carried.at;
    carried = null;
    save();
    show();
  }

  // Holds the selected piece over the board, where it last was or else in the middle, and moves it by whole squares.
  function carry(dx, dy) {
    if (!carried) {
      const state = game.pieces[selected];
      carried = { piece: selected, at: state.at ?? lineUp(selected, state.o, lastSpots[selected] ?? { x: 0, y: 0 }) };
      takeOff(selected);
    }
    const { piece } = carried;
    const { o } = game.pieces[piece];
    carried.at = keepOnBoard(piece, { x: carried.at.x + dx, y: carried.at.y + dy });
    view.showGhost(piece, o, fits(piece, o, carried.at) ? carried.at : null);
    show();
  }

  function pick(piece) {
    dropCarried();
    selected = piece;
    show();
  }

  // Goes to the next piece that isn't on the board, in the order they're lined up, and around at the ends.
  function pickBeside(by) {
    const waiting = game.pieces.flatMap((p, i) => (p.at ? [] : [i]));
    if (waiting.length > 1) pick(waiting[(waiting.indexOf(selected) + by + waiting.length) % waiting.length]);
  }

  // A selected piece on the board floats above its place, so it counts as hovering too.
  const overBoard = () => Boolean(carried || game.pieces[selected].at);

  // Sends a hovering piece back to the stage, still selected.
  function backToStage() {
    if (carried) dropCarried();
    else if (game.pieces[selected].at) {
      takeOff(selected);
      save();
      show();
    }
  }

  // Puts a hovering piece down. If it doesn't fit, it stays where it is.
  function place() {
    if (!overBoard()) return;
    if (!carried) {
      selectNext();
      show();
      return;
    }
    const { piece, at } = carried;
    if (fits(piece, game.pieces[piece].o, at)) {
      carried = null;
      put(piece, at);
    } else {
      shakeBlockers(piece, at);
    }
  }

  function toggleHover() {
    if (overBoard()) backToStage();
    else carry(0, 0);
  }

  const KEYS = {
    q: ['turn-left'], e: ['turn-right'],
    w: ['flip-over'], s: ['flip-over', { backward: true }],
    d: ['flip-sideways'], a: ['flip-sideways', { backward: true }],
  };
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  // Outline the board only when it was reached with Tab, not on every key press.
  document.addEventListener('keyup', (e) => { if (e.key === 'Tab') canvas.classList.add('tabbed'); });
  canvas.addEventListener('blur', () => canvas.classList.remove('tabbed'));
  // Space and Enter press a button reached with Tab. One that was clicked also keeps the focus, but then they're for the piece.
  let tabbing = false;
  let spaceTaken = false;
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab') tabbing = true; }, true);
  document.addEventListener('pointerdown', () => { tabbing = false; }, true);
  document.addEventListener('keyup', (e) => {
    if (e.key !== ' ' || !spaceTaken) return;
    e.preventDefault(); // Some browsers press the focused button now, not on the way down.
    spaceTaken = false;
  });
  document.addEventListener('keydown', (e) => {
    if (!playing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const pressed = e.key.toLowerCase();
    if (pressed === 'r') {
      if (!e.repeat) $('reset').click(); // Also works once solved.
      return;
    }
    if (game.done) return;
    const onButton = tabbing && e.target.closest('button');
    if (KEYS[pressed]) reorient(...KEYS[pressed]);
    else if (drag) return;
    else if (ARROWS[e.key]) {
      e.preventDefault();
      const [dx, dy] = ARROWS[e.key];
      if (overBoard()) carry(dx, dy);
      else if (dx) pickBeside(dx);
    } else if (/^[1-8]$/.test(e.key)) {
      pick(Number(e.key) - 1);
    } else if (e.key === ' ' && !onButton) {
      e.preventDefault();
      spaceTaken = true;
      if (!e.repeat) toggleHover();
    } else if (e.key === 'Enter' && !onButton) {
      e.preventDefault();
      if (!e.repeat) place();
    } else if (e.key === 'Escape') {
      backToStage();
    }
  });

  // --- Timer ------------------------------------------------------------------------------------
  const clockText = (seconds) => {
    const s = Math.floor(seconds);
    const rest = `${String(Math.floor(s / 60) % 60)}:${String(s % 60).padStart(2, '0')}`;
    return s < 3600 ? rest : `${Math.floor(s / 3600)}:${rest.padStart(5, '0')}`;
  };
  let lastTick = performance.now();
  function tick() {
    const now = performance.now();
    if (playing && !game.done && !document.hidden && !document.querySelector('dialog[open]')) {
      game.elapsed += (now - lastTick) / 1000;
    }
    lastTick = now;
    if (game) $('timer').textContent = clockText(game.elapsed);
  }
  setInterval(tick, 250);
  document.addEventListener('visibilitychange', () => {
    // Count up to the moment of leaving, and nothing while away.
    lastTick = performance.now();
    if (document.hidden && playing) save();
  });
  addEventListener('pagehide', () => { if (playing) save(); });

  // --- Dialogs ------------------------------------------------------------------------------------
  function open(id) {
    tick();
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    $(id).showModal();
  }
  document.querySelectorAll('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (e) => { if (e.target === dialog && outside(dialog, e)) dialog.close(); });
    dialog.addEventListener('close', () => { lastTick = performance.now(); });
  });
  const outside = (dialog, e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  const add = (parent, tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    parent.append(element);
    return element;
  };

  // A flat square in a piece's colors. style.css picks the ones for the theme.
  const paint = (element, piece) => {
    element.classList.add('swatch');
    for (const [name, dark] of [['light', false], ['dark', true]]) {
      const { color, edge } = Settings.colorsOf(piece, dark);
      element.style.setProperty(`--${name}-color`, color);
      element.style.setProperty(`--${name}-edge`, edge);
    }
  };

  function drawExample() {
    $('example').replaceChildren();
    const colorOf = new Map();
    PIECES.forEach((p, i) => covered(i, upright(), p.photoAt).forEach((c) => colorOf.set(c, p)));
    for (const s of squares) {
      const cell = add($('example'), 'span', colorOf.has(s.index) ? '' : 'today', colorOf.has(s.index) ? '' : s.label);
      cell.style.gridArea = `${4 - s.y} / ${s.x + 4}`;
      if (colorOf.has(s.index)) paint(cell, colorOf.get(s.index));
    }
  }

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  function drawFigures(list, { solved, streak, longest }, bestLabel, best) {
    list.replaceChildren();
    for (const [label, value] of [
      ['Solved', solved], ['Current streak', streak], ['Longest streak', longest], [bestLabel, best === null ? '–' : clockText(best)],
    ]) {
      const box = add(list, 'div');
      add(box, 'dt', '', label);
      add(box, 'dd', '', value);
    }
  }

  function openStats() {
    const stats = Store.stats();
    const done = game.done;
    $('stats-title').textContent = done ? 'Puzzle solved!' : 'Statistics';
    const total = countSolutions(month, day);
    const found = Store.foundCount(key);
    $('stats-lead').textContent = done
      ? `You solved ${MONTHS[month]} ${day} in ${clockText(game.elapsed)} with ${game.hints ? plural(game.hints, 'hint') : 'no hints'}. `
        + (found === total ? `That’s all ${plural(total, 'solution')} for this date!` : `${game.isNew ? 'You’ve now found' : 'You’d seen that one before. You’ve found'} ${found} of its ${total} solutions.`)
      : `${MONTHS[month]} ${day} has ${total} solutions. You’ve found ${found || 'none'}${found ? '' : ' so far'}.`;
    drawFigures($('stats-row'), stats, 'Best without hints', stats.best);
    $('order').replaceChildren();
    $('order').hidden = !done;
    if (done) {
      add($('order'), 'b', '', 'Your order');
      game.order.forEach((i) => { paint(add($('order'), 'span'), PIECES[i]); });
    }
    $('share').hidden = !done;
    signInProblem = '';
    drawSaving();
    countdown();
    open('stats');
  }

  function countdown() {
    const now = new Date();
    const left = Math.max(0, (new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 1000);
    $('countdown').textContent = `Next puzzle in ${Math.floor(left / 3600)}h ${Math.floor(left / 60) % 60}m`;
  }

  async function share() {
    const date = Store.dateFor(key).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    const text = `Blockdays\n${date}\n${clockText(game.elapsed)}, ${game.hints ? plural(game.hints, 'hint') : 'no hints'}\n`
      + game.order.map((i) => PIECES[i].emoji).join('');
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        $('share').textContent = 'Copied!';
        setTimeout(() => { $('share').textContent = 'Share'; }, 1800);
      }
    } catch (error) {
      if (error.name !== 'AbortError') $('share').textContent = 'Couldn’t copy';
    }
  }

  // --- Calendars ------------------------------------------------------------------------------------
  // Fills in a month of day buttons, the same in any year. `statusOf` and `onPick` are given days
  // such as '12-22'. Returns each day's status.
  function drawMonth(grid, m, statusOf, onPick) {
    grid.replaceChildren();
    const days = new Date(2024, m + 1, 0).getDate(); // A leap year, to include February 29.
    return Array.from({ length: days }, (_, i) => {
      const dayKey = Store.keyFor(new Date(2024, m, i + 1)).slice(5);
      const status = statusOf(dayKey);
      const button = add(grid, 'button', status, i + 1);
      button.dataset.day = dayKey;
      button.ariaLabel = `${MONTHS[m]} ${i + 1}${status ? `, ${status}` : ''}`;
      button.addEventListener('click', () => onPick(dayKey));
      return status;
    });
  }

  // --- Account --------------------------------------------------------------------------------------
  let signInProblem = '';
  async function signIn() {
    signInProblem = '';
    drawAccount();
    signInProblem = await Account.signIn();
    drawAccount();
  }

  // Whether the solve on show in the statistics made it to the player's account.
  function drawSaving() {
    const status = game.done ? Account.status(key) : null;
    const usedHints = game.done && game.hints > 0 && Account.user;
    $('saving').hidden = !status && !usedHints;
    const what = status?.daily ? 'time' : 'solution';
    $('saving-status').textContent = signInProblem || (usedHints ? 'Solves with hints aren’t saved to your account.' : {
      saving: 'Saving…',
      saved: status?.daily ? 'Saved to your history.' : 'Solution saved to your account.',
      known: status?.daily ? 'Your first time today is already saved.' : 'This solution is already in your account.',
      failed: `Your ${what} is saved on this device. It’ll be sent to your account next time you open the game.`,
      waiting: Account.state === 'ready' ? `Sign in to save this ${what} to your account.` : `Your ${what} is saved on this device.`,
    }[status?.state] ?? '');
    $('saving-sign-in').hidden = usedHints || status?.state !== 'waiting' || Account.state !== 'ready';
  }

  let history = null; // the account's result for each day, once loaded
  let historyProblem = false;
  let historyMonth = 0;
  let historyDay = null; // the day picked in the calendar, such as '12-22'
  let historyFound = null; // how many solutions the account has for it, once loaded
  let historyOwner = null;

  function openProfile() {
    signInProblem = '';
    historyMonth = month;
    historyDay = null;
    drawProfile();
    open('profile');
    loadHistory();
  }

  async function loadHistory() {
    const { user } = Account;
    if (!user) return;
    let results = null;
    try { results = await Account.results(); } catch (error) { console.warn('Couldn’t load history:', error); }
    if (Account.user?.uid !== user.uid) return;
    historyProblem = !results;
    history = results ?? history;
    drawProfile();
  }

  function drawProfile() {
    const { user, state } = Account;
    $('player-name').textContent = user ? user.displayName || user.email || 'Player' : 'Signed out';
    $('player-status').textContent = signInProblem || {
      unsupported: 'To sign in, open the game from a web address instead of a file.',
      loading: 'Connecting…',
      failed: 'Couldn’t connect. Check your connection, then refresh.',
      ready: !user ? 'Sign in to save your solves.'
        : historyProblem ? 'Your history couldn’t be loaded.'
          : !history ? 'Loading your history…' : user.email || 'Signed in with Google',
    }[state];
    $('sign-in').hidden = state !== 'ready' || !!user;
    $('sign-out').hidden = !user;
    $('history').hidden = !user || !history;
    if ($('history').hidden) return;

    const times = history.map((result) => result.durationMs / 1000).filter((time) => time > 0);
    drawFigures($('history-stats'), {
      solved: history.length, ...Store.streaks(new Set(history.map((result) => result.dateKey))),
    }, 'Best time', times.length ? Math.min(...times) : null);

    $('history-name').textContent = MONTHS[historyMonth];
    const solved = new Set(history.map((result) => result.dateKey.slice(5)));
    drawMonth($('history-month'), historyMonth, (dayKey) => (solved.has(dayKey) ? 'solved' : ''),
      (dayKey) => pickDay(historyDay === dayKey ? null : dayKey));
    drawDay();
  }

  function drawDay() {
    for (const button of $('history-month').children) {
      const picked = button.dataset.day === historyDay;
      button.classList.toggle('current', picked);
      button.ariaPressed = picked;
    }
    $('history-day').replaceChildren();
    if (!historyDay) {
      add($('history-day'), 'p', 'caption', 'Pick a day to see your times and solutions.');
      return;
    }
    const [m, d] = historyDay.split('-').map(Number);
    const total = countSolutions(m - 1, d);
    const heading = add($('history-day'), 'div', 'day-heading');
    add(heading, 'strong', '', `${MONTHS[m - 1]} ${d}`);
    add(heading, 'p', '', historyFound === null ? 'Solutions found: …' : `Solutions found: ${historyFound} of ${total}`);
    const results = dayResults();
    for (const { dateKey, durationMs } of results) add($('history-day'), 'p', '', `${dateKey.slice(0, 4)}: ${clockText(durationMs / 1000)}`);
    if (!results.length) add($('history-day'), 'p', 'caption', 'Solve this puzzle on its own day to save your time.');
  }
  const dayResults = () => history.filter((result) => result.dateKey.slice(5) === historyDay);

  async function pickDay(dayKey) {
    historyDay = dayKey;
    historyFound = null;
    drawDay();
    if (!dayKey) return;
    const { user } = Account;
    let solutions = null;
    try { solutions = await Account.solutions(dayKey); } catch (error) { console.warn('Couldn’t load solutions:', error); }
    if (historyDay !== dayKey || Account.user?.uid !== user.uid) return;
    historyFound = solutions ? new Set([...dayResults(), ...solutions].map((s) => s.board).filter(Boolean)).size : '?';
    drawDay();
  }

  const turnHistory = (by) => {
    historyMonth = (historyMonth + by + 12) % 12;
    historyDay = null;
    drawProfile();
  };

  function drawAccount() {
    drawSaving();
    drawProfile();
  }
  Account.onChange(() => {
    const owner = Account.user?.uid ?? null;
    if (owner !== historyOwner) {
      historyOwner = owner;
      history = historyDay = null;
      historyProblem = false;
      signInProblem = '';
      if ($('profile').open) loadHistory();
    }
    drawAccount();
  });

  // --- Archive --------------------------------------------------------------------------------------
  let archiveMonth = 0;
  function openArchive() {
    archiveMonth = month;
    drawArchive();
    open('archive');
  }
  function drawArchive() {
    $('month-name').textContent = MONTHS[archiveMonth];
    const statuses = drawMonth($('month'), archiveMonth, Store.progress, (dayKey) => {
      $('archive').close();
      load(Store.lastDate(dayKey));
      start();
    });
    $('month').querySelector(`[data-day="${key.slice(5)}"]`)?.classList.add('current');
    $('archive-progress').textContent = `${statuses.filter((status) => status === 'solved').length} of ${statuses.length} solved`;
  }
  const turnPage = (by) => {
    archiveMonth = (archiveMonth + by + 12) % 12;
    drawArchive();
  };

  // --- Settings -------------------------------------------------------------------------------------
  const settingInputs = document.querySelectorAll('#settings input');
  function drawSettings() {
    for (const input of settingInputs) {
      if (input.type === 'radio') input.checked = Settings[input.name] === input.value;
      else input.checked = Settings[input.name];
    }
  }
  for (const input of settingInputs) {
    input.addEventListener('change', () => Settings.set(input.name, input.type === 'radio' ? input.value : input.checked));
  }
  // Also when the device changes, for the settings that follow it.
  Settings.onChange(() => {
    drawSettings();
    view.restyle();
  });

  // --- Starting up ----------------------------------------------------------------------------------
  function load(nextKey) {
    if (playing) save();
    key = nextKey;
    const date = Store.dateFor(key);
    month = date.getMonth();
    day = date.getDate();
    game = structuredClone(Store.day(key) ?? blank());
    selected = -1;
    selectNext();
    drag = carried = null;
    lastSpots = [];
    view.showGhost(0, null, null);

    const dayOfYear = Math.round((date - new Date(date.getFullYear(), 0, 1)) / 864e5) + 1;
    view.setDate({ month, day });
    const long = date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    $('date').textContent = long;
    $('splash-date').textContent = long;
    $('splash-number').textContent = `No. ${dayOfYear}`;
    $('play').textContent = game.done ? 'See Puzzle' : game.order.length ? 'Continue' : 'Play';
    tick();
  }

  function start() {
    playing = true;
    spin = null;
    canvas.style.cursor = '';
    lastTick = performance.now();
    document.body.classList.remove('intro');
    frameBoard();
    show({ stagger: 0.035 });
    if (!Store.seenHelp) {
      setTimeout(() => {
        if (!playing) return;
        Store.seenHelp = true;
        open('help');
      }, 900);
    }
  }

  // Returns to the opening screen. The puzzle is saved, to continue from there.
  function goBack() {
    tick();
    load(key);
    playing = false;
    canvas.style.cursor = '';
    document.body.classList.add('intro');
    showIntro();
    $('play').focus({ preventScroll: true });
  }

  const playInsets = () => ({
    top: document.querySelector('header').offsetHeight + 6,
    bottom: document.querySelector('footer').offsetHeight + 2,
  });

  // Makes room for the pieces below the board, or centers the board once it's solved.
  const frameBoard = (options) => view.setView(game.done ? 'solved' : 'play', playInsets(), options);

  // The pieces hover over the board on the opening screen, arranged as in the photo.
  // That's a solution for January 1, so show some other day's that day.
  function showIntro() {
    const arrangement = month === 0 && day === 1
      ? solve(6, 1).sort((a, b) => a.piece - b.piece)
      : PIECES.map((p) => ({ o: upright(), at: p.photoAt }));
    view.setView('intro', { top: 16, bottom: $('splash').offsetHeight + 8 });
    view.sync(arrangement);
  }

  view.onLayout = () => {
    if (playing) {
      frameBoard({ jump: true });
      show();
    } else showIntro();
    view.settle();
    if (!playing) view.setView('intro', { top: 16, bottom: $('splash').offsetHeight + 8 }, { jump: true });
  };

  $('play').addEventListener('click', start);
  $('go-back').addEventListener('click', goBack);
  for (const id of Object.keys(TURNS)) $(id).addEventListener('click', () => reorient(id));
  $('hint').addEventListener('click', hint);

  // The real button follows the red key in the scene, and tells it when it's pressed.
  const reset = $('reset');
  view.onFrame = () => {
    if (!playing) return;
    const { left, top, width, height } = view.resetArea();
    const tall = Math.max(height, 40); // big enough for a finger
    reset.style.transform = `translate(${left}px, ${top - (tall - height) / 2}px)`;
    reset.style.width = `${width}px`;
    reset.style.height = `${tall}px`;
  };
  reset.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') view.touchReset({ hover: true }); });
  reset.addEventListener('pointerdown', () => view.touchReset({ press: true }));
  reset.addEventListener('pointerup', () => view.touchReset({ press: false }));
  for (const type of ['pointerleave', 'pointercancel']) reset.addEventListener(type, () => view.touchReset({ hover: false, press: false }));
  reset.addEventListener('click', () => {
    view.tapReset();
    resetGame();
  });

  $('results').addEventListener('click', openStats);
  $('share').addEventListener('click', share);
  $('open-help').addEventListener('click', () => open('help'));
  $('open-stats').addEventListener('click', openStats);
  $('open-profile').addEventListener('click', openProfile);
  $('open-settings').addEventListener('click', () => open('settings'));
  for (const id of ['sign-in', 'saving-sign-in']) $(id).addEventListener('click', signIn);
  $('sign-out').addEventListener('click', () => Account.signOut());
  $('history-back').addEventListener('click', () => turnHistory(-1));
  $('history-next').addEventListener('click', () => turnHistory(1));
  for (const id of ['splash-archive', 'stats-archive']) $(id).addEventListener('click', openArchive);
  $('month-back').addEventListener('click', () => turnPage(-1));
  $('month-next').addEventListener('click', () => turnPage(1));

  drawExample();
  drawSettings();
  // ?date=2026-07-04 opens a past puzzle.
  const asked = new URLSearchParams(location.search).get('date');
  const valid = asked && /^\d{4}-\d\d-\d\d$/.test(asked) && Store.keyFor(Store.dateFor(asked)) === asked && asked <= Store.today();
  load(valid ? asked : Store.today());

  // ?lights opens the lighting controls, only on your own computer. They aren't deployed.
  if (new URLSearchParams(location.search).has('lights') && ['', 'localhost', '127.0.0.1'].includes(location.hostname)) {
    const script = document.createElement('script');
    script.src = 'admin/lights.js';
    script.onload = () => LightingAdmin(view.studio);
    document.body.append(script);
  }
})();
