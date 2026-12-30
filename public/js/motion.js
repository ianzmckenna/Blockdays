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
  const { PIECE_HALF, TABLE, BOARD, Y_AXIS, Z_AXIS, rotationFor, placesFor } = layout;

  // Feel.
  const SPRING = 260;
  const DAMPING = 25;
  const FACING_DAMPING = 2 * Math.sqrt(SPRING); // just enough not to swing past upright
  const TURN_SECONDS = 0.28;
  // Each piece's turn to bob, in eighths of a cycle. Pieces that touch are at least two apart.
  const BOB_ORDER = [0, 1, 4, 5, 6, 2, 3, 7];
  const SHUFFLE_STEP = 0.03; // seconds between one piece in the row moving along and the next
  const HOP = 24; // how fast a piece jumps when it has others to cross
  const HOP_STEP = 16; // how much faster each one does when several cross in the row, so that they clear each other too
  const STEP_OUT = { hop: 44, wait: 0.08 }; // a piece leaving the row clears the one it trades places with
  const STEP_IN = { hop: 10, pull: 0.4 }; // a piece joining the row comes down gently, so the others make room first
  // One let go of over the row waits up there while the one under it slips out, low enough to stay clear of it.
  const SWAP = { wait: 0.09, hop: 14 };
  // A trip to the opening screen counts as at least this long. Right after Play, a piece has hardly left when it goes
  // back. If what's left counted as a whole trip, just lagging behind the board would keep it from turning along.
  const SHORTEST_TRIP = 5;
  // When every piece moves at once, seconds until the row makes room, and until the next selected piece steps up.
  const ALL_MOVE = { row: 0.14, stage: 0.24 };

  const GHOST_OPACITY = 0.35;
  const ROW_REACH = 0.85; // how far from the middle of a piece in the row still counts as on it

  // --- Pieces and date tiles --------------------------------------------------------
  // `is` is what flatRendering.js goes by.
  function makeActor(build, is, cells = null) {
    return {
      part: rendering.addPart(build, { is, boxes: cells?.map(([x, y]) => ({ x, y, wide: 1, tall: 1 })) }),
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      target: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(), // turned and flipped
      lean: new THREE.Euler(), // tips while being dragged, and shakes when in the way
      // Whether it stays where it is for the player while the board turns, rather than turning along. If so, its
      // position, velocity and target are as the player sees them. That's the same once the board is upright.
      isApart: false,
      trip: 0, // how far it had to go to the opening screen from off the board, or 0 for any other trip
      // How far from upright it is: what a change of that left, or what it turns by itself on the 2D opening screen.
      facing: { value: 0, velocity: 0, target: 0 },
      place: null, // where it belongs, from layout.js, which it bobs around on the opening screen
      lift: 0, // clear of the board, while turning
      shake: { value: 0, velocity: 0, target: 0 },
      scale: 1, targetScale: 1, wait: 0, turning: [], held: false, spot: null, joining: false,
      home: null, // where a held piece was in the row, if it came from there
      isStill: false, // where it belongs, with nothing left to do until something here changes
    };
  }

  const paintsOf = ({ name }) => ({ color: name, edge: `${name}Edge` });
  const pieces = PIECES.map((piece) => ({
    ...makeActor(() => Shapes.buildPiece(piece.rows, paintsOf(piece)), piece, piece.cells),
    orientation: { turns: 0, flipped: false },
    cells: piece.cells,
  }));
  const tiles = [0, 1].map(() => {
    const actor = makeActor(Shapes.buildBlocked, 'date');
    actor.write = rendering.addLabel(actor.part, 'JAN', { z: PIECE_HALF + 0.002, paint: 'blockedLabel' });
    return actor;
  });
  const footprints = PIECES.map((piece) => () => Shapes.buildFootprint(piece.rows, paintsOf(piece)));
  const drawGhost = rendering.addGhosts(footprints, GHOST_OPACITY);

  // --- Sending pieces to their places ---------------------------------------------------
  // Each turn plays out in full on top of the ones before it, so quick presses all go the right way.
  // A player's turn says which way it goes: { axis, angle }. It can end up looking the same as before, and so in the
  // same orientation (see Puzzle.firstLike), but it still plays out. Anything else goes the shortest way.
  function setOrientation(i, o, turn = null) {
    const actor = pieces[i];
    if (!turn && o.turns === actor.orientation.turns && o.flipped === actor.orientation.flipped) return;
    const from = rotationFor(actor.orientation);
    const to = rotationFor(o);
    actor.orientation = { ...o };
    if (Settings.calm) {
      actor.quaternion.copy(to);
      actor.turning = [];
    } else {
      if (!actor.turning.length) actor.turnedFrom = from;
      const axis = new THREE.Vector3();
      let angle;
      if (turn) {
        axis.fromArray(turn.axis);
        angle = turn.angle;
      } else {
        const change = to.clone().multiply(from.clone().invert());
        if (change.w < 0) change.set(-change.x, -change.y, -change.z, -change.w);
        axis.set(change.x, change.y, change.z).normalize();
        angle = 2 * Math.acos(Math.min(change.w, 1));
      }
      const flipping = Math.abs(axis.z) < 0.5; // rather than staying flat
      // Flipping needs room for the longest side to swing through.
      const { rows } = PIECES[i];
      const hop = flipping ? Math.max(rows.length, rows[0].length) / 2 : 0.25;
      actor.turning.push({ axis, angle, time: 0, flipping, hop });
    }
    wake();
  }

  // Sends every piece to where it belongs now. pieceStates: [{ o, at }]; row is the order they wait in;
  // heldAt is where the held piece hovers; turned is the turn that the player just gave a piece, if any:
  // { piece, axis, angle }.
  function sync(pieceStates, options = {}) {
    const { row = [], held = -1, heldAt = null, selected = -1, stagger = 0, turned = null } = options;
    const places = placesFor(pieceStates, { mode: view.mode, row, held, heldAt, selected });
    pieceStates.forEach(({ o }, i) => setOrientation(i, o, turned?.piece === i ? turned : null));
    const isOff = (spot) => spot === 'row' || spot === 'stage';
    pieces.forEach((actor, i) => setApart(actor, isOff(places[i].spot)));
    if (!Settings.calm) setOff(places, held, stagger);
    pieces.forEach((actor, i) => {
      const { spot, x, y, z, scale } = places[i];
      if (spot !== 'held') actor.home = null;
      else if (actor.spot === 'row') actor.home = actor.target.clone();
      actor.joining = spot === 'row' && (actor.spot !== 'row' || actor.joining);
      actor.held = i === held;
      actor.place = places[i];
      actor.target.set(x, y, z);
      actor.facing.target = 0;
      if (spot === 'intro') bob(i, places[i]);
      if (spot !== 'intro') actor.trip = 0;
      else if (isOff(actor.spot)) actor.trip = Math.max(distanceLeft(actor), SHORTEST_TRIP);
      actor.spot = spot;
      if (spot !== 'held' && spot !== 'board') showGhost(i, null, null);
      actor.targetScale = scale;
      actor.isStill = false;
      if (Settings.calm) {
        actor.position.copy(actor.target);
        actor.scale = actor.targetScale;
      }
    });
    wake();
  }

  // Off the board, pieces don't turn along with it, so they go straight to their places even if the player had spun
  // the opening screen and it's still turning back upright. This changes sides without moving the piece.
  function setApart(actor, isApart) {
    if (isApart === actor.isApart) return;
    const angle = isApart ? -view.yaw : view.yaw;
    for (const vector of [actor.position, actor.velocity, actor.target]) vector.applyAxisAngle(Z_AXIS, angle);
    actor.facing.value += angle;
    actor.isApart = isApart;
  }

  // How far a piece still has to go, seen from above.
  const distanceLeft = ({ position, target }) => Math.hypot(target.x - position.x, target.y - position.y);

  // The opening screen starts swaying while the pieces are still on their way there. They only turn along with the
  // board as they get close to it, or else the row would swing around it, and they'd come in from the side.
  function holdBack(actor, turned) {
    if (!actor.trip) return;
    const part = Math.min(distanceLeft(actor) / actor.trip, 1);
    for (const vector of [actor.position, actor.velocity]) vector.applyAxisAngle(Z_AXIS, turned * part);
    actor.facing.value += turned * part;
  }

  // Decides when each piece leaves for its new place, and which ones hop on the way.
  // The pieces still have their old spots and targets here.
  function setOff(places, held, stagger) {
    const joins = (i) => places[i].spot === 'row' && pieces[i].spot !== 'row';
    const leaves = (i) => places[i].spot !== 'row' && pieces[i].spot === 'row';
    const drops = (i) => joins(i) && pieces[i].spot === 'held';
    const isSwap = pieces.some((_, i) => drops(i));
    shuffleRow(places);
    if (stagger) staggerAll(places, joins, stagger);
    else {
      pieces.forEach((actor, i) => {
        if (leaves(i)) actor.wait = i === held || isSwap ? 0 : STEP_OUT.wait;
        else if (drops(i)) actor.wait = SWAP.wait;
      });
    }

    // Hop over the other pieces on the way. In the row, they slide, except for the ones that change its order.
    const crossing = findCrossing(places);
    pieces.forEach((actor, i) => {
      if (crossing.includes(i)) {
        actor.velocity.z = Math.max(actor.velocity.z, HOP + crossing.indexOf(i) * HOP_STEP);
        return;
      }
      const slides = places[i].spot === 'row' && !joins(i);
      const distance = Math.hypot(actor.target.x - places[i].x, actor.target.y - places[i].y);
      if (i === held || slides || distance <= 1.5) return;
      const isGentle = joins(i) && (!stagger || actor.spot === 'stage');
      let hop = HOP;
      if (leaves(i)) hop = isSwap ? SWAP.hop : STEP_OUT.hop;
      else if (isGentle) hop = STEP_IN.hop;
      actor.velocity.z = Math.max(actor.velocity.z, hop);
    });
  }

  // The pieces that have to cross others to get to their new places in the row. Without them, the rest are already in
  // order.
  function findCrossing(places) {
    let line = pieces.map((_, i) => i).filter((i) => pieces[i].spot === 'row' && places[i].spot === 'row');
    const isCrossed = (a, b) => (pieces[a].target.x - pieces[b].target.x) * (places[a].x - places[b].x) < 0;
    const crossing = [];
    for (;;) {
      const counts = line.map((i) => line.filter((other) => isCrossed(i, other)).length);
      const most = Math.max(0, ...counts);
      if (!most) return crossing;
      const next = line[counts.indexOf(most)];
      crossing.push(next);
      line = line.filter((i) => i !== next);
    }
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
    // Resetting again on the way home changes nothing, so it doesn't make them wait again.
    if (places.every(({ spot }, i) => spot === pieces[i].spot)) return;
    const wasSelected = (i) => pieces[i].spot === 'stage';
    const turns = pieces.map((_, i) => i).filter(joins)
      .sort((a, b) => wasSelected(b) - wasSelected(a) || pieces[a].position.y - pieces[b].position.y);
    pieces.forEach((actor, i) => {
      if (joins(i)) actor.wait = turns.indexOf(i) * stagger;
      else if (places[i].spot === 'row') actor.wait += ALL_MOVE.row;
      else actor.wait = wasSelected(i) ? 0 : ALL_MOVE.stage;
    });
  }

  // Puts every piece straight where it belongs, without the trip there.
  function settle() {
    for (const actor of pieces) {
      actor.position.copy(actor.target);
      actor.velocity.set(0, 0, 0);
      actor.scale = actor.targetScale;
      actor.turning = [];
      actor.quaternion.copy(rotationFor(actor.orientation));
      Object.assign(actor.facing, { value: actor.facing.target, velocity: 0 });
      actor.trip = 0;
      actor.wait = 0; // It's only drawn there once it isn't waiting.
      actor.isStill = false;
    }
    wake();
  }

  // Ends the shaking and the ripple, or they'd go on once this is shown again.
  function stopShow() {
    for (const actor of [...pieces, ...tiles]) {
      Object.assign(actor, { kick: 0, spin: null, isStill: false });
      Object.assign(actor.shake, { value: 0, velocity: 0 });
    }
    for (const tile of tiles) tile.quaternion.identity();
  }

  function setDate({ month, day }) {
    Puzzle.dateSquares(month, day).forEach((index, i) => {
      const { x, y, label } = squares[index];
      tiles[i].target.set(x, y, PIECE_HALF);
      tiles[i].position.copy(tiles[i].target);
      tiles[i].write(label.toUpperCase());
      tiles[i].isStill = false;
    });
    wake();
  }

  // Shows where a piece would land. Hides that if `at` is null. Once the piece is let go of there, it stays until the
  // piece has landed.
  const ghosts = PIECES.map(() => null); // what each one shows now, in words
  const ghostMatrix = new THREE.Matrix4();
  const mirrored = new THREE.Matrix4().makeScale(-1, 1, 1); // the same as flipped over, for something flat
  function showGhost(i, o, at) {
    const next = at && [o.turns, o.flipped, at.x, at.y].join();
    if (next === ghosts[i]) return;
    ghosts[i] = next;
    if (at) {
      ghostMatrix.makeRotationZ((-Math.PI / 2) * o.turns);
      if (o.flipped) ghostMatrix.multiply(mirrored);
      ghostMatrix.setPosition(at.x, at.y, 0.006);
    }
    drawGhost(i, at && ghostMatrix);
    wake();
  }

  function nudge(i) {
    if (!Settings.calm) pieces[i].velocity.set(9, 0, 2);
    pieces[i].isStill = false;
    wake();
  }

  // Shakes pieces and date tiles, such as the ones in the way of another piece.
  function shake({ pieces: pieceIndexes, tiles: tileIndexes }) {
    if (Settings.calm) return;
    for (const actor of [...pieceIndexes.map((i) => pieces[i]), ...tileIndexes.map((i) => tiles[i])]) {
      actor.shake.velocity = 3.5;
      actor.isStill = false;
    }
    wake();
  }

  // A ripple that starts at today's date. Returns how long it takes, in ms.
  function celebrate() {
    if (Settings.calm) return 300;
    const [a, b] = tiles.map((t) => t.target);
    for (const actor of pieces) {
      const d = Math.min(actor.target.distanceTo(a), actor.target.distanceTo(b));
      actor.kick = 0.25 + d * 0.11;
      actor.isStill = false;
    }
    tiles.forEach((tile, i) => {
      tile.spin = { time: -0.1 - i * 0.18 };
      tile.isStill = false;
    });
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
      if (actor.wait >= 0) {
        if (actor.isApart || actor.trip) draw(actor);
        return true;
      }
      time = -actor.wait; // The wait ended partway through this frame, so move for the rest of it.
    }
    // All of it has to move, so this doesn't stop at the first one that says it did.
    const isKicking = moveKick(actor, time);
    const isTravelling = movePosition(actor, time);
    const isScaling = moveScale(actor, time);
    const isLeaning = moveLean(actor, time);
    const isShaking = moveShake(actor, time);
    const isTurning = moveBody(actor, time);
    const isFacing = moveSpring(actor.facing, SPRING, FACING_DAMPING, time);
    draw(actor);
    return isKicking || isTravelling || isScaling || isLeaning || isShaking || isTurning || isFacing;
  }

  // Where something is in the scene, given where it is for a piece or tile.
  const inScene = ({ isApart }, vector) => (isApart ? vector.applyAxisAngle(Z_AXIS, view.yaw) : vector);

  // Has it drawn where it is now.
  const raised = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const leaning = new THREE.Quaternion();
  const size = new THREE.Vector3();
  function draw(actor) {
    const { part, position, quaternion, lean, lift, scale, facing, isApart } = actor;
    inScene(actor, raised.copy(position));
    raised.z += lift * scale;
    turn.setFromAxisAngle(Z_AXIS, facing.value + (isApart ? view.yaw : 0));
    turn.multiply(leaning.setFromEuler(lean)).multiply(quaternion);
    part.matrix.compose(raised, turn, size.setScalar(scale));
    rendering.place(part);
  }

  // The parts of that. Each one returns whether it's still moving too.

  // The jump that a piece makes once the ripple reaches it.
  function moveKick(actor, dt) {
    if (!(actor.kick > 0)) return false;
    actor.kick -= dt;
    if (actor.kick <= 0) actor.velocity.z += 9;
    return true;
  }

  // How low something can go now. The corners of the board reach past its sides while it's turning, even over the end
  // of the row, so pieces stay above it until it's out of the way.
  function floorFor({ part: { at, reach }, target, isApart }) {
    if (!isApart || view.yaw === 0) return target.z;
    const isOverBoard = at.x + reach.x > BOARD.left && at.x - reach.x < BOARD.right
      && at.y + reach.y > BOARD.bottom && at.y - reach.y < BOARD.top;
    return isOverBoard ? Math.max(target.z, BOARD.height + reach.z) : target.z;
  }

  function movePosition(actor, dt) {
    const { position, velocity, target } = actor;
    const pull = actor.joining ? STEP_IN.pull : 1;
    const stiffness = actor.held ? 700 : SPRING * pull;
    const damping = actor.held ? 50 : DAMPING * Math.sqrt(pull);
    const floor = floorFor(actor);
    const steps = Math.ceil(dt / SPRING_STEP);
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      velocity.x += ((target.x - position.x) * stiffness - velocity.x * damping) * step;
      velocity.y += ((target.y - position.y) * stiffness - velocity.y * damping) * step;
      velocity.z += ((target.z - position.z) * stiffness - velocity.z * damping) * step;
      position.addScaledVector(velocity, step);
      // Land with a small knock rather than sinking into the board.
      if (position.z < floor && velocity.z < 0) {
        position.z = floor;
        velocity.z *= -0.25;
      }
    }
    if (position.distanceTo(target) >= 0.002 || velocity.length() >= 0.03) return true;
    position.copy(target);
    velocity.set(0, 0, 0);
    actor.joining = false;
    return false;
  }

  // How far something eases toward where it's going in this time, from 0 to 1.
  const blendFor = (dt) => 1 - Math.exp(-16 * dt);

  function moveScale(actor, dt) {
    actor.scale += (actor.targetScale - actor.scale) * blendFor(dt);
    const isMoving = Math.abs(actor.targetScale - actor.scale) >= 0.001;
    if (!isMoving) actor.scale = actor.targetScale;
    return isMoving;
  }

  // A held piece leans the way it's going.
  function moveLean(actor, dt) {
    const { lean, velocity } = actor;
    if (!actor.held && lean.x === 0 && lean.y === 0) return false;
    const leanFor = (speed) => (actor.held && !Settings.calm ? THREE.MathUtils.clamp(speed * 0.016, -0.28, 0.28) : 0);
    const blend = blendFor(dt);
    lean.x += (leanFor(-velocity.y) - lean.x) * blend;
    lean.y += (leanFor(velocity.x) - lean.y) * blend;
    if (Math.abs(lean.x) + Math.abs(lean.y) > 0.001) return true;
    lean.x = 0;
    lean.y = 0;
    return false;
  }

  function moveShake(actor, dt) {
    const isMoving = moveSpring(actor.shake, 1900, 17.5, dt);
    actor.lean.z = actor.shake.value;
    return isMoving;
  }

  // Turning, flipping, and a tile's spin as the board shows off. They all lift it clear of the board on the way.
  function moveBody(actor, dt) {
    const { quaternion } = actor;
    const isMoving = Boolean(actor.turning.length || actor.spin);
    actor.lift = 0;
    if (actor.turning.length) {
      quaternion.copy(actor.turnedFrom);
      for (const turning of actor.turning) {
        const { axis, angle, flipping, hop } = turning;
        turning.time = Math.min(turning.time + dt / (flipping ? TURN_SECONDS * 1.4 : TURN_SECONDS), 1);
        const t = turning.time;
        quaternion.premultiply(turn.setFromAxisAngle(axis, angle * ease(t)));
        actor.lift = Math.max(actor.lift, Math.sin(Math.PI * (flipping ? ease(t) : t)) * hop);
      }
      if (actor.turning.every((turning) => turning.time === 1)) {
        actor.turning = [];
        quaternion.copy(rotationFor(actor.orientation)); // which looks the same as where the turns ended
      }
    }
    if (actor.spin) {
      actor.spin.time += dt / 0.9;
      const t = THREE.MathUtils.clamp(actor.spin.time, 0, 1);
      quaternion.setFromAxisAngle(Y_AXIS, ease(t) * Math.PI * 4);
      actor.lift = Math.sin(Math.PI * t) * 2.6;
      if (t === 1) actor.spin = null;
    }
    return isMoving;
  }

  // Moves everything here forward in time. Returns whether any of it is still moving.
  // Bobbing goes by `lively`, its own seconds. Calm stops it partway, so the pieces stay at different heights.
  let bobbed = 0; // how far through it the pieces are, in radians
  // Aims a piece at where it is in its bobbing now, given its place. In 2D, the highest piece is drawn over the others,
  // so they bob up the screen instead of changing height, or they'd keep trading places. They turn a little there too.
  function bob(i, { y, z }) {
    const { target, facing } = pieces[i];
    const { bobHeight, turnAngle } = layout.intro;
    const phase = bobbed + BOB_ORDER[i] * (Math.PI / 4);
    const up = Math.sin(phase) * bobHeight;
    if (!layout.isFlat) {
      target.z = z + up;
      return;
    }
    target.y = y + up;
    facing.target = Math.cos(phase) * THREE.MathUtils.degToRad(turnAngle);
  }
  let lastYaw = 0; // which way the player looked from in the last frame
  function move(dt, lively) {
    let moving = false;
    if (!Settings.calm) bobbed += (lively * 2 * Math.PI) / layout.intro.bobSeconds;
    const isBobbing = view.mode === 'intro' && !Settings.calm;
    const turned = view.yaw - lastYaw;
    lastYaw = view.yaw;
    pieces.forEach((actor, i) => {
      if (isBobbing && actor.place) { // It has none until the first sync.
        bob(i, actor.place);
        actor.isStill = false;
      }
      if (turned) holdBack(actor, turned);
      if (turned && actor.isStill && actor.isApart) draw(actor); // so it doesn't turn along
      if (moveOn(actor, dt)) moving = true;
      if (actor.spot === 'board' && actor.position.equals(actor.target)) showGhost(i, null, null);
    });
    for (const tile of tiles) if (moveOn(tile, dt)) moving = true;
    return moving;
  }
  // The same as moveActor, unless there's nothing to do.
  function moveOn(actor, dt) {
    if (actor.isStill) return false;
    actor.isStill = !moveActor(actor, dt);
    return !actor.isStill;
  }

  // How far along a ray it meets a piece, or Infinity. It goes by the squares that the piece is made of, as boxes.
  const inverse = new THREE.Matrix4();
  const straight = new THREE.Ray();
  const box = new THREE.Box3();
  const hit = new THREE.Vector3();
  function distanceTo({ part, cells }, ray) {
    inverse.copy(part.matrix).invert();
    straight.copy(ray).applyMatrix4(inverse); // the ray as the piece sees it, before it's turned
    let closest = Infinity;
    for (const [x, y] of cells) {
      box.min.set(x - 0.5, y - 0.5, -PIECE_HALF);
      box.max.set(x + 0.5, y + 0.5, PIECE_HALF);
      if (!straight.intersectBox(box, hit)) continue;
      closest = Math.min(closest, hit.applyMatrix4(part.matrix).distanceTo(ray.origin));
    }
    return closest;
  }

  // The piece at a point on the page, or -1.
  const goingTo = new THREE.Vector3();
  function pieceAt(clientX, clientY, pieceStates) {
    const { ray } = view.castFrom(clientX, clientY);
    const hits = pieces.map((actor) => distanceTo(actor, ray));
    const closest = Math.min(...hits);
    if (closest < Infinity) return hits.indexOf(closest);
    // Waiting pieces are small, and the selected one may have a hole in the middle, so a near miss counts.
    const p = view.pointAt(clientX, clientY, TABLE);
    if (!p) return -1;
    let best = -1;
    let nearest = 1; // in parts of how far off still counts
    pieces.forEach((actor, i) => {
      const { x, y } = inScene(actor, goingTo.copy(actor.target));
      const distance = Math.hypot(p.x - x, p.y - y) / (actor.spot === 'row' ? ROW_REACH : 1.9);
      if (pieceStates[i].at || distance >= nearest) return;
      nearest = distance;
      best = i;
    });
    return best;
  }

  // The piece in the row that something let go of at a point on the page would land on, or -1. A held piece still
  // counts where it was in the row.
  function rowPieceAt(clientX, clientY) {
    const p = view.pointAt(clientX, clientY, TABLE);
    if (!p) return -1;
    const distances = pieces.map((actor) => {
      const place = actor.spot === 'row' ? actor.target : actor.home;
      return place ? Math.hypot(p.x - place.x, p.y - place.y) : Infinity;
    });
    const nearest = Math.min(...distances);
    return nearest < ROW_REACH ? distances.indexOf(nearest) : -1;
  }

  return {
    pieces, sync, settle, stopShow, setDate, showGhost, nudge, shake, celebrate, move, pieceAt, rowPieceAt,
    positionOf: (i) => inScene(pieces[i], pieces[i].position.clone()),
    // Whether the pieces go slower than this, in squares a second. On the opening screen, one of them is always faster.
    get slow() { return pieces.every((actor) => actor.velocity.length() < 0.5 && !actor.turning.length); },
  };
}
