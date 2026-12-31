// The board and the pieces, in 3D or 2D. The game tells the scene where each piece should be; the scene works out
// how it gets there. This puts its parts together and runs the animation. Nothing is drawn while nothing moves.
//
// - layout.js: where everything belongs
// - paints.js and lighting.js: colors, the sun and soft light
// - rendering.js: drawing, with light and shadows, or flatRendering.js in 2D
// - camera.js: the player's view, or flatCamera.js in 2D
// - motion.js: when and how the pieces move
// - resetKey.js: the Reset Game key
// - crossing.js: the animation between 3D and 2D

// One of the two. Each has a canvas and an animation of its own, and only one is shown at a time, except while one
// turns into the other.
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
  let isStale = true; // whether anything has changed that isn't drawn yet, other than by moving; for crossing.js
  function wake() {
    isStale = true;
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

  function show() {
    isShown = true;
    wake();
  }
  // Stops where it is. What it drew stays.
  function pause() {
    isShown = false;
  }
  // Its canvas is empty while it isn't shown, so it doesn't cover the other one.
  function hide() {
    pause();
    motion.stopShow();
    rendering.clear();
  }

  const { setView, grabSpin, spinBy, flickSpin, pointAt, dropPoint, onArrival } = view;
  const { setDate, sync, showGhost, nudge, shake, celebrate, pieceAt, rowPieceAt } = motion;
  return {
    isFlat, show, pause, hide, redraw, setView, grabSpin, spinBy, flickSpin, pointAt, dropPoint, onArrival,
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
    // For crossing.js.
    canvas, layout, rendering, view, motion,
    // Moves everything forward by `dt` seconds, if only a little. Returns whether it looks any different.
    moveOn(now, dt) {
      const isDifferent = moveAll(now, Math.max(dt, SHORTEST_FRAME)) || isStale;
      isStale = false;
      return isDifferent;
    },
    // For the controls in admin.
    studio: {
      scene: rendering.scene,
      camera: view.camera,
      LIGHTING,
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
  const resetTouch = { hover: false, press: false }; // what the pointer does to the Reset Game button now
  let picture = null;
  let leaving = null; // the one before, until the crossing starts
  let crossing = null; // made once it's needed too

  function pictureFor(isFlat) {
    if (!pictures.has(isFlat)) {
      const itsCanvas = isFlat ? document.getElementById('flat-scene') : canvas;
      const made = createPicture(itsCanvas, isFlat, () => api.onFrame?.());
      made.touchReset(resetTouch);
      pictures.set(isFlat, made);
    }
    return pictures.get(isFlat);
  }
  // Makes the one that isn't shown, since that takes a moment. Then it's there when the player picks it.
  function prepare() {
    const isFlat = !picture.isFlat;
    if (pictures.has(isFlat)) return;
    try {
      pictureFor(isFlat).rendering.warmUp();
    } catch { /* This browser can't draw in 3D. The player hears about it when picking that. */ }
  }
  // The one that isn't shown, or on the way out.
  const other = () => pictureFor(!picture.isFlat);
  // Goes to 2D or 3D. Returns whether that's a change. The new picture doesn't know about the game yet. Once it does,
  // `cross` has to be called to show it.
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
    leaving = picture;
    leaving?.pause();
    picture = next;
    return true;
  }
  // Shows the picture that setFlat went to, by turning the one before into it.
  function cross() {
    if (!leaving) {
      picture.show();
      return;
    }
    leaving = null;
    crossing ??= createCrossing(pictureFor(false), pictureFor(true), {
      onFrame: () => api.onFrame?.(),
      onEnd: () => {
        other().hide();
        picture.show();
      },
    });
    pictureFor(false).grabSpin(); // It would turn further and further from where it's going.
    crossing.start(picture.isFlat);
  }
  setFlat(Settings.flat);
  cross();

  // Whatever onLayout does has to call setView, which fits everything to the page's new size. That empties the canvas.
  // The browser is about to show it, and the next frame comes too late for that, so it's drawn again right away.
  new ResizeObserver(() => {
    api.onLayout?.();
    (crossing?.isRunning ? crossing : picture).redraw();
  }).observe(canvas);

  for (const name of [
    'grabSpin', 'spinBy', 'flickSpin', 'pointAt', 'dropPoint', 'pieceAt', 'rowPieceAt', 'piecePosition', 'pieceScale',
    'restyle',
  ]) api[name] = (...values) => picture[name](...values);
  // While one picture turns into the other, both have to know what happens in the game.
  function tell(name, ...values) {
    if (crossing?.isRunning) other()[name](...values);
    return picture[name](...values);
  }
  for (const name of ['setDate', 'sync', 'settle', 'nudge', 'shake', 'celebrate', 'tapReset']) {
    api[name] = (...values) => tell(name, ...values);
  }
  // Playing ends the spinning of the opening screen, also if that was in 3D and the game is in 2D now.
  api.setView = (mode, ...options) => {
    if (mode !== 'intro' && picture.isFlat) pictures.get(false)?.view.endSpin();
    return tell('setView', mode, ...options);
  };
  // The one that isn't shown has to know these too, or it would still look that way the next time.
  api.showGhost = (...values) => {
    for (const each of pictures.values()) each.showGhost(...values);
  };
  api.touchReset = (touch) => {
    Object.assign(resetTouch, touch);
    for (const each of pictures.values()) each.touchReset(touch);
  };
  // The buttons go from their places in one to those in the other. Where they arrive is only up to the new one.
  let isArriving = false;
  for (const name of ['resetArea', 'toolsSpot', 'resultsSpot']) {
    api[name] = () => (crossing?.isRunning && !isArriving && crossing.spotOf(name)) || picture[name]();
  }
  api.onArrival = (measure) => picture.onArrival(() => {
    isArriving = true;
    const result = measure();
    isArriving = false;
    return result;
  });
  // Both count from 0, so these say which one it is too.
  const inPicture = (count) => `${picture.isFlat ? '2d' : '3d'} ${count}`;
  return Object.defineProperties(Object.assign(api, { setFlat, cross, prepare }), {
    isCrossing: { get: () => Boolean(crossing?.isRunning) },
    moves: { get: () => (crossing?.isRunning ? `crossing ${crossing.moves}` : inPicture(picture.moves)) },
    trips: { get: () => inPicture(picture.trips) },
    studio: { get: () => pictureFor(false).studio },
  });
}
