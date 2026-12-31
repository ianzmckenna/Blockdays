// The account screens: signing in, whether a solve was saved, the profile with its history, and the statistics.
// While nobody's signed in, the login takes the place of the profile and the statistics.
// Talking to the account itself is up to account.js.
// `calendar` is from calendars.js, and `motion` from profileMotion.js.
function createProfile(state, dialogs, calendar, motion) {
  const { MONTHS, countSolutions, listSolutions, locate } = Puzzle;
  const { $, add, clockText, solutionLabel, hintText, drawFigures } = Page;
  const badge = createBadge('day', 'profile', motion);
  const strip = createDayStrip(calendar, motion, turnDay);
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
      known: 'This solution is already in your account.',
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
  let profileDay = ''; // the day picked in the calendar, such as '12-22'
  let { uid } = SavedHistory; // whose account this is from, which may be known before it's connected
  let accountState = ''; // Account.state, when that last changed
  let solutions = null; // what the account has for that day, once loaded: { number, owners, time, hints, when, look }
  let solutionsProblem = false;
  let shown = 0; // which of them is on show
  let refresh = 0; // the timer to ask the account for that day again
  let opened = ''; // the day that was picked in the calendar, before going on to others from its page
  let scrolled = 0; // how far down the profile was then
  let counted = null; // the results that the stats on show are from, and the date they were on: { results, today }

  const host = {
    dialog: 'profile',
    parent: 'profile-content',
    needsAccount: true,
    note: 'Pick a day to see your solutions.',
    onPick: openDay,
    draw: drawProfile,
    onHistory() {
      followPlayer();
      if (!$('profile').open || !SavedHistory.results || !SavedHistory.solutionsFor(profileDay)) return;
      solutionsProblem = false;
      describeDay();
    },
  };

  function open() {
    signInProblem = '';
    if (!SavedHistory.isThere) {
      openLogin(open);
      return;
    }
    followPlayer();
    profileDay = '';
    showDay(false);
    calendar.open(host, state.month);
    dialogs.open('profile');
    placeLabels();
  }

  // What's here from another player goes away.
  function followPlayer() {
    if (SavedHistory.uid === uid) return;
    uid = SavedHistory.uid;
    solutions = null;
    solutionsProblem = false;
    profileDay = '';
    signInProblem = '';
    if (SavedHistory.isThere) showDay(false); // Or else it's about to close, and shouldn't change on its way out.
  }

  // The day takes the place of the rest of the profile.
  function showDay(value) {
    motion.stop();
    $('profile').classList.toggle('on-day', value);
    $('profile').setAttribute('aria-labelledby', value ? 'day-title' : 'profile-title');
  }

  function openDay(dayKey) {
    calendar.closeKey();
    badge.close();
    motion.stop();
    motion.turnPage(dayKey, true, () => {
      opened = dayKey;
      scrolled = $('profile').scrollTop;
      pickDay(dayKey);
      loadDay();
      showDay(true);
      $('profile').scrollTop = 0;
      $('day-title').focus({ preventScroll: true });
    });
  }
  const isOnDay = () => Boolean(profileDay) && $('profile').open && $('profile').classList.contains('on-day');
  // To the day that's this many days later, or earlier if it's negative.
  function turnDay(by) {
    if (!isOnDay()) return; // The strip can be let go of after the profile closed, or the player signed out.
    badge.close();
    motion.turnDay(by, () => {
      pickDay(Dates.near(profileDay, by));
      calendar.follow(profileDay);
      // Everything that's read counts, so a day is only asked for once the player stays on it. One that isn't here yet
      // may still come in with its month before that.
      refresh = setTimeout(() => { if (isOnDay()) loadDay(); }, 500);
      $('day-turned').textContent = $('day-title').ariaLabel; // for screen readers
    });
  }
  function closeDay() {
    badge.close();
    motion.stop(); // The copies can't have it halfway.
    motion.turnPage(profileDay, false, () => {
      showDay(false);
      $('profile').scrollTop = scrolled;
      const button = $('calendar-grid').querySelector('.current');
      if (profileDay !== opened) button?.scrollIntoView({ block: 'nearest' }); // It may be further up or down.
      button?.focus({ preventScroll: true });
    });
  }

  // The stats, without anything in them yet. They're as big as they're going to be, so nothing moves later.
  // A wave passes over them, from the corner, and on over the days. `--steps` is how far along each one is.
  function drawBlankStats() {
    const stats = $('profile-stats');
    if (stats.classList.contains('loading')) return; // Drawing them again would start their wave over.
    drawFigures(stats, { solved: 0, streak: 0, longest: 0, best: null });
    [0, 3.5, 1, 4.5].forEach((steps, i) => stats.children[i].style.setProperty('--steps', steps));
    counted = null;
    placeLabels();
  }
  // The calendar draws the profile for every month the player turns to, and these stay the same.
  function drawStatsOf(results) {
    const today = Dates.today();
    if (counted?.results === results && counted.today === today) return;
    counted = { results, today };
    drawFigures($('profile-stats'), {
      solved: results.length,
      ...Store.streaks(new Set(results.map((result) => result.dateKey))),
      best: Records.bestTime(results),
    });
    placeLabels();
  }
  // The labels go beside their numbers, on two lines if they have to. If one still doesn't fit, they all go under them.
  // That can only be measured while the profile is open.
  function placeLabels() {
    const stats = $('profile-stats');
    stats.classList.remove('stacked');
    const isTooWide = (card) => {
      const [box, label, number] = [card, ...card.children].map((element) => element.getBoundingClientRect());
      // Then there's less space after the label than before the number. Half a pixel is only from rounding.
      return box.right - label.right < number.left - box.left - 0.5;
    };
    stats.classList.toggle('stacked', [...stats.children].some(isTooWide));
  }

  function playerStatus() {
    const { player } = SavedHistory;
    if (!player) return NBSP; // keeps its line
    if (calendar.hasProblem) return 'Your history couldn’t be loaded.';
    return player.email || 'Signed in with Google';
  }

  // Everything but the calendar, which has this drawn along with itself.
  function drawProfile() {
    const { player, results } = SavedHistory;
    const { hasArrived, isWaiting } = calendar;
    $('player-name').textContent = player?.name ?? 'Connecting…';
    const status = playerStatus();
    $('player-status').textContent = status;
    $('player-status').classList.toggle('email', status === player?.email); // cut off rather than wrapped
    $('sign-out').hidden = !Account.user;
    $('profile-content').hidden = !hasArrived && !isWaiting;
    $('profile-day').hidden = !hasArrived;
    if (!hasArrived) showDay(false);
    if (isWaiting) drawBlankStats();
    $('profile-stats').classList.toggle('loading', isWaiting);
    if (!hasArrived) return;
    drawStatsOf(results);
    drawDay();
  }

  // --- A day in the profile -----------------------------------------------------------
  function pickDay(dayKey) {
    clearTimeout(refresh);
    for (const id of ['day-turned', 'day-news']) $(id).textContent = ''; // so that the same text is said again
    profileDay = dayKey;
    solutions = null;
    solutionsProblem = false;
    shown = 0;
    if (SavedHistory.solutionsFor(dayKey)) describeDay(); // Then its page doesn't start out empty.
    drawDay();
  }

  // Whatever is on show stays there until this is done, and if it doesn't work.
  async function loadDay() {
    const dayKey = profileDay;
    const isLoaded = await SavedHistory.loadDay(dayKey);
    if (isLoaded === null || dayKey !== profileDay || !SavedHistory.results) return;
    solutionsProblem = !SavedHistory.solutionsFor(dayKey);
    describeDay();
    calendar.draw();
  }

  // Stays on the same solution, even if others were added.
  function describeDay() {
    const owners = solutions?.[shown]?.owners;
    solutions = describe(profileDay);
    shown = Math.max(0, solutions.findIndex((solution) => solution.owners === owners));
  }

  // Puts together what the account has about each solution: when it was first found, and the days it was the result of.
  // Starred ones come first, then the rest, each in order of their numbers.
  function describe(dayKey) {
    const results = Records.onDay(SavedHistory.results, dayKey);
    const discovered = SavedHistory.solutionsFor(dayKey) ?? [];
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
        look: Records.lookOfSolution(hints, Records.wasOnTime(found, wins)),
      };
    }).filter(({ number }) => number).sort((a, b) => b.look.includes('starred') - a.look.includes('starred')
      || a.number - b.number);
  }
  const withoutHints = (records) => records.filter((record) => !record.hints);
  const savedAt = (record) => record.completedAt ?? 0;

  // The different solutions the account has for a day, as the piece on each square, or null if that hasn't loaded.
  function foundFor(dayKey) {
    if (!SavedHistory.results || !SavedHistory.solutionsFor(dayKey)) return null;
    return new Set(describe(dayKey).map(({ owners }) => owners));
  }

  // Has screen readers say something about the day, unless it's what they said last.
  function tell(text) {
    if ($('day-news').textContent !== text) $('day-news').textContent = text;
  }

  let drawnDay = ''; // the day that its page has now
  function drawDay() {
    for (const button of $('calendar-grid').children) {
      const picked = button.dataset.day === profileDay;
      button.classList.toggle('current', picked);
      button.ariaPressed = picked;
    }
    if (!profileDay) return;
    const isOnShow = drawnDay === profileDay && $('profile').classList.contains('on-day');
    if (isOnShow && motion.isPageMoving) {
      motion.oncePageStops(drawDay); // What has loaded meanwhile comes in once the page has.
      return;
    }
    const isArriving = isOnShow && solutions && $('day-about').classList.contains('loading');
    drawnDay = profileDay;
    if (isArriving) motion.revealDay(fillDay);
    else fillDay();
    motion.joinWave();
  }

  // Until the day's solutions have loaded, all of it is blank, with the same wave passing over it as in the profile.
  function fillDay() {
    const isLoading = !solutions;
    strip.draw(profileDay);
    const { month, day } = Dates.monthAndDay(profileDay);
    const total = countSolutions(month, day);
    const results = Records.onDay(SavedHistory.results, profileDay);
    $('day-title').textContent = MONTHS[month];
    $('day-title').ariaLabel = `${MONTHS[month]} ${day}`; // The strip shows which day it is, but only to those who see it.
    $('day-best').textContent = bestText(results);
    $('day-found').textContent = `${solutions?.length ?? 0} of ${total}`;
    $('day-found-bar').style.setProperty('--found', (solutions?.length ?? 0) / total);

    const solution = solutions?.[shown];
    const news = solutionNews(results);
    for (const id of ['day-cards', 'day-about']) $(id).classList.toggle('loading', isLoading);
    $('day-blank').hidden = !isLoading;
    $('day-solution').hidden = !solution;
    $('day-outline').hidden = isLoading || Boolean(solution);
    $('day-empty').hidden = isLoading || !news;
    $('day-empty').textContent = news;
    if (solution) drawSolution(solution, news);
    else tell(isLoading ? news : `No solutions yet. ${news}`); // as it says above the outline
  }

  function bestText(results) {
    if (!solutions) return '—';
    // Some old results don't say which solution they were, but they still have a time.
    const best = Records.bestTime([...results, ...withoutHints(SavedHistory.solutionsFor(profileDay) ?? [])]);
    return best === null ? '—' : clockText(best);
  }

  // What to say about the day's solutions, unless there's one to show and nothing went wrong.
  function solutionNews(results) {
    if (!solutions) return 'Loading your solutions…';
    if (solutionsProblem) return 'Your solutions couldn’t be loaded.';
    if (solutions.length) return '';
    if (results.length) return 'You solved this, but the solution wasn’t saved.';
    return 'Solve this day’s puzzle, and your solution will show up here.';
  }

  function drawSolution({ number, owners, time, hints, when, look }, news) {
    const count = solutions.length;
    const dateText = when.on ? Dates.shortTextOf(when.on) : '';
    const clock = when.at && Dates.clockOf(when.at);
    Board.draw($('day-board'), { ...Dates.monthAndDay(profileDay), placements: locate(owners) });
    $('day-solution-number').textContent = solutionLabel(number);
    const badgeText = badge.draw(look);
    $('day-solution-time').textContent = clockText(time);
    $('day-solution-hints').textContent = hintText(hints).replace('no', 'No');
    $('day-solution-date').textContent = dateText;
    $('day-solution-solved-at').textContent = dateText && (clock ? `Solved${NBSP}@ ${clock}` : 'Solved');
    // The same for screen readers, in one go.
    tell([
      news, count > 1 && `${shown + 1} of ${count}.`, `Solution ${solutionLabel(number)},`,
      `${clockText(time)}, ${hintText(hints)}.`,
      dateText && `Solved ${dateText}${clock ? ` at ${clock}` : ''}.`, `${badgeText}.`,
    ].filter(Boolean).join(' '));

    for (const id of ['day-solution-back', 'day-solution-next']) $(id).disabled = count < 2;
    $('day-dots').replaceChildren();
    if (count > MOST_DOTS) $('day-dots').textContent = `${shown + 1} of ${count}`;
    else if (count > 1) solutions.forEach((_, i) => add($('day-dots'), 'span', i === shown ? 'current' : ''));
  }

  function turnSolution(by) {
    badge.close();
    motion.stop();
    const from = solutions[shown];
    shown = (shown + by + solutions.length) % solutions.length;
    motion.turnSolution(by, locate(from.owners), locate(solutions[shown].owners), drawDay);
  }

  function drawAccount() {
    drawSaving();
    drawLogin();
    drawStats();
  }
  SavedHistory.onChange(() => {
    if ($('profile').open && !SavedHistory.isThere) open(); // which leads back to the login
  });
  Account.onChange(() => {
    followPlayer();
    if ($('profile').open && profileDay && Account.state !== accountState) {
      loadDay(); // The day was picked before it was connected.
    }
    accountState = Account.state;
    drawAccount();
    // Signing in leads to what the login was standing in for, and signing out leads back (see above for the profile).
    if (Account.isSignedIn) {
      if ($('login').open) openAfterLogin();
    } else if ($('stats').open) {
      openStats();
    }
  });

  for (const id of ['login-sign-in', 'saving-sign-in']) $(id).addEventListener('click', signIn);
  $('stats-profile').addEventListener('click', open);
  $('sign-out').addEventListener('click', () => Account.signOut());
  $('day-solution-back').addEventListener('click', () => turnSolution(-1));
  $('day-solution-next').addEventListener('click', () => turnSolution(1));
  $('day-previous').addEventListener('click', () => turnDay(-1));
  $('day-next').addEventListener('click', () => turnDay(1));
  listenForSwipes($('day-cards'), turnDay);
  listenForSwipes($('day-about'), (by) => { if (solutions?.length > 1) turnSolution(by); });
  $('day-back').addEventListener('click', closeDay);
  addEventListener('resize', placeLabels);

  return {
    open, openStats, drawSaving, foundFor,
    forgetProblem() { signInProblem = ''; },
  };
}
