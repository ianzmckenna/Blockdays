const test = require('node:test');
const assert = require('node:assert/strict');
const { runAlone } = require('../testing/fakePage.js');

const [WIDTH, HEIGHT] = [393, 660];
const INSETS = { top: 60, bottom: 20 };

// The 3D and 2D pictures, moving without being drawn, and the animation between them.
function createPictures({ mode = 'play' } = {}) {
  const frames = [];
  const Settings = { calm: false };
  const { THREE, Puzzle, createLayout, createCamera, createFlatCamera, createMotion, createCrossing } = runAlone(
    ['layout', 'camera', 'flatCamera', 'motion', 'crossing'],
    { Settings, requestAnimationFrame: (run) => frames.push(run) });
  const ROW = Puzzle.PIECES.map((_, i) => i);
  const states = Puzzle.locate(Puzzle.listSolutions(11, 22)[0]).map(({ o, at }, i) => (
    { o, at: i < 4 || mode === 'intro' ? at : null }));

  function createPicture(isFlat) {
    const canvas = { clientWidth: WIDTH, clientHeight: HEIGHT, style: {} };
    const layout = createLayout(isFlat);
    const placed = new Map(); // where each part was last drawn
    const rendering = {
      drawn: 0, isLoaded: true, isReady: () => rendering.isLoaded, clear() {},
      draw(_view, still) { Object.assign(rendering, { drawn: rendering.drawn + 1, tilted: null, still }); },
      drawTilted(_view, tilted) { Object.assign(rendering, { drawn: rendering.drawn + 1, tilted }); },
      addPart: () => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), reach: new THREE.Vector3() }),
      addLabel: () => () => {}, addGhosts: () => () => {}, resize() {}, placeSun() {}, keepPace() {},
      place: (part, matrix = part.matrix) => placed.set(part, matrix.clone()),
    };
    const view = (isFlat ? createFlatCamera : createCamera)(canvas, layout, rendering, () => {});
    const motion = createMotion(layout, rendering, view, () => {});
    view.setView(mode, INSETS, { jump: true });
    motion.sync(states, { row: ROW });
    motion.settle();
    return {
      canvas, layout, rendering, view, motion, placed,
      moveOn(_now, dt) {
        const isTurning = view.move(dt, dt);
        const isMoving = motion.move(dt, dt);
        return mode === 'intro' || isTurning || isMoving;
      },
      toolsSpot: () => view.spotOf(layout.toolsAt()),
      resultsSpot: () => view.spotOf(layout.resultsAt()),
      resetArea: () => view.areaOf([new THREE.Vector3(1, -3, 0), new THREE.Vector3(2, -4, 0)]),
    };
  }
  const [solid, flat] = [createPicture(false), createPicture(true)];
  const ended = [];
  const crossing = createCrossing(solid, flat, { onFrame() {}, onEnd: () => ended.push(true) });
  let now = 0;
  const step = () => {
    now += 1000 / 60;
    frames.splice(0).forEach((frame) => frame(now));
  };
  // Where the middle of a piece is on the page in 3D as it was last drawn, and in 2D.
  const spotIn3D = (i) => {
    const { x, y } = new THREE.Vector3().setFromMatrixPosition(solid.placed.get(solid.motion.pieces[i].part))
      .project(solid.view.camera);
    return [((x + 1) / 2) * WIDTH, ((1 - y) / 2) * HEIGHT];
  };
  const spotIn2D = (i) => {
    const { x, y, square, rise } = flat.view.camera;
    const e = flat.motion.pieces[i].part.matrix.elements;
    const up = e[13] + rise * Math.max(e[14] - flat.layout.PIECE_HALF, 0);
    return [WIDTH / 2 + (e[12] - x) * square, HEIGHT / 2 - (up - y) * square];
  };
  return { Settings, solid, flat, crossing, ended, step, spotIn3D, spotIn2D };
}
const distance = ([x, y], [toX, toY]) => Math.hypot(x - toX, y - toY);

