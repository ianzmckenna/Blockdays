const test = require('node:test');
const assert = require('node:assert/strict');
const { openGame, createFirebase, settle } = require('../testing/fakePage.js');
const Puzzle = require('../public/js/puzzle.js');

const TODAY = '2026-12-22';
const at = (day, hour) => new Date(2026, 11, day, hour).getTime();
const savedDay = ({ localStorage }) => JSON.parse(localStorage.getItem('save-the-date') ?? '{}').days?.[TODAY];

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
  const localStorage = { getItem: (key) => (key === 'save-the-date' ? JSON.stringify(saved) : null), setItem() {} };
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
  const saved = JSON.parse(game.localStorage.getItem('save-the-date'));
  const [red] = saved.days[TODAY].pieces;
  red.o = Puzzle.turnRight(Puzzle.turnRight(red.o)); // Red looks the same upside down.
  game.localStorage.setItem('save-the-date', JSON.stringify(saved));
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
  // X and C go along the row, and leave its order alone.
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
  game.moves.pickBeside(1); // X and C go by it too.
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

// --- Undo -------------------------------------------------------------------------------

test('undo takes pieces off from the newest to the oldest, onto the stage', () => {
  const { $, state, moves, place } = openGame({ clock: { now: at(22, 8) } });
  $('play').click();
  moves.undo(); // Nothing's on the board yet.
  assert.equal(state.selected, 0);
  place(3);
  assert.equal(state.selected, 3);
  for (const piece of [2, 1, 0]) {
    moves.undo();
    assert.equal(state.selected, piece);
    assert.equal(state.game.pieces[piece].at, null);
    assert.equal(state.game.order.length, piece);
  }
  moves.undo();
  assert.equal(state.selected, 0);
});

test('a piece taken off from the middle leaves the others in order to undo', () => {
  const { $, state, moves, place } = openGame({ clock: { now: at(22, 8) } });
  $('play').click();
  place(4);
  moves.pick(1); // It's on the board, so it hovers there, and goes back first.
  moves.undo();
  assert.equal(state.selected, 1);
  assert.deepEqual([...state.game.order], [0, 2, 3]);
  moves.undo();
  assert.deepEqual([...state.game.order], [0, 2]);
});

test('lifting and placing with the keyboard makes a piece the newest', () => {
  const { $, state, moves, place } = openGame({ clock: { now: at(22, 8) } });
  $('play').click();
  place(3);
  moves.pick(0);
  moves.liftOrPlace(); // It's already hovering, right where it was.
  assert.deepEqual([...state.game.order], [1, 2, 0]);
  assert.equal(state.selected, 3);
  moves.undo();
  moves.liftOrPlace(); // up, over its last place
  assert.equal(state.carried.piece, 0);
  assert.deepEqual([...state.game.order], [1, 2]);
  moves.undo(); // only sends it back
  assert.equal(state.carried, null);
  assert.deepEqual([...state.game.order], [1, 2]);
  moves.liftOrPlace();
  moves.liftOrPlace();
  assert.deepEqual([...state.game.order], [1, 2, 0]);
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
