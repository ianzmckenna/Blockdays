const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const CODE = fs.readFileSync(path.join(__dirname, '../public/js/input.js'), 'utf8');
const TURNS = ['turn-left', 'flip-sideways', 'flip-over', 'turn-right'];

// The buttons around the board, with a stand-in for the page. The buttons are 50 apart, and a finger only finds one right at its `x`.
function openButtons() {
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
  const context = vm.createContext({ document, Page: { $, isDialogOpen: () => false }, Settings: { hints: true } });
  vm.runInContext(CODE, context);
  const done = [];
  const state = { playing: true, game: {}, drag: null };
  const spot = { isOverBoard: false }; // where the selected piece is
  const moves = {
    TURNS: Object.fromEntries(TURNS.map((id) => [id, {}])),
    reorient: (id) => done.push(id), resetGame: () => done.push('reset'),
    overBoard: () => spot.isOverBoard,
    ...Object.fromEntries(['carry', 'pick', 'pickBeside', 'liftOrPlace', 'undo', 'backToStage']
      .map((name) => [name, (...details) => done.push([name, ...details].join(' '))])),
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
    done, state, spot, down: pointer('pointerdown'), up: pointer('pointerup'), cancel: pointer('pointercancel'),
    click: (id) => send('click', $(id)), wait: (ms) => { now += ms; },
    key: (key, { on = 'scene', repeat = false } = {}) => send('keydown', $(on), { key, repeat }),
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
  key('g');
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

// --- Keyboard ---------------------------------------------------------------------------

test('on the stage, the keys turn the piece, lift it, pick another one, or undo', () => {
  const { done, key } = openButtons();
  for (const name of ['q', 'e', 'w', 'a', 's', 'D', 'x', 'c', '3', ' ', 'z', 'Z']) key(name);
  assert.deepEqual(done, [
    'turn-left', 'turn-right', 'flip-over', 'flip-sideways', 'flip-over', 'flip-sideways', 'pickBeside -1', 'pickBeside 1',
    'pick 2', 'liftOrPlace', 'undo', 'undo',
  ]);
});

test('over the board, WASD moves the piece, and Q, E, X and C do nothing', () => {
  const { done, spot, key } = openButtons();
  spot.isOverBoard = true;
  for (const name of ['q', 'e', 'x', 'c', 'w', 'a', 's', 'd', '3', ' ', 'z']) key(name);
  assert.deepEqual(done, ['carry 0 1', 'carry -1 0', 'carry 0 -1', 'carry 1 0', 'pick 2', 'liftOrPlace', 'undo']);
});

test('the arrow keys and Enter do nothing', () => {
  const { done, spot, key } = openButtons();
  for (const isOverBoard of [false, true]) {
    spot.isOverBoard = isOverBoard;
    for (const name of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter']) key(name);
  }
  assert.deepEqual(done, []);
});

test('while a piece is dragged, the keys only turn it', () => {
  const { done, state, key } = openButtons();
  state.drag = { lifted: true };
  for (const name of ['q', 'w', 'x', 'z', ' ', '3']) key(name);
  assert.deepEqual(done, ['turn-left', 'flip-over']);
});

test('holding down Z or Space only counts once', () => {
  const { done, key } = openButtons();
  for (const name of ['z', ' ']) {
    key(name);
    key(name, { repeat: true });
  }
  assert.deepEqual(done, ['undo', 'liftOrPlace']);
});
