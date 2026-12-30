const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = vm.createContext({ THREE: { MathUtils: { degToRad: (degrees) => (degrees * Math.PI) / 180 } } });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/lighting.js'), 'utf8'), context);
const { Sun, LIGHTING } = vm.runInContext('({ Sun, LIGHTING })', context);
const isClose = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} isn’t ${b}`);
const driftFrom = (sunDirection, sunHeight, yaw) => {
  Sun.lighting = { ...LIGHTING, sunDirection, sunHeight };
  return Sun.drift(yaw);
};

test('shadows fall away from the sun, further the lower it is', () => {
  const above = driftFrom(0, 45); // from the top of the screen
  isClose(above.x, 0);
  isClose(above.y, -1);
  const right = driftFrom(90, 45);
  isClose(right.x, -1);
  isClose(right.y, 0);
  assert.ok(Math.abs(driftFrom(0, 30).y) > 1);
});

test('the sun goes around with the player', () => {
  const { x, y } = driftFrom(0, 45, Math.PI / 2); // up on the screen is now to the left on the board
  isClose(x, 1);
  isClose(y, 0);
});
