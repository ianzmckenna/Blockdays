const test = require('node:test');
const assert = require('node:assert/strict');
const { openGame, createFirebase, settle } = require('../testing/fakePage.js');
const Puzzle = require('../public/js/puzzle.js');

const TODAY = '2026-12-22';
const at = (day, hour) => new Date(2026, 11, day, hour).getTime();
const savedDay = ({ localStorage }) => JSON.parse(localStorage.getItem('blockdays') ?? '{}').days?.[TODAY];

// Two tabs of the same browser, opened in the morning and playing today's puzzle.
function openTabs() {
  const clock = { now: at(22, 8) };
  const one = openGame({ clock });
  const two = openGame({ clock, localStorage: one.localStorage });
  return { clock, one, two };
}

// --- The timer ------------------------------------------------------------------------

test('the timer leaves out the time the computer was asleep, even if the page wasn’t told', () => {
  const clock = { now: at(22, 8) };
  const game = openGame({ clock });
  game.$('play').click();
  game.wait(30);
  assert.equal(game.state.game.elapsed, 30);
  clock.now += 8 * 3600e3;
  game.tick();
  assert.ok(game.state.game.elapsed <= 32);
  game.wait(10);
  assert.ok(game.state.game.elapsed >= 40);
});

test('no time is counted while away', () => {
  const clock = { now: at(22, 8) };
  const game = openGame({ clock });
  game.$('play').click();
  game.wait(30);
  game.setHidden(true);
  game.wait(60);
  game.setHidden(false);
  game.wait(1);
  assert.equal(game.state.game.elapsed, 31);
});

// --- The date ---------------------------------------------------------------------------

test('the opening screen and the header only have the year for today’s puzzle', () => {
  const game = openGame({ clock: { now: at(22, 8) } });
  const texts = () => ['splash-date', 'date'].map((id) => game.$(id).textContent);
  const pick = (day) => {
    game.$('splash-archive').click();
    game.$('calendar-grid').children[day - 1].click();
  };
  assert.deepEqual(texts(), ['December 22, 2026', 'December 22, 2026']);
  pick(20);
  assert.deepEqual(texts(), ['December 20', 'December 20']);
  pick(22);
  assert.deepEqual(texts(), ['December 22, 2026', 'December 22, 2026']);
});

// --- Unfinished puzzles -----------------------------------------------------------------

test('an unfinished puzzle isn’t saved, and a solved one is', () => {
  const clock = { now: at(22, 8) };
  const game = openGame({ clock });
  game.$('play').click();
  game.wait(20);
  game.place(7);
  game.setHidden(true);
  assert.equal(savedDay(game), undefined);
  const refreshed = () => openGame({ clock, localStorage: game.localStorage });
  assert.equal(refreshed().state.game.order.length, 0);
  assert.equal(refreshed().$('play').textContent, 'Play');
  game.setHidden(false);
  game.place(8);
  assert.equal(savedDay(game).elapsed, 20);
  assert.equal(refreshed().state.game.done, true);
  // Starting over doesn't undo the solve.
  game.moves.resetGame();
  game.place(2);
  assert.equal(refreshed().state.game.done, true);
});

test('an unfinished puzzle stays open on the way to the opening screen and back, but not to another day', () => {
  const game = openGame({ clock: { now: at(22, 8) } });
  const pick = (day) => {
    game.$('splash-archive').click();
    game.$('calendar-grid').children[day - 1].click();
  };
  game.$('play').click();
  game.wait(10);
  game.place(3);
  game.$('go-back').click();
  assert.equal(game.$('play').textContent, 'Continue');
  game.$('play').click();
  assert.equal(game.state.game.order.length, 3);
  assert.equal(game.state.game.elapsed, 10);
  pick(22);
  assert.equal(game.state.game.order.length, 3);
  pick(20);
  assert.equal(game.state.key, '2026-12-20');
  pick(22);
  assert.equal(game.state.game.order.length, 0);
  assert.equal(game.state.game.elapsed, 0);
});

test('an unfinished puzzle from when they were saved is left out, but its solve still counts', () => {
  const clock = { now: at(22, 8) };
  const first = { time: 60, hints: 0, on: TODAY };
  const saved = { days: { [TODAY]: { pieces: [], order: [3], elapsed: 5, hints: 0, done: false, first } } };
  const localStorage = { getItem: (key) => (key === 'blockdays' ? JSON.stringify(saved) : null), setItem() {} };
  const { game } = openGame({ clock, localStorage }).state;
  assert.equal(game.order.length, 0);
  assert.equal(game.elapsed, 0);
  assert.equal(game.pieces.length, 8);
  assert.equal(game.first.time, 60);
});

