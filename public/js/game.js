// Starts the game and connects its parts: the state they share, the timer, and going between the
// opening screen and a puzzle. The parts are in the files listed in `parts` below.
(() => {
  const giveUp = (message) => {
    document.querySelector('.tagline').textContent = message;
    document.querySelector('.splash-buttons').remove();
  };
  // Reading a part throws an error if its file is missing, or if the file stopped partway because it needs one that is.
  const parts = [
    () => THREE, () => Puzzle, () => Shapes, () => createLayout, () => createRendering, () => createCamera,
    () => createResetKey, () => createMotion, () => createScene, () => Settings, () => Store, () => Account,
    () => Rules, () => Page, () => Board, () => createDialogs, () => createResults, () => createCalendar,
    () => createLibrary, () => createProfileMotion, () => createProfile, () => createMoves, () => createInput,
  ];
  try {
    parts.forEach((part) => part());
  } catch (error) {
    console.error(error);
    giveUp('Part of the game didn’t load. Refresh to try again.');
    return;
  }

  const { PIECES, solve } = Puzzle;
  const { $, clockText } = Page;
  const canvas = $('scene');

  let view;
  try {
    view = createScene(canvas);
  } catch (error) {
    console.error(error);
    giveUp('This game needs WebGL, which is turned off or missing in this browser.');
    return;
  }

  // --- State ----------------------------------------------------------------------
  // What's going on right now. The other parts are given this object, and read and change it too.
  const state = {
    key: '', // the date being played, such as '2026-12-22'
    month: 0, // from 0 to 11
    day: 1,
    game: null, // { pieces: [{ o, at }], order, elapsed, hints, done, first }, as saved in Store once it's solved
    playing: false, // or on the opening screen
    selected: -1,
    drag: null, // a piece being dragged with a pointer: see input.js
    spin: null, // a drag that turns the opening screen: { id, x, lifted, trail }, trail being where it was lately
    carried: null, // a piece hovering over the board without a pointer: { piece, at, turned }, turned if it was turned there
  };

  // --- Timer ------------------------------------------------------------------------------------
  const LONGEST_TICK = 2000; // in ms; a longer gap means the computer was asleep, which not every browser tells
  let lastTick = performance.now();
  const timer = {
    // Counts the time since the last tick, unless the game was paused.
    tick() {
      const now = performance.now();
      if (state.playing && !state.game.done && !document.hidden && !document.querySelector('dialog[open]')) {
        state.game.elapsed += Math.min(now - lastTick, LONGEST_TICK) / 1000;
      }
      lastTick = now;
      if (state.game) $('timer').textContent = clockText(state.game.elapsed);
    },
    // Counts from now on, and leaves out the time since the last tick.
    restart() { lastTick = performance.now(); },
  };
  setInterval(timer.tick, 250);
  document.addEventListener('visibilitychange', () => {
    timer.restart(); // Count nothing while away.
    if (!document.hidden) {
      followTabs();
      catchUp();
    }
  });
  addEventListener('storage', () => followTabs()); // Another tab saved something.

  // --- Parts --------------------------------------------------------------------------------------
  const dialogs = createDialogs(state, timer);
  const motion = createProfileMotion();
  const calendar = createCalendar(state, motion);
  const profile = createProfile(state, dialogs, calendar, motion);
  const results = createResults(state, dialogs, profile);
  const library = createLibrary(state, dialogs, calendar, (key) => {
    load(key);
    start();
  });
  const moves = createMoves(state, view, timer, results.open);
  createInput(state, view, moves, canvas);
  Settings.onChange(view.restyle);

  // --- Opening a puzzle -----------------------------------------------------------------------------
  let isDaily = false; // whether the puzzle was today's when it was opened
  const isOutdated = () => isDaily && state.key !== Store.today();

  // The puzzle as it's open now, or else as it was last solved, or else a new one. Unfinished puzzles aren't saved,
  // so they're gone once another date is opened.
  function gameFor(key) {
    if (state.game && key === state.key && !moves.isBehind()) return state.game;
    const saved = Store.day(key);
    return saved?.done ? structuredClone(saved) : { ...Rules.blank(), first: saved?.first };
  }

  function load(nextKey) {
    Store.refresh();
    const game = gameFor(nextKey);
    state.key = nextKey;
    isDaily = state.key === Store.today();
    const date = Store.dateFor(state.key);
    state.month = date.getMonth();
    state.day = date.getDate();
    moves.begin(game);

    view.setDate({ month: state.month, day: state.day });
    const long = date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    $('date').textContent = long;
    $('splash-date').textContent = long;
    $('splash-number').textContent = `No. ${Store.numberFor(state.key)}`;
    $('play').textContent = state.game.done ? 'Admire' : state.game.order.length ? 'Continue' : 'Play';
    timer.tick();
  }

  function start() {
    if (isOutdated()) load(Store.today());
    else followTabs();
    state.playing = true;
    state.spin = null;
    canvas.style.cursor = '';
    timer.restart();
    document.body.classList.remove('intro');
    moves.frameBoard();
    moves.show({ stagger: 0.035 });
    if (!Store.seenHelp) {
      setTimeout(() => {
        if (!state.playing) return;
        Store.seenHelp = true;
        dialogs.open('help');
      }, 900);
    }
  }

  // Returns to the opening screen. The puzzle stays open, to continue from there, unless it's a new day.
  function goBack() {
    timer.tick();
    load(isOutdated() ? Store.today() : state.key);
    state.playing = false;
    canvas.style.cursor = '';
    document.body.classList.add('intro');
    showIntro();
    $('play').focus({ preventScroll: true });
  }

  // Shows the solve if another tab has solved the same puzzle, unless it's been started here too.
  function followTabs() {
    if (state.drag || state.carried || !moves.isBehind()) return;
    load(state.key);
    if (!state.playing) return;
    moves.frameBoard();
    moves.show();
  }

  // An account's solves leave the browser with it (see store.js), and so does the one on the board.
  function leaveSolve() {
    const { game } = state;
    if (Account.state !== 'ready' || !game.done || !game.first?.uid || game.first.uid === Account.user?.uid) return;
    if ($('results').open) dialogs.close();
    state.game = null; // Or else it would stay open.
    load(state.key);
    if (!state.playing) return;
    moves.frameBoard();
    moves.show();
  }
  Account.onChange(leaveSolve);

  // Goes to today's puzzle when the player comes back on a new day, unless they're in the middle of one.
  function catchUp() {
    const isBusy = state.playing && !state.game.done && (state.game.order.length || state.drag || state.carried);
    if (!isOutdated() || isBusy) return;
    dialogs.close();
    goBack();
  }

  // Keeps the board clear of the title, which is under it, or on its left if the screen is wide. style.css decides which.
  function frameIntro(options) {
    const { offsetLeft, offsetWidth, offsetHeight } = $('splash');
    const isBeside = offsetWidth < canvas.clientWidth;
    const margin = canvas.clientHeight * 0.05;
    view.setView('intro', isBeside
      ? { top: margin, bottom: margin, left: offsetLeft + offsetWidth, right: offsetLeft }
      : { top: 16, bottom: offsetHeight + 8 }, options);
  }

  // The pieces hover over the board on the opening screen, arranged as in the photo.
  // That's a solution for January 1, so show some other day's that day.
  function showIntro() {
    const arrangement = state.month === 0 && state.day === 1
      ? solve(6, 1).sort((a, b) => a.piece - b.piece)
      : PIECES.map((p) => ({ o: { turns: 0, flipped: false }, at: p.photoAt }));
    frameIntro();
    view.sync(arrangement);
  }

  view.onLayout = () => {
    if (state.playing) {
      moves.frameBoard({ jump: true });
      moves.show();
    } else showIntro();
    view.settle();
    if (!state.playing) frameIntro({ jump: true });
  };

  // --- Starting up ----------------------------------------------------------------------------------
  $('play').addEventListener('click', start);
  $('go-back').addEventListener('click', goBack);
  $('open-results').addEventListener('click', results.open);
  $('open-help').addEventListener('click', () => dialogs.open('help'));
  $('open-stats').addEventListener('click', profile.openStats);
  $('open-profile').addEventListener('click', profile.open);
  $('open-settings').addEventListener('click', () => dialogs.open('settings'));
  for (const id of ['splash-library', 'results-library']) $(id).addEventListener('click', library.open);

  // ?date=2026-07-04 opens a past puzzle.
  const asked = new URLSearchParams(location.search).get('date');
  const valid = asked && /^\d{4}-\d\d-\d\d$/.test(asked) && Store.keyFor(Store.dateFor(asked)) === asked && asked <= Store.today();
  load(valid ? asked : Store.today());

  // ?lights opens controls for the light, and ?intro for this opening screen, only on your own computer
  // or from it over your home network, such as on a phone. They aren't deployed.
  const ADMIN = {
    lights: () => LightingAdmin(view.studio),
    intro: () => IntroAdmin(view.studio, () => { if (!state.playing) showIntro(); }),
  };
  const tool = Object.keys(ADMIN).find((name) => new URLSearchParams(location.search).has(name));
  const isLocal = /^(|localhost|127\.0\.0\.1|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/.test(location.hostname);
  if (tool && isLocal) {
    for (const file of ['panel', tool]) {
      const script = document.createElement('script');
      script.src = `admin/${file}.js`;
      script.async = false; // The panel comes first.
      if (file === tool) script.onload = ADMIN[tool];
      document.body.append(script);
    }
  }
})();
