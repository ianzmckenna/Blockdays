// How the pieces and date tiles move. layout.js says where each piece belongs; this works out
// when it sets off, and takes it there.

const SPRING_STEP = 0.004; // seconds; springs aren't accurate, or even stable, in longer steps

// Moves a spring forward in time. Returns whether it's still moving.
function moveSpring(spring, stiffness, damping, dt) {
  const steps = Math.ceil(dt / SPRING_STEP);
  for (let i = 0; i < steps; i++) {
    spring.velocity += ((spring.target - spring.value) * stiffness - spring.velocity * damping) * (dt / steps);
    spring.value += spring.velocity * (dt / steps);
  }
  if (!Settings.calm && Math.abs(spring.target - spring.value) + Math.abs(spring.velocity) * 0.05 >= 0.002) return true;
  spring.value = spring.target;
  spring.velocity = 0;
  return false;
}

function createMotion(layout, rendering, view, wake) {
  const { PIECES, squares } = Puzzle;
  const { COLORS } = Shapes;
  const { PIECE_HALF, TABLE, Y_AXIS, introHeight, rotationFor, placesFor } = layout;
  const { scene, LABEL_SIZE, addMesh, painted, themed, makeLabel, drawText } = rendering;

  // Feel.
  const SPRING = 260;
  const DAMPING = 25;
  const TURN_SECONDS = 0.28;
  // Each piece's turn to bob, in eighths of a cycle. Pieces that touch are at least two apart.
  const BOB_ORDER = [0, 1, 4, 5, 6, 2, 3, 7];
  const SHUFFLE_STEP = 0.03; // seconds between one piece in the row moving along and the next
  const HOP = 24; // how fast a piece jumps when it has others to cross
  const STEP_OUT = { hop: 44, wait: 0.08 }; // a piece leaving the row clears the one it trades places with
  const STEP_IN = { hop: 10, pull: 0.4 }; // a piece joining the row comes down gently, so the others make room first
  // When every piece moves at once, seconds until the row makes room, and until the next selected piece steps up.
  const ALL_MOVE = { row: 0.14, stage: 0.24 };

  // --- Pieces and date tiles --------------------------------------------------------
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
      scale: 1, targetScale: 1, wait: 0, turning: [], held: false, spot: null, joining: false,
    };
  }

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

  const pieces = PIECES.map((_, i) => {
    const actor = makeActor();
    actor.mesh = addMesh(actor.body, shapes[i].body, painted(), { cast: true });
    actor.mesh.userData.piece = i;
    actor.orientation = { turns: 0, flipped: false };
    return actor;
  });

  const tileShape = Shapes.buildBlockedGeometry().translate(0, 0, -PIECE_HALF);
  const tiles = [0, 1].map(() => {
    const actor = makeActor();
    actor.text = '';
    addMesh(actor.body, tileShape, painted(), { cast: true });
    actor.label = makeLabel(actor.body, 1, 1, PIECE_HALF + 0.002, (g, unit) => {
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

  // --- Sending pieces to their places ---------------------------------------------------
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
      const hop = flipping ? Math.max(rows.length, rows[0].length) / 2 : 0.25;
      actor.turning.push({ axis, angle, time: 0, flipping, hop });
    }
    wake();
  }

  // Sends every piece to where it belongs now. pieceStates: [{ o, at }]; heldAt is where the held piece hovers.
  function sync(pieceStates, { held = -1, heldAt = null, selected = -1, stagger = 0, flip = null } = {}) {
    const places = placesFor(pieceStates, { mode: view.mode, held, heldAt, selected });
    pieceStates.forEach(({ o }, i) => setOrientation(i, o, flip?.piece === i ? flip : null));
    if (!Settings.calm) setOff(places, held, stagger);
    pieces.forEach((actor, i) => {
      const { spot, x, y, z, scale } = places[i];
      actor.joining = spot === 'row' && (actor.spot !== 'row' || actor.joining);
      actor.held = i === held;
      actor.spot = spot;
      actor.target.set(x, y, z);
      actor.targetScale = scale;
      if (Settings.calm) {
        actor.group.position.copy(actor.target);
        actor.scale = actor.targetScale;
      }
    });
    wake();
  }

  // Decides when each piece leaves for its new place, and which ones hop on the way.
  // The pieces still have their old spots and targets here.
  function setOff(places, held, stagger) {
    const joins = (i) => places[i].spot === 'row' && pieces[i].spot !== 'row';
    const leaves = (i) => places[i].spot !== 'row' && pieces[i].spot === 'row';
    shuffleRow(places);
    if (stagger) staggerAll(places, joins, stagger);
    else pieces.forEach((actor, i) => { if (leaves(i)) actor.wait = i === held ? 0 : STEP_OUT.wait; });

    // Hop over the other pieces on the way. In the row, they slide.
    pieces.forEach((actor, i) => {
      const slides = places[i].spot === 'row' && !joins(i);
      const distance = Math.hypot(actor.target.x - places[i].x, actor.target.y - places[i].y);
      if (i === held || slides || distance <= 1.5) return;
      const isGentle = joins(i) && (!stagger || actor.spot === 'stage');
      let hop = HOP;
      if (leaves(i)) hop = STEP_OUT.hop;
      else if (isGentle) hop = STEP_IN.hop;
      actor.velocity.z = Math.max(actor.velocity.z, hop);
    });
  }

  // When pieces move along the row, each one sets off after the one ahead of it, so they file along
  // without bumping into each other.
  function shuffleRow(places) {
    const line = pieces.flatMap((actor, i) => (places[i].spot === 'row' ? [{ actor, x: places[i].x }] : []));
    const file = (inOrder, direction) => {
      let ahead = 0;
      for (const { actor, x } of inOrder) {
        if (actor.spot !== 'row' || (x - actor.target.x) * direction <= 0.001) continue;
        const still = actor.velocity.lengthSq() === 0 && actor.scale === actor.targetScale;
        if (still) actor.wait = ahead * SHUFFLE_STEP;
        ahead++;
      }
    };
    file(line, -1);
    file([...line].reverse(), 1);
  }

  // When they all move at once, the selected piece goes back first, and the one taking its place waits
  // until it's clear. The pieces on the board follow, nearest the row first, so none passes through another.
  function staggerAll(places, joins, stagger) {
    const wasSelected = (i) => pieces[i].spot === 'stage';
    const turns = pieces.map((_, i) => i).filter(joins)
      .sort((a, b) => wasSelected(b) - wasSelected(a) || pieces[a].group.position.y - pieces[b].group.position.y);
    pieces.forEach((actor, i) => {
      if (joins(i)) actor.wait = turns.indexOf(i) * stagger;
      else if (places[i].spot === 'row') actor.wait += ALL_MOVE.row;
      else actor.wait = wasSelected(i) ? 0 : ALL_MOVE.stage;
    });
  }

  // Puts every piece straight where it belongs, without the trip there.
  function settle() {
    for (const actor of pieces) {
      actor.group.position.copy(actor.target);
      actor.velocity.set(0, 0, 0);
      actor.scale = actor.targetScale;
    }
    wake();
  }

  function setDate({ month, day }) {
    Puzzle.dateSquares(month, day).forEach((index, i) => {
      const s = squares[index];
      tiles[i].target.set(s.x, s.y, PIECE_HALF);
      tiles[i].group.position.copy(tiles[i].target);
      tiles[i].text = s.label.toUpperCase();
      tiles[i].label.redraw();
    });
    wake();
  }

  // Shows where a piece would land. Hides that if `at` is null.
  function showGhost(i, o, at) {
    ghost.visible = Boolean(at);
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

  // Shakes pieces and date tiles, such as the ones in the way of another piece.
  function shake({ pieces: pieceIndexes, tiles: tileIndexes }) {
    if (Settings.calm) return;
    for (const i of pieceIndexes) pieces[i].shake.velocity = 3.5;
    for (const i of tileIndexes) tiles[i].shake.velocity = 3.5;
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

  // --- Moving -----------------------------------------------------------------------
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

  // Moves a piece or tile forward in time. Returns whether it's still moving.
  function moveActor(actor, dt) {
    let time = dt;
    if (actor.wait > 0) {
      actor.wait -= dt;
      if (actor.wait >= 0) return true;
      time = -actor.wait; // The wait ended partway through this frame, so move for the rest of it.
    }
    // Every part has to move, so this doesn't stop at the first one that says it did.
    const parts = [moveKick, movePosition, moveScale, moveLean, moveShake, moveBody].map((part) => part(actor, time));
    return parts.includes(true);
  }

  // The parts of that. Each one returns whether it's still moving too.

  // The jump that a piece makes once the ripple reaches it.
  function moveKick(actor, dt) {
    if (!(actor.kick > 0)) return false;
    actor.kick -= dt;
    if (actor.kick <= 0) actor.velocity.z += 9;
    return true;
  }

  function movePosition(actor, dt) {
    const { position } = actor.group;
    const pull = actor.joining ? STEP_IN.pull : 1;
    const stiffness = actor.held ? 700 : SPRING * pull;
    const damping = actor.held ? 50 : DAMPING * Math.sqrt(pull);
    const steps = Math.ceil(dt / SPRING_STEP);
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      for (const axis of ['x', 'y', 'z']) {
        const force = (actor.target[axis] - position[axis]) * stiffness - actor.velocity[axis] * damping;
        actor.velocity[axis] += force * step;
        position[axis] += actor.velocity[axis] * step;
      }
      // Land with a small knock rather than sinking into the board.
      if (position.z < actor.target.z && actor.velocity.z < 0) {
        position.z = actor.target.z;
        actor.velocity.z *= -0.25;
      }
    }
    if (position.distanceTo(actor.target) >= 0.002 || actor.velocity.length() >= 0.03) return true;
    position.copy(actor.target);
    actor.velocity.set(0, 0, 0);
    actor.joining = false;
    return false;
  }

  // How far something eases toward where it's going in this time, from 0 to 1.
  const blendFor = (dt) => 1 - Math.exp(-16 * dt);

  function moveScale(actor, dt) {
    actor.scale += (actor.targetScale - actor.scale) * blendFor(dt);
    const isMoving = Math.abs(actor.targetScale - actor.scale) >= 0.001;
    if (!isMoving) actor.scale = actor.targetScale;
    actor.group.scale.setScalar(actor.scale);
    return isMoving;
  }

  // A held piece leans the way it's going.
  function moveLean(actor, dt) {
    const { rotation } = actor.lean;
    const leanFor = (speed) => (actor.held && !Settings.calm ? THREE.MathUtils.clamp(speed * 0.016, -0.28, 0.28) : 0);
    rotation.x += (leanFor(-actor.velocity.y) - rotation.x) * blendFor(dt);
    rotation.y += (leanFor(actor.velocity.x) - rotation.y) * blendFor(dt);
    if (Math.abs(rotation.x) + Math.abs(rotation.y) > 0.001) return true;
    rotation.set(0, 0, 0);
    return false;
  }

  function moveShake(actor, dt) {
    const isMoving = moveSpring(actor.shake, 1900, 17.5, dt);
    actor.lean.rotation.z = actor.shake.value;
    return isMoving;
  }

  // Turning, flipping, and a tile's spin as the board shows off. They all lift it clear of the board on the way.
  function moveBody(actor, dt) {
    const { quaternion } = actor.body;
    const isMoving = Boolean(actor.turning.length || actor.spin);
    let lift = 0;
    if (actor.turning.length) {
      quaternion.copy(actor.turnedFrom);
      for (const turning of actor.turning) {
        const { axis, angle, flipping, hop } = turning;
        turning.time = Math.min(turning.time + dt / (flipping ? TURN_SECONDS * 1.4 : TURN_SECONDS), 1);
        const t = turning.time;
        quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle * ease(t)));
        lift = Math.max(lift, Math.sin(Math.PI * (flipping ? ease(t) : t)) * hop);
      }
      if (actor.turning.every((turning) => turning.time === 1)) {
        actor.turning = [];
        quaternion.copy(rotationFor(actor.orientation));
      }
    }
    if (actor.spin) {
      actor.spin.time += dt / 0.9;
      const t = THREE.MathUtils.clamp(actor.spin.time, 0, 1);
      quaternion.setFromAxisAngle(Y_AXIS, ease(t) * Math.PI * 4);
      lift = Math.sin(Math.PI * t) * 2.6;
      if (t === 1) actor.spin = null;
    }
    actor.lean.position.z = lift;
    return isMoving;
  }

  // Moves everything here forward in time. Returns whether any of it is still moving.
  // Bobbing goes by `lively`, its own seconds.
  let bobbed = 0; // how far through it the pieces are, in radians
  function move(dt, lively) {
    let moving = false;
    const { bobHeight, bobSeconds } = layout.intro;
    bobbed += (lively * 2 * Math.PI) / bobSeconds;
    const isBobbing = view.mode === 'intro' && !Settings.calm;
    pieces.forEach((actor, i) => {
      if (isBobbing) {
        actor.target.z = introHeight(i) + Math.sin(bobbed + BOB_ORDER[i] * (Math.PI / 4)) * bobHeight;
      }
      if (moveActor(actor, dt)) moving = true;
    });
    for (const tile of tiles) if (moveActor(tile, dt)) moving = true;
    return moving;
  }

  // The piece at a point on the page, or -1.
  function pieceAt(clientX, clientY, pieceStates) {
    const [hit] = view.castFrom(clientX, clientY).intersectObjects(pieces.map((p) => p.mesh), false);
    if (hit) return hit.object.userData.piece;
    // Waiting pieces are small, and the selected one may have a hole in the middle, so a near miss counts.
    const p = view.pointAt(clientX, clientY, TABLE);
    if (!p) return -1;
    let best = -1;
    let nearest = 1; // in parts of how far off still counts
    pieces.forEach(({ target, spot }, i) => {
      const distance = Math.hypot(p.x - target.x, p.y - target.y) / (spot === 'row' ? 0.85 : 1.9);
      if (pieceStates[i].at || distance >= nearest) return;
      nearest = distance;
      best = i;
    });
    return best;
  }

  return {
    pieces, sync, settle, setDate, showGhost, nudge, shake, celebrate, move, pieceAt,
    // Whether the pieces are only bobbing on the opening screen.
    get slow() { return pieces.every((actor) => actor.velocity.length() < 0.5 && !actor.turning.length); },
  };
}
