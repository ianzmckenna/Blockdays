// The calendar of solved days, which the profile and the library share, and the library of every puzzle.

// The days of a month, such as '12-22'. In a leap year, to include February 29.
const daysOf = (m) => Array.from({ length: new Date(2024, m + 1, 0).getDate() }, (_, i) => Store.keyFor(new Date(2024, m, i + 1)).slice(5));

// Fills in a month of day buttons, the same in any year. `lookOf` and `onPick` are given days
// such as '12-22'. The look is the button's classes, and `textOf` puts it in words.
// `today` and `playing` are the days to mark as those, if any.
function drawMonth(grid, m, { lookOf, onPick, textOf, today, playing }) {
  const { MONTHS } = Puzzle;
  const dayKeys = daysOf(m);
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
    const look = lookOf(dayKey);
    const button = grid.children[i];
    const isToday = dayKey === today;
    const isPlaying = dayKey === playing;
    button.className = look;
    button.classList.toggle('today', isToday);
    button.classList.toggle('playing', isPlaying);
    button.ariaLabel = [`${MONTHS[m]} ${i + 1}`, isToday && 'today', isPlaying && 'playing', look && textOf(look)].filter(Boolean).join(', ');
  }
}

// What the looks of a day mean, or of a solution's badge: see lookOf in createCalendar, and badgeOf in profile.js.
const LOOK_TEXTS = {
  '': 'solved on another day with hints',
  beaten: 'solved',
  'beaten hintless': 'solved without hints',
  'beaten on-time': 'solved on the day',
  'beaten hintless on-time': 'solved on the day, and without hints',
  'beaten hintless on-time starred': 'solved on the day without hints',
};