for (const mode of ['play', 'intro']) {
  test(`going to 2D, 3D has every piece where 2D has it before one fades into the other (${mode})`, () => {
    const { solid, crossing, ended, step, spotIn3D, spotIn2D } = createPictures({ mode });
    crossing.start(true);
    for (let i = 0; i < 53; i++) step();
    assert.equal(ended.length, 0);
    assert.ok(solid.canvas.style.opacity > 0);
    for (let i = 0; i < 8; i++) assert.ok(distance(spotIn3D(i), spotIn2D(i)) < 2);
    for (let i = 0; i < 5; i++) step();
    assert.equal(ended.length, 1);
    assert.equal(crossing.isRunning, false);
  });

  test(`going to 3D ends with every piece in its own place there (${mode})`, () => {
    const { solid, crossing, ended, step, spotIn3D, spotIn2D } = createPictures({ mode });
    crossing.start(false);
    step();
    assert.ok(distance(spotIn3D(0), spotIn2D(0)) < 2);
    while (!ended.length) step();
    for (const { part } of solid.motion.pieces) {
      solid.placed.get(part).elements.forEach((value, i) => assert.ok(Math.abs(value - part.matrix.elements[i]) < 1e-9));
    }
  });
}

test('turning the board past upside down on the way to 3D doesn’t make it jump', () => {
  const { solid, crossing, ended, step } = createPictures({ mode: 'intro' });
  const { aimAt } = solid.view;
  const yaws = [];
  // As if the player kept dragging.
  const { now } = solid.view;
  now.yaw = 2.6;
  solid.moveOn = () => {
    now.yaw += 0.02;
    return true;
  };
  solid.view.aimAt = (v) => {
    yaws.push(v.yaw);
    aimAt(v);
  };
  crossing.start(false);
  while (!ended.length) step();
  assert.ok(now.yaw > Math.PI);
  yaws.slice(1).forEach((yaw, i) => assert.ok(Math.abs(yaw - yaws[i]) < 0.3, `${yaws[i]} to ${yaw}`));
});

test('on the intro, the pieces slide into place without rising, and stay on the page', () => {
  const { solid, crossing, ended, step, spotIn3D } = createPictures({ mode: 'intro' });
  const { pieceHeight, bobHeight } = solid.layout.intro;
  crossing.start(false);
  while (!ended.length) {
    step();
    solid.motion.pieces.forEach(({ part }, i) => {
      const height = solid.placed.get(part).elements[14];
      assert.ok(Math.abs(height - pieceHeight) <= bobHeight + 0.3, `${height}`);
      assert.ok(spotIn3D(i)[1] > INSETS.top);
    });
  }
});

test('while one fades into the other, 2D has every piece where 3D does', () => {
  const { solid, flat, crossing, ended, step } = createPictures({ mode: 'intro' });
  crossing.start(false);
  let compared = 0;
  while (!ended.length) {
    step();
    const { opacity } = flat.canvas.style;
    if (!(opacity > 0 && opacity < 1) || !flat.rendering.tilted) continue;
    const { camera, places } = flat.rendering.tilted;
    assert.equal(camera, solid.view.camera);
    flat.motion.pieces.forEach(({ part }, i) => {
      assert.deepEqual(places.get(part).elements, solid.placed.get(solid.motion.pieces[i].part).elements);
    });
    compared++;
  }
  assert.ok(compared > 5);
});

test('the buttons go from their places in 3D to those in 2D', () => {
  const { solid, flat, crossing, ended, step } = createPictures();
  solid.view.move(1 / 60, 0);
  const from = solid.toolsSpot();
  crossing.start(true);
  step();
  assert.ok(Math.abs(crossing.spotOf('toolsSpot').top - from.top) < 0.1);
  while (!ended.length) step();
  assert.ok(Math.abs(crossing.spotOf('toolsSpot').top - flat.toolsSpot().top) < 1e-9);
});

test('3D starts fading into 2D while the view is still on its way, and they always add up to one', () => {
  const { solid, flat, crossing, ended, step } = createPictures();
  crossing.start(true);
  let overlap = 0;
  let before = null;
  while (!ended.length) {
    step();
    if (ended.length) break;
    const { opacity } = solid.canvas.style;
    assert.ok(Math.abs(opacity + flat.canvas.style.opacity - 1) <= 0.001 + 1e-9); // too little to see
    const { z } = solid.view.camera.position;
    if (opacity < 1 && z !== before) overlap++;
    before = z;
  }
  assert.ok(overlap >= 14 && overlap <= 18, `${overlap} frames`);
  assert.equal(solid.canvas.style.opacity, '');
  assert.equal(flat.canvas.style.opacity, '');
});

test('2D is drawn before the view moves the first time, so that getting its images doesn’t hold up the fade', () => {
  const { flat, crossing, ended, step } = createPictures();
  crossing.start(true);
  step();
  assert.equal(flat.rendering.drawn, 1);
  assert.ok(flat.canvas.style.opacity < 1 / 255); // which doesn't show
  step();
  assert.equal(flat.canvas.style.visibility, 'hidden');
  while (!ended.length) step();
  crossing.start(false);
  while (ended.length < 2) step();
  const { drawn } = flat.rendering;
  crossing.start(true);
  step();
  assert.equal(flat.rendering.drawn, drawn);
});

