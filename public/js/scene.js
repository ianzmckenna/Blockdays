// Everything you see in 3D. The game tells the scene where each piece should be;
// the scene works out how it gets there. Nothing is drawn while nothing moves.
function createScene(canvas) {
  const { PIECES, ROW_LENGTHS, squares } = Puzzle;
  const { COLORS, DARK_COLORS, SIZES } = Shapes;

  // Feel and look.
  const PIECE_HEIGHT = SIZES.pieceHeight;
  const TABLE = -SIZES.frameBase;
  const BOARD_REACH = 5.5; // from the middle of the board to past its edges and their shadows
  const PIECE_REACH = 2.6; // the same from the middle of the longest piece
  const HELD_Z = PIECE_HEIGHT * 1.5 + 0.45; // carried pieces clear the ones on the board
  const SELECTED_LIFT = PIECE_HEIGHT + 0.6; // how a selected piece stands out: it floats clear of its neighbors
  const SPRING = 260;
  const DAMPING = 25;
  const TURN_SECONDS = 0.28;
  // On the opening screen, pieces hover just high enough to show the date tiles under them.
  const INTRO_Z = 4.4;
  const INTRO_STEP = 0.16; // between one piece's height and the next
  const INTRO_BOB = 0.2;
  const INTRO_TOP = INTRO_Z + (PIECES.length - 1) * INTRO_STEP + INTRO_BOB + PIECE_HEIGHT / 2; // the highest a piece gets
  // Each piece's turn to bob, in eighths of a cycle. Pieces that touch are at least two apart.
  const BOB_ORDER = [0, 1, 4, 5, 6, 2, 3, 7];
  const LABEL_FONT = 'FranklinText';
  const LABEL_SIZE = 0.288;
  // Below the board, the selected piece lies at full size, with room for four squares either way.
  // The other pieces wait in a row under it, small enough to fit whichever way they're turned.
  const STAGE_Y = -6.3;
  const ROW = { y: -9.15, scale: 0.28, spacing: 1.16 };
  const SHUFFLE_STEP = 0.03; // seconds between one piece in the row moving along and the next
  const HOP = 24; // how fast a piece jumps when it has others to cross
  const STEP_OUT = { hop: 44, wait: 0.08 }; // a piece leaving the row clears the one it trades places with
  const STEP_IN = { hop: 10, pull: 0.4 }; // a piece joining the row comes down gently, so the others can make room first
  // When every piece moves at once, seconds until the row makes room, and until the next selected piece steps up.
  const ALL_MOVE = { row: 0.14, stage: 0.24 };
  const CAMERA_SPEED = 5.5;
  // Spinning the opening screen, in radians and seconds.
  const SPIN = {
    friction: 1.3, // how quickly a flick slows down
    fastest: 12,
    home: 8, // how quickly it turns back upright to start playing
    radius: 4.2, // how far from the center of the board the part that follows the pointer is
  };
  const CENTER_MS = 850; // how long the camera takes to visibly come to rest on a solved board
  // The key lies on the table, in the notch at the bottom right of the board.
  const KEY = { x: 2.04, y: -3.52, width: 3.4, height: 0.62, thickness: 0.3 };
  // To try other values, open the page with ?lights (see admin/lights.js).
  // A surface facing straight up gets sunBrightness + skyBrightness. Those add up to exactly 1,
  // so the tops of the pieces show their true colors. Other sides are shaded by how far they face away.
  const LIGHTING = {
    sunDirection: 325, // where the sun is, in degrees clockwise from the top of the screen
    sunHeight: 70, // degrees above the table
    sunBrightness: 0.25,
    sunColor: '#ffffff',
    skyBrightness: 0.75, // soft light from above
    skyColor: '#ffffff',
    groundBrightness: 0.7, // soft light from below
    groundColor: '#ffffff',
    shadowSoftness: 4,
    tableShadow: 0.14, // how dark shadows on the table are
  };
  const DARK_SHADOWS = 3; // how much darker those are in the dark theme, where they'd hardly show
  const SHADOW_PIXELS = 1024; // each way, over the whole table
  // Pixels drawn per CSS pixel, each way. It starts at the first, and moves along if the device can't keep up.
  const SHARPNESS = [2, 1.5, 1.2];
  const SMOOTH = 1 / 60; // seconds between frames when it does keep up
  const RESTFUL = 1 / 30; // the same for the opening screen while it's only swaying, to save the battery

  softenShadowsFaster();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 200);

  const sky = new THREE.HemisphereLight();
  sky.position.set(0, 0, 1);
  scene.add(sky);
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_PIXELS, SHADOW_PIXELS);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 5, far: 45 });
  sun.shadow.bias = -0.0001;
  scene.add(sun);

  // Soft shadow edges are most of the cost of a frame. For every pixel, three.js looks at the shadow map in five
  // spots, turned by a different angle, and averages them. This looks at the outer three first, and only takes the
  // other two if those disagree, which is to say near an edge. It also turns all the spots at once.
  // If a new three.js no longer has the code this replaces, shadows look the same but are slower.
  function softenShadowsFaster() {
    const chunks = THREE.ShaderChunk;
    const spots = [0, 1, 2, 3, 4].map((i) => {
      const distance = Math.sqrt((i + 0.5) / 5);
      const angle = i * Math.PI * (3 - Math.sqrt(5));
      const [x, y] = [Math.cos(angle), Math.sin(angle)].map((n) => (n * distance).toFixed(6));
      return `texture( shadowMap, vec3( shadowCoord.xy + turn * vec2( ${x}, ${y} ) * radius, shadowCoord.z ) )`;
    });
    chunks.shadowmap_pars_fragment = chunks.shadowmap_pars_fragment.replace(
      /shadow = \(\s*texture\([^;]*vogelDiskSample\( 4, 5, phi \)[^;]*\* 0\.2;/,
      `mat2 turn = mat2( cos( phi ), sin( phi ), - sin( phi ), cos( phi ) );
      shadow = ${spots[2]} + ${spots[3]} + ${spots[4]};
      if ( shadow > 0.0 && shadow < 3.0 ) shadow = ( shadow + ${spots[0]} + ${spots[1]} ) * 0.2;
      else shadow /= 3.0;`,
    );
  }

  const painted = () => new THREE.MeshLambertMaterial({ vertexColors: true });
  const addMesh = (parent, geometry, material, { cast = false, receive = true } = {}) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  };

  // --- Theme --------------------------------------------------------------------
  // The colors fade along with the page's: 0 is light, 1 is dark, and in between is a mix.
  let darkness = Settings.dark ? 1 : 0;
  const mixed = (name) => new THREE.Color(COLORS[name]).lerp(new THREE.Color(DARK_COLORS[name]), darkness);

  // `build` makes the same shape for either theme, so only the colors of its corners have to change.
  const skins = [];
  function themed(build) {
    const geometry = build(Settings.dark);
    skins.push({ geometry, build, [Settings.dark ? 'dark' : 'light']: geometry.attributes.color.array.slice() });
    return geometry;
  }
  function paintSkins() {
    for (const skin of skins) {
      // The other theme's colors are only worked out once they're needed.
      skin.light ??= skin.build(false).attributes.color.array;
      skin.dark ??= skin.build(true).attributes.color.array;
      const { color } = skin.geometry.attributes;
      for (let i = 0; i < color.array.length; i++) color.array[i] = skin.light[i] + (skin.dark[i] - skin.light[i]) * darkness;
      color.needsUpdate = true;
    }
  }

  // --- Text -------------------------------------------------------------------
  // Text on a see-through plane. `draw` gets the canvas context and the pixels per square.
  // Text that changes with the theme is drawn in white, and tinted by its material.
  const labels = [];
  function makeLabel(parent, width, height, z, draw) {
    const pixels = 192;
    const c = document.createElement('canvas');
    c.width = Math.ceil(width * pixels);
    c.height = Math.ceil(height * pixels);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const mesh = addMesh(parent, new THREE.PlaneGeometry(width, height), new THREE.MeshLambertMaterial({
      map, transparent: true, alphaTest: 0.004, // skips the empty parts, which cost as much to draw as the letters
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    mesh.position.z = z;
    mesh.redraw = () => {
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      draw(g, pixels);
      map.needsUpdate = true;
    };
    mesh.redraw();
    labels.push(mesh);
    return mesh;
  }
  // Centered by the height of the capitals rather than the font's line height.
  function drawText(g, text, x, y, size, color) {
    g.font = `${size}px ${LABEL_FONT}, "Franklin Gothic Medium", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = color;
    g.fillText(text, x, y + g.measureText('H').actualBoundingBoxAscent / 2);
  }
  // Canvases don't redraw themselves once a font arrives.
  document.fonts?.load(`64px ${LABEL_FONT}`).then(() => {
    labels.forEach((label) => label.redraw());
    wake();
  }, () => { /* Keep the fallback font. */ });

  // --- Table and board ----------------------------------------------------------
  const table = addMesh(scene, new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ color: '#000000' }));
  // It only shows where there are shadows, so it's kept just big enough for them. Empty table costs as much to draw.
  function fitTable() {
    const spread = 1 / Math.tan(THREE.MathUtils.degToRad(lighting.sunHeight)); // how far a shadow falls for each unit of height
    let [left, right, bottom, top] = [-BOARD_REACH, BOARD_REACH, -BOARD_REACH, BOARD_REACH];
    for (const { group, lean, scale } of pieces) {
      const { x, y, z } = group.position;
      const reach = (PIECE_REACH + lean.position.z) * scale;
      const edge = reach + (z + reach - TABLE) * spread;
      left = Math.min(left, x - edge);
      right = Math.max(right, x + edge);
      bottom = Math.min(bottom, y - edge);
      top = Math.max(top, y + edge);
    }
    table.position.set((left + right) / 2, (bottom + top) / 2, TABLE);
    table.scale.set(right - left, top - bottom, 1);
  }

  let lighting;
  function setLighting(l) {
    lighting = l;
    const up = THREE.MathUtils.degToRad(l.sunHeight);
    sun.color.set(l.sunColor);
    sun.intensity = (Math.PI * l.sunBrightness) / Math.sin(up); // the same on the tops from any height
    sun.shadow.radius = (l.shadowSoftness * SHADOW_PIXELS) / 2048; // the same width at any number of pixels
    sky.color.set(l.skyColor).multiplyScalar(l.skyBrightness);
    sky.groundColor.set(l.groundColor).multiplyScalar(l.groundBrightness);
    sky.intensity = Math.PI;
    table.material.opacity = Math.min(l.tableShadow * (1 + (DARK_SHADOWS - 1) * darkness), 1);
  }
  setLighting(LIGHTING);

  // The sun goes around with the player's view, so the light and shadows keep their direction on the screen
  // while the board turns under them.
  function placeSun(yaw) {
    const around = THREE.MathUtils.degToRad(lighting.sunDirection) - yaw;
    const up = THREE.MathUtils.degToRad(lighting.sunHeight);
    // Sunlight is parallel, so only its direction matters. The distance just has to clear the pieces.
    sun.position.set(Math.sin(around) * Math.cos(up), Math.cos(around) * Math.cos(up), Math.sin(up)).multiplyScalar(25);
  }

  addMesh(scene, themed((dark) => Shapes.buildBoardGeometry(ROW_LENGTHS, dark ? DARK_COLORS : COLORS)), painted(), { cast: true });
  const boardLabel = makeLabel(scene, 7, 7, 0.002, (g, unit) => {
    for (const s of squares) drawText(g, s.label.toUpperCase(), (s.x + 3.5) * unit, (3.5 - s.y) * unit, LABEL_SIZE * unit, '#ffffff');
  });

  // --- Reset Game key -------------------------------------------------------------
  // Only the look of it: the page has a see-through button in the same place.
  const resetKey = {
    group: new THREE.Group(),
    size: { value: 0, velocity: 0, target: 0 },
    press: { value: 0, velocity: 0, target: 0 },
    glow: { value: 0, velocity: 0, target: 0 },
  };
  resetKey.group.position.set(KEY.x, KEY.y, TABLE);
  scene.add(resetKey.group);
  resetKey.mesh = addMesh(resetKey.group, themed((dark) => {
    const { reset, resetEdge } = dark ? DARK_COLORS : COLORS;
    return Shapes.buildKeyGeometry(KEY.width, KEY.height, KEY.thickness, { face: reset, edge: resetEdge });
  }), painted(), { cast: true });
  resetKey.label = makeLabel(resetKey.group, 3, 0.6, KEY.thickness + 0.002, (g, unit) => {
    drawText(g, 'Reset Game', 1.5 * unit, 0.3 * unit, 0.31 * unit, '#ffffff');
  });
  // Vertex colors are multiplied by the material's, so a tint is the ratio of two colors.
  const resetTint = new THREE.Color();
  function tint() {
    boardLabel.material.color.copy(mixed('cellLabel'));
    resetKey.label.material.color.copy(mixed('resetLabel'));
    const [face, edge] = [mixed('reset'), mixed('resetEdge')];
    resetTint.setRGB(edge.r / face.r, edge.g / face.g, edge.b / face.b, THREE.ColorManagement.workingColorSpace);
  }
  tint();

  function touchReset({ hover, press }) {
    if (hover !== undefined) resetKey.glow.target = hover ? 1 : 0;
    if (press !== undefined) resetKey.press.target = press ? 1 : 0;
    wake();
  }
  // Shows a press that was too quick to see, or that came from the keyboard.
  function tapReset() {
    resetKey.press.value = Math.max(resetKey.press.value, 0.8);
    wake();
  }

  // Moves a spring forward in time. Returns whether it's still moving.
  function moveSpring(spring, stiffness, damping, dt) {
    const steps = Math.ceil(dt / 0.004);
    for (let i = 0; i < steps; i++) {
      spring.velocity += ((spring.target - spring.value) * stiffness - spring.velocity * damping) * (dt / steps);
      spring.value += spring.velocity * (dt / steps);
    }
    if (!Settings.calm && Math.abs(spring.target - spring.value) + Math.abs(spring.velocity) * 0.05 >= 0.002) return true;
    spring.value = spring.target;
    spring.velocity = 0;
    return false;
  }

  function moveKey(dt) {
    let moving = false;
    const step = (spring, stiffness, damping) => { if (moveSpring(spring, stiffness, damping, dt)) moving = true; };
    resetKey.size.target = mode === 'intro' ? 0 : 1;
    step(resetKey.size, 260, 22);
    step(resetKey.press, 1900, 57);
    step(resetKey.glow, 1400, 75);
    const size = Math.max(resetKey.size.value, 0.0001);
    resetKey.group.visible = size > 0.01;
    resetKey.group.scale.set(size, size, size * (1 - resetKey.press.value * 0.55));
    const glow = Math.max(resetKey.glow.value, Math.min(resetKey.press.value, 1));
    resetKey.mesh.material.color.setScalar(1).lerp(resetTint, glow);
    return moving;
  }

  // Where the key is on the page, for lining up the real button.
  function resetArea() {
    const r = canvas.getBoundingClientRect();
    const xs = [];
    const ys = [];
    const p = new THREE.Vector3();
    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) {
        p.set(KEY.x + (x * KEY.width) / 2, KEY.y + (y * KEY.height) / 2, TABLE + KEY.thickness).project(camera);
        xs.push(r.left + ((p.x + 1) / 2) * r.width);
        ys.push(r.top + ((1 - p.y) / 2) * r.height);
      }
    }
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  }

  // --- Moving things ------------------------------------------------------------
  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  const rotationFor = (o) => new THREE.Quaternion().setFromAxisAngle(Z_AXIS, (-Math.PI / 2) * o.turns)
    .multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, o.flipped ? Math.PI : 0));

  function makeActor() {
    const group = new THREE.Group(); // position and scale
    const lean = new THREE.Group(); // tips while being dragged, and shakes when in the way
    const body = new THREE.Group(); // turned and flipped
    scene.add(group);
    group.add(lean);
    lean.add(body);
    return {
      group, lean, body,
      velocity: new THREE.Vector3(),
      target: new THREE.Vector3(),
      shake: { value: 0, velocity: 0, target: 0 },
      scale: 1, targetScale: 1, wait: 0, turning: [], held: false, inRow: false, joining: false,
    };
  }

  const pieceHalf = PIECE_HEIGHT / 2;
  const shapes = PIECES.map((piece) => {
    const colors = (dark) => {
      const { color, edge } = Settings.colorsOf(piece, dark);
      return { fill: color, outline: edge };
    };
    return {
      body: themed((dark) => Shapes.buildPieceGeometry(piece.rows, colors(dark))),
      footprint: themed((dark) => Shapes.buildFootprintGeometry(piece.rows, colors(dark))),
    };
  });

  const pieces = PIECES.map((piece, i) => {
    const actor = makeActor();
    actor.mesh = addMesh(actor.body, shapes[i].body, painted(), { cast: true });
    actor.mesh.userData.piece = i;
    actor.orientation = { turns: 0, flipped: false };
    return actor;
  });

  const tileShape = Shapes.buildBlockedGeometry().translate(0, 0, -pieceHalf);
  const tiles = [0, 1].map(() => {
    const actor = makeActor();
    actor.text = '';
    addMesh(actor.body, tileShape, painted(), { cast: true });
    actor.label = makeLabel(actor.body, 1, 1, pieceHalf + 0.002, (g, unit) => {
      drawText(g, actor.text, unit / 2, unit / 2, LABEL_SIZE * unit, COLORS.blockedLabel);
    });
    return actor;
  });

  const ghost = addMesh(scene, shapes[0].footprint, new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide,
  }), { receive: false });
  ghost.visible = false;
  ghost.renderOrder = 1;
  ghost.position.z = 0.006;

  // Follows the page as it fades to the other theme. Returns whether it's still fading.
  function fade() {
    const end = Settings.dark ? 1 : 0;
    if (darkness === end) return false;
    const now = Settings.darkness;
    if (now !== darkness) {
      darkness = now;
      setLighting(lighting);
      paintSkins();
      tint();
    }
    return darkness !== end;
  }

  // --- Camera and layout --------------------------------------------------------
  const view = { tilt: 0.95, yaw: 0, distance: 40, x: 0, y: 0 };
  const goal = { ...view };
  let mode = 'intro'; // or 'play', or 'solved'
  let overview = null; // a camera that replaces the usual one while adjusting the light, its yaw being from playerYaw
  let playerYaw = 0; // which way the player looks from, which the sun goes by. The overview leaves it as it was.
  let astray = 0; // how far the overview has taken the camera around from there
  let insets = { top: 0, bottom: 0 };
  let spun = false; // whether the player has turned the opening screen, which ends its swaying
  let spinSpeed = 0;
  let homing = false; // turning back upright, after leaving the opening screen while it was spun

  // Yaw goes around the middle of the board, so the board turns in place wherever it is on the screen.
  function aim(v) {
    const [sin, cos] = [Math.sin(v.yaw), Math.cos(v.yaw)];
    const x = v.x * cos - v.y * sin;
    const y = v.x * sin + v.y * cos;
    const flat = Math.sin(v.tilt) * v.distance;
    camera.position.set(x + sin * flat, y - cos * flat, Math.cos(v.tilt) * v.distance);
    camera.up.set(-sin, cos, 0);
    camera.lookAt(x, y, 0);
    camera.updateMatrixWorld();
  }

  // Finds the closest camera that keeps a box inside the free part of the screen. Given a camera
  // to start `from`, only moves it up or down, until the box is in the middle.
  function frameBox({ left, right, bottom, top, height }, tilt, from = null) {
    const box = [];
    for (const x of [left, right]) for (const y of [bottom, top]) for (const z of [TABLE, height]) box.push(new THREE.Vector3(x, y, z));
    const h = canvas.clientHeight;
    const lowest = -1 + (2 * insets.bottom) / h;
    const highest = 1 - (2 * insets.top) / h;
    const v = { tilt, yaw: 0, distance: 40, x: 0, y: 0, ...from };
    const p = new THREE.Vector3();
    for (let i = 0; i < 30; i++) {
      aim(v);
      let l = 9, r = -9, b = 9, t = -9;
      for (const corner of box) {
        p.copy(corner).project(camera);
        l = Math.min(l, p.x); r = Math.max(r, p.x);
        b = Math.min(b, p.y); t = Math.max(t, p.y);
      }
      const unit = Math.tan((camera.fov * Math.PI) / 360) * v.distance;
      v.y += (((b + t) / 2 - (lowest + highest) / 2) * unit) / Math.cos(tilt);
      if (from) continue;
      v.x += ((l + r) / 2) * unit * camera.aspect;
      v.distance *= Math.max((r - l) / 1.96, (t - b) / (highest - lowest));
    }
    return v;
  }

  function frameMode() {
    if (mode === 'intro') return frameBox({ left: -4.4, right: 4.4, bottom: -4.7, top: 4.2, height: INTRO_TOP }, 0.92);
    const board = { left: -4.2, right: 4.2, bottom: -4.1, top: 4.1, height: 0.5 };
    const play = frameBox({ ...board, bottom: ROW.y - 2 * ROW.scale }, 0.3);
    // Once solved, there's nothing left below the board, so it takes the middle at the same size.
    return mode === 'solved' ? frameBox(board, play.tilt, play) : play;
  }

  function relayout() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setPixelRatio(pixelRatio(true));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    Object.assign(goal, overview ?? frameMode());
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
      const turn = 2 * Math.PI;
      view.yaw -= turn * Math.round((view.yaw + spinSpeed / SPIN.home) / turn);
      spun = false;
      homing = true;
    }
    if (homing && (instant || nextMode === 'intro')) {
      homing = false;
      spinSpeed = 0;
    }
    mode = nextMode;
    insets = nextInsets;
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
    const unitsPerPixel = (2 * Math.tan((camera.fov * Math.PI) / 360) * view.distance) / canvas.clientHeight;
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

  // --- What the game asks for -----------------------------------------------------
  const introHeight = (i) => INTRO_Z + ((i * 3) % PIECES.length) * INTRO_STEP;

  // Lines up the waiting pieces, centered, in the order they're numbered. Each one sets off after
  // the one ahead of it, so they file along without bumping into each other.
  function lineUpRow(waiting) {
    const places = waiting.map((i, place) => ({
      actor: pieces[i],
      x: (place - (waiting.length - 1) / 2) * ROW.spacing,
    }));
    const file = (line, direction) => {
      let ahead = 0;
      for (const { actor, x } of line) {
        if (!actor.inRow || (x - actor.target.x) * direction <= 0.001) continue;
        const still = actor.velocity.lengthSq() === 0 && actor.scale === actor.targetScale;
        if (still && !Settings.calm) actor.wait = ahead * SHUFFLE_STEP;
        ahead++;
      }
    };
    file(places, -1);
    file([...places].reverse(), 1);
    for (const { actor, x } of places) {
      actor.target.set(x, ROW.y, TABLE + pieceHalf * ROW.scale + 0.005);
      actor.targetScale = ROW.scale;
    }
  }

  // Each turn plays out in full on top of the ones before it, so quick presses all go the right way.
  // A flip says which way to roll: { axis, angle }. Anything else goes the shortest way.
  function setOrientation(i, o, flip = null) {
    const actor = pieces[i];
    if (o.turns === actor.orientation.turns && o.flipped === actor.orientation.flipped) return;
    const flipping = o.flipped !== actor.orientation.flipped;
    const from = rotationFor(actor.orientation);
    const to = rotationFor(o);
    actor.orientation = { ...o };
    if (Settings.calm) {
      actor.body.quaternion.copy(to);
      actor.turning = [];
    } else {
      if (!actor.turning.length) actor.turnedFrom = from;
      const axis = new THREE.Vector3();
      let angle;
      if (flip) {
        axis.fromArray(flip.axis);
        angle = flip.angle;
      } else {
        const change = to.clone().multiply(from.clone().invert());
        if (change.w < 0) change.set(-change.x, -change.y, -change.z, -change.w);
        axis.set(change.x, change.y, change.z).normalize();
        angle = 2 * Math.acos(Math.min(change.w, 1));
      }
      // Flipping needs room for the longest side to swing through.
      const { rows } = PIECES[i];
      actor.turning.push({ axis, angle, time: 0, flipping, hop: flipping ? Math.max(rows.length, rows[0].length) / 2 : 0.25 });
    }
    wake();
  }

  // pieceStates: [{ o, at }]; heldAt is where the held piece hovers.
  function sync(pieceStates, { held = -1, heldAt = null, selected = -1, stagger = 0, flip = null } = {}) {
    const isWaiting = (i) => mode !== 'intro' && !pieceStates[i].at && i !== held && i !== selected;
    const before = pieces.map((actor) => actor.target.clone());
    lineUpRow(pieces.flatMap((_, i) => (isWaiting(i) ? [i] : [])));
    // When they all move at once, the selected piece goes back first, and the one taking its place waits
    // until it's clear. The pieces on the board follow, nearest the row first, so none passes through another.
    const wasSelected = (i) => before[i].y === STAGE_Y;
    const turns = pieces.map((_, i) => i).filter((i) => isWaiting(i) && !pieces[i].inRow)
      .sort((a, b) => wasSelected(b) - wasSelected(a) || pieces[a].group.position.y - pieces[b].group.position.y);
    pieceStates.forEach((state, i) => {
      const actor = pieces[i];
      setOrientation(i, state.o, flip?.piece === i ? flip : null);
      actor.held = i === held;
      if (isWaiting(i)) {
        // It's in the row.
      } else if (mode === 'intro') {
        const { photoAt } = PIECES[i];
        actor.target.set(photoAt.x, photoAt.y, introHeight(i));
        actor.targetScale = 1;
      } else if (actor.held && heldAt) {
        actor.target.set(heldAt.x, heldAt.y, HELD_Z);
        actor.targetScale = 1;
      } else if (state.at) {
        actor.target.set(state.at.x, state.at.y, pieceHalf + (i === selected ? SELECTED_LIFT : 0));
        actor.targetScale = 1;
      } else {
        actor.target.set(0, STAGE_Y, TABLE + pieceHalf + 0.005);
        actor.targetScale = 1;
      }
      const joins = isWaiting(i) && !actor.inRow;
      const leaves = actor.inRow && !isWaiting(i);
      const distance = Math.hypot(before[i].x - actor.target.x, before[i].y - actor.target.y);
      actor.inRow = isWaiting(i);
      actor.joining = actor.inRow && (joins || actor.joining);
      if (Settings.calm) {
        actor.group.position.copy(actor.target);
        actor.scale = actor.targetScale;
        return;
      }
      if (stagger) {
        if (turns.includes(i)) actor.wait = turns.indexOf(i) * stagger;
        else if (actor.inRow) actor.wait += ALL_MOVE.row;
        else actor.wait = wasSelected(i) ? 0 : ALL_MOVE.stage;
      } else if (leaves) actor.wait = actor.held ? 0 : STEP_OUT.wait;
      // Hop over the other pieces on the way. In the row, they slide.
      const slides = actor.inRow && !joins;
      const hop = leaves ? STEP_OUT.hop : joins && (!stagger || wasSelected(i)) ? STEP_IN.hop : HOP;
      if (!actor.held && !slides && distance > 1.5) actor.velocity.z = Math.max(actor.velocity.z, hop);
    });
    wake();
  }

  function setDate({ month, day }) {
    Puzzle.dateSquares(month, day).forEach((index, i) => {
      const s = squares[index];
      tiles[i].target.set(s.x, s.y, pieceHalf);
      tiles[i].group.position.copy(tiles[i].target);
      tiles[i].text = s.label.toUpperCase();
      tiles[i].label.redraw();
    });
    wake();
  }

  function showGhost(i, o, at) {
    ghost.visible = !!at;
    if (at) {
      ghost.geometry = shapes[i].footprint;
      ghost.quaternion.copy(rotationFor(o));
      ghost.position.x = at.x;
      ghost.position.y = at.y;
    }
    wake();
  }

  function nudge(i) {
    if (!Settings.calm) pieces[i].velocity.set(9, 0, 2);
    wake();
  }

  // Shakes the pieces and date tiles that are in the way of another piece.
  function shake({ pieces: pieceIndexes, tiles: tileIndexes }) {
    if (Settings.calm) return;
    for (const actor of [...pieceIndexes.map((i) => pieces[i]), ...tileIndexes.map((i) => tiles[i])]) actor.shake.velocity = 3.5;
    wake();
  }

  // A ripple that starts at today's date. Returns how long it takes, in ms.
  function celebrate() {
    if (Settings.calm) return 300;
    const [a, b] = tiles.map((t) => t.target);
    for (const actor of pieces) {
      const d = Math.min(actor.target.distanceTo(a), actor.target.distanceTo(b));
      actor.kick = 0.25 + d * 0.11;
    }
    tiles.forEach((tile, i) => { tile.spin = { time: -0.1 - i * 0.18 }; });
    wake();
    return 1700;
  }

  // --- Pointer helpers --------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane();
  function castFrom(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2), camera);
  }
  function pointAt(clientX, clientY, z = HELD_Z) {
    castFrom(clientX, clientY);
    plane.set(Z_AXIS, -z);
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  }
  function pieceAt(clientX, clientY, pieceStates) {
    castFrom(clientX, clientY);
    const [hit] = ray.intersectObjects(pieces.map((p) => p.mesh), false);
    if (hit) return hit.object.userData.piece;
    // Waiting pieces are small, and the selected one may have a hole in the middle, so a near miss counts.
    const p = pointAt(clientX, clientY, TABLE);
    let best = -1;
    let nearest = 1;
    if (p) {
      pieces.forEach(({ target, inRow }, i) => {
        const d = Math.hypot(p.x - target.x, p.y - target.y) / (inRow ? 0.85 : 1.9);
        if (!pieceStates[i].at && d < nearest) { nearest = d; best = i; }
      });
    }
    return best;
  }
  // The spot on the board that a hovering piece visually covers.
  function dropPoint(at) {
    const from = camera.position;
    const t = (from.z - pieceHalf) / (from.z - HELD_Z);
    return { x: from.x + (at.x - from.x) * t, y: from.y + (at.y - from.y) * t };
  }

  // --- Animation ----------------------------------------------------------------------
  const LONGEST_FRAME = 0.25; // seconds; a longer gap is a pause, such as a switch to another tab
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

  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

  function moveActor(actor, dt) {
    let moving = false;
    if (actor.wait > 0) {
      actor.wait -= dt;
      if (actor.wait >= 0) return true;
      dt = -actor.wait; // the wait ended partway through this frame, so move for the rest of it
    }
    if (actor.kick > 0) {
      actor.kick -= dt;
      moving = true;
      if (actor.kick <= 0) actor.velocity.z += 9;
    }

    const position = actor.group.position;
    const pull = actor.joining ? STEP_IN.pull : 1;
    const stiffness = actor.held ? 700 : SPRING * pull;
    const damping = actor.held ? 50 : DAMPING * Math.sqrt(pull);
    const steps = Math.ceil(dt / 0.004);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      for (const axis of ['x', 'y', 'z']) {
        const force = (actor.target[axis] - position[axis]) * stiffness - actor.velocity[axis] * damping;
        actor.velocity[axis] += force * h;
        position[axis] += actor.velocity[axis] * h;
      }
      // Land with a small knock rather than sinking into the board.
      if (position.z < actor.target.z && actor.velocity.z < 0) {
        position.z = actor.target.z;
        actor.velocity.z *= -0.25;
      }
    }
    if (position.distanceTo(actor.target) < 0.002 && actor.velocity.length() < 0.03) {
      position.copy(actor.target);
      actor.velocity.set(0, 0, 0);
      actor.joining = false;
    } else {
      moving = true;
    }

    const blend = 1 - Math.exp(-16 * dt);
    actor.scale += (actor.targetScale - actor.scale) * blend;
    if (Math.abs(actor.targetScale - actor.scale) < 0.001) actor.scale = actor.targetScale;
    else moving = true;
    actor.group.scale.setScalar(actor.scale);

    const limit = (v) => Math.max(-0.28, Math.min(0.28, v));
    const leanX = actor.held && !Settings.calm ? limit(-actor.velocity.y * 0.016) : 0;
    const leanY = actor.held && !Settings.calm ? limit(actor.velocity.x * 0.016) : 0;
    actor.lean.rotation.x += (leanX - actor.lean.rotation.x) * blend;
    actor.lean.rotation.y += (leanY - actor.lean.rotation.y) * blend;
    if (Math.abs(actor.lean.rotation.x) + Math.abs(actor.lean.rotation.y) > 0.001) moving = true;
    else actor.lean.rotation.set(0, 0, 0);
    if (moveSpring(actor.shake, 1900, 17.5, dt)) moving = true;
    actor.lean.rotation.z = actor.shake.value;

    let lift = 0;
    if (actor.turning.length) {
      actor.body.quaternion.copy(actor.turnedFrom);
      for (const turning of actor.turning) {
        turning.time = Math.min(turning.time + dt / (turning.flipping ? TURN_SECONDS * 1.4 : TURN_SECONDS), 1);
        const t = turning.time;
        actor.body.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(turning.axis, turning.angle * ease(t)));
        lift = Math.max(lift, Math.sin(Math.PI * (turning.flipping ? ease(t) : t)) * turning.hop);
      }
      if (actor.turning.every((turning) => turning.time === 1)) {
        actor.turning = [];
        actor.body.quaternion.copy(rotationFor(actor.orientation));
      }
      moving = true;
    }
    if (actor.spin) {
      actor.spin.time += dt / 0.9;
      const t = Math.max(0, Math.min(actor.spin.time, 1));
      actor.body.quaternion.setFromAxisAngle(Y_AXIS, ease(t) * Math.PI * 4);
      lift = Math.sin(Math.PI * t) * 2.6;
      if (t === 1) actor.spin = null;
      moving = true;
    }
    actor.lean.position.z = lift;
    return moving;
  }

  function moveCamera(dt) {
    let moving = !overview && moveSpin(dt);
    const blend = 1 - Math.exp(-CAMERA_SPEED * dt);
    const sway = mode === 'intro' && !spun && !Settings.calm && !overview;
    if (sway) goal.yaw = Math.sin(clock * 0.45) * 0.3;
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
    placeSun(playerYaw);
    return moving || sway;
  }

  // Draws less sharply for as long as the device can't keep up. Once everything is still, it's sharp again.
  const pace = {
    sharpness: 0, // which of SHARPNESS
    gaps: [], total: 0, wanted: SMOOTH, // the latest frames
    before: Infinity, // how long a frame took at full sharpness, while finding out whether less helps
    settled: false,
  };
  function pixelRatio(still) {
    return Math.min(devicePixelRatio, SHARPNESS[still ? 0 : pace.sharpness]);
  }
  function setSharp(still) {
    if (renderer.getPixelRatio() !== pixelRatio(still)) renderer.setPixelRatio(pixelRatio(still));
  }
  // Takes the seconds between two frames, and how many it should have been. Decides on the sharpness every so often.
  function keepPace(seconds, wanted) {
    if (pace.settled || seconds > LONGEST_FRAME) return;
    if (wanted !== pace.wanted) {
      if (pace.before < Infinity) pace.sharpness = 0; // hadn't found out yet whether being less sharp helps
      Object.assign(pace, { gaps: [], total: 0, wanted, before: Infinity });
    }
    pace.gaps.push(seconds);
    pace.total += seconds;
    if (pace.gaps.length < 10 || pace.total < 0.4) return;
    const usual = pace.gaps.sort((a, b) => a - b)[Math.floor(pace.gaps.length / 2)]; // so a hiccup doesn't count
    Object.assign(pace, { gaps: [], total: 0 });
    const late = usual > wanted * 1.4;
    if (late && pace.sharpness < SHARPNESS.length - 1) {
      if (!pace.sharpness) pace.before = usual;
      pace.sharpness++;
    } else {
      if (late && usual > pace.before * 0.9) {
        // Being less sharp hardly helped, so go back for good. Some phones limit every page to 30 frames a second.
        pace.sharpness = 0;
        pace.settled = true;
      }
      pace.before = Infinity;
    }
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
    if (!starting) keepPace((now - last) / 1000, resting ? RESTFUL : SMOOTH);
    starting = false;
    const dt = secondsSince(last, now);
    last = now;
    clock += dt;
    const from = { ...view };
    let moving = moveCamera(dt);
    pieces.forEach((actor, i) => {
      if (mode === 'intro' && !Settings.calm) actor.target.z = introHeight(i) + Math.sin(clock * 1.2 + BOB_ORDER[i] * (Math.PI / 4)) * INTRO_BOB;
      if (moveActor(actor, dt)) moving = true;
    });
    for (const tile of tiles) if (moveActor(tile, dt)) moving = true;
    const fading = fade();
    if (fading) moving = true;
    if (moveKey(dt)) moving = true;
    // Swaying is slower than this, in squares and radians a second. Everything else is quicker.
    const slow = Object.keys(view).every((key) => Math.abs(view[key] - from[key]) < 0.3 * dt)
      && pieces.every((actor) => actor.velocity.length() < 0.5 && !actor.turning.length);
    resting = mode === 'intro' && slow && !fading;
    api.onFrame?.();
    fitTable();
    setSharp(!moving);
    renderer.render(scene, camera);
    if (moving) requestAnimationFrame(frame);
    else running = false;
  }

  new ResizeObserver(() => {
    relayout();
    Object.assign(view, goal);
    api.onLayout?.();
  }).observe(canvas);

  // Puts every piece straight where it belongs, without the trip there.
  function settle() {
    for (const actor of pieces) {
      actor.group.position.copy(actor.target);
      actor.velocity.set(0, 0, 0);
      actor.scale = actor.targetScale;
    }
    wake();
  }

  const api = {
    setView, setDate, sync, settle, restyle: wake, showGhost, nudge, shake, celebrate, touchReset, tapReset, resetArea, grabSpin, spinBy, flickSpin, pointAt, pieceAt, dropPoint,
    piecePosition: (i) => pieces[i].group.position,
    pieceScale: (i) => pieces[i].scale,
    // For admin/lights.js.
    studio: {
      scene, camera, LIGHTING,
      setLighting: (l) => { setLighting(l); wake(); },
      // Returns which way the player looks from, for drawing the sun where it is for them.
      setOverview: (v) => {
        overview = v;
        spinSpeed = 0;
        homing = false;
        relayout();
        return playerYaw;
      },
    },
    onLayout: null,
    onFrame: null,
  };
  return api;
}
