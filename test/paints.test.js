const test = require('node:test');
const assert = require('node:assert/strict');
const { runAlone } = require('../testing/fakePage.js');

test('the last step of a fade between themes counts as a change, so that it’s drawn', () => {
  const Settings = { dark: false, darkness: 0, colorsOf: (piece, dark) => (dark ? piece.dark : piece) };
  const paints = runAlone(['paints'], { Settings }).createPaints();
  let painted = 0;
  paints.onFade(() => { painted++; });
  assert.equal(paints.fade(), false);
  Object.assign(Settings, { dark: true, darkness: 1 });
  assert.equal(paints.fade(), true);
  assert.equal(painted, 2);
  assert.equal(paints.darkness, 1);
  assert.equal(paints.fade(), false);
});