test('3D stays as sharp as it is, since its canvas would take long to resize', () => {
  const { solid, crossing, step } = createPictures();
  crossing.start(true);
  step();
  assert.equal(solid.rendering.drawn, 1);
  assert.equal(solid.rendering.still, undefined);
});

test('going back halfway turns around from there', () => {
  const { crossing, ended, step } = createPictures();
  crossing.start(true);
  for (let i = 0; i < 20; i++) step();
  crossing.start(false);
  for (let i = 0; i < 22; i++) step();
  assert.equal(ended.length, 1);
});

test('3D stays until the images for 2D are there', () => {
  const { solid, flat, crossing, ended, step } = createPictures();
  flat.rendering.isLoaded = false;
  crossing.start(true);
  for (let i = 0; i < 200; i++) step();
  assert.equal(ended.length, 0);
  assert.equal(solid.canvas.style.opacity, 1);
  flat.rendering.isLoaded = true;
  step();
  assert.ok(solid.canvas.style.opacity > 0.9); // It still fades, rather than jumping there.
  for (let i = 0; i < 25; i++) step();
  assert.equal(ended.length, 1);
});

test('3D stays until the images for 2D are there with reduced motion too', () => {
  const { Settings, solid, flat, crossing, ended, step } = createPictures();
  Settings.calm = true;
  flat.rendering.isLoaded = false;
  crossing.start(true);
  for (let i = 0; i < 10; i++) step();
  assert.equal(ended.length, 0);
  assert.equal(solid.canvas.style.opacity, 1);
  flat.rendering.isLoaded = true;
  step();
  assert.equal(ended.length, 1);
});

test('how slow the frames are while switching doesn’t count for how sharp 3D is', () => {
  const { solid, crossing, ended, step } = createPictures();
  solid.rendering.keepPace = () => assert.fail();
  crossing.start(true);
  while (!ended.length) step();
});

test('2D stays until the graphics card is ready for 3D, or for two seconds', () => {
  const { solid, flat, crossing, ended, step } = createPictures();
  solid.rendering.isLoaded = false;
  crossing.start(false);
  for (let i = 0; i < 60; i++) step();
  assert.equal(solid.rendering.drawn, 0);
  assert.equal(flat.canvas.style.opacity, 1);
  solid.rendering.isLoaded = true;
  step();
  assert.equal(solid.rendering.drawn, 1);
  while (!ended.length) step();

  solid.rendering.isLoaded = false;
  crossing.start(false);
  for (let i = 0; i < 180; i++) step();
  assert.equal(ended.length, 2);
});

test('nothing is drawn again while it looks the same', () => {
  const { solid, flat, crossing, ended, step } = createPictures();
  crossing.start(true);
  let frames = 0;
  for (; !ended.length; frames++) step();
  assert.ok(flat.rendering.drawn < frames / 2, `${flat.rendering.drawn} of ${frames}`); // It's only seen on the last part.
  assert.ok(solid.rendering.drawn < frames - 5, `${solid.rendering.drawn} of ${frames}`); // The view has arrived.
});

test('with reduced motion, it’s over in one frame', () => {
  const { Settings, flat, crossing, ended, step } = createPictures();
  Settings.calm = true;
  crossing.start(true);
  step();
  assert.equal(ended.length, 1);
  assert.equal(flat.rendering.drawn, 1);
});

test('the Reset Game key is in its place in a picture that’s first made while playing', () => {
  const { THREE, createLayout, createResetKey } = runAlone(['layout', 'motion', 'resetKey']);
  const layout = createLayout();
  let placed = null;
  const rendering = {
    addPart: () => ({ matrix: new THREE.Matrix4() }), addLabel() {}, setPaint() {},
    mixed: () => new THREE.Color('#888888'), onFade: (paint) => paint(), place: ({ matrix }) => { placed = matrix.clone(); },
  };
  const key = createResetKey(layout, rendering, { mode: 'play' }, () => {});
  key.settle();
  key.move(1 / 60);
  assert.ok(Math.abs(placed.elements[12] - layout.KEY.x) < 1e-9);
  assert.ok(Math.abs(placed.elements[13] - layout.KEY.y) < 1e-9);
});
