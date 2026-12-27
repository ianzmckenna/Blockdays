// Turns the pointer, the keyboard, and the buttons around the board into moves.
// `state` is described in game.js.
function createInput(state, view, moves, canvas) {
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
    state.spin.trail = [...state.spin.trail.filter(({ time }) => e.timeStamp - time < FLICK_MS), { x: e.clientX, time: e.timeStamp }];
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
      if (state.spin || e.button !== 0) return;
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
      piece, id: e.pointerId, touch: e.pointerType === 'touch',
      startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
      grip: { x: (center.x - p.x) / scale, y: (center.y - p.y) / scale },
      lifted: false, spot: null,
    };
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (state.spin) moveSpin(e);
    if (!state.playing) return;
    if (!state.drag) {
      const hovering = !state.game.done && e.pointerType !== 'touch' && view.pieceAt(e.clientX, e.clientY, state.game.pieces) >= 0;
      canvas.style.cursor = hovering ? 'grab' : '';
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
    const { piece, lifted, spot, at, before } = state.drag;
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
      else state.selected = piece;
      moves.show();
      return;
    }
    view.showGhost(piece, null, null);
    if (spot && !cancelled) moves.put(piece, spot);
    else if (!cancelled || !moves.undoLift(piece, before)) {
      if (at && !cancelled) moves.shakeBlockers(piece, Rules.lineUp(piece, state.game.pieces[piece].o, view.dropPoint(at)));
      state.selected = piece;
      moves.show();
    }
  }
  canvas.addEventListener('pointerup', (e) => endDrag(e, false));
  canvas.addEventListener('pointercancel', (e) => endDrag(e, true));
  // Keeps Safari from zooming on a double tap, which it does wherever pinching is allowed.
  canvas.addEventListener('touchend', (e) => { if (e.cancelable) e.preventDefault(); });
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!state.playing || state.game.done) return;
    const piece = state.drag?.lifted ? state.drag.piece : view.pieceAt(e.clientX, e.clientY, state.game.pieces);
    if (piece >= 0 && !(state.drag && !state.drag.lifted)) moves.reorient('flip-sideways', { piece });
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
    if (!state.playing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const pressed = e.key.toLowerCase();
    if (pressed === 'r') {
      if (!e.repeat) $('reset').click(); // Also works once solved.
      return;
    }
    if (state.game.done) return;
    const onButton = tabbing && e.target.closest('button');
    if (KEYS[pressed]) moves.reorient(...KEYS[pressed]);
    else if (state.drag) return;
    else if (ARROWS[e.key]) {
      e.preventDefault();
      const [dx, dy] = ARROWS[e.key];
      if (moves.overBoard()) moves.carry(dx, dy);
      else if (dx) moves.pickBeside(dx);
    } else if (/^[1-8]$/.test(e.key)) {
      moves.pick(Number(e.key) - 1);
    } else if (pressed === 'h') {
      if (!e.repeat && Settings.hints) moves.hint(); // Not while the button is hidden.
    } else if (e.key === ' ' && !onButton) {
      e.preventDefault();
      spaceTaken = true;
      if (!e.repeat) moves.toggleHover();
    } else if (e.key === 'Enter' && !onButton) {
      e.preventDefault();
      if (!e.repeat) moves.place();
    } else if (e.key === 'Escape') {
      moves.backToStage();
    }
  });

  // --- Buttons --------------------------------------------------------------------------------
  for (const id of Object.keys(moves.TURNS)) $(id).addEventListener('click', () => moves.reorient(id));
  $('hint').addEventListener('click', moves.hint);

  // The real button follows the red key in the scene, and tells it when it's pressed.
  const reset = $('reset');
  // So do the buttons around the board, which grow and shrink along with it.
  const [tools, results] = ['.tools.playing', '.tools.solved'].map((name) => document.querySelector(name));
  function follow(element, { left, top, square }) {
    element.style.transform = `translate(${left}px, ${top}px)`;
    element.style.setProperty('--square', `${square}px`);
  }
  view.onFrame = () => {
    if (!state.playing) return;
    follow(tools, view.toolsSpot());
    follow(results, view.resultsSpot());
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
    moves.resetGame();
  });
}
