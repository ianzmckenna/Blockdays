const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The scene, made of stand-ins that only note what they're told: `told` has { flat, name, values } for each call.
function openScene({ isFlat = false, has3D = true } = {}) {
  const told = [];
  const canvas = { id: 'scene' };
  // Makes a part that has whatever is asked of it.
  const makePart = (isIn2D, own = {}) => new Proxy(own, {
    get: (its, name) => its[name] ?? ((...values) => void told.push({ flat: isIn2D, name, values })),
  });
  const crossing = {
    isRunning: false,
    start: () => { crossing.isRunning = true; },
    redraw: () => told.push({ name: 'redraw' }),
  };
  let end;
  let onResize;
  const Settings = { flat: isFlat, goFlat: () => { Settings.flat = true; } };
  const context = vm.createContext({
    Settings, LIGHTING: {}, console: { error() {} }, devicePixelRatio: 1, THREE: { MathUtils: { clamp: (value) => value } },
    document: { addEventListener() {}, getElementById: () => ({ id: 'flat-scene' }) },
    matchMedia: () => ({ addEventListener() {} }), requestAnimationFrame() {}, performance: { now: () => 0 },
    ResizeObserver: class { constructor(listener) { onResize = listener; } observe() {} },
    createLayout: (flat) => ({ isFlat: flat }),
    createRendering() {
      if (!has3D) throw new Error('no WebGL');
      return makePart(false);
    },
    createFlatRendering: () => makePart(true),
    createCamera: () => makePart(false, { mode: 'intro' }), createFlatCamera: () => makePart(true, { mode: 'intro' }),
    createResetKey: (layout) => makePart(layout.isFlat), createMotion: (layout) => makePart(layout.isFlat),
    createCrossing: (solid, flat, { onEnd }) => {
      end = () => {
        crossing.isRunning = false;
        onEnd();
      };
      return crossing;
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/scene.js'), 'utf8'), context);
  const scene = context.createScene(canvas);
  told.length = 0;
  return {
    scene, told, crossing, Settings, end: () => end(), resize: () => onResize(),
    whoHeard: (name) => told.filter((call) => call.name === name).map(({ flat }) => (flat ? '2D' : '3D')),
  };
}

test('both pictures hear what happens in the game while one turns into the other, and only the shown one after', () => {
  const { scene, told, whoHeard, end } = openScene();
  scene.setFlat(true);
  scene.cross();
  assert.equal(scene.isCrossing, true);
  told.length = 0;
  scene.sync([]);
  scene.setView('play', {});
  assert.deepEqual(whoHeard('sync'), ['3D', '2D']);
  assert.deepEqual(whoHeard('setView'), ['3D', '2D']);
  end();
  told.length = 0;
  scene.sync([]);
  assert.deepEqual(whoHeard('sync'), ['2D']);
});

test('playing in 2D ends the spinning of the opening screen in 3D', () => {
  const { scene, whoHeard, end } = openScene();
  scene.setFlat(true);
  scene.cross();
  end();
  scene.setView('intro', {});
  assert.deepEqual(whoHeard('endSpin'), []);
  scene.setView('play', {});
  assert.deepEqual(whoHeard('endSpin'), ['3D']);
});

test('a picture that isn’t shown doesn’t keep showing where a piece would land', () => {
  const { scene, whoHeard } = openScene();
  scene.setFlat(true);
  scene.showGhost(0, null, null);
  assert.deepEqual(whoHeard('showGhost').sort(), ['2D', '3D']);
});

test('without WebGL, the scene is in 2D, and picking 3D stays there', () => {
  const { scene, Settings } = openScene({ has3D: false });
  assert.equal(Settings.flat, true);
  assert.match(scene.moves, /^2d/);
  assert.doesNotThrow(scene.prepare);
  assert.equal(scene.setFlat(false), false);
  assert.match(scene.moves, /^2d/);
});

test('a new page size in the middle of a crossing draws both again', () => {
  const { scene, whoHeard, told, resize } = openScene();
  scene.setFlat(true);
  scene.cross();
  resize();
  assert.equal(told.filter(({ name }) => name === 'redraw').length, 1);
  assert.deepEqual(whoHeard('draw'), []);
});