test('a solve saved with pieces in other orientations opens looking the same', () => {
  const clock = { now: at(22, 8) };
  const game = openGame({ clock });
  game.$('play').click();
  game.place(8);
  const saved = JSON.parse(game.localStorage.getItem('blockdays'));
  const [red] = saved.days[TODAY].pieces;
  red.o = Puzzle.turnRight(Puzzle.turnRight(red.o)); // Red looks the same upside down.
  game.localStorage.setItem('blockdays', JSON.stringify(saved));
  const [opened] = openGame({ clock, localStorage: game.localStorage }).state.game.pieces;
  assert.notDeepEqual({ ...opened.o }, red.o);
  assert.deepEqual({ ...opened.o }, Puzzle.firstLike(0, red.o));
  assert.deepEqual([...Puzzle.covered(0, opened.o, opened.at)].sort(), Puzzle.covered(0, red.o, red.at).sort());
});

test('turning a piece shows the way it goes, even once it looks the same again', () => {
  const { $, state, moves, view } = openGame({ clock: { now: at(22, 8) } });
  $('play').click();
  const shown = [];
  view.sync = (_, { turned }) => shown.push({ ...turned, axis: [...turned.axis] });
  const [red] = state.game.pieces;
  const start = { ...red.o };
  moves.reorient('turn-right', { piece: 0 });
  assert.notDeepEqual({ ...red.o }, start);
  moves.reorient('turn-right', { piece: 0 });
  assert.deepEqual({ ...red.o }, start); // Red looks the same upside down.
  moves.reorient('flip-sideways', { piece: 0 });
  moves.reorient('flip-sideways', { piece: 0, backward: true });
  assert.deepEqual({ ...red.o }, start); // It looks the same flipped too.
  const right = { piece: 0, axis: [0, 0, 1], angle: -Math.PI / 2 };
  const flip = { piece: 0, axis: [0, 1, 0], angle: Math.PI };
  assert.deepEqual(shown, [right, right, flip, { ...flip, angle: -Math.PI }]);
});

// --- The row ----------------------------------------------------------------------------

// Drags a piece from one place to another. `over` is what it's let go of on in the row, or -1.
function drag({ state, moves, view }, piece, over) {
  view.pointAt = (x, y) => ({ x, y });
  view.dropPoint = (point) => point;
  view.rowPieceAt = () => over;
  state.drag = { piece, startX: 0, startY: -9, x: 3, y: -9, grip: { x: 0, y: 0 }, lifted: false, spot: null, over: -1 };
  moves.lift();
  moves.moveDrag();
  const { over: found, before } = state.drag;
  state.drag = null;
  if (found >= 0) moves.putInRow(piece, found, before);
}
const waitingIn = ({ state: { game, selected } }) => [...game.row].filter((i) => !game.pieces[i].at && i !== selected);

test('a piece dragged onto one in the row trades places with it', () => {
  const game = openGame({ clock: { now: at(22, 8) } });
  game.$('play').click();
  assert.equal(game.state.selected, 0);
  assert.deepEqual(waitingIn(game), [1, 2, 3, 4, 5, 6, 7]);
  drag(game, 0, 4); // from the stage
  assert.equal(game.state.selected, 4);
  assert.deepEqual(waitingIn(game), [1, 2, 3, 0, 5, 6, 7]);
  drag(game, 1, 6); // within the row
  assert.equal(game.state.selected, 4);
  assert.deepEqual(waitingIn(game), [6, 2, 3, 0, 5, 1, 7]);
  drag(game, 2, 2); // back where it was
  assert.equal(game.state.selected, 4);
  assert.deepEqual(waitingIn(game), [6, 2, 3, 0, 5, 1, 7]);
});

test('a piece dragged from the board onto one in the row takes its place, and that one is next', () => {
  const game = openGame({ clock: { now: at(22, 8) } });
  game.$('play').click();
  game.place(2);
  assert.equal(game.state.selected, 2);
  drag(game, 0, 5);
  assert.equal(game.state.game.pieces[0].at, null);
  assert.deepEqual([...game.state.game.order], [1]);
  assert.equal(game.state.selected, 5);
  assert.deepEqual(waitingIn(game), [2, 3, 4, 0, 6, 7]);
});

