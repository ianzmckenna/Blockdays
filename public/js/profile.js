// The account screens: signing in, whether a solve was saved, and the profile with its history.
// Talking to the account itself is up to account.js.
function createProfile(state, dialogs) {
  const { MONTHS, countSolutions } = Puzzle;
  const { $, add, clockText, drawFigures } = Page;

  // --- Signing in and saving ----------------------------------------------------------
  let signInProblem = '';
  async function signIn() {
    signInProblem = '';
    drawAccount();
    signInProblem = await Account.signIn();
    drawAccount();
  }

  // Whether the solve on show in the statistics made it to the player's account.
  function drawSaving() {
    const status = state.game.done ? Account.status(state.key) : null;
    const usedHints = state.game.done && state.game.hints > 0 && Account.user;
    $('saving').hidden = !status && !usedHints;
    const what = status?.daily ? 'time' : 'solution';
    $('saving-status').textContent = signInProblem || (usedHints ? 'Solves with hints aren’t saved to your account.' : {
      saving: 'Saving…',
      saved: status?.daily ? 'Saved to your history.' : 'Solution saved to your account.',
      known: status?.daily ? 'Your first time today is already saved.' : 'This solution is already in your account.',
      failed: `Your ${what} is saved on this device. It’ll be sent to your account next time you open the game.`,
      waiting: Account.state === 'ready' ? `Sign in to save this ${what} to your account.` : `Your ${what} is saved on this device.`,
    }[status?.state] ?? '');
    $('saving-sign-in').hidden = usedHints || status?.state !== 'waiting' || Account.state !== 'ready';
  }

  // --- Profile ------------------------------------------------------------------------
  let history = null; // the account's result for each day, once loaded
  let historyProblem = false;
  let historyMonth = 0;
  let historyDay = null; // the day picked in the calendar, such as '12-22'
  let historyFound = null; // how many solutions the account has for it, once loaded
  let historyOwner = null;

  function open() {
    signInProblem = '';
    historyMonth = state.month;
    historyDay = null;
    drawProfile();
    dialogs.open('profile');
    loadHistory();
  }

  async function loadHistory() {
    const { user } = Account;
    if (!user) return;
    let results = null;
    try { results = await Account.results(); } catch (error) { console.warn('Couldn’t load history:', error); }
    if (Account.user?.uid !== user.uid) return;
    historyProblem = !results;
    history = results ?? history;
    drawProfile();
  }

  function drawProfile() {
    const { user } = Account;
    $('player-name').textContent = user ? user.displayName || user.email || 'Player' : 'Signed out';
    $('player-status').textContent = signInProblem || {
      unsupported: 'To sign in, open the game from a web address instead of a file.',
      loading: 'Connecting…',
      failed: 'Couldn’t connect. Check your connection, then refresh.',
      ready: !user ? 'Sign in to save your solves.'
        : historyProblem ? 'Your history couldn’t be loaded.'
          : !history ? 'Loading your history…' : user.email || 'Signed in with Google',
    }[Account.state];
    $('sign-in').hidden = Account.state !== 'ready' || !!user;
    $('sign-out').hidden = !user;
    $('history').hidden = !user || !history;
    if ($('history').hidden) return;

    const times = history.map((result) => result.durationMs / 1000).filter((time) => time > 0);
    drawFigures($('history-stats'), {
      solved: history.length, ...Store.streaks(new Set(history.map((result) => result.dateKey))),
    }, 'Best time', times.length ? Math.min(...times) : null);

    $('history-name').textContent = MONTHS[historyMonth];
    const solved = new Set(history.map((result) => result.dateKey.slice(5)));
    drawMonth($('history-month'), historyMonth, (dayKey) => (solved.has(dayKey) ? 'solved' : ''),
      (dayKey) => pickDay(historyDay === dayKey ? null : dayKey));
    drawDay();
  }

  function drawDay() {
    for (const button of $('history-month').children) {
      const picked = button.dataset.day === historyDay;
      button.classList.toggle('current', picked);
      button.ariaPressed = picked;
    }
    $('history-day').replaceChildren();
    if (!historyDay) {
      add($('history-day'), 'p', 'caption', 'Pick a day to see your times and solutions.');
      return;
    }
    const [m, d] = historyDay.split('-').map(Number);
    const total = countSolutions(m - 1, d);
    const heading = add($('history-day'), 'div', 'day-heading');
    add(heading, 'strong', '', `${MONTHS[m - 1]} ${d}`);
    add(heading, 'p', '', historyFound === null ? 'Solutions found: …' : `Solutions found: ${historyFound} of ${total}`);
    const results = dayResults();
    for (const { dateKey, durationMs } of results) add($('history-day'), 'p', '', `${dateKey.slice(0, 4)}: ${clockText(durationMs / 1000)}`);
    if (!results.length) add($('history-day'), 'p', 'caption', 'Solve this puzzle on its own day to save your time.');
  }
  const dayResults = () => history.filter((result) => result.dateKey.slice(5) === historyDay);

  async function pickDay(dayKey) {
    historyDay = dayKey;
    historyFound = null;
    drawDay();
    if (!dayKey) return;
    const { user } = Account;
    let solutions = null;
    try { solutions = await Account.solutions(dayKey); } catch (error) { console.warn('Couldn’t load solutions:', error); }
    if (historyDay !== dayKey || Account.user?.uid !== user.uid) return;
    historyFound = solutions ? new Set([...dayResults(), ...solutions].map((s) => s.board).filter(Boolean)).size : '?';
    drawDay();
  }

  const turnHistory = (by) => {
    historyMonth = (historyMonth + by + 12) % 12;
    historyDay = null;
    drawProfile();
  };

  function drawAccount() {
    drawSaving();
    drawProfile();
  }
  Account.onChange(() => {
    const owner = Account.user?.uid ?? null;
    if (owner !== historyOwner) {
      historyOwner = owner;
      history = historyDay = null;
      historyProblem = false;
      signInProblem = '';
      if ($('profile').open) loadHistory();
    }
    drawAccount();
  });

  for (const id of ['sign-in', 'saving-sign-in']) $(id).addEventListener('click', signIn);
  $('sign-out').addEventListener('click', () => Account.signOut());
  $('history-back').addEventListener('click', () => turnHistory(-1));
  $('history-next').addEventListener('click', () => turnHistory(1));

  return { open, drawSaving, forgetProblem: () => { signInProblem = ''; } };
}
