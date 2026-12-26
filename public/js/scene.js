// Everything you see in 3D. The game tells the scene where each piece should be; the scene works out
// how it gets there. This puts its parts together and runs the animation. Nothing is drawn while nothing moves.
//
// - layout.js: where everything belongs
// - rendering.js: light, shadows, colors, and drawing
// - camera.js: the player's view
// - motion.js: when and how the pieces move
// - resetKey.js: the Reset Game key
function createScene(canvas) {
  const SMOOTH = 1 / 60; // seconds between frames when the device keeps up
  const RESTFUL = 1 / 30; // the same for the opening screen while it's only swaying, to save the battery
  const REST_AFTER = 60; // seconds without a touch until the opening screen stops swaying, to save the battery
  const EASE_SECONDS = 1; // how long the swaying takes to stop or start again
  const LONGEST_FRAME = 0.25; // seconds; a longer gap is most likely a pause, such as a switch to another tab

  const layout = createLayout();
  const rendering = createRendering(canvas, layout, wake);
  const view = createCamera(canvas, layout, rendering, wake);
  const resetKey = createResetKey(layout, rendering, view, wake);
  const motion = createMotion(layout, rendering, view, wake);

  // --- Animation ----------------------------------------------------------------------
  let running = false;
  let starting = false; // no time between frames to go by yet
  let resting = false; // on the opening screen, with nothing but its slow swaying
  let last = 0;
  let liveliness = 1; // how fast time goes by for the opening screen's swaying, from 0 to 1, so it can slow to a stop
  let touched = performance.now(); // when the player last did something
  function wake() {
    if (resting) starting = true;
    resting = false;
    if (running) return;
    running = starting = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  // Whether anyone is likely to be looking at the opening screen, rather than at a dialog over it or away.
  const isWatched = (now) => now - touched < REST_AFTER * 1000 && !document.querySelector('dialog[open]');
  function stir() {
    touched = performance.now();
    if (!running && view.mode === 'intro' && !Settings.calm) wake();
  }
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'close']) { // 'close' is for dialogs
    document.addEventListener(type, stir, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) stir(); });

  // How many seconds to move things forward. This is the real time since the last frame, so
  // animations take as long on a slow phone as on a fast one. A pause only counts as one long frame,
  // so they pick up about where they were.
  const secondsSince = (last, now) => Math.min(Math.max((now - last) / 1000, 0.001), LONGEST_FRAME);

  function frame(now) {
    // Slightly early is close enough, since frames never come exactly on time.
    if (resting && (now - last) / 1000 < RESTFUL - SMOOTH / 4) {
      requestAnimationFrame(frame);
      return;
    }
    const gap = (now - last) / 1000;
    if (!starting && gap <= LONGEST_FRAME) rendering.keepPace(gap, resting ? RESTFUL : SMOOTH);
    starting = false;
    const dt = secondsSince(last, now);
    last = now;
    liveliness = Math.min(Math.max(liveliness + (isWatched(now) ? dt : -dt) / EASE_SECONDS, 0), 1);
    const cameraMoving = view.move(dt, dt * liveliness);
    const piecesMoving = motion.move(dt, dt * liveliness);
    const fading = rendering.fade();
    const keyMoving = resetKey.move(dt);
    const swaying = view.mode === 'intro' && !Settings.calm && liveliness > 0;
    const moving = swaying || cameraMoving || piecesMoving || fading || keyMoving;
    resting = view.mode === 'intro' && view.slow && motion.slow && !fading;
    api.onFrame?.();
    rendering.draw(view.camera, motion.pieces, !moving);
    if (moving) requestAnimationFrame(frame);
    else running = false;
  }

  new ResizeObserver(() => {
    view.refit();
    api.onLayout?.();
  }).observe(canvas);

  const { setView, grabSpin, spinBy, flickSpin, pointAt, dropPoint } = view;
  const { setDate, sync, settle, showGhost, nudge, shake, celebrate, pieceAt } = motion;
  const api = {
    setView, grabSpin, spinBy, flickSpin, pointAt, dropPoint,
    setDate, sync, settle, showGhost, nudge, shake, celebrate, pieceAt,
    piecePosition: (i) => motion.pieces[i].group.position,
    pieceScale: (i) => motion.pieces[i].scale,
    touchReset: resetKey.touch,
    tapReset: resetKey.tap,
    resetArea: resetKey.area,
    toolsSpot: () => view.spotOf(layout.toolsAt()),
    resultsSpot: () => view.spotOf(layout.resultsAt()),
    restyle: wake,
    // For the controls in admin.
    studio: {
      scene: rendering.scene,
      camera: view.camera,
      LIGHTING: rendering.LIGHTING,
      setLighting: (l) => { rendering.setLighting(l); wake(); },
      setOverview: view.setOverview,
      INTRO: layout.INTRO,
      setIntro: (values) => { layout.setIntro(values); view.endSpin(); },
    },
    onLayout: null,
    onFrame: null,
  };
  return api;
}