test('a piece picked from the row trades places with the one on the stage', () => {
  const game = openGame({ clock: { now: at(22, 8) } });
  const { state, moves } = game;
  game.$('play').click();
  moves.pick(4);
  assert.equal(state.selected, 4);
  assert.deepEqual(waitingIn(game), [1, 2, 3, 0, 5, 6, 7]);
  moves.reorient('turn-right', { piece: 6 }); // Turning one picks it too.
  assert.equal(state.selected, 6);
  assert.deepEqual(waitingIn(game), [1, 2, 3, 0, 5, 4, 7]);
  moves.pick(6); // It's there already.
  assert.deepEqual(waitingIn(game), [1, 2, 3, 0, 5, 4, 7]);
  // The arrow keys go along the row, and leave its order alone.
  const { row } = state.game;
  for (const next of [1, 2, 3, 0, 5, 4, 7, 6]) {
    moves.pickBeside(1);
    assert.equal(state.selected, next);
  }
  assert.equal(state.game.row, row);
});

test('a piece picked from the board leaves the order of the row alone', () => {
  const game = openGame({ clock: { now: at(22, 8) } });
  const { state, moves } = game;
  game.$('play').click();
  game.place(2);
  const { row } = state.game;
  moves.select(0);
  moves.select(5); // The one before is on the board, so there's nothing to trade with.
  assert.equal(state.game.row, row);
  const { at: from } = state.game.pieces[1];
  state.game.pieces[1].at = null; // dragged off it
  moves.select(1, from);
  assert.equal(state.selected, 1);
  assert.equal(state.game.row, row);
});

test('a finger that slips on a piece in the row doesn’t trade it with its neighbor', () => {
  const { $, state, moves, view } = openGame({ clock: { now: at(22, 8) } });
  $('play').click();
  view.pointAt = (x, y) => ({ x, y });
  view.dropPoint = (point) => point;
  view.rowPieceAt = () => 4;
  state.drag = { piece: 3, startX: 0, startY: -9, x: 0.4, y: -9, grip: { x: 0, y: 0 }, over: -1 };
  moves.lift();
  moves.moveDrag();
  assert.equal(state.drag.over, -1);
  state.drag.x = 1;
  moves.moveDrag();
  assert.equal(state.drag.over, 4);
  state.drag.x = 0.4; // It counts on the way back too.
  moves.moveDrag();
  assert.equal(state.drag.over, 4);
});

test('the row keeps its order until the game is reset or another date is opened', () => {
  const game = openGame({ clock: { now: at(22, 8) } });
  const usual = [0, 1, 2, 3, 4, 5, 6, 7];
  const pick = (day) => {
    game.$('splash-archive').click();
    game.$('calendar-grid').children[day - 1].click();
  };
  game.$('play').click();
  drag(game, 0, 4);
  const changed = [4, 1, 2, 3, 0, 5, 6, 7];
  assert.deepEqual([...game.state.game.row], changed);
  game.$('go-back').click();
  game.$('play').click();
  assert.deepEqual([...game.state.game.row], changed);
  assert.equal(game.state.selected, 4);
  game.moves.pickBeside(1); // The arrow keys go by it too.
  assert.equal(game.state.selected, 1);
  game.moves.resetGame();
  assert.deepEqual([...game.state.game.row], usual);
  assert.equal(game.state.selected, 0);
  drag(game, 0, 4);
  pick(20);
  assert.deepEqual([...game.state.game.row], usual);
  // Solving it and starting over does the same.
  drag(game, 0, 4);
  game.place(8);
  game.moves.resetGame();
  assert.deepEqual([...game.state.game.row], usual);
});

// --- Accounts ---------------------------------------------------------------------------

async function openWithAccounts() {
  const server = createFirebase();
  const clock = { now: at(22, 8) };
  const game = openGame({ clock, server });
  game.fire('load');
  await settle();
  return { ...game, clock, server };
}

test('signing out takes the account’s solve off the board, and closes its results', async () => {
  const game = await openWithAccounts();
  await game.server.signIn('ann');
  game.$('play').click();
  game.wait(20);
  game.place(8);
  await settle();
  game.$('open-results').click();
  assert.ok(game.$('results').open);
  await game.server.signIn(null);
  assert.ok(!game.$('results').open);
  assert.equal(game.state.game.done, false);
  assert.equal(game.state.game.order.length, 0);
  assert.equal(game.state.game.elapsed, 0);
  assert.equal(savedDay(game), undefined);
  game.$('go-back').click();
  assert.equal(game.$('play').textContent, 'Play');
});

test('signing out after midnight goes to today’s puzzle once the solve is off the board', async () => {
  const game = await openWithAccounts();
  await game.server.signIn('ann');
  game.$('play').click();
  game.place(8);
  await settle();
  game.clock.now = at(23, 0);
  await game.server.signIn(null);
  assert.equal(game.state.key, '2026-12-23');
  assert.equal(game.state.game.done, false);
});

