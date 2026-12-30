// The board and the pieces, in 3D or 2D. The game tells the scene where each piece should be; the scene works out
// how it gets there. This puts its parts together and runs the animation. Nothing is drawn while nothing moves.
//
// - layout.js: where everything belongs
// - rendering.js: light, shadows, colors, and drawing, or flatRendering.js in 2D
// - camera.js: the player's view, or flatCamera.js in 2D
// - motion.js: when and how the pieces move
// - resetKey.js: the Reset Game key

// One of the two. Each has a canvas and an animation of its own, and only one is shown at a time.
function createPicture(canvas, isFlat, onFrame) {
  const { clamp } = THREE.MathUtils;
  const SMOOTH = 1 / 60; // seconds between frames when the device keeps up
  const RESTFUL = 1 / 30; // the same for the opening screen while everything on it is slow, to save the battery
  const REST_AFTER = 60; // seconds without a touch until the opening screen stops swaying, to save the battery
  const EASE_SECONDS = 1; // how long the swaying takes to stop or start again
  const SHORTEST_FRAME = 0.001; // seconds
  const LONGEST_FRAME = 0.25; // seconds; a longer gap is most likely a pause, such as a switch to another tab

  const layout = createLayout(isFlat);
  const rendering = (isFlat ? createFlatRendering : createRendering)(canvas, layout, wake);
  const view = (isFlat ? createFlatCamera : createCamera)(canvas, layout, rendering, wake);
  const resetKey = createResetKey(layout, rendering, view, wake);
  const motion = createMotion(layout, rendering, view, wake);
  rendering.build();

  // --- Animation ----------------------------------------------------------------------
  let isShown = false;
  let running = false;
  let starting = false; // no time between frames to go by yet
  let resting = false; // on the opening screen, with everything on it slow
  let last = 0;
  let liveliness = 1; // how fast time goes by for the opening screen's swaying, from 0 to 1, so it can slow to a stop
  let touched = performance.now(); // when the player last did something
  function wake() {
    if (resting) starting = true;
    resting = false;
    if (running || !isShown) return;
    running = true;
    starting = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  // Whether anyone is likely to be looking at the opening screen, rather than at a dialog over it or away.
  const isWatched = (now) => now - touched < REST_AFTER * 1000 && !Page.isDialogOpen();
  function stir() {
    touched = performance.now();
    if (!running && view.mode === 'intro' && !Settings.calm) wake();
  }
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'close']) { // 'close' is for dialogs
    document.addEventListener(type, stir, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) stir(); });

  function frame(now) {
    if (!isShown) {
      running = false;
      return;
    }
    const gap = (now - last) / 1000;
    // Slightly early is close enough, since frames never come exactly on time.
    if (resting && gap < RESTFUL - SMOOTH / 4) {
      requestAnimationFrame(frame);
      return;
    }
    if (!starting && gap <= LONGEST_FRAME) rendering.keepPace(gap, resting ? RESTFUL : SMOOTH);
    starting = false;
    last = now;
    // Things move by the real time since the last frame, so animations take as long on a slow phone as on a fast one.
    // A pause only counts as one long frame, so they pick up about where they were.
    if (advance(now, clamp(gap, SHORTEST_FRAME, LONGEST_FRAME))) requestAnimationFrame(frame);
    else running = false;
  }

  // Moves everything forward by `dt` seconds, and draws it. Returns whether any of it is still moving.
  function advance(now, dt) {
    const moving = moveAll(now, dt);
    onFrame();
    rendering.draw(view.camera, !moving);
    return moving;
  }

  // Moves everything forward by `dt` seconds. Returns whether any of it is still moving.
  function moveAll(now, dt) {
    liveliness = clamp(liveliness + (isWatched(now) ? dt : -dt) / EASE_SECONDS, 0, 1);
    const cameraMoving = view.move(dt, dt * liveliness);
    const piecesMoving = motion.move(dt, dt * liveliness);
    const fading = rendering.fade();
    const keyMoving = resetKey.move(dt);
    const isIntro = view.mode === 'intro';
    const swaying = isIntro && !Settings.calm && liveliness > 0;
    resting = isIntro && view.slow && motion.slow && !fading;
    return swaying || cameraMoving || piecesMoving || fading || keyMoving;
  }

  // The window can go to a screen with more or fewer pixels without changing size.
  function followPixels() {
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => {
      wake();
      followPixels();
    }, { once: true });
  }
  followPixels();

  // Draws it again right away, in the same place.
  const redraw = () => advance(performance.now(), SHORTEST_FRAME);

  // Its canvas is empty while it isn't shown, so it doesn't cover the other one.
  function show(value) {
    isShown = value;
    if (isShown) wake();
    else {
      motion.stopShow();
      rendering.clear();
    }
  }

  const { setView, grabSpin, spinBy, flickSpin, pointAt, dropPoint, onArrival } = view;
  const { setDate, sync, showGhost, nudge, shake, celebrate, pieceAt, rowPieceAt } = motion;
  return {
    isFlat, show, redraw, setView, grabSpin, spinBy, flickSpin, pointAt, dropPoint, onArrival,
    setDate, sync, showGhost, nudge, shake, celebrate, pieceAt, rowPieceAt,
    // Puts everything straight where it belongs.
    settle() {
      motion.settle();
      resetKey.settle();
    },
    piecePosition: motion.positionOf,
    pieceScale: (i) => motion.pieces[i].scale,
    touchReset: resetKey.touch,
    tapReset: resetKey.tap,
    resetArea: () => view.areaOf(resetKey.corners),
    toolsSpot: () => view.spotOf(layout.toolsAt()),
    resultsSpot: () => view.spotOf(layout.resultsAt()),
    get moves() { return view.moves; },
    get trips() { return view.trips; },
    restyle: wake,
    // For the controls in admin.
    studio: {
      scene: rendering.scene,
      camera: view.camera,
      LIGHTING: rendering.LIGHTING,
      setLighting(lighting) {
        rendering.setLighting(lighting);
        wake();
      },
      setOverview: view.setOverview,
      INTRO: layout.INTRO,
      setIntro(values) {
        layout.setIntro(values);
        view.endSpin();
      },
    },
  };
}

