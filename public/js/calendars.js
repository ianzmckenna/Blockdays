// The calendar of solved days, which the profile and the library share, and the library of every puzzle.

// Fills in a month of day buttons, the same in any year. `lookOf` and `onPick` are given days
// such as '12-22'. The look is the button's classes, and `textOf` puts it in words.
// `today` and `playing` are the days to mark as those, if any.
function drawMonth(grid, month, { lookOf, onPick, textOf, today, playing }) {
  const { MONTHS } = Puzzle;
  const dayKeys = Dates.daysOf(month);
  // The same month keeps its buttons, and so the player's place, and any animation they're in. Days that are still
  // turning up keep them for another month too, since that's quicker: see turnMonth in profileMotion.js.
  if (grid.children[0]?.dataset.day !== dayKeys[0]) {
    if (!grid.classList.contains('turning')) grid.replaceChildren();
    while (grid.children.length > dayKeys.length) grid.children[grid.children.length - 1].remove();
    for (const [i, dayKey] of dayKeys.entries()) {
      let button = grid.children[i];
      if (!button) {
        button = Page.add(grid, 'button');
        Page.add(button, 'span', '', i + 1); // which today's circle goes around
        button.addEventListener('click', () => onPick(button.dataset.day));
      }
      button.dataset.day = dayKey;
    }
  }
  for (const [i, dayKey] of dayKeys.entries()) {
    const button = grid.children[i];
    const look = lookOf(dayKey);
    const isToday = dayKey === today;
    const isPlaying = dayKey === playing;
    button.className = look;
    button.classList.toggle('today', isToday);
    button.classList.toggle('playing', isPlaying);
    button.ariaLabel = [
      `${MONTHS[month]} ${i + 1}`, isToday && 'today', isPlaying && 'playing', look && textOf(look),
    ].filter(Boolean).join(', ');
  }
}