test('signing in keeps a solve made while signed out on the board, and signing out keeps an unfinished puzzle', async () => {
  const game = await openWithAccounts();
  game.$('play').click();
  game.place(8);
  await game.server.signIn('ann');
  assert.equal(game.state.game.done, true);
  game.moves.resetGame();
  game.place(3);
  await game.server.signIn(null);
  assert.equal(game.state.game.order.length, 3);
});

for (const [name, next] of [['switching accounts', 'bob'], ['signing out', null]]) {
  test(`a puzzle that was reset before ${name} stays on the board once it’s solved again`, async () => {
    const game = await openWithAccounts();
    await game.server.signIn('ann');
    game.$('play').click();
    game.place(8);
    await settle();
    game.moves.resetGame();
    await game.server.signIn(next);
    game.wait(10);
    game.place(8);
    await settle();
    assert.equal(game.state.game.done, true);
    assert.equal(game.state.game.order.length, 8);
    assert.equal(game.state.game.first.uid, next ?? undefined);
    assert.equal(game.state.game.first.time, 10);
    // Signed out, it's only kept for the visit.
    assert.equal(savedDay(game)?.done, next ? true : undefined);
  });
}

test('a puzzle solved again after midnight with another account leaves the new day’s result to its own solve', async () => {
  const game = await openWithAccounts();
  await game.server.signIn('ann');
  game.$('play').click();
  game.place(8);
  await settle();
  game.moves.resetGame();
  await game.server.signIn('bob');
  game.clock.now = at(23, 0);
  game.place(8);
  await settle();
  assert.equal(game.state.key, TODAY);
  assert.equal(game.state.game.done, true);
  game.$('go-back').click();
  game.$('play').click();
  assert.equal(game.state.key, '2026-12-23');
  assert.equal(game.state.game.first, undefined);
  game.place(8);
  await settle();
  assert.ok(game.server.records.has('users/bob/dailyResults/2026-12-23'));
});

// --- More than one tab ------------------------------------------------------------------

test('a tab without any moves shows what another tab solved', () => {
  const { one, two } = openTabs();
  two.$('play').click();
  two.place(3);
  one.fire('storage');
  assert.equal(one.state.game.order.length, 0);
  two.place(8);
  one.fire('storage');
  assert.equal(one.$('play').textContent, 'Admire');
  assert.equal(one.state.game.done, true);
});

test('a tab without any moves goes to today’s puzzle when another tab solves yesterday’s after midnight', () => {
  const { clock, one, two } = openTabs();
  two.$('play').click();
  clock.now = at(23, 0);
  two.place(8);
  one.fire('storage');
  assert.equal(one.state.key, '2026-12-23');
  assert.equal(one.$('play').textContent, 'Play');
});

test('a tab in the middle of a puzzle keeps it when another tab solves the same one', () => {
  const { one, two } = openTabs();
  for (const tab of [one, two]) tab.$('play').click();
  one.place(2);
  two.place(8);
  one.fire('storage');
  assert.equal(one.state.game.order.length, 2);
  one.$('go-back').click();
  one.$('play').click();
  assert.equal(one.state.game.order.length, 2);
});

test('a tab holding its first piece keeps it when another tab solves the same puzzle', () => {
  const { one, two } = openTabs();
  for (const tab of [one, two]) tab.$('play').click();
  one.state.drag = { piece: 5, id: 1, lifted: false };
  two.place(8);
  one.fire('storage');
  assert.equal(one.state.game.done, false);
  one.state.drag = null;
  one.fire('storage');
  assert.equal(one.state.game.done, true);
});

test('starting over in one tab leaves the solve and its results open in another', () => {
  const { one, two } = openTabs();
  one.$('play').click();
  one.place(8);
  one.$('open-results').click();
  two.$('play').click();
  assert.equal(two.state.game.done, true);
  two.moves.resetGame();
  two.place(1);
  one.fire('storage');
  assert.equal(one.$('results').open, true);
  assert.equal(one.state.game.done, true);
});

// --- The opening screen -----------------------------------------------------------------

test('the opening screen shows an arrangement for June 31 on every date, so it never gives one away', () => {
  const shownOn = (date) => {
    const { view } = openGame({ clock: { now: date.getTime() } });
    let shown;
    view.sync = (arrangement) => { shown = arrangement; };
    view.onLayout();
    const owners = Array(Puzzle.squares.length).fill('.');
    shown.forEach((place, piece) => {
      for (const index of Puzzle.covered(piece, place.o, place.at)) owners[index] = piece;
    });
    return owners.join('');
  };
  const dates = [new Date(2026, 11, 22, 8), new Date(2027, 0, 1, 8), new Date(2027, 5, 30, 8), new Date(2027, 6, 1, 8)];
  for (const date of dates) assert.equal(shownOn(date), Puzzle.JUNE_31);
  assert.ok(Puzzle.listSolutions(5, 31).includes(Puzzle.JUNE_31));
});

