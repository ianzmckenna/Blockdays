const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '../public/js/dayStrip.js'), 'utf8');
const DAY_WIDTH = 50;

// The strip, with stand-ins for the page and for profileMotion.js. `done` is what it has them do.
function openStrip() {
  const createElement = (left = 0) => ({
    own: {}, style: { setProperty() {} }, children: [],
    addEventListener(type, listener) { (this.own[type] ??= []).push(listener); },
    setPointerCapture() {}, getBoundingClientRect: () => ({ left }),
  });
  const strip = createElement();
  const document = createElement();
  const add = (parent) => {
    const element = createElement(parent.children.length * DAY_WIDTH);
    parent.children.push(element);
    return element;
  };
  const context = vm.createContext({ document, Page: { $: () => strip, add } });
  vm.runInContext(CODE, context);
  const done = [];
  const motion = { holdStrip: () => 0, pullStrip: (days) => done.push(`pulled ${days}`), settleStrip: () => done.push('settled') };
  context.createDayStrip({}, motion, (by) => done.push(`picked ${by}`));

  let now = 1000;
  // `isOver` is whether the pointer is over the strip. Everything there gets to the document too.
  const send = (type) => (x, { isOver = true } = {}) => {
    now += 100; // slow enough to not be a flick
    const e = { type, pointerId: 1, isPrimary: true, button: 0, clientX: x, timeStamp: now };
    for (const element of isOver ? [strip, document] : [document]) element.own[type]?.forEach((listener) => listener(e));
  };
  return { done, down: send('pointerdown'), move: send('pointermove'), up: send('pointerup'), cancel: send('pointercancel') };
}

test('pulling the strip goes to the day that ends up in the middle, at most a week away', () => {
  for (const [x, by] of [[-100, 2], [60, -1], [-900, 7]]) {
    const { done, down, move, up } = openStrip();
    down(0);
    move(x);
    up(x);
    assert.equal(done.at(-1), `picked ${by}`);
  }
});

test('the strip goes back when it isn’t pulled far enough, or the pull is interrupted', () => {
  for (const [x, end] of [[20, 'up'], [-100, 'cancel']]) {
    const strip = openStrip();
    strip.down(0);
    strip.move(x);
    strip[end](x);
    assert.equal(strip.done.at(-1), 'settled');
  }
});

test('the strip doesn’t follow a mouse that was let go of outside of it', () => {
  const { done, down, move, up } = openStrip();
  down(0);
  move(3);
  up(3, { isOver: false });
  move(60);
  assert.deepEqual(done, []);
});
