// The player's view: framing the board, moving between screens, and spinning the opening screen.
// It also converts between places on the page and in the scene.

// How the view glides from one screen to the next, both here and in flatCamera.js.
const GLIDE = {
  // How much of the way that's left it goes in this many seconds, from 0 to 1.
  share: (dt) => 1 - Math.exp(-5.5 * dt),
  restMs: 850, // how long it takes to visibly come to rest once the board is solved; a faster glide needs less
};

function createCamera(canvas, layout, rendering, wake) {
  const { PIECE_HALF, TABLE, HELD_Z, Z_AXIS } = layout;
  const { degToRad } = THREE.MathUtils;

  // Spinning the opening screen, in radians and seconds.
  const SPIN = {
    friction: 1.3, // how quickly a flick slows down
    fastest: 12,
    home: 8, // how quickly it turns back upright to start playing
    radius: 4.2, // how far from the center of the board the part that follows the pointer is
  };
  const PLAY = { tilt: 0.3, fov: 24 };
  const TURN = 2 * Math.PI;
  const CLOSE_ENOUGH = 1e-9; // in squares; the camera has nothing left to gain from getting closer to its best place

  const camera = new THREE.PerspectiveCamera(PLAY.fov, 1, 1, 1000);
  // `shift` slides the finished picture sideways, in halves of the screen, so the board looks the same beside the title
  // as over it. `rise` slides it up.
  const view = { tilt: 0.95, yaw: 0, distance: 40, x: 0, y: 0, shift: 0, rise: 0, fov: PLAY.fov };
  const goal = { ...view };
  const PARTS = Object.keys(view);
  const shown = { ...view }; // what the camera was last aimed at for a frame
  let isAimed = false; // whether it still is
  let moves = 0; // goes up whenever the picture moves on the page
  let trips = 0; // goes up whenever it may have somewhere else to go
  let page = { width: 1, height: 1 }; // how big the canvas is
  let mode = 'intro'; // or 'play', or 'solved'
  let swayed = 0; // how far through its swaying the opening screen is, in radians
  let overview = null; // a camera that replaces the usual one while adjusting the light, its yaw being from playerYaw
  let playerYaw = 0; // which way the player looks from, which the sun goes by. The overview leaves it as it was.
  let astray = 0; // how far the overview has taken the camera around from there
  let insets = { top: 0, bottom: 0, left: 0, right: 0 }; // in pixels, how much of the screen's edges to stay clear of
  let spun = false; // whether the player has turned the opening screen, which ends its swaying
  let spinSpeed = 0;
  let homing = false; // turning back upright, after leaving the opening screen while it was spun
  let slow = false; // moving no faster than the opening screen sways

  // Yaw goes around the middle of the board, so the board turns in place wherever it is on the screen.
  // Only what's between `near` and `far` is drawn.
  function aim(v, { near = 1, far = 1000 } = {}) {
    const [sin, cos] = [Math.sin(v.yaw), Math.cos(v.yaw)];
    const x = v.x * cos - v.y * sin;
    const y = v.x * sin + v.y * cos;
    const flat = Math.sin(v.tilt) * v.distance;
    camera.position.set(x + sin * flat, y - cos * flat, Math.cos(v.tilt) * v.distance);
    camera.up.set(-sin, cos, 0);
    camera.lookAt(x, y, 0);
    Object.assign(camera, { fov: v.fov, near, far });
    camera.setViewOffset(camera.aspect, 1, (-v.shift * camera.aspect) / 2, v.rise / 2, camera.aspect, 1);
    camera.updateMatrixWorld();
  }

  // The box around some points on the screen, whose edges are at -1 and 1. `near` is how far the closest point is.
  const p = new THREE.Vector3();
  function boxAround(points) {
    const box = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity, near: Infinity };
    for (const point of points) {
      box.near = Math.min(box.near, -p.copy(point).applyMatrix4(camera.matrixWorldInverse).z);
      p.copy(point).project(camera);
      box.left = Math.min(box.left, p.x);
      box.right = Math.max(box.right, p.x);
      box.bottom = Math.min(box.bottom, p.y);
      box.top = Math.max(box.top, p.y);
    }
    return box;
  }

  // The part of the screen to stay in, measured the same way.
  function freeArea() {
    const { width, height } = page;
    return {
      left: -1 + (2 * insets.left) / width,
      right: 1 - (2 * insets.right) / width,
      bottom: -1 + (2 * insets.bottom) / height,
      top: 1 - (2 * insets.top) / height,
    };
  }

  // Finds the closest camera that keeps an area of the scene inside the free part of the screen, looking at it from an
  // angle. The rest of the angle makes the picture bigger or smaller than that, and moves it. Given a camera to start
  // `from`, only moves it up or down, until the area is in the middle.
  function frameArea(area, { tilt, fov, yaw = 0, size = 1, moveRight = 0, moveUp = 0 }, from = null) {
    const corners = [area.left, area.right].flatMap((x) => (
      [area.bottom, area.top].flatMap((y) => [TABLE, area.height].map((z) => new THREE.Vector3(x, y, z)))));
    const free = freeArea();
    const v = {
      tilt, yaw, fov, distance: 40, x: 0, y: 0,
      shift: (free.left + free.right) / 2 + 2 * moveRight,
      rise: 2 * moveUp,
      ...from,
    };
    isAimed = false;
    for (let i = 0; i < 60; i++) {
      aim(v);
      const { left, right, bottom, top, near } = boxAround(corners);
      // Going by the closest corner, which moves the most, each step falls short rather than going too far.
      const unit = Math.tan(degToRad(fov) / 2) * near;
      const up = ((bottom + top) / 2 - v.rise - (free.bottom + free.top) / 2) * unit;
      v.y += up / Math.cos(tilt);
      if (from) {
        if (Math.abs(up) < CLOSE_ENOUGH) break;
        continue;
      }
      const aside = ((left + right) / 2 - v.shift) * unit * camera.aspect;
      v.x += aside;
      const wide = (right - left) / (0.98 * (free.right - free.left));
      const tall = (top - bottom) / (free.top - free.bottom);
      const scale = Math.max(wide, tall) / size;
      // The distance is measured along the view to the table, which `up` moves.
      const back = up * Math.tan(tilt) + near * (scale - 1);
      v.distance += back;
      if (Math.max(Math.abs(up), Math.abs(aside), Math.abs(back)) < CLOSE_ENOUGH) break;
    }
    return v;
  }

  function frameIntro() {
    const { cameraHeight, cameraTurn, fieldOfView, size, moveRight, moveUp } = layout.intro;
    return frameArea(layout.introArea(), {
      tilt: degToRad(90 - cameraHeight), yaw: degToRad(cameraTurn), fov: fieldOfView, size, moveRight, moveUp,
    });
  }

  function frameMode() {
    if (mode === 'intro') return frameIntro();
    const play = frameArea(layout.playArea(), PLAY);
    if (mode !== 'solved') return play;
    // Once solved, there are no pieces left around the board, so it takes the middle at the same size,
    // or a bit smaller if it has to make room for the button under it.
    const { distance } = frameArea(layout.solvedArea(), PLAY);
    return frameArea(layout.solvedArea(), PLAY, { ...play, x: 0, distance: Math.max(play.distance, distance) });
  }

  function relayout() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    page = { width, height };
    layout.arrange();
    rendering.resize(width, height);
    camera.aspect = width / height;

    Object.assign(goal, { shift: 0, rise: 0, fov: PLAY.fov }, overview ?? frameMode());
    if (overview) goal.yaw += playerYaw;
    else if (spun) goal.yaw = view.yaw - astray;
    isAimed = false; // The canvas may have another shape now.
    trips++;
    wake();
  }

  // Returns how long the camera takes to get there, in ms.
  function setView(nextMode, nextInsets, { jump = false } = {}) {
    const instant = jump || Settings.calm;
    if (spun && nextMode !== 'intro') {
      // Leave out whole turns, so it goes to the upright position closest to where it's heading.
      view.yaw -= TURN * Math.round((view.yaw + spinSpeed / SPIN.home) / TURN);
      spun = false;
      homing = true;
    }
    if (homing && (instant || nextMode === 'intro')) {
      homing = false;
      spinSpeed = 0;
    }
    mode = nextMode;
    insets = { left: 0, right: 0, ...nextInsets };
    relayout();
    if (instant) Object.assign(view, goal);
    wake();
    return instant ? 0 : GLIDE.restMs;
  }

  // --- Spinning the opening screen -------------------------------------------------
  function grabSpin() {
    spinSpeed = 0;
  }
  // How far to turn for the near edge of the board to move this many pixels to the right.
  function spinAngle(pixels) {
    const unitsPerPixel = (2 * Math.tan(degToRad(view.fov) / 2) * view.distance) / page.height;
    return (-pixels * unitsPerPixel) / SPIN.radius;
  }
  function spinBy(pixels) {
    if (mode !== 'intro') return;
    spun = true;
    view.yaw += spinAngle(pixels);
    goal.yaw = view.yaw;
    wake();
  }
  // Lets go of it at this many pixels per second.
  function flickSpin(speed) {
    if (!spun || Settings.calm) return;
    spinSpeed = THREE.MathUtils.clamp(spinAngle(speed), -SPIN.fastest, SPIN.fastest);
    wake();
  }

  // For admin/intro.js, and for playing in 2D. Forgets that the player has turned the opening screen, so it eases back
  // to how it starts out.
  function endSpin() {
    if (mode !== 'intro') return;
    view.yaw -= TURN * Math.round((view.yaw - degToRad(layout.intro.cameraTurn)) / TURN);
    spun = false;
    spinSpeed = 0;
    wake();
  }

  // Moves the spin forward in time. Returns whether it's still moving.
  function moveSpin(dt) {
    if (homing) {
      // A spring that picks up the speed it already had, and doesn't bounce.
      const pull = spinSpeed + SPIN.home * view.yaw;
      const fade = Math.exp(-SPIN.home * dt);
      const yaw = (view.yaw + pull * dt) * fade;
      spinSpeed = pull * fade - SPIN.home * yaw;
      view.yaw = yaw;
      if (Math.abs(yaw) < 0.0005 && Math.abs(spinSpeed) < 0.005) {
        view.yaw = 0;
        spinSpeed = 0;
        homing = false;
      }
      return true;
    }
    if (!spinSpeed) return false;
    const slower = spinSpeed * Math.exp(-SPIN.friction * dt);
    view.yaw += (spinSpeed - slower) / SPIN.friction;
    goal.yaw = view.yaw;
    spinSpeed = Math.abs(slower) < 0.01 ? 0 : slower;
    return true;
  }

  // --- Moving -----------------------------------------------------------------------
  // Moves the camera forward in time. Returns whether it's still moving. The swaying of the opening screen
  // goes by `lively`, its own seconds, and doesn't count, since it never ends by itself.
  const before = { ...view };
  function move(dt, lively) {
    Object.assign(before, view);
    let moving = !overview && moveSpin(dt);
    const blend = GLIDE.share(dt);
    const sway = mode === 'intro' && !spun && !Settings.calm && !overview;
    const { cameraTurn, swayAngle, swaySeconds } = layout.intro;
    swayed += (lively * TURN) / swaySeconds;
    if (sway) goal.yaw = degToRad(cameraTurn + Math.sin(swayed) * swayAngle);
    for (const key of PARTS) {
      if (key === 'yaw' && homing && !overview) continue;
      const gap = goal[key] - view[key];
      if (Math.abs(gap) < 0.0005) view[key] = goal[key];
      else {
        view[key] += gap * blend;
        moving = true;
      }
    }
    if (followPlayer(blend)) moving = true;
    show();
    // Swaying is slower than this, in squares and radians a second. Everything else is quicker.
    slow = PARTS.every((key) => Math.abs(view[key] - before[key]) < 0.3 * dt);
    return moving;
  }
  // Works out which way the player looks from. Returns whether that's still moving.
  function followPlayer(blend) {
    if (overview) astray = view.yaw - playerYaw;
    else {
      // Coming back from the overview, the sun eases into place along with the camera.
      astray = Math.abs(astray) < 0.0005 ? 0 : astray * (1 - blend);
      playerYaw = view.yaw - astray;
    }
    return !overview && astray !== 0;
  }
  // Points the camera and the sun, unless they already are.
  function show() {
    if (!isAimed || PARTS.some((key) => view[key] !== shown[key])) {
      isAimed = true;
      Object.assign(shown, view);
      moves++;
      aim(view);
    }
    rendering.placeSun(playerYaw);
  }

  // For crossing.js. Looks from somewhere else for one frame.
  function aimAt(v) {
    isAimed = false;
    aim(v, { near: Math.max(v.distance - 40, 1), far: v.distance + 60 }); // From far away, depth is less exact.
    rendering.placeSun(v.yaw);
  }

  // For admin/lights.js. Returns which way the player looks from, for drawing the sun where it is for them.
  function setOverview(v) {
    overview = v;
    spinSpeed = 0;
    homing = false;
    relayout();
    return playerYaw;
  }

  // --- Between the page and the scene -------------------------------------------------
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane();
  // The line from the player's eye through a point on the page.
  function castFrom(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    if (!isAimed) aim(view);
    const x = ((clientX - r.left) / r.width) * 2 - 1;
    const y = 1 - ((clientY - r.top) / r.height) * 2;
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    return ray;
  }
  function pointAt(clientX, clientY, z = HELD_Z) {
    castFrom(clientX, clientY);
    plane.set(Z_AXIS, -z);
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  }
  // The spot on the board that a hovering piece visually covers.
  function dropPoint(at) {
    const from = camera.position;
    const t = (from.z - PIECE_HALF) / (from.z - HELD_Z);
    return { x: from.x + (at.x - from.x) * t, y: from.y + (at.y - from.y) * t };
  }
  // Where a spot on the table is on the canvas, and how big a square is there. Like the pieces off the board, it stays
  // where it is for the player while the board turns.
  function spotOf({ x, y }) {
    const points = [new THREE.Vector3(x, y, TABLE), new THREE.Vector3(x + 1, y, TABLE)];
    const yaw = overview ? 0 : Math.atan2(-camera.up.x, camera.up.y); // where it's aimed now, which can be at `goal`
    const area = areaOf(points.map((point) => point.applyAxisAngle(Z_AXIS, yaw)));
    return { left: area.left, top: area.top, square: area.width };
  }
  // The box around some points in the scene, measured from the canvas's corner, as the buttons over it are. Leave out
  // where the canvas is: Safari counts it as shifted while zoomed in, but the buttons already shift along with it.
  function areaOf(points) {
    const { left, right, bottom, top } = boxAround(points);
    const toX = (x) => ((x + 1) / 2) * page.width;
    const toY = (y) => ((1 - y) / 2) * page.height;
    return { left: toX(left), top: toY(top), width: toX(right) - toX(left), height: toY(bottom) - toY(top) };
  }

  // What `measure` returns for once the camera gets to where it's going.
  function onArrival(measure) {
    aim(goal);
    const result = measure();
    aim(view);
    return result;
  }

  return {
    camera, now: view, setView, move, aimAt, setOverview,
    grabSpin, spinBy, flickSpin, endSpin,
    castFrom, pointAt, dropPoint, areaOf, spotOf, onArrival,
    get mode() { return mode; },
    // How far the player's view has turned around the board. It's 0 while playing, once the board is back upright.
    get yaw() { return view.yaw - astray; },
    get slow() { return slow; },
    get moves() { return moves; },
    get trips() { return trips; },
  };
}
