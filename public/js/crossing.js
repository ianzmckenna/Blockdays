// The animation between 3D and 2D. Both show the same scene, and 2D shows it from straight above. So the player's view
// in 3D goes up there, looking through an ever longer lens, until it sees just what 2D does. On the last part of the
// way, one fades into the other, with the images from 2D following along with 3D. Going to 3D is the same backwards.
//
// `solid` and `flat` are the 3D and 2D pictures from scene.js. Until it's over, this moves and draws both.
function createCrossing(solid, flat, { onFrame, onEnd }) {
  const { clamp, lerp, degToRad } = THREE.MathUtils;
  const SECONDS = 0.9;
  // How far through it, from 0 (3D) to 1 (2D), the view gets there, and the fading starts.
  const ABOVE_AT = 0.84;
  const FADE_AT = 0.55;
  const LONGEST_FRAME = 1 / 15; // seconds; a slower one, such as the first in 3D, holds it up, so no part is skipped
  const LONGEST_WAIT = 2; // seconds, in case the graphics card never says that it's ready
  const UNSEEN = 0.001; // an opacity that doesn't show, but still has the browser draw
  const LONG_LENS = 3; // degrees; so little that height hardly makes a difference, as in 2D
  // On the intro, the pieces stay about as high as they are in 3D, and only slide between their places over the
  // board and those beside it in 2D.
  const HEIGHT_STEP = 0.03; // between one and the next in 2D, for the same ones to be on top
  const LEAD = 1.5; // how far they're ahead of the view on the way to 3D, or they'd go off the top of a phone
  const TURN = 2 * Math.PI;
  const NO_STYLE = { opacity: '', mixBlendMode: '', visibility: '' };
  const SPOTS = ['toolsSpot', 'resultsSpot', 'resetArea'];

  let isRunning = false;
  let through = 0; // how far through it is
  let faded = 0; // how far 3D has faded into 2D
  let goal = 0;
  let last = null; // when the last frame was
  let moves = 0; // goes up with every frame
  let spots = {}; // where the buttons are now
  let drawnAt = null; // how far along the way the view was when 3D was last drawn
  let flatDrawnAt = null; // the same for 2D
  let hasDrawnFlat = false; // whether 2D was ever drawn here
  let waited = 0; // seconds until 3D could be drawn
  let facing = 0; // which way the player looks from in 3D, without the whole turns

  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  // In equal ratios rather than equal steps, for sizes.
  const lerpSize = (a, b, t) => Math.exp(lerp(Math.log(a), Math.log(b), t));
  const mix = (a, b, t) => Object.fromEntries(Object.keys(a).map((key) => [key, lerp(a[key], b[key], t)]));

  const slope = (fov) => Math.tan(degToRad(fov) / 2);
  // Points the camera this far along the way. Returns which way it looks from.
  function aim(t) {
    const from = solid.view.now;
    const to = flat.view.camera;
    const fov = lerpSize(from.fov, LONG_LENS, t);
    // Half the height of the screen, in squares.
    const half = lerpSize(slope(from.fov) * from.distance, solid.canvas.clientHeight / 2 / to.square, t);
    // As close as it gets to where it was, or it'd jump when the board is turned past upside down on the way.
    facing = from.yaw - TURN * Math.round((from.yaw - facing) / TURN);
    const yaw = lerp(facing, -to.turn, t);
    solid.view.aimAt({
      tilt: lerp(from.tilt, 0, t), yaw, fov, distance: half / slope(fov),
      x: lerp(from.x, to.x, t), y: lerp(from.y, to.y, t), shift: lerp(from.shift, 0, t), rise: lerp(from.rise, 0, t),
    });
    return yaw;
  }

  // Puts the pieces this far along the way from where they are in 3D to where they are in 2D.
  const [here, there] = [0, 1].map(() => (
    { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() }));
  const places = new Map(flat.motion.pieces.map(({ part }) => [part, new THREE.Matrix4()])); // by their part in 2D
  const turned = new THREE.Quaternion();
  function placePieces(t, yaw) {
    const to = flat.view.camera;
    const { rise } = to; // 1 on the intro, and 0 while playing
    const { PIECE_HALF, Z_AXIS } = flat.layout;
    const slid = lerp(t, t ** LEAD, rise);
    const distance = solid.canvas.clientHeight / 2 / to.square / slope(LONG_LENS); // from the camera, once it's above
    // In 2D the pieces don't turn along with the board, but turning the camera turns both.
    turned.setFromAxisAngle(Z_AXIS, yaw);
    solid.motion.pieces.forEach(({ part }, i) => {
      part.matrix.decompose(here.position, here.quaternion, here.scale);
      const flatPart = flat.motion.pieces[i].part;
      flatPart.matrix.decompose(there.position, there.quaternion, there.scale);
      const { position } = there;
      position.y += rise * Math.max(position.z - PIECE_HALF, 0);
      position.z = lerp(position.z, solid.layout.intro.pieceHeight + i * HEIGHT_STEP, rise);
      // That high up they'd look a little bigger than in 2D, so they get that much smaller.
      const shrunk = lerp(1, 1 - position.z / distance, rise);
      position.x = lerp(to.x, position.x, shrunk);
      position.y = lerp(to.y, position.y, shrunk);
      there.scale.multiplyScalar(shrunk);
      position.applyQuaternion(turned);
      there.quaternion.premultiply(turned);
      const height = lerp(here.position.z, position.z, t);
      here.position.lerp(position, slid).setZ(height);
      here.quaternion.slerp(there.quaternion, t);
      here.scale.lerp(there.scale, t);
      solid.rendering.place(part, places.get(flatPart).compose(here.position, here.quaternion, here.scale));
    });
  }

  // Only draws what looks different from the last frame, since drawing takes much longer than everything else here.
  function draw({ hasSolidMoved, hasFlatMoved }) {
    const t = ease(Math.min(through / ABOVE_AT, 1));
    // Before the camera leaves its own place.
    spots = Object.fromEntries(SPOTS.map((name) => [name, mix(solid[name](), flat[name](), t)]));
    const yaw = aim(t);
    placePieces(t, yaw);
    // Added up, so that what's the same in both stays as it is. That takes the browser longer, so only while fading.
    const isFading = faded > 0 && faded < 1;
    Object.assign(solid.canvas.style, { opacity: 1 - faded, mixBlendMode: isFading ? 'plus-lighter' : '' });
    // The first time in 2D, the graphics card has to get all the images. That's done before anything moves much, or it
    // would hold up the fade.
    const isFirst = !hasDrawnFlat && flat.rendering.isReady();
    const shown = isFirst ? Math.max(faded, UNSEEN) : faded;
    Object.assign(flat.canvas.style, { opacity: shown, visibility: shown > 0 ? '' : 'hidden' });
    if (faded < 1 && (hasSolidMoved || t !== drawnAt)) {
      solid.rendering.draw(solid.view.camera); // as sharp as it is, since changing that would hold it up
      drawnAt = t;
    }
    if (hasFlatMoved || (hasSolidMoved && t < 1)) flatDrawnAt = null;
    if (shown > 0 && t !== flatDrawnAt) {
      if (t < 1) flat.rendering.drawTilted(flat.view.camera, { camera: solid.view.camera, yaw, places });
      else flat.rendering.draw(flat.view.camera);
      flatDrawnAt = t;
      hasDrawnFlat ||= isFirst;
    }
  }

  function step(dt) {
    // The first time in 3D, the graphics card needs a moment to get ready. Until then, everything stays in 2D.
    if (faded === 1 && !goal && !solid.rendering.isReady() && waited < LONGEST_WAIT) {
      waited += dt;
      return;
    }
    through = goal ? Math.min(through + dt / SECONDS, 1) : Math.max(through - dt / SECONDS, 0);
    // The images may still be loading, the first time. Then it fades later, but no faster.
    const wanted = flat.rendering.isReady() ? clamp((through - FADE_AT) / (1 - FADE_AT), 0, 1) : 0;
    const most = (dt / SECONDS / (1 - FADE_AT)) * 1.01; // with some room for rounding
    faded += clamp(wanted - faded, -most, most);
    if (Settings.calm) [through, faded] = [goal, goal && !flat.rendering.isReady() ? faded : goal];
  }

  function frame(now) {
    const gap = last === null ? 0 : (now - last) / 1000;
    last = now;
    const dt = Math.min(gap, LONGEST_FRAME);
    const hasSolidMoved = solid.moveOn(now, dt);
    const hasFlatMoved = flat.moveOn(now, dt);
    step(dt);
    draw({ hasSolidMoved, hasFlatMoved });
    moves++;
    onFrame();
    if (through !== goal || faded !== goal) {
      requestAnimationFrame(frame);
      return;
    }
    isRunning = false;
    onEnd();
    for (const { canvas } of [solid, flat]) Object.assign(canvas.style, NO_STYLE);
  }

  // Draws both again right away, for when their canvases were emptied.
  function redraw() {
    for (const picture of [solid, flat]) picture.moveOn(performance.now(), 0);
    draw({ hasSolidMoved: true, hasFlatMoved: true });
    moves++;
    onFrame();
  }

  // Goes to 2D or 3D. If it's still on its way to the other one, it turns around.
  function start(isFlat) {
    goal = isFlat ? 1 : 0;
    if (isRunning) return;
    isRunning = true;
    through = 1 - goal;
    faded = through;
    last = null;
    spots = {};
    drawnAt = null;
    flatDrawnAt = null;
    waited = 0;
    facing = 0;
    requestAnimationFrame(frame);
  }

  return {
    start, redraw,
    spotOf: (name) => spots[name], // or nothing before the first frame
    get isRunning() { return isRunning; },
    get moves() { return moves; },
  };
}
