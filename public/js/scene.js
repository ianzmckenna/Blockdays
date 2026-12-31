// Everything you see in 3D. The game tells the scene where each piece should be; the scene works out
// how it gets there. This puts its parts together and runs the animation. Nothing is drawn while nothing moves.
//
// - layout.js: where everything belongs
// - rendering.js: light, shadows, colors, and drawing
// - camera.js: the player's view
// - motion.js: when and how the pieces move
// - resetKey.js: the Reset Game key
function createScene(canvas) {
  const { clamp } = THREE.MathUtils;
  const SMOOTH = 1 / 60; // seconds between frames when the device keeps up
  const RESTFUL = 1 / 30; // the same for the opening screen while everything on it is slow, to save the battery
  const REST_AFTER = 60; // seconds without a touch until the opening screen stops swaying, to save the battery
  const EASE_SECONDS = 1; // how long the swaying takes to stop or start again
  const SHORTEST_FRAME = 0.001; // seconds
  const LONGEST_FRAME = 0.25; // seconds; a longer gap is most likely a pause, such as a switch to another tab

  const layout = createLayout();
  const rendering = createRendering(canvas, layout, wake);
  const view = createCamera(canvas, layout, rendering, wake);
  const resetKey = createResetKey(layout, rendering, view, wake);
  const motion = createMotion(layout, rendering, view, wake);
  rendering.build();

  // --- Animation ----------------------------------------------------------------------
  let running = false;
  let starting = false; // no time between frames to go by yet
  let resting = false; // on the opening screen, with everything on it slow
  let last = 0;
  let liveliness = 1; // how fast time goes by for the opening screen's swaying, from 0 to 1, so it can slow to a stop
  let touched = performance.now(); // when the player last did something
  function wake() {
    if (resting) starting = true;
    resting = false;
    if (running) return;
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
    api.onFrame?.();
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

  // Whatever onLayout does has to call setView, which fits everything to the page's new size. That empties the canvas.
  // The browser is about to show it, and the next frame comes too late for that, so it's drawn again right away.
  new ResizeObserver(() => {
    api.onLayout?.();
    advance(performance.now(), SHORTEST_FRAME);
  }).observe(canvas);

  const { setView, grabSpin, spinBy, flickSpin, pointAt, dropPoint, onArrival } = view;
  const { setDate, sync, settle, showGhost, nudge, shake, celebrate, pieceAt, rowPieceAt } = motion;
  const api = {
    setView, grabSpin, spinBy, flickSpin, pointAt, dropPoint, onArrival,
    setDate, sync, settle, showGhost, nudge, shake, celebrate, pieceAt, rowPieceAt,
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
    onLayout: null,
    onFrame: null,
  };
  return api;
}
