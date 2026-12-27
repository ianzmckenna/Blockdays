// The account screens: signing in, whether a solve was saved, the profile with its history, and the statistics.
// While nobody's signed in, the login takes the place of the profile and the statistics.
// Talking to the account itself is up to account.js.
// `calendar` is from calendars.js, and `motion` from profileMotion.js.
function createProfile(state, dialogs, calendar, motion) {
  const { MONTHS, countSolutions, listSolutions, locate } = Puzzle;
  const { $, add, clockText, solutionLabel, hintText, drawFigures, drawBadge } = Page;
  const NBSP = '\u00a0'; // keeps words on the same line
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
      waiting: Account.state === 'ready'
        ? 'Sign in to keep this solve.'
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
    if (!Account.isSignedIn) {
      openLogin(openStats);
      return;
    }
    drawStats();
    dialogs.open('stats');
  }
  function drawStats() {
    if (!Account.isSignedIn) return; // As with the profile, it's about to close.
    $('stats-lead').textContent = Account.user ? 'Coming soon.' : 'Connecting…';
  }

  // --- Profile ------------------------------------------------------------------------
  let historyDay = ''; // the day picked in the calendar, such as '12-22'
  let uid = null; // whose account this is from
  let discoveries = null; // what the account has about the solutions found for that day, once loaded
  let solutions = null; // the same, put together with the results: { number, owners, time, hints, when, look }
  let solutionsProblem = false;
  let shown = 0; // which of them is on show
  let dayLoads = 0; // to tell the latest load from earlier ones that took longer
  let uploaded = 0; // how many solves had been sent to the account when the day was last asked for
  let scrolled = 0; // how far down the profile was when a day was picked

  const host = {
    dialog: 'profile',
    parent: 'history',
    needsAccount: true,
    note: 'Pick a day to see your solutions.',
    onPick: openDay,
    draw: drawProfile,
    onHistory() { if (discoveries) describeDay(); },
  };

  function open() {
    signInProblem = '';
    if (!Account.isSignedIn) {
      openLogin(open);
      return;
    }
    historyDay = '';
    showDay(false);
    calendar.open(host, state.month);
    dialogs.open('profile');
  }

  // The day takes the place of the rest of the profile.
  function showDay(value) {
    motion.stop();
    $('profile').classList.toggle('on-day', value);
    $('profile').setAttribute('aria-labelledby', value ? 'day-name' : 'profile-title');
  }

  function openDay(dayKey) {
    calendar.closeKey();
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

  // The stats, without anything in them yet. They're as big as they're going to be, so nothing moves later.
  // A wave passes over them, from the corner, and on over the days. `--steps` is how far along each one is.
  function drawBlankStats() {
    const stats = $('history-stats');
    if (stats.classList.contains('loading')) return; // Drawing them again would start their wave over.
    drawFigures(stats, { solved: 0, streak: 0, longest: 0, best: null });
    [0, 3.5, 1, 4.5].forEach((steps, i) => stats.children[i].style.setProperty('--steps', steps));
  }

  function playerStatus() {
    const { user } = Account;
    if (!user) return NBSP; // keeps its line
    if (calendar.hasProblem) return 'Your history couldn’t be loaded.';
    return user.email || 'Signed in with Google';
  }

  // Everything but the calendar, which has this drawn along with itself.
  function drawProfile() {
    const { user } = Account;
    const { history, hasArrived, isWaiting } = calendar;
    $('player-name').textContent = user ? user.displayName || user.email || 'Player' : 'Connecting…';
    $('player-status').textContent = playerStatus();
    $('sign-out').hidden = !user;
    $('history').hidden = !hasArrived && !isWaiting;
    $('history-day').hidden = !hasArrived;
    if (!hasArrived) showDay(false);
    if (isWaiting) drawBlankStats();
    $('history-stats').classList.toggle('loading', isWaiting);
    if (!hasArrived) return;
    drawFigures($('history-stats'), {
      solved: history.length,
      ...Store.streaks(new Set(history.map((result) => result.dateKey))),
      best: Records.bestTime(history),
    });
    drawDay();
  }

  // --- A day in the profile -----------------------------------------------------------
  function pickDay(dayKey) {
    historyDay = dayKey;
    solutions = null;
    solutionsProblem = false;
    shown = 0;
    // The calendar may already have its solutions, so that its page doesn't start out empty.
    discoveries = calendar.solutionsFor(dayKey);
    if (discoveries) describeDay();
    drawDay();
    loadDay();
  }

  // Whatever is on show stays there until this is done, and if it doesn't work.
  async function loadDay() {
    const { user } = Account;
    const thisLoad = ++dayLoads;
    uploaded = Account.uploaded;
    let records = null;
    try {
      records = await Account.solutions(historyDay);
    } catch (error) {
      console.warn('Couldn’t load solutions:', error);
    }
    if (thisLoad !== dayLoads || !historyDay || !user || Account.user?.uid !== user.uid) return;
    solutionsProblem = !records && !discoveries;
    discoveries = records ?? discoveries;
    if (records) calendar.setSolutions(historyDay, records); // The calendar may have older ones.
    describeDay();
    calendar.draw();
  }

  // Stays on the same solution, even if others were added.
  function describeDay() {
    const owners = solutions?.[shown]?.owners;
    solutions = describe(historyDay, Records.onDay(calendar.history, historyDay), discoveries ?? []);
    shown = Math.max(0, solutions.findIndex((solution) => solution.owners === owners));
  }

  // Puts together what the account has about each solution: when it was first found, and the days it was the result of.
  // The ones found on the day itself without hints come first.
  function describe(dayKey, results, discovered) {
    const { month, day } = Dates.monthAndDay(dayKey);
    const all = listSolutions(month, day);
    const boards = new Set([...results, ...discovered].map((record) => record.board).filter(Boolean));
    return [...boards].map((board) => {
      const owners = Account.ownersOf(board);
      const wins = results.filter((result) => result.board === board);
      const found = discovered.filter((record) => record.board === board);
      // A solution first found with hints stays that way, whatever comes after.
      const first = [...found, ...wins].sort((a, b) => savedAt(a) - savedAt(b))[0];
      const hints = first.hints ?? 0;
      const best = hints ? null : Records.bestTime([...wins, ...withoutHints(found)]);
      return {
        number: all.indexOf(owners) + 1,
        owners,
        time: best ?? (first.durationMs / 1000 || 0),
        hints,
        when: Records.whenSolved(first, wins.includes(first)),
        look: Records.lookOfSolution(hints, wins.length > 0 || found.some(Records.isOnTime)),
      };
    }).filter(({ number }) => number).sort((a, b) => b.look.includes('starred') - a.look.includes('starred'));
  }
  const withoutHints = (records) => records.filter((record) => !record.hints);
  const savedAt = (record) => record.completedAt?.toMillis?.() ?? 0;

  // The different solutions the account has for a day, as the piece on each square.
  async function foundFor(dayKey) {
    const [results, found] = await Promise.all([Account.results(), Account.solutions(dayKey)]);
    return new Set(describe(dayKey, Records.onDay(results, dayKey), found).map(({ owners }) => owners));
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
    const { month, day } = Dates.monthAndDay(historyDay);
    const total = countSolutions(month, day);
    const results = Records.onDay(calendar.history, historyDay);
    $('day-name-text').textContent = `${MONTHS[month]} ${day}`;
    $('day-name-text').dataset.short = `${MONTHS[month].slice(0, 3)} ${day}`; // for when that doesn't fit: see style.css
    $('day-best').textContent = bestText(results);
    $('day-found').textContent = `${solutionsProblem ? '?' : solutions?.length ?? '…'} of ${total}`;
    $('day-bar').style.setProperty('--found', (solutions?.length ?? 0) / total);

    const solution = solutions?.[shown];
    const news = solutionNews(results);
    $('day-solution').hidden = !solution;
    $('day-empty').hidden = !news;
    $('day-empty').textContent = news;
    if (solution) drawSolution(solution, news);
    else tell(news);
  }

  function bestText(results) {
    if (solutionsProblem) return '?';
    if (!solutions) return '…';
    // Some old results don't say which solution they were, but they still have a time.
    const best = Records.bestTime([...results, ...withoutHints(discoveries ?? [])]);
    return best === null ? '—' : clockText(best);
  }

  // What to say about the day's solutions, unless there's one to show and nothing went wrong.
  function solutionNews(results) {
    if (!solutions) return 'Loading your solutions…';
    if (solutionsProblem) return 'Your solutions couldn’t be loaded.';
    if (solutions.length) return '';
    return results.length ? 'You solved this, but the solution wasn’t saved.' : 'No solutions yet.';
  }

  function drawSolution({ number, owners, time, hints, when, look }, news) {
    const count = solutions.length;
    const dateText = when.on ? Dates.shortTextOf(when.on) : '';
    const clock = when.at && Dates.clockOf(when.at);
    Board.draw($('day-board'), { ...Dates.monthAndDay(historyDay), placements: locate(owners) });
    $('day-number').textContent = solutionLabel(number);
    const badgeText = drawBadge($('day-badge'), look);
    $('day-time').textContent = clockText(time);
    $('day-hints').textContent = hintText(hints).replace('no', 'No');
    $('day-date').textContent = dateText;
    $('day-solved').textContent = dateText && (clock ? `Solved${NBSP}@ ${clock}` : 'Solved');
    // The same for screen readers, in one go.
    tell([
      news, count > 1 && `${shown + 1} of ${count}.`, `Solution ${solutionLabel(number)},`,
      `${clockText(time)}, ${hintText(hints)}.`,
      dateText && `Solved ${dateText}${clock ? ` at ${clock}` : ''}.`, `${badgeText}.`,
    ].filter(Boolean).join(' '));

    for (const id of ['solution-back', 'solution-next']) $(id).disabled = count < 2;
    $('day-dots').replaceChildren();
    if (count > MOST_DOTS) $('day-dots').textContent = `${shown + 1} of ${count}`;
    else if (count > 1) solutions.forEach((_, i) => add($('day-dots'), 'span', i === shown ? 'current' : ''));
  }

  function turnSolution(by) {
    const from = solutions[shown];
    shown = (shown + by + solutions.length) % solutions.length;
    motion.turnSolution(by, locate(from.owners), locate(solutions[shown].owners), drawDay);
  }

  function drawAccount() {
    drawSaving();
    drawLogin();
    drawStats();
  }
  Account.onChange(() => {
    const nextUid = Account.user?.uid ?? null;
    if (nextUid !== uid) {
      uid = nextUid;
      discoveries = null;
      solutions = null;
      historyDay = '';
      signInProblem = '';
    } else if ($('profile').open && historyDay && Account.uploaded !== uploaded) {
      loadDay(); // A solve that was still being sent has arrived.
    }
    drawAccount();
    // Signing in leads to what the login was standing in for, and signing out leads back.
    if (Account.isSignedIn) {
      if ($('login').open) openAfterLogin();
    } else if ($('profile').open) {
      open();
    } else if ($('stats').open) {
      openStats();
    }
  });

  for (const id of ['login-sign-in', 'saving-sign-in']) $(id).addEventListener('click', signIn);
  $('stats-profile').addEventListener('click', open);
  $('sign-out').addEventListener('click', () => Account.signOut());
  $('solution-back').addEventListener('click', () => turnSolution(-1));
  $('solution-next').addEventListener('click', () => turnSolution(1));
  $('day-back').addEventListener('click', closeDay);

  return {
    open, openStats, drawSaving, foundFor,
    forgetProblem() { signInProblem = ''; },
  };
}
