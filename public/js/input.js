// Turns the pointer, the keyboard, and the buttons around the board into moves.
// `state` is described in game.js.
function createInput(state, view, moves, canvas, hintPrompt) {
  const { $ } = Page;

  // --- Spinning the opening screen ------------------------------------------------------------
  // How long before letting go counts toward the speed of a flick, in ms.
  const FLICK_MS = 80;

  function moveSpin(e) {
    if (e.pointerId !== state.spin.id) return;
    if (!state.spin.lifted) {
      if (Math.abs(e.clientX - state.spin.x) < 6) return;
      state.spin.lifted = true;
      state.spin.x = e.clientX;
      canvas.style.cursor = 'grabbing';
    }
    view.spinBy(e.clientX - state.spin.x);
    state.spin.x = e.clientX;
    const recent = state.spin.trail.filter(({ time }) => e.timeStamp - time < FLICK_MS);
    state.spin.trail = [...recent, { x: e.clientX, time: e.timeStamp }];
  }

  function endSpin(e, cancelled) {
    if (e.pointerId !== state.spin.id) return;
    const { lifted, trail } = state.spin;
    state.spin = null;
    canvas.style.cursor = '';
    const from = trail.find(({ time }) => e.timeStamp - time < FLICK_MS);
    if (!lifted || cancelled || !from) return;
    view.flickSpin(((e.clientX - from.x) / Math.max(e.timeStamp - from.time, 16)) * 1000);
  }

  // --- Pointer ------------------------------------------------------------------------------
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.playing) {
      if (state.spin || e.button !== 0 || Settings.flat) return;
      state.spin = { id: e.pointerId, x: e.clientX, lifted: false, trail: [] };
      view.grabSpin();
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (state.game.done || state.drag || e.button !== 0) return;
    const piece = view.pieceAt(e.clientX, e.clientY, state.game.pieces);
    if (state.carried?.piece !== piece) moves.dropCarried();
    if (piece < 0) {
      moves.selectNext();
      moves.show();
      return;
    }
    const p = view.pointAt(e.clientX, e.clientY, view.piecePosition(piece).z);
    const center = view.piecePosition(piece);
    const scale = view.pieceScale(piece);
    state.drag = {
      piece, id: e.pointerId,
      startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
      grip: { x: (center.x - p.x) / scale, y: (center.y - p.y) / scale },
      lifted: false, spot: null, over: -1, // the free spot on the board or the piece in the row that it's over
    };
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (state.spin) moveSpin(e);
    if (!state.playing) return;
    if (!state.drag) {
      const canGrab = !state.game.done && e.pointerType !== 'touch';
      const isOnPiece = canGrab && view.pieceAt(e.clientX, e.clientY, state.game.pieces) >= 0;
      canvas.style.cursor = isOnPiece ? 'grab' : '';
      return;
    }
    if (e.pointerId !== state.drag.id) return;
    state.drag.x = e.clientX;
    state.drag.y = e.clientY;
    if (!state.drag.lifted) {
      if (Math.hypot(state.drag.x - state.drag.startX, state.drag.y - state.drag.startY) < 6) return;
      moves.lift();
      canvas.style.cursor = 'grabbing';
    }
    moves.moveDrag();
    moves.show();
  });

  function endDrag(e, cancelled) {
    if (state.spin) endSpin(e, cancelled);
    if (!state.drag || e.pointerId !== state.drag.id) return;
    const { piece, lifted, spot, over, at, before } = state.drag;
    state.drag = null;
    document.body.classList.remove('dragging');
    canvas.style.cursor = '';
    if (!lifted) {
      if (cancelled) return;
      if (state.carried) {
        moves.place();
        return;
      }
      if (state.selected === piece) moves.selectNext();
      else moves.select(piece);
      moves.show();
      return;
    }
    if (spot && !cancelled) {
      moves.put(piece, spot);
      return;
    }
    if (over >= 0 && !cancelled) {
      moves.putInRow(piece, over, before);
      return;
    }
    view.showGhost(piece, null, null);
    if (cancelled) {
      if (moves.undoLift(piece, before)) return;
    } else if (at) {
      moves.shakeBlockers(piece, Rules.lineUp(piece, state.game.pieces[piece].o, view.dropPoint(at)));
    }
    moves.select(piece, before.at);
    moves.show();
  }
  canvas.addEventListener('pointerup', (e) => endDrag(e, false));
  canvas.addEventListener('pointercancel', (e) => endDrag(e, true));
  // Keeps Safari from zooming on a double tap, which it does wherever pinching is allowed.
  canvas.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); });
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!state.playing || state.game.done) return;
    if (state.drag && !state.drag.lifted) return;
    const piece = state.drag?.piece ?? view.pieceAt(e.clientX, e.clientY, state.game.pieces);
    if (piece >= 0) moves.reorient('flip-sideways', { piece });
  });

  // --- Keyboard -------------------------------------------------------------------------------
  const KEYS = {
    q: ['turn-left'], e: ['turn-right'],
    w: ['flip-over'], s: ['flip-over', { backward: true }],
    d: ['flip-sideways'], a: ['flip-sideways', { backward: true }],
  };
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  // Outline the board only when it was reached with Tab, not on every key press.
  document.addEventListener('keyup', (e) => { if (e.key === 'Tab') canvas.classList.add('tabbed'); });
  canvas.addEventListener('blur', () => canvas.classList.remove('tabbed'));
  // Space and Enter press a button reached with Tab. One that was clicked also keeps the focus, but then they're for
  // the piece.
  let tabbing = false;
  let spaceTaken = false;
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab') tabbing = true; }, true);
  document.addEventListener('pointerdown', () => { tabbing = false; }, true);
  document.addEventListener('keyup', (e) => {
    if (e.key !== ' ' || !spaceTaken) return;
    e.preventDefault(); // Some browsers press the focused button now, not on the way down.
    spaceTaken = false;
  });
  // Shift+2 and Shift+3 go by where the key is, since what they type depends on the keyboard. On some, such as French
  // ones, it's the number itself, which picks a piece.
  const VIEWS = { Digit2: '2d', Digit3: '3d' };
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || Page.isDialogOpen()) return;
    const nextView = e.shiftKey && !/\d/.test(e.key) && VIEWS[e.code];
    if (nextView) {
      if (e.repeat || state.drag) return;
      Settings.set('view', nextView);
      if (nextView === '3d' && Settings.lacks3D) $('open-settings').click(); // It says why there.
      return;
    }
    if (!state.playing) return;
    if (e.key.toLowerCase() === 'r') {
      if (!e.repeat) $('reset').click(); // Also works once solved.
    } else if (!state.game.done) {
      pressKey(e);
    }
  });

  function pressKey(e) {
    const pressed = e.key.toLowerCase();
    if (KEYS[pressed]) {
      moves.reorient(...KEYS[pressed]);
      return;
    }
    if (state.drag) return;
    if (ARROWS[e.key]) pressArrow(e);
    else if (e.key === ' ' || e.key === 'Enter') pressMainKey(e);
    else if (e.key === 'Escape') moves.backToStage();
    else if (/^[1-8]$/.test(e.key)) moves.pick(Number(e.key) - 1);
    else if (pressed === 'h' && !e.repeat && Settings.hints) hintPrompt.request(); // Not while the button is hidden.
  }

  function pressArrow(e) {
    e.preventDefault();
    const [dx, dy] = ARROWS[e.key];
    if (moves.overBoard()) moves.carry(dx, dy);
    else if (dx) moves.pickBeside(dx);
  }

  // Space lifts a piece or sends it back, and Enter puts it down.
  function pressMainKey(e) {
    if (tabbing && e.target.closest('button')) return;
    e.preventDefault();
    const isSpace = e.key === ' ';
    if (isSpace) spaceTaken = true;
    if (e.repeat) return;
    if (isSpace) moves.toggleHover();
    else moves.place();
  }

  // --- Buttons --------------------------------------------------------------------------------
  const tools = document.querySelector('.tools.playing');
  const ACTIONS = { hint: () => hintPrompt.request() };
  for (const id of Object.keys(moves.TURNS)) ACTIONS[id] = () => moves.reorient(id);
  for (const [id, act] of Object.entries(ACTIONS)) $(id).addEventListener('click', act);

  // Each finger presses its own button, without waiting for a click. When two taps overlap, Safari only clicks once,
  // halfway between them, which is the hint button for the two that flip.
  const CLICK_MS = 500; // how long after a touch its click can still come
  const presses = new Map(); // where each finger went down on a button, by pointer: { button, x, y }
  let touchedAt = -Infinity; // when a finger that went down on one of these buttons was last lifted or interrupted
  const expectClick = () => { touchedAt = -Infinity; }; // The next one isn't from that finger.
  document.addEventListener('pointerdown', (e) => {
    const button = tools.contains(e.target) ? e.target.closest('button') : null;
    if (button && e.pointerType === 'touch') presses.set(e.pointerId, { button, x: e.clientX, y: e.clientY });
    else expectClick();
  }, true);
  document.addEventListener('pointerup', (e) => {
    const press = presses.get(e.pointerId);
    if (!press) return;
    presses.delete(e.pointerId);
    touchedAt = e.timeStamp;
    // Sliding off a button before letting go cancels it. It shrinks while it's pressed, so a finger on its edge that
    // stays still can end up just outside.
    const { button, x, y } = press;
    const isStill = Math.hypot(e.clientX - x, e.clientY - y) < 6;
    if (isStill || button.contains(document.elementFromPoint(e.clientX, e.clientY))) ACTIONS[button.id]();
  });
  document.addEventListener('pointercancel', (e) => { if (presses.delete(e.pointerId)) touchedAt = e.timeStamp; });
  document.addEventListener('keydown', expectClick, true); // Keys can click buttons too.
  // Wherever it lands: the last hint can put another button there.
  document.addEventListener('click', (e) => {
    if (e.timeStamp - touchedAt > CLICK_MS) return;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  // The real button follows the red key in the scene, and tells it when it's pressed.
  const reset = $('reset');
  function resetSpot() {
    const { left, top, width, height } = view.resetArea();
    const tall = Math.max(height, 40); // big enough for a finger
    return { left, top: top - (tall - height) / 2, width, height: tall };
  }
  // The buttons around the board follow it too, and grow and shrink along with it. They're laid out once for each trip
  // of the camera, as big as they'll be at the end of it. On the way, they're only moved and scaled, which browsers do
  // without laying out or drawing anything again.
  const toolGroup = { element: tools, spot: view.toolsSpot, square: 1 };
  const results = { element: document.querySelector('.tools.solved'), spot: view.resultsSpot, square: 1 };
  const resetSize = { width: 1, height: 1 };
  function layOut() {
    for (const group of [toolGroup, results]) {
      group.square = group.spot().square;
      group.element.style.setProperty('--square', `${group.square}px`);
    }
    const { width, height } = resetSpot();
    Object.assign(resetSize, { width, height });
    Object.assign(reset.style, { width: `${width}px`, height: `${height}px` });
  }
  let trip; // the one they're laid out for
  let move; // where the camera was when they were last moved
  let shown; // the group on show then
  view.onFrame = () => {
    const group = state.game.done ? results : toolGroup;
    if (!state.playing || (move === view.moves && shown === group)) return;
    move = view.moves;
    shown = group;
    if (trip !== view.trips) {
      trip = view.trips;
      view.onArrival(layOut);
    }
    const { left, top, square } = group.spot();
    const { style } = group.element;
    style.transform = `translate(${left}px, ${top}px) scale(${square / group.square})`;
    // Without this, they'd be drawn again for every step of the way. With it, they'd be a little blurry once there.
    style.willChange = square === group.square ? '' : 'transform';
    if (hintPrompt.isOpen) hintPrompt.place();
    const spot = resetSpot();
    const scale = `scale(${spot.width / resetSize.width}, ${spot.height / resetSize.height})`;
    reset.style.transform = `translate(${spot.left}px, ${spot.top}px) ${scale}`;
  };
  reset.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') view.touchReset({ hover: true }); });
  reset.addEventListener('pointerdown', () => view.touchReset({ press: true }));
  reset.addEventListener('pointerup', () => view.touchReset({ press: false }));
  for (const type of ['pointerleave', 'pointercancel']) {
    reset.addEventListener(type, () => view.touchReset({ hover: false, press: false }));
  }
  reset.addEventListener('click', () => {
    view.tapReset();
    moves.resetGame();
  });
}
