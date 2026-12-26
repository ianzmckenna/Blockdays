// The player's view: framing the board, moving between screens, and spinning the opening screen.
// It also converts between places on the page and in the scene.
function createCamera(canvas, layout, rendering, wake) {
  const { PIECE_HALF, TABLE, HELD_Z, Z_AXIS } = layout;
  const { degToRad } = THREE.MathUtils;

  const CAMERA_SPEED = 5.5;
  // Spinning the opening screen, in radians and seconds.
  const SPIN = {
    friction: 1.3, // how quickly a flick slows down
    fastest: 12,
    home: 8, // how quickly it turns back upright to start playing
    radius: 4.2, // how far from the center of the board the part that follows the pointer is
  };
  const CENTER_MS = 850; // how long the camera takes to visibly come to rest on a solved board
  const PLAY = { tilt: 0.3, fov: 24 };
  const TURN = 2 * Math.PI;

  const camera = new THREE.PerspectiveCamera(PLAY.fov, 1, 1, 1000);
  // `shift` slides the finished picture sideways, in halves of the screen, so the board looks the same beside the title as
  // over it. `rise` slides it up.
  const view = { tilt: 0.95, yaw: 0, distance: 40, x: 0, y: 0, shift: 0, rise: 0, fov: PLAY.fov };
  const goal = { ...view };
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
  function aim(v) {
    const [sin, cos] = [Math.sin(v.yaw), Math.cos(v.yaw)];
    const x = v.x * cos - v.y * sin;
    const y = v.x * sin + v.y * cos;
    const flat = Math.sin(v.tilt) * v.distance;
    camera.position.set(x + sin * flat, y - cos * flat, Math.cos(v.tilt) * v.distance);
    camera.up.set(-sin, cos, 0);
    camera.lookAt(x, y, 0);
    camera.fov = v.fov;
    camera.setViewOffset(camera.aspect, 1, (-v.shift * camera.aspect) / 2, v.rise / 2, camera.aspect, 1);
    camera.updateMatrixWorld();
  }

  // Finds the closest camera that keeps a box inside the free part of the screen, looking at it from an angle. The rest
  // of the angle makes the picture bigger or smaller than that, and moves it. Given a camera to start `from`, only
  // moves it up or down, until the box is in the middle.
  function frameBox({ left, right, bottom, top, height }, { tilt, fov, yaw = 0, size = 1, moveRight = 0, moveUp = 0 }, from = null) {
    const box = [];
    for (const x of [left, right]) for (const y of [bottom, top]) for (const z of [TABLE, height]) box.push(new THREE.Vector3(x, y, z));
    const h = canvas.clientHeight;
    const lowest = -1 + (2 * insets.bottom) / h;
    const highest = 1 - (2 * insets.top) / h;
    const w = canvas.clientWidth;
    const leftmost = -1 + (2 * insets.left) / w;
    const rightmost = 1 - (2 * insets.right) / w;
    const v = {
      tilt, yaw, fov, distance: 40, x: 0, y: 0, shift: (leftmost + rightmost) / 2 + 2 * moveRight, rise: 2 * moveUp, ...from,
    };
    const p = new THREE.Vector3();
    for (let i = 0; i < 60; i++) {
      aim(v);
      let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
      let near = Infinity; // from the camera to the closest corner
      for (const corner of box) {
        near = Math.min(near, -p.copy(corner).applyMatrix4(camera.matrixWorldInverse).z);
        p.copy(corner).project(camera);
        l = Math.min(l, p.x); r = Math.max(r, p.x);
        b = Math.min(b, p.y); t = Math.max(t, p.y);
      }
      // Going by the closest corner, which moves the most, each step falls short rather than going too far.
      const unit = Math.tan(degToRad(fov) / 2) * near;
      const up = ((b + t) / 2 - v.rise - (lowest + highest) / 2) * unit;
      v.y += up / Math.cos(tilt);
      if (from) continue;
      v.x += ((l + r) / 2 - v.shift) * unit * camera.aspect;
      const scale = Math.max((r - l) / (0.98 * (rightmost - leftmost)), (t - b) / (highest - lowest)) / size;
      v.distance += up * Math.tan(tilt) + near * (scale - 1); // It's measured along the view to the table, which `up` moves.
    }
    return v;
  }

  function frameIntro() {
    const { cameraHeight, cameraTurn, fieldOfView, size, moveRight, moveUp } = layout.intro;
    return frameBox(layout.introArea(), {
      tilt: degToRad(90 - cameraHeight), yaw: degToRad(cameraTurn), fov: fieldOfView, size, moveRight, moveUp,
    });
  }

  function frameMode() {
    if (mode === 'intro') return frameIntro();
    const play = frameBox(layout.playArea(), PLAY);
    if (mode !== 'solved') return play;
    // Once solved, there are no pieces left around the board, so it takes the middle at the same size,
    // or a bit smaller if it has to make room for the button under it.
    const { distance } = frameBox(layout.solvedArea(), PLAY);
    return frameBox(layout.solvedArea(), PLAY, { ...play, x: 0, distance: Math.max(play.distance, distance) });
  }

  function relayout() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    layout.arrange();
    rendering.resize(width, height);
    camera.aspect = width / height;

    Object.assign(goal, { shift: 0, rise: 0, fov: PLAY.fov }, overview ?? frameMode());
    if (overview) goal.yaw += playerYaw;
    else if (spun) goal.yaw = view.yaw - astray;
    aim(view);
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
    return instant ? 0 : CENTER_MS;
  }

  // --- Spinning the opening screen -------------------------------------------------
  function grabSpin() {
    spinSpeed = 0;
  }
  // How far to turn for the near edge of the board to move this many pixels to the right.
  function spinAngle(pixels) {
    const unitsPerPixel = (2 * Math.tan(degToRad(view.fov) / 2) * view.distance) / canvas.clientHeight;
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

  // For admin/intro.js. Forgets that the player has turned the opening screen, so it eases back to how it starts out.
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
        view.yaw = spinSpeed = 0;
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
  function move(dt, lively) {
    const from = { ...view };
    let moving = !overview && moveSpin(dt);
    const blend = 1 - Math.exp(-CAMERA_SPEED * dt);
    const sway = mode === 'intro' && !spun && !Settings.calm && !overview;
    const { cameraTurn, swayAngle, swaySeconds } = layout.intro;
    swayed += (lively * TURN) / swaySeconds;
    if (sway) goal.yaw = degToRad(cameraTurn + Math.sin(swayed) * swayAngle);
    for (const key of Object.keys(view)) {
      if (key === 'yaw' && homing && !overview) continue;
      const gap = goal[key] - view[key];
      if (Math.abs(gap) < 0.0005) view[key] = goal[key];
      else {
        view[key] += gap * blend;
        moving = true;
      }
    }
    aim(view);
    if (overview) astray = view.yaw - playerYaw;
    else {
      // Coming back from the overview, the sun eases into place along with the camera.
      astray = Math.abs(astray) < 0.0005 ? 0 : astray * (1 - blend);
      playerYaw = view.yaw - astray;
      if (astray) moving = true;
    }
    rendering.placeSun(playerYaw);
    // Swaying is slower than this, in squares and radians a second. Everything else is quicker.
    slow = Object.keys(view).every((key) => Math.abs(view[key] - from[key]) < 0.3 * dt);
    return moving;
  }

  // Fits the view to the page's new size, without the trip there.
  function refit() {
    relayout();
    Object.assign(view, goal);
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
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2), camera);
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
  // Where a spot on the table is on the canvas, and how big a square is there.
  function spotOf({ x, y }) {
    const area = areaOf([new THREE.Vector3(x, y, TABLE), new THREE.Vector3(x + 1, y, TABLE)]);
    return { left: area.left, top: area.top, square: area.width };
  }
  // The box around some points in the scene, measured from the canvas's corner, as the buttons over it are. Leave out
  // where the canvas is: Safari counts it as shifted while zoomed in, but the buttons already shift along with it.
  function areaOf(points) {
    const xs = [];
    const ys = [];
    const p = new THREE.Vector3();
    for (const point of points) {
      p.copy(point).project(camera);
      xs.push(((p.x + 1) / 2) * canvas.clientWidth);
      ys.push(((1 - p.y) / 2) * canvas.clientHeight);
    }
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  }

  return {
    camera, setView, refit, move, setOverview,
    grabSpin, spinBy, flickSpin, endSpin,
    castFrom, pointAt, dropPoint, areaOf, spotOf,
    get mode() { return mode; },
    get slow() { return slow; },
  };
}
