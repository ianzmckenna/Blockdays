const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The view in 2D, on a canvas of some size. `isWide` puts the pieces beside the board.
function createView({ width, height, isWide }) {
  const context = vm.createContext({ matchMedia: () => ({ matches: isWide }), Settings: { calm: false } });
  context.window = context; // where three.min.js puts THREE
  const run = (file) => vm.runInContext(fs.readFileSync(path.join(__dirname, '../public', file), 'utf8'), context);
  ['vendor/three.min.js', 'js/puzzle.js', 'js/shapes.js', 'js/layout.js', 'js/camera.js', 'js/flatCamera.js'].forEach(run);
  const canvas = {
    clientWidth: width, clientHeight: height, getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
  };
  const { createLayout, createFlatCamera } = vm.runInContext('({ createLayout, createFlatCamera })', context);
  const layout = createLayout(true);
  return { layout, view: createFlatCamera(canvas, layout, { resize() {} }, () => {}) };
}
const isClose = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} isn’t ${b}`);

const SCREENS = [
  { width: 320, height: 460, isWide: false }, { width: 568, height: 320, isWide: true },
  { width: 1080, height: 1920, isWide: false }, { width: 3440, height: 1440, isWide: true },
];

test('in 2D, everything fits in the free part of the screen', () => {
  for (const screen of SCREENS) {
    const { layout, view } = createView(screen);
    for (const [mode, area] of [['play', layout.playArea], ['solved', layout.solvedArea]]) {
      view.setView(mode, { top: 66, bottom: 10 }, { jump: true });
      const { left, right, bottom, top } = area();
      const box = view.areaOf([{ x: left, y: bottom }, { x: right, y: top }]);
      assert.ok(box.left >= 0 && box.left + box.width <= screen.width, `${mode} at ${screen.width}`);
      assert.ok(box.top >= 65.99 && box.top + box.height <= screen.height - 9.99, `${mode} at ${screen.width}`);
    }
  }
});

test('in 2D, a point on the page is where the scene is drawn there', () => {
  for (const screen of SCREENS) {
    const { view } = createView(screen);
    view.setView('play', { top: 66, bottom: 10 }, { jump: true });
    const { left, top, square } = view.spotOf({ x: 2, y: -3 });
    const { x, y } = view.pointAt(left + square, top);
    isClose(x, 3);
    isClose(y, -3);
  }
});

test('in 2D, the view gets to where it said it would', () => {
  const { layout, view } = createView(SCREENS[0]);
  view.setView('intro', { top: 16, bottom: 200 }, { jump: true });
  view.setView('play', { top: 66, bottom: 10 });
  const end = view.onArrival(() => view.spotOf(layout.toolsAt()));
  assert.notDeepEqual(view.spotOf(layout.toolsAt()), end);
  while (view.move(1 / 60, 1 / 60));
  assert.deepEqual(view.spotOf(layout.toolsAt()), end);
});

test('in 2D, the board sways a little on the opening screen, and is upright after it', () => {
  const { layout, view } = createView(SCREENS[0]);
  const { swayAngle, swaySeconds } = layout.intro;
  view.setView('intro', { top: 16, bottom: 200 }, { jump: true });
  const turns = [];
  for (let i = 0; i < 2 * swaySeconds * 60; i++) {
    assert.equal(view.move(1 / 60, 1 / 60), false);
    turns.push((view.camera.turn * 180) / Math.PI);
  }
  for (const most of [Math.max(...turns), -Math.min(...turns)]) {
    assert.ok(most > 0.95 * swayAngle && most <= swayAngle, `${most} degrees`);
  }
  view.setView('play', { top: 66, bottom: 10 });
  while (view.move(1 / 60, 1 / 60));
  assert.equal(view.camera.turn, 0);
});
