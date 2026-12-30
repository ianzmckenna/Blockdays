const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The pieces on the opening screen, moving without being drawn.
function createIntro({ isFlat }) {
  const context = vm.createContext({ matchMedia: () => ({ matches: false }), Settings: { calm: false } });
  context.window = context; // where three.min.js puts THREE
  const run = (file) => vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', file), 'utf8'), context);
  ['vendor/three.min.js', 'js/puzzle.js', 'js/shapes.js', 'js/layout.js', 'js/motion.js'].forEach(run);
  const { THREE, Puzzle, createLayout, createMotion } = vm.runInContext(
    '({ THREE, Puzzle, createLayout, createMotion })', context);
  const layout = createLayout(isFlat);
  const view = { mode: 'intro', yaw: 0 };
  const rendering = {
    addPart: () => ({ matrix: new THREE.Matrix4(), at: new THREE.Vector3(), reach: new THREE.Vector3() }),
    addLabel: () => () => {}, addGhosts: () => () => {}, place() {},
  };
  const motion = createMotion(layout, rendering, view, () => {});
  const states = Puzzle.PIECES.map((_, i) => ({ o: { turns: 0, flipped: false }, at: { x: i - 4, y: 0 } }));
  motion.move(1 / 60, 1 / 60); // The page can draw a frame before it says where the pieces are.
  motion.sync(states);
  motion.settle();
  // Where each piece has been over some seconds.
  const watch = (seconds) => {
    const seen = motion.pieces.map(() => ({ y: [], z: [], angle: [] }));
    for (let i = 0; i < seconds * 60; i++) {
      motion.move(1 / 60, 1 / 60);
      motion.pieces.forEach(({ part: { matrix: { elements: e } } }, n) => {
        seen[n].y.push(e[13]);
        seen[n].z.push(e[14]);
        seen[n].angle.push((Math.atan2(e[1], e[0]) * 180) / Math.PI);
      });
    }
    return seen;
  };
  return { layout, view, motion, states, watch };
}
const range = (values) => Math.max(...values) - Math.min(...values);

test('on the 2D opening screen, the pieces bob and turn at one depth', () => {
  const { layout, watch } = createIntro({ isFlat: true });
  const { bobHeight, turnAngle, pieceHeight } = layout.intro;
  for (const { y, z, angle } of watch(layout.intro.bobSeconds)) {
    assert.ok(z.every((value) => Math.abs(value - pieceHeight) < 1e-9));
    assert.ok(Math.abs(range(y) - 2 * bobHeight) < 0.05);
    assert.ok(Math.abs(range(angle) - 2 * turnAngle) < 0.5);
  }
});

test('the pieces are upright again after the 2D opening screen', () => {
  const { view, motion, states, watch } = createIntro({ isFlat: true });
  watch(1);
  view.mode = 'play';
  motion.sync(states);
  watch(3);
  for (const { angle } of watch(0.1)) assert.ok(angle.every((value) => value === 0));
});

test('on the 3D opening screen, the pieces bob up and down without turning', () => {
  const { layout, watch } = createIntro({ isFlat: false });
  for (const { y, z, angle } of watch(layout.intro.bobSeconds)) {
    assert.ok(Math.abs(range(z) - 2 * layout.intro.bobHeight) < 0.1);
    assert.equal(range(y), 0);
    assert.equal(range(angle), 0);
  }
});
