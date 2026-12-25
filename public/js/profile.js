// The account screens: signing in, whether a solve was saved, the profile with its history, and the statistics.
// Talking to the account itself is up to account.js.
function createProfile(state, dialogs) {
  const { MONTHS, countSolutions, listSolutions, locate } = Puzzle;
  const { $, add, clockText, solutionLabel, hintText, drawFigures } = Page;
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

  // --- Statistics ---------------------------------------------------------------------
  // Nothing here yet but the door: it's going to have a leaderboard, for players with an account.
  function openStats() {
    signInProblem = '';
    drawStats();
    dialogs.open('stats');
  }
  function drawStats() {
    $('stats-lead').textContent = Account.user ? 'Coming soon.' : accountText('Sign in to see the statistics.');
    $('stats-sign-in').hidden = !canSignIn();
  }

  // --- Profile ------------------------------------------------------------------------
  let history = null; // the account's result for each day, once loaded
  let historyProblem = false;
  let historyMonth = 0;
  let historyDay = ''; // the day picked in the calendar, such as '12-22'
  let historyOwner = null;
  let solutions = null; // the ones found for that day, once loaded: { number, owners, time, hints, onTime }
  let solutionsProblem = false;
  let shown = 0; // which of them is on show

  function open() {
    signInProblem = '';
    historyMonth = state.month;
    showDay(false);
    drawProfile();
    dialogs.open('profile');
    loadHistory();
  }

  // On a small screen, the day takes the place of the rest of the profile. On a large one it's beside it.
  const showDay = (value) => $('profile').classList.toggle('on-day', value);

  async function loadHistory() {
    const { user } = Account;
    if (!user) return;
    let results = null;
    try { results = await Account.results(); } catch (error) { console.warn('Couldn’t load history:', error); }
    if (Account.user?.uid !== user.uid) return;
    historyProblem = !results;
    history = results ?? history;
    drawProfile();
    if (history) pickDay(historyDay || state.key.slice(5));
  }

  function drawProfile() {
    const { user } = Account;
    $('player-name').textContent = user ? user.displayName || user.email || 'Player' : 'Signed out';
    $('player-status').textContent = !user ? accountText('Sign in to keep your solves, streaks, and solutions.')
      : historyProblem ? 'Your history couldn’t be loaded.'
        : !history ? 'Loading your history…' : user.email || 'Signed in with Google';
    $('sign-in').hidden = !canSignIn();
    $('sign-out').hidden = !user;
    const hasHistory = Boolean(user && history);
    $('history').hidden = $('history-day').hidden = !hasHistory;
    $('profile').classList.toggle('wide', hasHistory);
    if (!hasHistory) {
      showDay(false);
      return;
    }
    drawFigures($('history-stats'), {
      solved: history.length, ...Store.streaks(new Set(history.map((result) => result.dateKey))), best: bestTime(history),
    });
    $('history-name').textContent = MONTHS[historyMonth];
    const solved = new Set(history.map((result) => result.dateKey.slice(5)));
    drawMonth($('history-month'), historyMonth, (dayKey) => (solved.has(dayKey) ? 'solved' : ''), (dayKey) => {
      showDay(true);
      $('day-back').focus();
      pickDay(dayKey);
    });
    drawDay();
  }

  // The account only has results for puzzles solved on their own day, without hints.
  const bestTime = (results) => fastest(results.map((result) => result.durationMs / 1000));
  function fastest(times) {
    const real = times.filter((time) => time > 0);
    return real.length ? Math.min(...real) : null;
  }
  const dayResults = () => history.filter((result) => result.dateKey.slice(5) === historyDay);

  // --- A day in the profile -----------------------------------------------------------
  async function pickDay(dayKey) {
    historyDay = dayKey;
    solutions = null;
    solutionsProblem = false;
    shown = 0;
    drawDay();
    const { user } = Account;
    let found = null;
    try { found = await Account.solutions(dayKey); } catch (error) { console.warn('Couldn’t load solutions:', error); }
    if (historyDay !== dayKey || Account.user?.uid !== user.uid) return;
    solutionsProblem = !found;
    solutions = describe(found ?? []);
    drawDay();
  }

  // Puts together what the account has about each solution: its first discovery, and the days it was the result of.
  // The ones found on the day itself come first.
  function describe(discoveries) {
    const [month, day] = historyDay.split('-').map(Number);
    const all = listSolutions(month - 1, day);
    const results = dayResults();
    const boards = new Set([...results, ...discoveries].map((record) => record.board).filter(Boolean));
    return [...boards].map((board) => {
      const owners = Account.ownersOf(board);
      const wins = results.filter((result) => result.board === board);
      const discovery = discoveries.find((record) => record.board === board);
      const hints = wins.length ? 0 : discovery.hints ?? 0;
      const foundOn = discovery?.completedAt?.toDate?.();
      return {
        number: all.indexOf(owners) + 1,
        owners,
        time: bestTime(discovery && !discovery.hints ? [...wins, discovery] : wins) ?? discovery.durationMs / 1000,
        hints,
        onTime: wins.length > 0 || (!hints && Boolean(foundOn) && Store.keyFor(foundOn) === discovery.dateKey),
      };
    }).filter(({ number }) => number).sort((a, b) => b.onTime - a.onTime);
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
    const best = fastest((solutions ?? []).filter(({ hints }) => !hints).map(({ time }) => time));
    $('day-name').textContent = `${MONTHS[month - 1]} ${day}`;
    $('day-best').textContent = solutionsProblem ? '?' : !solutions ? '…' : best === null ? '—' : clockText(best);
    $('day-found').textContent = `${solutionsProblem ? '?' : solutions?.length ?? '…'} of ${total}`;
    $('day-bar').style.setProperty('--found', (solutions?.length ?? 0) / total);

    const solution = solutions?.[shown];
    $('day-solution').hidden = !solution;
    $('day-empty').hidden = Boolean(solution);
    $('day-empty').textContent = !solutions ? 'Loading your solutions…'
      : solutionsProblem ? 'Your solutions couldn’t be loaded.' : 'No solutions yet.';
    if (!solution) return;
    Board.draw($('day-board'), { month: month - 1, day, placements: locate(solution.owners) });
    $('day-number').textContent = `Solution ${solutionLabel(solution.number)}`;
    $('day-badge').classList.toggle('earned', solution.onTime);
    $('day-badge').ariaLabel = solution.onTime ? 'Found on the day itself' : 'Not found on the day itself';
    $('day-badge-date').textContent = day;
    $('day-time').textContent = `${clockText(solution.time)} (${hintText(solution.hints)})`;
    const count = solutions.length;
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
    historyMonth = (historyMonth + by + 12) % 12;
    drawProfile();
  };

  function drawAccount() {
    drawSaving();
    drawProfile();
    drawStats();
  }
  Account.onChange(() => {
    const owner = Account.user?.uid ?? null;
    if (owner !== historyOwner) {
      historyOwner = owner;
      history = solutions = null;
      historyDay = '';
      historyProblem = false;
      signInProblem = '';
      if ($('profile').open) loadHistory();
    }
    drawAccount();
  });

  for (const id of ['sign-in', 'saving-sign-in', 'stats-sign-in']) $(id).addEventListener('click', signIn);
  $('sign-out').addEventListener('click', () => Account.signOut());
  $('history-back').addEventListener('click', () => turnHistory(-1));
  $('history-next').addEventListener('click', () => turnHistory(1));
  $('solution-back').addEventListener('click', () => turnSolution(-1));
  $('solution-next').addEventListener('click', () => turnSolution(1));
  $('day-back').addEventListener('click', () => {
    showDay(false);
    $('history-month').querySelector('.current')?.focus();
  });

  return { open, openStats, drawSaving, forgetProblem: () => { signInProblem = ''; } };
}
