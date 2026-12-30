const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '../public/js/swipes.js'), 'utf8');

// Something to swipe over. `swipes` is what came of it, and everything takes `after` milliseconds.
function openPart(pointerType = 'touch') {
  const createElement = () => ({
    own: {}, style: {}, addEventListener(type, listener) { (this.own[type] ??= []).push(listener); },
  });
  const [element, document, visualViewport] = [createElement(), createElement(), createElement()];
  visualViewport.scale = 1;
  const context = vm.createContext({ document, visualViewport });
  vm.runInContext(CODE, context);
  const swipes = [];
  context.listenForSwipes(element, (by) => swipes.push(by));
  let now = 1000;
  const send = (type, more) => (x, y = 0, { after = 16 } = {}) => {
    now += after;
    const e = { type, pointerId: 1, isPrimary: true, pointerType, button: 0, clientX: x, clientY: y, timeStamp: now, ...more };
    for (const { own } of [element, document]) own[type]?.forEach((listener) => listener(e));
  };
  // Whether a click still gets to what's under the finger.
  const click = (detail) => {
    let isStopped = false;
    element.own.click.forEach((listener) => listener({ detail, stopPropagation() { isStopped = true; } }));
    return !isStopped;
  };
  const zoom = (scale) => {
    visualViewport.scale = scale;
    visualViewport.own.resize.forEach((listener) => listener());
  };
  return {
    element, zoom,
    swipes, click, down: send('pointerdown'), move: send('pointermove'), up: send('pointerup'), cancel: send('pointercancel'),
    addFinger: send('pointerdown', { pointerId: 2, isPrimary: false }),
  };
}

test('a swipe goes one step before the finger lets go, however far it goes', () => {
  for (const [way, by] of [[-1, 1], [1, -1]]) {
    const { swipes, down, move, up } = openPart();
    down(0);
    for (const x of [10, 20]) move(x * way);
    assert.deepEqual(swipes, []);
    move(30 * way);
    assert.deepEqual(swipes, [by]);
    move(300 * way);
    move(0);
    up(0);
    assert.deepEqual(swipes, [by]);
    down(0);
    move(40 * way);
    assert.deepEqual(swipes, [by, by]);
  }
});

test('taps, scrolling, holding, zooming, and what the browser takes over aren’t swipes', () => {
  // Where the finger goes after it's down, and what happens along the way.
  const others = {
    tap: [['move', -5], ['up', -5], ['move', -60]],
    short: [['move', -20], ['up', -20], ['move', -60]],
    scroll: [['move', -6, 10], ['move', -60, 10]],
    hold: [['move', -10, 0, { after: 600 }], ['move', -60]],
    zoom: [['move', -10], ['addFinger', 100], ['move', -60]],
    interrupted: [['move', -10], ['cancel', -10], ['move', -60]],
  };
  for (const [name, steps] of Object.entries(others)) {
    const part = openPart();
    part.down(0);
    for (const [act, ...where] of steps) part[act](...where);
    assert.deepEqual(part.swipes, [], name);
  }
});

test('a mouse selects text instead', () => {
  const { swipes, down, move } = openPart('mouse');
  down(0);
  move(-60);
  assert.deepEqual(swipes, []);
});

test('while zoomed in, one finger moves the page instead', () => {
  const { element, swipes, zoom, down, move, up } = openPart();
  const swipe = () => {
    down(0);
    move(-60);
    up(-60);
  };
  zoom(1.6);
  swipe();
  assert.deepEqual(swipes, []);
  assert.equal(element.style.touchAction, 'manipulation');
  zoom(1);
  swipe();
  assert.deepEqual(swipes, [1]);
  assert.equal(element.style.touchAction, '');
});

test('letting go after a swipe doesn’t press anything, but the keyboard and the next tap do', () => {
  const { click, down, move, up } = openPart();
  down(0);
  move(-60);
  up(-60);
  assert.equal(click(1), false);
  assert.equal(click(0), true);
  down(0);
  up(0);
  assert.equal(click(1), true);
});
