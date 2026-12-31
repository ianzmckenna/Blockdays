// Starts the game and connects its parts: the state they share, the timer, and going between the
// opening screen and a puzzle. The parts are in the files listed in `parts` below.
(() => {
  const giveUp = (message) => {
    document.querySelector('.tagline').textContent = message;
    document.querySelector('.splash-buttons').remove();
  };
  // Reading a part throws an error if its file is missing, or if the file stopped partway because it needs one that is.
  const parts = [
    () => THREE, () => Puzzle, () => Shapes, () => createLayout, () => createPaints, () => Sun, () => createRendering,
    () => createCamera, () => createFlatRendering, () => createFlatCamera, () => createResetKey,
    () => createMotion, () => createCrossing, () => createScene,
    () => Settings, () => Dates, () => Store, () => Account,
    () => SavedHistory, () => Rules, () => Page, () => Board, () => Records, () => createDialogs,
    () => createBubble, () => createResults, () => createCalendar, () => createArchive, () => createProfileMotion,
    () => createDayStrip, () => listenForSwipes, () => createProfile, () => createMoves, () => createHintPrompt,
    () => createInput,
  ];
  try {
    parts.forEach((part) => part());
  } catch (error) {
    console.error(error);
    giveUp('Part of the game didn’t load. Refresh to try again.');
    return;
  }

  const { locate, JUNE_31 } = Puzzle;
  const { $, clockText, isDialogOpen } = Page;
  const canvas = $('scene');

  let view;
  try {
    view = createScene(canvas);
  } catch (error) {
    console.error(error);
    giveUp('The game can’t be drawn in this browser.');
    return;
  }

  // --- State ----------------------------------------------------------------------
  // What's going on right now. The other parts are given this object, and read and change it too.
  const state = {
    key: '', // the date being played, such as '2026-12-22'
    month: 0, // from 0 to 11
    day: 1,
    // { pieces: [{ o, at }], row, order, elapsed, hints, done, first }, as saved in Store once it's solved. `row` has
    // every piece in the order they line up in while waiting, including the ones that aren't there now.
    game: null,
    playing: false, // or on the opening screen
    selected: -1,
    drag: null, // a piece being dragged with a pointer: see input.js
    spin: null, // a drag that turns the opening screen: { id, x, lifted, trail }, trail being where it was lately
    // A piece hovering over the board without a pointer: { piece, at, turned }, turned if it was turned there.
    carried: null,
  };

  // --- Timer ------------------------------------------------------------------------------------
  const LONGEST_TICK = 2000; // in ms; a longer gap means the computer was asleep, which not every browser tells
  let lastTick = performance.now();
  let shownTime = '';
  // Dialogs pause the game, except for the hint prompt, which leaves the board in view.
  const isPaused = () => isDialogOpen() && !$('hint-prompt').open;
  const timer = {
    // Counts the time since the last tick, unless the game was paused.
    tick() {
      const now = performance.now();
      if (state.playing && !state.game.done && !document.hidden && !isPaused()) {
        state.game.elapsed += Math.min(now - lastTick, LONGEST_TICK) / 1000;
      }
      lastTick = now;
      if (!state.game) return;
      const time = clockText(state.game.elapsed);
      if (time === shownTime) return; // Writing it again would have the browser lay out and draw the page again.
      shownTime = time;
      $('timer').textContent = time;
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
  const results = createResults(state, dialogs, profile, motion);
  const archive = createArchive(state, dialogs, calendar, (key) => {
    load(key);
    start();
  });
  const moves = createMoves(state, view, timer, results.open);
  const hintPrompt = createHintPrompt(state, dialogs, moves);
  createInput(state, view, moves, canvas, hintPrompt);
  Settings.onChange(view.restyle);

  // --- Opening a puzzle -----------------------------------------------------------------------------
  let isDaily = false; // whether the puzzle was today's when it was opened
  const isOutdated = () => isDaily && state.key !== Dates.today();

  // The puzzle as it's open now, or else as it was last solved, or else a new one. Unfinished puzzles aren't saved,
  // so they're gone once another date is opened.
  function gameFor(key) {
    if (state.game && key === state.key && !moves.isBehind()) return state.game;
    const saved = Store.day(key);
    return saved?.done ? structuredClone(saved) : { ...Rules.blank(), first: saved?.first };
  }

  // What the button on the opening screen says.
  function playText({ done, order }) {
    if (done) return 'Admire';
    return order.length ? 'Continue' : 'Play';
  }

  function load(nextKey) {
    Store.refresh();
    const game = gameFor(nextKey);
    const { month, day } = Dates.monthAndDay(Dates.dayOf(nextKey));
    Object.assign(state, { key: nextKey, month, day });
    isDaily = nextKey === Dates.today();
    moves.begin(game);

    view.setDate({ month, day });
    // Only today's puzzle has the year.
    const dateText = isDaily ? Dates.textOf(nextKey) : Dates.dayTextOf(nextKey);
    for (const id of ['date', 'splash-date']) $(id).textContent = dateText;
    $('splash-number').textContent = `No. ${Dates.numberFor(nextKey)}`;
    $('play').textContent = playText(state.game);
    timer.tick();
  }

  // Opens the same puzzle again, or today's if it's a new day.
  function reopen() {
    load(isOutdated() ? Dates.today() : state.key);
  }

  function start() {
    if (isOutdated()) load(Dates.today());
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
    reopen();
    state.playing = false;
    canvas.style.cursor = '';
    document.body.classList.add('intro');
    showIntro();
    $('play').focus({ preventScroll: true });
  }

  // Shows the solve if another tab has solved the same puzzle, unless it's been started here too.
  function followTabs() {
    if (state.drag || state.carried || !moves.isBehind()) return;
    reopen();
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
    reopen();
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

  // Keeps the board clear of the title, which is under it, or on its left on wide screens. style.css decides which.
  function frameIntro(options) {
    const { offsetLeft, offsetWidth, offsetHeight } = $('splash');
    const isBeside = offsetWidth < canvas.clientWidth;
    const margin = canvas.clientHeight * 0.05;
    view.setView('intro', isBeside
      ? { top: margin, bottom: margin, left: offsetLeft + offsetWidth, right: offsetLeft }
      : { top: 16, bottom: offsetHeight + 8 }, options);
  }

  // The pieces hover over the board on the opening screen, arranged for a date that doesn't exist.
  function showIntro(options) {
    frameIntro(options);
    view.sync(locate(JUNE_31));
  }

  view.onLayout = () => {
    if (state.playing) {
      moves.frameBoard({ jump: true });
      moves.show();
    } else {
      showIntro({ jump: true });
    }
    view.settle();
  };

  // Goes between 2D and 3D, with everything already where it belongs. A piece held with the keyboard goes back. If it
  // turns around on the way, both already know the game, and what still moves goes on moving.
  Settings.onChange(() => {
    const { isCrossing } = view;
    if (!view.setFlat(Settings.flat)) return;
    state.spin = null; // There's none in 2D.
    canvas.style.cursor = '';
    if (!isCrossing) {
      view.setDate(state);
      view.onLayout();
    }
    view.cross();
    moves.dropCarried(); // Only now, so that both know.
  });

  // --- Starting up ----------------------------------------------------------------------------------
  $('play').addEventListener('click', start);
  $('go-back').addEventListener('click', goBack);
  $('open-results').addEventListener('click', results.open);
  $('open-help').addEventListener('click', () => dialogs.open('help'));
  $('open-stats').addEventListener('click', profile.openStats);
  $('open-profile').addEventListener('click', profile.open);
  $('open-settings').addEventListener('click', () => {
    dialogs.open('settings');
    setTimeout(view.prepare, 300); // once the dialog has faded in
  });
  for (const id of ['splash-archive', 'results-archive']) $(id).addEventListener('click', archive.open);

  // ?date=2026-07-04 opens a past puzzle.
  const query = new URLSearchParams(location.search);
  const asked = query.get('date') ?? '';
  const isPuzzle = /^\d{4}-\d\d-\d\d$/.test(asked) && Dates.isReal(asked) && asked <= Dates.today();
  load(isPuzzle ? asked : Dates.today());

  // Keeps a copy of the game for opening it without a connection: see sw.js. The game appears first.
  addEventListener('load', () => {
    const { serviceWorker } = navigator;
    serviceWorker?.register('/sw.js').catch((error) => console.warn('The game won’t open offline:', error));
    serviceWorker?.controller?.postMessage('loaded');
  });

  // ?lights opens controls for the light, and ?intro for this opening screen, only on your own computer
  // or from it over your home network, such as on a phone. They aren't deployed.
  const ADMIN = {
    lights: () => LightingAdmin(view.studio),
    intro: () => IntroAdmin(view.studio, () => {
      if (!state.playing) showIntro();
    }),
  };
  const LOCAL = /^(|localhost|127\.0\.0\.1|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/;
  const admin = Object.keys(ADMIN).find((name) => query.has(name));
  if (admin && LOCAL.test(location.hostname)) {
    if (Settings.flat) Settings.set('view', '3d'); // It's what they're for.
    for (const file of ['panel', admin]) {
      const script = document.createElement('script');
      script.src = `admin/${file}.js`;
      script.async = false; // The panel comes first.
      if (file === admin) script.onload = ADMIN[admin];
      document.body.append(script);
    }
  }
})();
