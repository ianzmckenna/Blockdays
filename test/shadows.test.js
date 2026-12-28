const test = require('node:test');
const assert = require('node:assert/strict');

// rendering.js has shaders of its own, but shadows are meant to look the way three.js draws them, only faster. If the
// last one fails after updating three.js, shadows still work, but no longer have the same soft edges as in three.js.
globalThis.window = globalThis; // where three.min.js puts THREE
require('../public/vendor/three.min.js');
const { SHADOW_SHADER } = require('../public/js/rendering.js');

const original = globalThis.THREE.ShaderChunk.shadowmap_pars_fragment;
const looks = (text) => text.split('textureLod( shadowMap').length - 1;

test('shadows only take the last two looks at the shadow map near an edge', () => {
  const [always, nearEdge] = SHADOW_SHADER.split('if ( light == 0.0 || light == 3.0 ) return light / 3.0;');
  assert.equal(looks(always), 3);
  assert.equal(looks(nearEdge), 2);
});

test('shadows look at the same spots as in three.js', () => {
  // How three.js spreads them out, and by what angle it turns them.
  assert.match(original, /goldenAngle = 2\.39996/);
  assert.match(original, /r = sqrt\( \( float\( sampleIndex \) \+ 0\.5 \) \/ float\( samplesCount \) \)/);
  assert.match(original, /vogelDiskSample\( 4, 5, phi \)/);
  const expected = [0, 1, 2, 3, 4].map((i) => {
    const r = Math.sqrt((i + 0.5) / 5);
    return [r * Math.cos(i * 2.399963229728653), r * Math.sin(i * 2.399963229728653)];
  });
  const spots = [...SHADOW_SHADER.matchAll(/turn \* vec2\( (\S+), (\S+) \)/g)].map(([, x, y]) => [Number(x), Number(y)]);
  assert.equal(spots.length, 5);
  for (const [x, y] of expected) {
    assert.ok(spots.some((spot) => Math.hypot(spot[0] - x, spot[1] - y) < 0.00001), `${x}, ${y}`);
  }
});
