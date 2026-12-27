const test = require('node:test');
const assert = require('node:assert/strict');

// rendering.js replaces a few lines of three.js's own shadow code with faster ones. If these fail after
// updating three.js, that code has changed, so softenShadowsFaster in rendering.js has to change with it.
globalThis.window = globalThis; // where three.min.js puts THREE
require('../public/vendor/three.min.js');
const { softenShadowsFaster } = require('../public/js/rendering.js');

const NAME = 'shadowmap_pars_fragment';
const original = globalThis.THREE.ShaderChunk[NAME];
const chunks = { [NAME]: original };
softenShadowsFaster(chunks);
const faster = chunks[NAME];

// The part that differs, before and after.
let start = 0;
while (start < original.length && original[start] === faster[start]) start++;
let end = 0;
while (end < original.length - start && original.at(-1 - end) === faster.at(-1 - end)) end++;
const before = original.slice(start, original.length - end);
const after = faster.slice(start, faster.length - end);

const count = (text, part) => text.split(part).length - 1;

test('the shadow speedup finds the code it replaces in three.js', () => {
  assert.notEqual(faster, original, 'three.js has changed, so shadows are drawn the slow way');
  assert.equal(count(before, 'texture( shadowMap'), 5);
  assert.equal(count(after, 'texture( shadowMap'), 5);
});

test('the shadow speedup only takes the last two looks at the shadow map near an edge', () => {
  const [always, nearEdge] = after.split('if ( shadow > 0.0 && shadow < 3.0 )');
  assert.equal(count(always, 'texture( shadowMap'), 3);
  assert.equal(count(nearEdge, 'texture( shadowMap'), 2);
});

test('the shadow speedup uses names that three.js still has', () => {
  for (const name of ['shadowMap', 'shadowCoord.xy', 'shadowCoord.z', 'radius', 'phi']) assert.ok(before.includes(name), name);
});

test('the shadow speedup looks at the same spots as three.js', () => {
  // How three.js spreads them out.
  assert.match(original, /goldenAngle = 2\.39996/);
  assert.match(original, /r = sqrt\( \( float\( sampleIndex \) \+ 0\.5 \) \/ float\( samplesCount \) \)/);
  const expected = [0, 1, 2, 3, 4].map((i) => {
    const r = Math.sqrt((i + 0.5) / 5);
    return [r * Math.cos(i * 2.399963229728653), r * Math.sin(i * 2.399963229728653)];
  });
  const spots = [...after.matchAll(/turn \* vec2\( (\S+), (\S+) \)/g)].map(([, x, y]) => [Number(x), Number(y)]);
  assert.equal(spots.length, 5);
  for (const [x, y] of expected) {
    assert.ok(spots.some((spot) => Math.hypot(spot[0] - x, spot[1] - y) < 0.00001), `${x}, ${y}`);
  }
});