// --- The help ---------------------------------------------------------------------------

test('the help shows solution #001 for January 1, except on January 1', () => {
  const pictureOn = (date) => {
    const game = openGame({ clock: { now: date.getTime() } });
    game.$('play').click();
    game.$('open-help').click();
    const tiles = game.$('example-board').children;
    assert.equal(tiles.filter((tile) => tile.classList.contains('piece')).length, 8);
    // The page has the first piece on its way in, to the bottom left, on its side.
    const placeOf = ({ style }) => [style['--x'], style['--y'], style['--width'], style['--height'], style.transform];
    assert.deepEqual(placeOf(tiles[0]), [-0.5, 4.5, 3, 2, 'rotate(90deg)']);
    if (date.getMonth() !== 0) {
      const first = Puzzle.locate(Puzzle.listSolutions(0, 1)[0]);
      first.forEach(({ o, at: { x, y } }, i) => {
        const { rows } = Puzzle.PIECES[i];
        const [width, height] = [rows[0].length, rows.length];
        assert.deepEqual(placeOf(tiles[i]), [x + 3.5 - width / 2, 3.5 - y - height / 2, width, height,
          `rotate(${o.turns * 90}deg)${o.flipped ? ' scaleX(-1)' : ''}`]);
      });
    }
    return tiles.filter((tile) => tile.className === 'date-tile').map((tile) => tile.textContent);
  };
  assert.deepEqual(pictureOn(new Date(2026, 11, 22, 8)), ['Jan', '1']);
  assert.deepEqual(pictureOn(new Date(2027, 0, 1, 8)), ['Jul', '1']);
  assert.deepEqual(pictureOn(new Date(2027, 6, 1, 8)), ['Jan', '1']);
});

test('the help has every month and day on its calendar, under the pieces', () => {
  const texts = openGame({ clock: { now: Date.now() } }).$('example-calendar').children;
  assert.deepEqual(
    texts.map((text) => [text.textContent, text.style.gridColumn]),
    Puzzle.squares.map(({ label, x }) => [label, x + 4]),
  );
});

// --- 2D and 3D ------------------------------------------------------------------------

test('going between 2D and 3D fits the board to the page before drawing the pieces, even with one held', () => {
  const { $, view, moves, state, Settings } = openGame({ clock: { now: at(22, 8) } });
  $('play').click();
  moves.carry(0, 0);
  assert.ok(state.carried);
  const calls = [];
  view.setFlat = () => true;
  let heldLast;
  for (const name of ['setView', 'cross']) view[name] = () => calls.push(name);
  view.sync = (_pieces, { held }) => {
    calls.push('sync');
    heldLast = held;
  };
  Settings.set('view', '2d');
  assert.equal(calls[0], 'setView');
  // Only once they're crossing do both hear that the piece goes back.
  assert.deepEqual(calls.slice(-2), ['cross', 'sync']);
  assert.equal(heldLast, -1);
  assert.equal(state.carried, null);
});

test('turning around on the way between 2D and 3D leaves the pieces moving', () => {
  const { $, view, Settings } = openGame({ clock: { now: at(22, 8) } });
  $('play').click();
  const calls = [];
  view.setFlat = () => true;
  for (const name of ['settle', 'setView', 'cross']) view[name] = () => calls.push(name);
  view.isCrossing = true;
  Settings.set('view', '2d');
  assert.deepEqual(calls, ['cross']);
});

test('a browser that can’t draw in 3D gets 2D, without saving it as the player’s choice', () => {
  const { Settings, localStorage } = openGame({ clock: { now: at(22, 8) } });
  const saved = () => JSON.parse(localStorage.getItem('blockdays-settings'));
  Settings.goFlat();
  Settings.set('timer', false);
  assert.equal(Settings.view, '2d');
  assert.equal(saved().view, '3d');
  Settings.set('view', '2d');
  assert.equal(saved().view, '2d');
});

test('the settings say why there’s no 3D in a browser that can’t draw it', () => {
  const { $, Settings } = openGame({ clock: { now: at(22, 8) } });
  $('open-settings').click();
  assert.equal($('view-note').hidden, true);
  Settings.goFlat();
  assert.equal($('view-note').hidden, false);
});
