// The account screens: signing in, whether a solve was saved, the profile with its history, and the statistics.
// While nobody's signed in, the login takes the place of the profile and the statistics.
// Talking to the account itself is up to account.js.
function createProfile(state, dialogs) {
  const { MONTHS, countSolutions, listSolutions, locate } = Puzzle;
  const { $, add, clockText, solutionLabel, hintText, drawFigures } = Page;
  const motion = createProfileMotion();
  const MOST_DOTS = 8; // With more solutions than this, they're counted in words instead.

  // --- Signing in and saving ----------------------------------------------------------
  let signInProblem = '';
  async function signIn() {
    signInProblem = '';
    drawAccount();
    signInProblem = await Account.signIn();
    drawAccount();
  }

  // Whether the solve on show in the results made it to the player's account.
  function drawSaving() {
    const status = state.game.done ? Account.status(state.key) : null;
    $('saving').hidden = !status;
    const what = status?.daily ? 'time' : 'solution';
    $('saving-status').textContent = signInProblem || ({
      saving: 'Saving…',
      saved: status?.daily ? 'Saved to your history.' : 'Solution saved to your account.',
      known: status?.daily ? 'Your first time today is already saved.' : 'This solution is already in your account.',
      failed: `Your ${what} is saved on this device. It’ll be sent to your account next time you open the game.`,
      waiting: Account.state === 'ready' ? 'Sign in to keep this solve.'
        : `Your ${what} is saved ${Store.signedOut ? 'until you close this tab' : 'on this device'}.`,
    }[status?.state] ?? '');
    $('saving-sign-in').hidden = status?.state !== 'waiting' || Account.state !== 'ready';
  }

  // What to say about the account while nobody's signed in.
  const accountText = (signedOut) => signInProblem || {
    unsupported: 'To sign in, open the game from a web address instead of a file.',
    loading: 'Connecting…',
    failed: 'Couldn’t connect. Check your connection, then refresh.',
    ready: signedOut,
  }[Account.state];
  const canSignIn = () => Account.state === 'ready' && !Account.user;

  // --- Login --------------------------------------------------------------------------
  // Until it's connected, a player who was signed in the last time most likely still is.
  const isConnecting = () => Account.state === 'loading' && Store.signedOut === false;
  const hasProfile = () => Boolean(Account.user) || isConnecting();
  let openAfterLogin = open; // what the login is standing in for

  function openLogin(openNext) {
    openAfterLogin = openNext;
    drawLogin();
    dialogs.open('login');
  }
  function drawLogin() {
    const lead = 'Save your solutions, streaks, and best times.';
    // Connecting is quick, and only the button has to wait for it.
    $('login-lead').textContent = Account.state === 'loading' ? lead : accountText(lead);
    $('login-sign-in').disabled = !canSignIn();
  }

  // --- Statistics ---------------------------------------------------------------------
  // Nothing here yet but the door: it's going to have a leaderboard, for players with an account.
  function openStats() {
    signInProblem = '';
    if (!hasProfile()) {
      openLogin(openStats);
      return;
    }
    drawStats();
    dialogs.open('stats');
  }
  function drawStats() {
    if (!hasProfile()) return; // As with the profile, it's about to close.
    $('stats-lead').textContent = Account.user ? 'Coming soon.' : 'Connecting…';
  }

  // --- Profile ------------------------------------------------------------------------
  let history = null; // the account's result for each day, once loaded
  let historyProblem = false;
  let historyMonth = 0;
  let historyDay = ''; // the day picked in the calendar, such as '12-22'
  let historyOwner = null;
  let arrived = false; // whether this account's history has been on show. Until then, the profile is blank.
  let discoveries = null; // what the account has about the solutions found for that day, once loaded
  let solutions = null; // the same, put together with the results: { number, owners, time, hints, look }
  let solutionsProblem = false;
  let shown = 0; // which of them is on show
  let historyLoads = 0; // to tell the latest load from earlier ones that took longer
  let dayLoads = 0;
  let found = new Map(); // what the account has about the solutions found for each day, for the months loaded so far
  let months = new Map(); // 'loading', 'loaded', or 'failed' for each of those months
  let monthsUploaded = 0; // how many solves had been sent to the account when they were asked for
  let uploaded = 0; // how many solves had been sent to the account when the history was last asked for
  let keyShown = false;
  let scrolled = 0; // how far down the profile was when a day was picked

  function open() {
    signInProblem = '';
    if (!hasProfile()) {
      openLogin(open);
      return;
    }
    if (!arrived) historyProblem = false; // It's asked for again.
    historyMonth = state.month;
    historyDay = '';
    showKey(false);
    showDay(false);
    drawProfile();
    dialogs.open('profile');
    loadHistory();
    loadMonth();
  }

  // The day takes the place of the rest of the profile.
  function showDay(value) {
    motion.stop();
    $('profile').classList.toggle('on-day', value);
    $('profile').setAttribute('aria-labelledby', value ? 'day-name' : 'profile-title');
  }

  function openDay(dayKey) {
    showKey(false);
    motion.stop();
    motion.turnPage(dayKey, true, () => {
      scrolled = $('profile').scrollTop;
      pickDay(dayKey);
      showDay(true);
      $('profile').scrollTop = 0;
      $('day-name').focus({ preventScroll: true });
    });
  }
  function closeDay() {
    motion.turnPage(historyDay, false, () => {
      showDay(false);
      $('profile').scrollTop = scrolled;
      $('history-month').querySelector('.current')?.focus({ preventScroll: true });
    });
  }

  // What the looks of the days in the calendar mean. It closes once the player goes on to something else.
  // It can have the focus itself, or else pressing on it would move the focus out of it.
  function showKey(value) {
    if (value === keyShown) return;
    keyShown = value;
    $('key-open').ariaExpanded = value;
    motion.showKey(value);
  }
  function leaveKey({ target }) {
    if (!$('key-open').contains(target) && !$('month-key').contains(target)) showKey(false);
  }

  async function loadHistory() {
    const { user } = Account;
    if (!user) return;
    const load = ++historyLoads;
    uploaded = Account.uploaded;
    let results = null;
    try { results = await Account.results(); } catch (error) { console.warn('Couldn’t load history:', error); }
    if (load !== historyLoads || Account.user?.uid !== user.uid) return;
    historyProblem = !results;
    history = results ?? history;
    if (discoveries) describeDay();
    drawProfile();
  }

  // The solutions for each day of the month on show, for the calendar. They're saved by day, so there's no asking
  // for them all at once. A month is only asked for again after solves were sent, or if it didn't work.
  async function loadMonth() {
    const { user } = Account;
    if (!user) return;
    if (monthsUploaded !== Account.uploaded) months = new Map();
    monthsUploaded = Account.uploaded;
    const round = months;
    const month = historyMonth;
    if (['loading', 'loaded'].includes(round.get(month))) return;
    round.set(month, 'loading');
    const dayKeys = daysOf(month);
    let loaded = null;
    try { loaded = await Promise.all(dayKeys.map(Account.solutions)); } catch (error) { console.warn('Couldn’t load the calendar:', error); }
    if (round !== months || Account.user?.uid !== user.uid) return;
    round.set(month, loaded ? 'loaded' : 'failed');
    loaded?.forEach((records, i) => found.set(dayKeys[i], records));
    drawProfile();
  }

  // How a day looks in the calendar, as classes: 'beaten' once it's solved, with 'hintless' and 'on-time' for each
  // that any solution was, and 'starred' if one was both.
  function lookOf(dayKey) {
    const records = found.get(dayKey) ?? [];
    // The account only has results for puzzles solved on their own day, without hints.
    const isStarred = resultsOf(history, dayKey).length > 0 || records.some((record) => !record.hints && isOnTime(record));
    if (isStarred) return 'beaten hintless on-time starred';
    if (!records.length) return '';
    return ['beaten', records.some((record) => !record.hints) && 'hintless', records.some(isOnTime) && 'on-time'].filter(Boolean).join(' ');
  }
  // A solution's badge has the looks of the days, but it stays empty with hints on another day.
  const badgeOf = (hints, onTime) => (hints ? (onTime ? 'beaten on-time' : '') : (onTime ? 'beaten hintless on-time starred' : 'beaten hintless'));
  const LOOK_TEXTS = {
    '': 'solved on another day with hints',
    beaten: 'solved',
    'beaten hintless': 'solved without hints',
    'beaten on-time': 'solved on the day',
    'beaten hintless on-time': 'solved on the day, and without hints',
    'beaten hintless on-time starred': 'solved on the day without hints',
  };

  // The stats and the days, without anything in them yet. They're as big as they're going to be, so nothing moves later.
  // A wave passes over them, from the corner. `--steps` is how far along each one is.
  function drawBlank() {
    const [stats, grid] = [$('history-stats'), $('history-month')];
    // The stats don't depend on the month. Drawing them again would start their wave over.
    if (!stats.classList.contains('loading')) {
      drawFigures(stats, { solved: 0, streak: 0, longest: 0, best: null });
      [0, 3.5, 1, 4.5].forEach((steps, i) => stats.children[i].style.setProperty('--steps', steps));
    }
    drawMonth(grid, historyMonth, () => '', openDay);
    [...grid.children].forEach((day, i) => day.style.setProperty('--steps', 2 + (i % 7) + Math.floor(i / 7)));
  }

  function drawProfile() {
    if (!hasProfile()) return; // If it's still on show, it's about to close, and shouldn't change on its way out.
    const { user } = Account;
    // Everything comes in at once, so it waits for the days too, even if they turn out not to load.
    if (!arrived && user && history && ['loaded', 'failed'].includes(months.get(historyMonth))) {
      arrived = true;
      motion.reveal(drawProfile);
      return;
    }
    const isWaiting = !arrived && !historyProblem;
    $('player-name').textContent = user ? user.displayName || user.email || 'Player' : 'Connecting…';
    $('player-status').textContent = !user ? '\u00a0' // keeps its line
      : historyProblem || months.get(historyMonth) === 'failed' ? 'Your history couldn’t be loaded.'
        : user.email || 'Signed in with Google';
    $('sign-out').hidden = !user;
    $('history').hidden = !arrived && !isWaiting;
    $('history-day').hidden = !arrived;
    if (!arrived) showDay(false);
    if (isWaiting) {
      showKey(false);
      drawBlank();
    }
    $('key-open').hidden = isWaiting; // There are no looks to explain yet.
    for (const id of ['history-stats', 'history-month']) $(id).classList.toggle('loading', isWaiting);
    $('history-month').inert = isWaiting;
    $('history-name').textContent = MONTHS[historyMonth];
    $('history-note').textContent = isWaiting ? 'Loading your history…' : 'Pick a day to see your solutions.';
    if (!arrived) return;
    drawFigures($('history-stats'), {
      solved: history.length, ...Store.streaks(new Set(history.map((result) => result.dateKey))), best: bestTime(history),
    });
    drawMonth($('history-month'), historyMonth, lookOf, openDay, (look) => LOOK_TEXTS[look]);
    drawDay();
  }

  // The account only has results for puzzles solved on their own day, without hints.
  function bestTime(records) {
    const times = records.map((record) => record.durationMs / 1000).filter((time) => time > 0);
    return times.length ? Math.min(...times) : null;
  }
  const resultsOf = (results, dayKey) => results.filter((result) => result.dateKey.slice(5) === dayKey);

  // --- A day in the profile -----------------------------------------------------------
  function pickDay(dayKey) {
    historyDay = dayKey;
    discoveries = solutions = null;
    solutionsProblem = false;
    shown = 0;
    // The calendar may already have its solutions, so that its page doesn't start out empty.
    if (months.get(historyMonth) === 'loaded') {
      discoveries = found.get(dayKey);
      describeDay();
    }
    drawDay();
    loadDay();
  }

  // Whatever is on show stays there until this is done, and if it doesn't work.
  async function loadDay() {
    const { user } = Account;
    const load = ++dayLoads;
    let records = null;
    try { records = await Account.solutions(historyDay); } catch (error) { console.warn('Couldn’t load solutions:', error); }
    if (load !== dayLoads || !historyDay || !user || Account.user?.uid !== user.uid) return;
    solutionsProblem = !records && !discoveries;
    discoveries = records ?? discoveries;
    if (records) found.set(historyDay, records); // The calendar may have older ones.
    describeDay();
    drawProfile();
  }

  // Stays on the same solution, even if others were added.
  function describeDay() {
    const owners = solutions?.[shown]?.owners;
    solutions = describe(historyDay, resultsOf(history, historyDay), discoveries ?? []);
    shown = Math.max(0, solutions.findIndex((solution) => solution.owners === owners));
  }

  // Puts together what the account has about each solution: when it was first found, and the days it was the result of.
  // The ones found on the day itself without hints come first.
  function describe(dayKey, results, discoveries) {
    const [month, day] = dayKey.split('-').map(Number);
    const all = listSolutions(month - 1, day);
    const boards = new Set([...results, ...discoveries].map((record) => record.board).filter(Boolean));
    return [...boards].map((board) => {
      const owners = Account.ownersOf(board);
      const wins = results.filter((result) => result.board === board);
      const found = discoveries.filter((record) => record.board === board);
      // A solution first found with hints stays that way, whatever comes after.
      const first = [...found, ...wins].sort((a, b) => savedAt(a) - savedAt(b))[0];
      const hints = first.hints ?? 0;
      return {
        number: all.indexOf(owners) + 1,
        owners,
        time: (hints ? null : bestTime([...wins, ...found.filter((record) => !record.hints)])) ?? (first.durationMs / 1000 || 0),
        hints,
        look: badgeOf(hints, wins.length > 0 || found.some(isOnTime)),
      };
    }).filter(({ number }) => number).sort((a, b) => b.look.includes('starred') - a.look.includes('starred'));
  }
  const savedAt = (record) => record.completedAt?.toMillis?.() ?? 0;
  // Older solutions only have the time they were saved.
  function solvedOn(record) {
    const saved = record.completedAt?.toDate?.();
    return record.solvedOn ?? (saved && Store.keyFor(saved));
  }
  const isOnTime = (record) => solvedOn(record) === record.dateKey;

  // The different solutions the account has for a day, as the piece on each square.
  async function foundFor(dayKey) {
    const [results, found] = await Promise.all([Account.results(), Account.solutions(dayKey)]);
    return new Set(describe(dayKey, resultsOf(results, dayKey), found).map(({ owners }) => owners));
  }

  // Has screen readers say something about the day, unless it's what they said last.
  function tell(text) {
    if ($('day-news').textContent !== text) $('day-news').textContent = text;
  }

  function drawDay() {
    for (const button of $('history-month').children) {
      const picked = button.dataset.day === historyDay;
      button.classList.toggle('current', picked);
      button.ariaPressed = picked;
    }
    if (!historyDay) return;
    const [month, day] = historyDay.split('-').map(Number);
    const total = countSolutions(month - 1, day);
    const results = resultsOf(history, historyDay);
    // Some old results don't say which solution they were, but they still have a time.
    const best = bestTime([...results, ...(discoveries ?? []).filter((record) => !record.hints)]);
    $('day-name').textContent = `${MONTHS[month - 1]} ${day}`;
    $('day-best').textContent = solutionsProblem ? '?' : !solutions ? '…' : best === null ? '—' : clockText(best);
    $('day-found').textContent = `${solutionsProblem ? '?' : solutions?.length ?? '…'} of ${total}`;
    $('day-bar').style.setProperty('--found', (solutions?.length ?? 0) / total);

    const solution = solutions?.[shown];
    $('day-solution').hidden = !solution;
    const news = !solutions ? 'Loading your solutions…'
      : solutionsProblem ? 'Your solutions couldn’t be loaded.'
        : solution ? '' : results.length ? 'You solved this, but the solution wasn’t saved.' : 'No solutions yet.';
    $('day-empty').hidden = !news;
    $('day-empty').textContent = news;
    if (!solution) tell(news);
    if (!solution) return;
    Board.draw($('day-board'), { month: month - 1, day, placements: locate(solution.owners) });
    $('day-number').textContent = `Solution ${solutionLabel(solution.number)}`;
    $('day-badge').className = `badge ${solution.look}`;
    $('day-badge').ariaLabel = LOOK_TEXTS[solution.look].replace('s', 'S');
    $('day-time').textContent = clockText(solution.time) + (solution.hints ? ` (${hintText(solution.hints)})` : '');
    const count = solutions.length;
    // The same for screen readers, in one go.
    tell([news, count > 1 && `${shown + 1} of ${count}.`, `Solution ${solutionLabel(solution.number)},`,
      `${$('day-time').textContent}.`, `${$('day-badge').ariaLabel}.`].filter(Boolean).join(' '));
    for (const id of ['solution-back', 'solution-next']) $(id).style.visibility = count > 1 ? '' : 'hidden';
    $('day-dots').replaceChildren();
    if (count > MOST_DOTS) $('day-dots').textContent = `${shown + 1} of ${count}`;
    else if (count > 1) solutions.forEach((_, i) => add($('day-dots'), 'span', i === shown ? 'current' : ''));
  }

  function turnSolution(by) {
    shown = (shown + by + solutions.length) % solutions.length;
    drawDay();
  }

  const turnHistory = (by) => {
    motion.turnMonth(by, () => {
      historyMonth = (historyMonth + by + 12) % 12;
      drawProfile();
    });
    loadMonth();
  };

  function drawAccount() {
    drawSaving();
    drawLogin();
    drawProfile();
    drawStats();
  }
  Account.onChange(() => {
    const owner = Account.user?.uid ?? null;
    if (owner !== historyOwner) {
      historyOwner = owner;
      history = discoveries = solutions = null;
      historyDay = '';
      historyProblem = false;
      arrived = false;
      signInProblem = '';
      found = new Map();
      months = new Map();
      if ($('profile').open) {
        loadHistory();
        loadMonth();
      }
    } else if ($('profile').open && Account.uploaded !== uploaded) {
      // A solve that was still being sent has arrived.
      loadHistory();
      loadMonth();
      if (historyDay) loadDay();
    }
    drawAccount();
    // Signing in leads to what the login was standing in for, and signing out leads back.
    if (hasProfile()) {
      if ($('login').open) openAfterLogin();
    } else if ($('profile').open) open();
    else if ($('stats').open) openStats();
  });

  for (const id of ['login-sign-in', 'saving-sign-in']) $(id).addEventListener('click', signIn);
  $('stats-profile').addEventListener('click', open);
  $('sign-out').addEventListener('click', () => Account.signOut());
  $('key-open').addEventListener('click', () => showKey(!keyShown));
  $('profile').addEventListener('click', leaveKey);
  $('profile').addEventListener('focusin', leaveKey);
  $('profile').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !keyShown) return;
    e.preventDefault(); // Only the key closes, and not the profile.
    showKey(false);
    $('key-open').focus();
  });
  $('history-back').addEventListener('click', () => turnHistory(-1));
  $('history-next').addEventListener('click', () => turnHistory(1));
  $('solution-back').addEventListener('click', () => turnSolution(-1));
  $('solution-next').addEventListener('click', () => turnSolution(1));
  $('day-back').addEventListener('click', closeDay);

  return { open, openStats, drawSaving, foundFor, forgetProblem: () => { signInProblem = ''; } };
}