// --- The calendar -----------------------------------------------------------------------
// There's only one calendar, which moves into the profile or the library when that opens. It has the days that the
// player's account says are solved, or while nobody's signed in, the ones solved in this tab.
// The library also looks that way until the account's days have loaded.
// `state` is the game's, from game.js, and `motion` is from profileMotion.js.
function createCalendar(state, motion) {
  const { MONTHS } = Puzzle;
  const { $ } = Page;

  // Where it is, as given to `open`:
  //   dialog, parent = the ids of the dialog, and of the element in it that the calendar goes into
  //   needsAccount = whether that dialog is only for players with an account. If so, its days are blank until loaded.
  //   note = what to say under the days, and problemNote for when they couldn't be loaded, if it's any different
  //   onPick = what to do with a picked day, such as '12-22'
  //   draw = draws what's around the calendar, if anything
  //   onHistory = what to do once `history` has loaded, before that's drawn, if anything
  let host = null;
  let month = 0;
  let history = null; // the account's result for each day, once loaded
  let historyProblem = false;
  let uid = null; // whose account all of this is from
  let arrived = false; // whether this account's history has been on show
  let historyLoads = 0; // to tell the latest load from earlier ones that took longer
  let found = new Map(); // what the account has about the solutions found for each day, for the months loaded so far
  let months = new Map(); // 'loading', 'loaded', or 'failed' for each of those months
  let monthsUploaded = 0; // how many solves had been sent to the account when they were asked for
  let uploaded = 0; // how many solves had been sent to the account when the history was last asked for
  let keyShown = false;

  // This doesn't open the dialog itself.
  function open(nextHost, firstMonth) {
    motion.stop();
    showKey(false);
    host = nextHost;
    month = firstMonth;
    if (!arrived) historyProblem = false; // It's asked for again.
    $(host.parent).append($('calendar'));
    $('history-month').replaceChildren(); // The days start over, without anything the other dialog did to them.
    draw();
    load();
  }

  // --- Loading ------------------------------------------------------------------------
  function load() {
    loadHistory();
    loadMonth();
  }

  async function loadHistory() {
    const { user } = Account;
    if (!user) return;
    const thisLoad = ++historyLoads;
    uploaded = Account.uploaded;
    let results = null;
    try {
      results = await Account.results();
    } catch (error) {
      console.warn('Couldn’t load history:', error);
    }
    if (thisLoad !== historyLoads || Account.user?.uid !== user.uid) return;
    historyProblem = !results;
    history = results ?? history;
    host.onHistory?.();
    draw();
  }

  // The solutions for each day of the month on show. They're saved by day, so there's no asking
  // for them all at once. A month is only asked for again after solves were sent, or if it didn't work.
  async function loadMonth() {
    const { user } = Account;
    if (!user) return;
    if (monthsUploaded !== Account.uploaded) months = new Map();
    monthsUploaded = Account.uploaded;
    const round = months;
    const asked = month;
    if (['loading', 'loaded'].includes(round.get(asked))) return;
    round.set(asked, 'loading');
    const dayKeys = Dates.daysOf(asked);
    let loaded = null;
    try {
      loaded = await Promise.all(dayKeys.map(Account.solutions));
    } catch (error) {
      console.warn('Couldn’t load the calendar:', error);
    }
    if (round !== months || Account.user?.uid !== user.uid) return;
    round.set(asked, loaded ? 'loaded' : 'failed');
    loaded?.forEach((records, i) => found.set(dayKeys[i], records));
    draw();
  }

  // Whether the days are blank for now.
  const isWaiting = () => Boolean(host.needsAccount) && Account.isSignedIn && !arrived && !historyProblem;
  // Without a connection from the start, it isn't known who's signed in, but the last time it was someone.
  const isUnreachable = () => Account.state === 'failed' && Store.signedOut === false;
  const hasProblem = () => historyProblem || months.get(month) === 'failed' || isUnreachable();

  // --- Drawing ------------------------------------------------------------------------
  function lookOf(dayKey) {
    if (!arrived) return Records.lookOfDay(Records.onDay(Store.solves, dayKey), false);
    return Records.lookOfDay(found.get(dayKey) ?? [], Records.onDay(history, dayKey).length > 0);
  }
  function noteNow() {
    if (isWaiting()) return 'Loading your history…';
    return (hasProblem() && host.problemNote) || host.note;
  }

  // Draws the rest of what's in the dialog too.
  function draw() {
    if (!host) return;
    // If it's still on show, it's about to close, and shouldn't change on its way out.
    if (host.needsAccount && !Account.isSignedIn) return;
    // Everything comes in at once, so it waits for the days too, even if they turn out not to load.
    if (!arrived && Account.user && history && ['loaded', 'failed'].includes(months.get(month))) {
      arrived = true;
      motion.reveal($(host.dialog), draw);
      return;
    }
    const hasLooks = arrived || !host.needsAccount;
    if (!hasLooks) showKey(false);
    $('key-open').hidden = !hasLooks; // There's nothing to explain yet.
    const grid = $('history-month');
    grid.classList.toggle('loading', isWaiting());
    grid.inert = isWaiting();
    $('history-name').textContent = MONTHS[month];
    $('history-note').textContent = noteNow();
    drawMonth(grid, month, {
      lookOf: hasLooks ? lookOf : () => '',
      onPick: (dayKey) => host.onPick(dayKey),
      textOf: (look) => Records.LOOK_TEXTS[look],
      today: hasLooks && Dates.dayOf(Dates.today()),
      playing: hasLooks && Dates.dayOf(state.key),
    });
    $('go-today').inert = !hasLooks || month === monthOfToday(); // It's only there in other months. This lets it fade.

    // How far along each day is in the wave that passes over them from the corner, along with the profile's stats.
    if (isWaiting()) {
      [...grid.children].forEach((day, i) => day.style.setProperty('--steps', 2 + (i % 7) + Math.floor(i / 7)));
    }
    host.draw?.();
  }

  // `by` is 1 if it's a later month, or -1 if it's an earlier one.
  function turnTo(nextMonth, by) {
    motion.turnMonth(by, () => {
      month = nextMonth;
      draw();
    });
    loadMonth();
  }
  const monthOf = (dayKey) => Dates.monthAndDay(dayKey).month;
  const monthOfToday = () => monthOf(Dates.dayOf(Dates.today()));
  // Goes the shorter way around the year.
  function goToToday() {
    const next = monthOfToday();
    turnTo(next, (next - month + 12) % 12 <= 6 ? 1 : -1);
    $('history-month').querySelector('.today').focus({ preventScroll: true }); // The button is gone now.
  }

  // What the looks of the days mean. It closes once the player goes on to something else.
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

  Account.onChange(() => {
    const isOpen = host && $(host.dialog).open;
    const nextUid = Account.user?.uid ?? null;
    if (nextUid !== uid) {
      uid = nextUid;
      history = null;
      historyProblem = false;
      arrived = false;
      found = new Map();
      months = new Map();
      if (isOpen) load();
    } else if (isOpen && Account.uploaded !== uploaded) {
      load(); // A solve that was still being sent has arrived.
    }
    draw();
  });

  $('history-back').addEventListener('click', () => turnTo((month + 11) % 12, -1));
  $('history-next').addEventListener('click', () => turnTo((month + 1) % 12, 1));
  $('go-today').addEventListener('click', goToToday);
  $('key-open').addEventListener('click', () => showKey(!keyShown));
  for (const id of ['profile', 'library']) {
    $(id).addEventListener('click', leaveKey);
    $(id).addEventListener('focusin', leaveKey);
    $(id).addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !keyShown) return;
      e.preventDefault(); // Only the key closes, and not the dialog.
      showKey(false);
      $('key-open').focus();
    });
  }

  return {
    open, draw,
    closeKey: () => showKey(false),
    // What the account has about a day's solutions, or null if its month hasn't loaded.
    solutionsFor: (dayKey) => (months.get(monthOf(dayKey)) === 'loaded' ? found.get(dayKey) : null),
    setSolutions: (dayKey, records) => found.set(dayKey, records),
    get history() { return history; },
    get hasArrived() { return arrived; },
    get isWaiting() { return isWaiting(); },
    get hasProblem() { return hasProblem(); },
  };
}

// --- The library ------------------------------------------------------------------------
// `play` opens the puzzle for a date such as '2026-12-22'.
function createLibrary(state, dialogs, calendar, play) {
  const { $ } = Page;
  const host = {
    dialog: 'library',
    parent: 'library',
    note: 'Pick a day to play its puzzle.',
    problemNote: 'Your history couldn’t be loaded, but you can still pick a day to play.',
    onPick(dayKey) {
      $('library').close();
      play(Store.lastDate(dayKey));
    },
  };
  return {
    open() {
      calendar.open(host, state.month);
      dialogs.open('library');
    },
  };
}