// What the game uses. It does everything with the picture that's shown.
function createScene(canvas) {
  const api = { onLayout: null, onFrame: null };
  const pictures = new Map(); // each one is made once it's needed
  let picture = null;

  function pictureFor(isFlat) {
    if (!pictures.has(isFlat)) {
      const itsCanvas = isFlat ? document.getElementById('flat-scene') : canvas;
      pictures.set(isFlat, createPicture(itsCanvas, isFlat, () => api.onFrame?.()));
    }
    return pictures.get(isFlat);
  }
  // Goes to 2D or 3D. Returns whether that's a change. The new picture doesn't know about the game yet.
  function setFlat(isFlat) {
    if (picture?.isFlat === isFlat) return false;
    let next;
    try {
      next = pictureFor(isFlat);
    } catch (error) {
      if (isFlat) throw error;
      console.error(error); // This browser has no WebGL, or it's turned off.
      Settings.goFlat();
      return setFlat(true);
    }
    picture?.show(false);
    picture = next;
    picture.show(true);
    return true;
  }
  setFlat(Settings.flat);

  // Whatever onLayout does has to call setView, which fits everything to the page's new size. That empties the canvas.
  // The browser is about to show it, and the next frame comes too late for that, so it's drawn again right away.
  new ResizeObserver(() => {
    api.onLayout?.();
    picture.redraw();
  }).observe(canvas);

  for (const name of [
    'setView', 'grabSpin', 'spinBy', 'flickSpin', 'pointAt', 'dropPoint', 'onArrival', 'setDate', 'sync', 'settle',
    'showGhost', 'nudge', 'shake', 'celebrate', 'pieceAt', 'rowPieceAt', 'piecePosition', 'pieceScale', 'touchReset', 'tapReset',
    'resetArea', 'toolsSpot', 'resultsSpot', 'restyle',
  ]) api[name] = (...values) => picture[name](...values);
  // Both count from 0, so these say which one it is too.
  const inPicture = (count) => `${picture.isFlat ? '2d' : '3d'} ${count}`;
  return Object.defineProperties(Object.assign(api, { setFlat }), {
    moves: { get: () => inPicture(picture.moves) },
    trips: { get: () => inPicture(picture.trips) },
    studio: { get: () => pictureFor(false).studio },
  });
}
