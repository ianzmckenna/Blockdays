const test = require('node:test');
const assert = require('node:assert/strict');
const { runAlone } = require('../testing/fakePage.js');

const [WIDTH, HEIGHT] = [400, 600];

// 2D, drawing on a stand-in that notes where each image goes: `drawn` has { file, at, alpha }, `at` being what turns the
// image's own places into the canvas's.
function createDrawing({ canLoad = true } = {}) {
  const drawn = [];
  const images = [];
  const waits = []; // what's set to happen later, as { run, ms }
  let at = null;
  const g = {
    globalAlpha: 1, setTransform: (...values) => { at = values; }, clearRect() { drawn.length = 0; },
    measureText: () => ({ actualBoundingBoxAscent: 10 }), fillText() {}, beginPath() {}, roundRect() {}, fill() {}, stroke() {},
    drawImage: (image) => drawn.push({ file: image.src, at, alpha: g.globalAlpha }),
  };
  const canvas = { width: 0, height: 0, getContext: () => g };
  class Image {
    complete = canLoad;
    naturalWidth = canLoad ? 100 : 0;
    constructor() { images.push(this); }
  }
  const color = { getStyle: () => '#000000' };
  const { Puzzle, createLayout, createCamera, createFlatRendering } = runAlone([
    'layout', 'lighting', 'camera', 'flatRendering',
  ], {
    Image, devicePixelRatio: 1,
    setTimeout: (run, ms) => waits.push({ run, ms }),
    document: { createElement: () => ({ getContext: () => ({ drawImage() {} }) }) },
    createPaints: () => ({ names: [], mixed: () => color, onFade: (paint) => paint(), fade: () => false, darkness: 0 }),
  });
  const layout = createLayout(true);
  const rendering = createFlatRendering(canvas, layout, () => {});
  const key = rendering.addPart(null, { is: 'key' });
  key.matrix.makeScale(0, 0, 0);
  const parts = Puzzle.PIECES.map((piece) => rendering.addPart(null, { is: piece }));
  parts.forEach((part, i) => part.matrix.makeTranslation((i % 4) * 2 - 3, i < 4 ? 2 : -2, layout.PIECE_HALF));
  rendering.resize(WIDTH, HEIGHT);
  const camera3D = () => {
    const solid = { clientWidth: WIDTH, clientHeight: HEIGHT };
    return createCamera(solid, layout, { resize() {}, placeSun() {} }, () => {});
  };
  return { Puzzle, rendering, parts, drawn, images, waits, camera3D };
}
const VIEW = { x: 0, y: 0, square: 40, rise: 0, turn: 0 };

test('2D drawn the way 3D looks is the same as usual from straight above', () => {
  const { rendering, parts, drawn, camera3D } = createDrawing();
  rendering.draw(VIEW);
  const usual = drawn.map(({ file, at }) => ({ file, at }));
  assert.equal(usual.length, 1 + parts.length);
  const view = camera3D();
  view.setView('play', { top: 0, bottom: 0 }, { jump: true });
  const [fov, slope] = [0.1, Math.tan((0.05 * Math.PI) / 180)]; // so far away that height hardly makes a difference
  view.aimAt({ tilt: 0, yaw: 0, fov, distance: HEIGHT / 2 / VIEW.square / slope, x: 0, y: 0, shift: 0, rise: 0 });
  const places = new Map(parts.map((part) => [part, part.matrix]));
  rendering.drawTilted(VIEW, { camera: view.camera, yaw: 0, places });
  assert.equal(drawn.length, usual.length);
  drawn.forEach(({ file, at }, i) => {
    assert.equal(file, usual[i].file);
    at.forEach((value, n) => assert.ok(Math.abs(value - usual[i].at[n]) < 0.5, `${file}: ${at} isn’t ${usual[i].at}`));
  });
  rendering.draw(VIEW); // which leaves nothing of it behind
  assert.deepEqual(drawn.map(({ file, at }) => ({ file, at })), usual);
});

test('in 2D, a higher piece is drawn over the others', () => {
  const { rendering, parts, drawn, Puzzle } = createDrawing();
  parts[2].matrix.elements[14] = 1;
  rendering.draw(VIEW);
  assert.equal(drawn.at(-1).file, `pieces/${Puzzle.PIECES[2].name.toLowerCase()}.png`);
});

test('in 2D, an image that can’t be loaded is tried again, less and less often', () => {
  const { rendering, images, waits } = createDrawing({ canLoad: false });
  assert.equal(rendering.isReady(), false);
  const [image] = images;
  for (let i = 0; i < 6; i++) {
    image.onerror();
    image.src = '';
    waits.at(-1).run();
    assert.equal(image.src, 'pieces/board.png');
  }
  assert.deepEqual(waits.map(({ ms }) => ms / 1000), [1, 2, 4, 8, 15, 15]);
  for (const each of images) Object.assign(each, { complete: true, naturalWidth: 100 });
  assert.equal(rendering.isReady(), true);
});
