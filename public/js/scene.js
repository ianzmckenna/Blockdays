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
  const LONGEST_FRAME = 0.25; // seconds; a longer gap is a pause, such as a switch to another tab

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
  let clock = 0;
  function wake() {
    if (resting) starting = true;
    resting = false;
    if (running) return;
    running = starting = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  // How many seconds to move things forward. This is the real time since the last frame, so
  // animations take as long on a slow phone as on a fast one. After a pause they pick up where they were.
  function secondsSince(last, now) {
    const seconds = (now - last) / 1000;
    return seconds > LONGEST_FRAME ? 1 / 60 : Math.max(seconds, 0.001);
  }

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
    clock += dt;
    const cameraMoving = view.move(dt, clock);
    const piecesMoving = motion.move(dt, clock);
    const fading = rendering.fade();
    const keyMoving = resetKey.move(dt);
    const moving = cameraMoving || piecesMoving || fading || keyMoving;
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
    restyle: wake,
    // For admin/lights.js.
    studio: {
      scene: rendering.scene,
      camera: view.camera,
      LIGHTING: rendering.LIGHTING,
      setLighting: (l) => { rendering.setLighting(l); wake(); },
      setOverview: view.setOverview,
    },
    onLayout: null,
    onFrame: null,
  };
  return api;
}