// --- What's known about a day ----------------------------------------------------------
const resultsOf = (results, dayKey) => results.filter((result) => result.dateKey.slice(5) === dayKey);
// Older solutions only have the time they were saved.
function solvedOn(record) {
  const saved = record.completedAt?.toDate?.();
  return record.solvedOn ?? (saved && Store.keyFor(saved));
}
const isOnTime = (record) => solvedOn(record) === record.dateKey;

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
  //   needsAccount = whether that dialog is only for players with an account. If so, its days are blank until they've loaded.
  //   note = what to say under the days, and problemNote for when they couldn't be loaded, if it's any different
  //   onPick = what to do with a picked day, such as '12-22'
  //   draw = draws what's around the calendar, if anything
  //   onHistory = what to do once `history` has loaded, before that's drawn, if anything
  let place = null;
  let month = 0;
  let history = null; // the account's result for each day, once loaded
  let historyProblem = false;
  let owner = null;
  let arrived = false; // whether this account's history has been on show
  let historyLoads = 0; // to tell the latest load from earlier ones that took longer
  let found = new Map(); // what the account has about the solutions found for each day, for the months loaded so far
  let months = new Map(); // 'loading', 'loaded', or 'failed' for each of those months
  let monthsUploaded = 0; // how many solves had been sent to the account when they were asked for
  let uploaded = 0; // how many solves had been sent to the account when the history was last asked for
  let keyShown = false;

  // This doesn't open the dialog itself.
  function open(nextPlace, firstMonth) {
    motion.stop();
    showKey(false);
    place = nextPlace;
    month = firstMonth;
    if (!arrived) historyProblem = false; // It's asked for again.
    $(place.parent).append($('calendar'));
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
    const load = ++historyLoads;
    uploaded = Account.uploaded;
    let results = null;
    try { results = await Account.results(); } catch (error) { console.warn('Couldn’t load history:', error); }
    if (load !== historyLoads || Account.user?.uid !== user.uid) return;
    historyProblem = !results;
    history = results ?? history;
    place.onHistory?.();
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
    const dayKeys = daysOf(asked);
    let loaded = null;
    try { loaded = await Promise.all(dayKeys.map(Account.solutions)); } catch (error) { console.warn('Couldn’t load the calendar:', error); }
    if (round !== months || Account.user?.uid !== user.uid) return;
    round.set(asked, loaded ? 'loaded' : 'failed');
    loaded?.forEach((records, i) => found.set(dayKeys[i], records));
    draw();
  }

  // Whether the days are blank for now.
  const isWaiting = () => Boolean(place.needsAccount) && Account.isSignedIn && !arrived && !historyProblem;
  // Without a connection from the start, it isn't known who's signed in, but the last time it was someone.
  const hasProblem = () => historyProblem || months.get(month) === 'failed' || (Account.state === 'failed' && Store.signedOut === false);

  // --- Drawing ------------------------------------------------------------------------
  // How a day looks, as classes: 'beaten' once it's solved, with 'hintless' and 'on-time' for each
  // that any solution was, and 'starred' if one was both.
  function lookOf(dayKey) {
    const records = (arrived ? found.get(dayKey) : resultsOf(Store.solves, dayKey)) ?? [];
    // The account only has results for puzzles solved on their own day, without hints.
    const isStarred = (arrived && resultsOf(history, dayKey).length > 0) || records.some((record) => !record.hints && isOnTime(record));
    if (isStarred) return 'beaten hintless on-time starred';
    if (!records.length) return '';
    return ['beaten', records.some((record) => !record.hints) && 'hintless', records.some(isOnTime) && 'on-time'].filter(Boolean).join(' ');
  }

  // Draws the rest of what's in the dialog too.
  function draw() {
    if (!place) return;
    if (place.needsAccount && !Account.isSignedIn) return; // If it's still on show, it's about to close, and shouldn't change on its way out.
    // Everything comes in at once, so it waits for the days too, even if they turn out not to load.
    if (!arrived && Account.user && history && ['loaded', 'failed'].includes(months.get(month))) {
      arrived = true;
      motion.reveal($(place.dialog), draw);
      return;
    }
    const hasLooks = arrived || !place.needsAccount;
    if (!hasLooks) showKey(false);
    $('key-open').hidden = !hasLooks; // There's nothing to explain yet.
    const grid = $('history-month');
    grid.classList.toggle('loading', isWaiting());
    grid.inert = isWaiting();
    $('history-name').textContent = MONTHS[month];
    $('history-note').textContent = isWaiting() ? 'Loading your history…' : (hasProblem() && place.problemNote) || place.note;
    drawMonth(grid, month, {
      lookOf: hasLooks ? lookOf : () => '',
      onPick: (dayKey) => place.onPick(dayKey),
      textOf: (look) => LOOK_TEXTS[look],
      today: hasLooks && Store.today().slice(5),
      playing: hasLooks && state.key.slice(5),
    });
    $('go-today').inert = !hasLooks || month === monthOfToday(); // It's only there in other months. This lets it fade.
    // How far along each day is in the wave that passes over them from the corner, along with the profile's stats.
    if (isWaiting()) [...grid.children].forEach((day, i) => day.style.setProperty('--steps', 2 + (i % 7) + Math.floor(i / 7)));
    place.draw?.();
  }

  // `by` is 1 if it's a later month, or -1 if it's an earlier one.
  function turnTo(nextMonth, by) {
    motion.turnMonth(by, () => {
      month = nextMonth;
      draw();
    });
    loadMonth();
  }
  const monthOfToday = () => Number(Store.today().slice(5, 7)) - 1;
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
    const isOpen = place && $(place.dialog).open;
    const nextOwner = Account.user?.uid ?? null;
    if (nextOwner !== owner) {
      owner = nextOwner;
      history = null;
      historyProblem = false;
      arrived = false;
      found = new Map();
      months = new Map();
      if (isOpen) load();
    } else if (isOpen && Account.uploaded !== uploaded) load(); // A solve that was still being sent has arrived.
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
    solutionsFor: (dayKey) => (months.get(Number(dayKey.slice(0, 2)) - 1) === 'loaded' ? found.get(dayKey) : null),
    setSolutions(dayKey, records) { found.set(dayKey, records); },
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
  const place = {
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
      calendar.open(place, state.month);
      dialogs.open('library');
    },
  };
}
