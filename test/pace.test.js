const test = require('node:test');
const assert = require('node:assert/strict');
const { createPace } = require('../public/js/rendering.js');

const SMOOTH = 1 / 60;
// `draw` says how long a frame takes at some sharpness.
function run(pace, seconds, draw) {
  for (let time = 0; time < seconds;) {
    const gap = draw(pace.sharpness);
    pace.take(gap, SMOOTH);
    time += gap;
  }
}

test('it draws less sharply once the device can’t keep up', () => {
  const pace = createPace(3);
  run(pace, 5, () => SMOOTH);
  assert.equal(pace.sharpness, 0);
  run(pace, 5, (sharpness) => [0.04, 0.03, SMOOTH][sharpness]);
  assert.equal(pace.sharpness, 2);
});

test('it gets sharp again if it was only slow for a moment', () => {
  const pace = createPace(3);
  run(pace, 1, (sharpness) => [0.04, 0.03, 0.025][sharpness]);
  assert.ok(pace.sharpness > 0);
  run(pace, 15, () => SMOOTH);
  assert.equal(pace.sharpness, 0);
});

test('on a slow device, it tries being sharper less and less often', () => {
  const pace = createPace(3);
  let retries = 0;
  let last = 0;
  const minute = () => {
    retries = 0;
    run(pace, 60, (sharpness) => {
      if (sharpness < last) retries++;
      last = sharpness;
      return sharpness < 2 ? 0.03 : SMOOTH;
    });
    return retries;
  };
  const first = minute();
  assert.ok(first >= 2 && first <= 4, `${first}`);
  minute();
  assert.ok(minute() <= 1);
});

test('it stays sharp if being less sharp doesn’t help', () => {
  const pace = createPace(3);
  run(pace, 5, () => 1 / 30);
  assert.equal(pace.sharpness, 0);
  run(pace, 60, () => 1 / 30);
  assert.equal(pace.sharpness, 0);
});
