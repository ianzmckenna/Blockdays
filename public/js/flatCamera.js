// The player's view in 2D, from straight above. It stands in for camera.js, and has what the rest of the scene uses of
// it. There's no opening screen to spin here.
function createFlatCamera(canvas, layout, rendering, wake) {
  const { PIECE_HALF, HELD_Z } = layout;

  const CAMERA_SPEED = 5.5;
  const CENTER_MS = 850; // how long the board takes to visibly come to rest once it's solved
  const PARTS = ['x', 'y', 'square', 'rise'];

  // What's in the middle of the screen, and how many pixels a square is. `rise` is how far up the screen things are for
  // each unit of height, which puts the pieces over the board on the opening screen, rather than on it.
  const goal = { x: 0, y: 0, square: 40, rise: 1 };
  const view = { ...goal, turn: 0 }; // `turn` is how far the board sways to the left now, in radians
  let swayed = 0; // how far through its swaying the opening screen is, in radians
  let page = { width: 1, height: 1 }; // how big the canvas is
  let mode = 'intro'; // or 'play', or 'solved'
  let insets = { top: 0, bottom: 0, left: 0, right: 0 }; // in pixels, how much of the screen's edges to stay clear of
  let moves = 0; // goes up whenever the picture moves on the page
  let trips = 0; // goes up whenever it may have somewhere else to go
  let slow = false; // not moving

  // Fits an area of the scene in the middle of the free part of the screen, at most this big.
  function frameArea({ left, right, bottom, top }, { biggest = Infinity } = {}) {
    const { width, height } = page;
    const [wide, tall] = [width - insets.left - insets.right, height - insets.top - insets.bottom];
    const square = Math.max(Math.min((0.98 * wide) / (right - left), tall / (top - bottom), biggest), 1);
    return {
      x: (left + right) / 2 - (insets.left - insets.right) / 2 / square,
      y: (bottom + top) / 2 + (insets.top - insets.bottom) / 2 / square,
      square, rise: 0,
    };
  }
  function frameMode() {
    if (mode === 'intro') return { ...frameArea(layout.introArea()), rise: 1 };
    const play = frameArea(layout.playArea());
    // Once solved, there are no pieces left around the board, so it takes the middle at the same size.
    return mode === 'solved' ? { ...frameArea(layout.solvedArea(), { biggest: play.square }), x: 0 } : play;
  }

  // Returns how long the view takes to get there, in ms.
  function setView(nextMode, nextInsets, { jump = false } = {}) {
    mode = nextMode;
    insets = { left: 0, right: 0, ...nextInsets };
    const { clientWidth: width, clientHeight: height } = canvas;
    const instant = jump || Settings.calm;
    if (width && height) {
      page = { width, height };
      layout.arrange();
      rendering.resize(width, height);
      Object.assign(goal, frameMode());
      if (instant) Object.assign(view, goal);
      trips++;
      moves++;
    }
    wake();
    return instant ? 0 : CENTER_MS;
  }

  // Sways the board on the opening screen, and brings it back upright after that. Returns whether it's still on its way
  // back. The swaying itself doesn't count, since it never ends.
  function sway(blend, lively) {
    const { swayAngle, swaySeconds } = layout.intro;
    const sways = mode === 'intro' && !Settings.calm;
    swayed += (lively * 2 * Math.PI) / swaySeconds;
    const turn = sways ? Math.sin(swayed) * THREE.MathUtils.degToRad(swayAngle) : 0;
    const gap = turn - view.turn;
    view.turn = Settings.calm || Math.abs(gap) < 0.0001 ? turn : view.turn + gap * blend;
    return !sways && view.turn !== 0;
  }

  // Moves forward in time. Returns whether it's still moving. The swaying goes by `lively`, its own seconds.
  function move(dt, lively) {
    const blend = 1 - Math.exp(-CAMERA_SPEED * dt);
    let moving = sway(blend, lively);
    for (const part of PARTS) {
      const gap = goal[part] - view[part];
      if (gap === 0) continue;
      moving = true;
      view[part] = Math.abs(gap) < 0.0005 ? goal[part] : view[part] + gap * blend;
    }
    if (moving) moves++;
    slow = !moving;
    return moving;
  }

  // --- Between the page and the scene -------------------------------------------------
  function pointAt(clientX, clientY, z = HELD_Z) {
    const r = canvas.getBoundingClientRect();
    return new THREE.Vector3(
      view.x + (clientX - r.left - r.width / 2) / view.square,
      view.y - (clientY - r.top - r.height / 2) / view.square - view.rise * Math.max(z - PIECE_HALF, 0),
      z,
    );
  }
  const FAR_UP = 100;
  const DOWN = new THREE.Vector3(0, 0, -1);
  const castFrom = (clientX, clientY) => (
    { ray: new THREE.Ray(pointAt(clientX, clientY, PIECE_HALF).setZ(FAR_UP), DOWN) });
  const toPage = ({ x, y }) => ({
    left: page.width / 2 + (x - view.x) * view.square,
    top: page.height / 2 - (y - view.y) * view.square,
  });
  // The box around some points in the scene, measured from the canvas's corner.
  function areaOf(points) {
    const spots = points.map(toPage);
    const [lefts, tops] = [spots.map(({ left }) => left), spots.map(({ top }) => top)];
    const [left, top] = [Math.min(...lefts), Math.min(...tops)];
    return { left, top, width: Math.max(...lefts) - left, height: Math.max(...tops) - top };
  }

  // What `measure` returns for once the view gets to where it's going.
  function onArrival(measure) {
    const now = { ...view };
    Object.assign(view, goal);
    const result = measure();
    Object.assign(view, now);
    return result;
  }

  return {
    camera: view, setView, move, castFrom, pointAt, areaOf, onArrival,
    dropPoint: ({ x, y }) => ({ x, y }), // A piece is right over where it would land.
    spotOf: (at) => ({ ...toPage(at), square: view.square }),
    yaw: 0,
    get mode() { return mode; },
    get slow() { return slow; },
    get moves() { return moves; },
    get trips() { return trips; },
  };
}
