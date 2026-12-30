const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '../public/js/input.js'), 'utf8');
const TURNS = ['turn-left', 'flip-sideways', 'flip-over', 'turn-right'];

// The buttons around the board, with a stand-in for the page. The buttons are 50 apart, and a finger only finds one right at its `x`.
function openButtons({ state = { playing: true, game: {} } } = {}) {
  const listeners = { true: {}, false: {} }; // the document's, by whether they capture
  const createElement = (id) => ({
    id, style: {}, own: {}, classList: { add() {}, remove() {} },
    addEventListener(type, listener) { (this.own[type] ??= []).push(listener); },
    contains(other) { return other === this; },
    closest() { return this; },
  });
  const byId = {};
  const $ = (id) => (byId[id] ??= createElement(id));
  const row = ['turn-left', 'flip-sideways', 'hint', 'flip-over', 'turn-right'].map($);
  const document = {
    addEventListener(type, listener, capture = false) { (listeners[capture][type] ??= []).push(listener); },
    querySelector: () => ({ ...createElement(), contains: (other) => row.includes(other) }),
    elementFromPoint: (x) => row[x / 50] ?? null,
  };
  const done = [];
  const Settings = { hints: true, set: (name, value) => done.push(`${name} ${value}`) };
  const context = vm.createContext({ document, Page: { $, isDialogOpen: () => false }, Settings });
  vm.runInContext(CODE, context);
  const moves = {
    TURNS: Object.fromEntries(TURNS.map((id) => [id, {}])),
    reorient: (id) => done.push(id), resetGame: () => done.push('reset'), pick: (piece) => done.push(`pick ${piece}`),
  };
  const hintPrompt = { request: () => done.push('hint') };
  context.createInput(state, { touchReset() {}, tapReset() {} }, moves, createElement('scene'), hintPrompt);

  let now = 1000;
  function send(type, target, details) {
    let isStopped = false;
    const e = { type, target, timeStamp: now, preventDefault() {}, stopPropagation() { isStopped = true; }, ...details };
    listeners.true[type]?.forEach((listener) => listener(e));
    if (!isStopped) target.own[type]?.forEach((listener) => listener(e));
    if (!isStopped) listeners.false[type]?.forEach((listener) => listener(e));
  }
  const xOf = (id) => row.indexOf($(id)) * 50;
  const pointer = (type) => (id, pointerId = 1, { at = id, by = 0, pointerType = 'touch' } = {}) =>
    send(type, $(id), { pointerId, pointerType, clientX: xOf(at) + by, clientY: 0 });
  return {
    done, down: pointer('pointerdown'), up: pointer('pointerup'), cancel: pointer('pointercancel'),
    click: (id) => send('click', $(id)), key: (details = { key: 'x' }) => send('keydown', $('scene'), details), wait: (ms) => { now += ms; },
  };
}

test('overlapping taps on both flip buttons flip twice, without the hint that Safari clicks between them', () => {
  const { done, down, up, click } = openButtons();
  down('flip-sideways', 1);
  down('flip-over', 2);
  up('flip-sideways', 1);
  up('flip-over', 2);
  click('hint');
  assert.deepEqual(done, ['flip-sideways', 'flip-over']);
});

test('a tap counts once, even when its click comes too', () => {
  const { done, down, up, click, wait } = openButtons();
  for (const id of ['hint', 'flip-over', 'flip-over']) {
    down(id);
    wait(50);
    up(id);
    wait(30);
    click(id);
  }
  assert.deepEqual(done, ['hint', 'flip-over', 'flip-over']);
});

test('sliding off a button or an interrupted touch does nothing', () => {
  const { done, down, up, cancel, click } = openButtons();
  down('flip-sideways');
  up('flip-sideways', 1, { at: 'hint' });
  down('hint');
  cancel('hint');
  up('hint');
  click('hint');
  assert.deepEqual(done, []);
});

test('two overlapping taps that both slide off don’t give a hint either', () => {
  const { done, down, up, click } = openButtons();
  down('flip-sideways', 1);
  down('flip-over', 2);
  up('flip-sideways', 1, { by: 20 });
  up('flip-over', 2, { by: -20 });
  click('hint');
  assert.deepEqual(done, []);
});

test('a finger that stays still counts, even if the button shrinks away from it', () => {
  const { done, down, up } = openButtons();
  down('flip-over');
  up('flip-over', 1, { by: 2 });
  assert.deepEqual(done, ['flip-over']);
});

test('a key or the mouse can click right after a touch', () => {
  const { done, down, up, click, key } = openButtons();
  down('flip-over');
  up('flip-over');
  key();
  click('reset');
  down('flip-over');
  up('flip-over');
  down('hint', 2, { pointerType: 'mouse' });
  up('hint', 2, { pointerType: 'mouse' });
  click('hint');
  assert.deepEqual(done, ['flip-over', 'reset', 'flip-over', 'hint']);
});

test('a click without a touch still works, for a mouse, the keyboard, and screen readers', () => {
  const { done, down, up, click, wait } = openButtons();
  down('hint', 1, { pointerType: 'mouse' });
  up('hint', 1, { pointerType: 'mouse' });
  click('hint');
  click('flip-over');
  down('flip-sideways');
  up('flip-sideways');
  wait(1000);
  click('turn-left');
  assert.deepEqual(done, ['hint', 'flip-over', 'flip-sideways', 'turn-left']);
});

test('a tap on something else right after one of these buttons isn’t ignored', () => {
  const { done, down, up, click } = openButtons();
  down('flip-over');
  up('flip-over');
  down('reset');
  up('reset');
  click('reset');
  assert.deepEqual(done, ['flip-over', 'reset']);
});

test('Shift+2 and Shift+3 go to 2D and 3D, on the opening screen too, and the numbers alone still pick pieces', () => {
  const two = { key: '@', code: 'Digit2', shiftKey: true };
  const three = { key: '#', code: 'Digit3', shiftKey: true };
  const playing = openButtons();
  playing.key(two);
  playing.key({ ...two, repeat: true });
  playing.key(three);
  playing.key({ ...three, ctrlKey: true });
  playing.key({ key: '2', code: 'Digit2' });
  playing.key({ key: '3', code: 'Digit3', shiftKey: true }); // a French keyboard
  assert.deepEqual(playing.done, ['view 2d', 'view 3d', 'pick 1', 'pick 2']);
  const intro = openButtons({ state: { playing: false } });
  intro.key(two);
  intro.key({ key: '2', code: 'Digit2' });
  assert.deepEqual(intro.done, ['view 2d']);
  const dragging = openButtons({ state: { playing: true, game: {}, drag: {} } });
  dragging.key(two);
  assert.deepEqual(dragging.done, []);
});
