// The calendar of solved days, which the profile and the archive share, and the archive of every puzzle.

// Gives a day's button its look, and says in words what it shows. `marks` are `today` and `playing`, as for a month.
function drawDayButton(button, look, textOf, marks) {
  const dayKey = button.dataset.day;
  const { month, day } = Dates.monthAndDay(dayKey);
  const isToday = dayKey === marks.today;
  const isPlaying = dayKey === marks.playing;
  button.className = look;
  button.classList.toggle('today', isToday);
  button.classList.toggle('playing', isPlaying);
  button.ariaLabel = [
    `${Puzzle.MONTHS[month]} ${day}`, isToday && 'today', isPlaying && 'playing', look && textOf(look),
  ].filter(Boolean).join(', ');
}

// Fills in a month of day buttons, the same in any year. `lookOf` and `onPick` are given days
// such as '12-22'. The look is the button's classes, and `textOf` puts it in words.
// `today` and `playing` are the days to mark as those, if any.
function drawMonth(grid, month, { lookOf, onPick, textOf, today, playing }) {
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
  dayKeys.forEach((dayKey, i) => drawDayButton(grid.children[i], lookOf(dayKey), textOf, { today, playing }));
}

// --- The calendar -----------------------------------------------------------------------
// There's only one calendar, which moves into the profile or the archive when that opens. It has the days that the
// player's account says are solved, or while nobody's signed in, the ones solved in this tab.
// The archive also looks that way until the account's days have loaded.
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
  //   onHistory = what to do once more of the history has loaded, before that's drawn, if anything
  let host = null;
  let month = 0;
  let uid = null; // whose history it shows
  let connected = null; // whose account it's connected to
  let arrived = false; // whether this account's history has been on show

  // What the looks of the days mean.
  const key = createBubble($('key-open'), $('month-key'), ['profile', 'archive'], motion, $('month-looks'));

  // This doesn't open the dialog itself.
  function open(nextHost, firstMonth) {
    motion.stop();
    key.close();
    host = nextHost;
    month = firstMonth;
    $(host.parent).append($('calendar'));
    $('calendar-grid').replaceChildren(); // The days start over, without anything the other dialog did to them.
    SavedHistory.loadResults();
    loadMonths();
    draw();
  }

  // --- Loading ------------------------------------------------------------------------
  // The month on show, even if it's here already, since it may have solves from another device by now. The ones on
  // either side only if they aren't here, so that they usually are by the time the player turns to them.
  async function loadMonths() {
    const asked = month;
    await SavedHistory.loadMonth(asked);
    if (asked !== month || !$(host.dialog).open || SavedHistory.hasFailed(asked)) return;
    for (const next of [(asked + 1) % 12, (asked + 11) % 12]) {
      if (!SavedHistory.hasMonth(next)) SavedHistory.loadMonth(next);
    }
  }

  // Whether the days are blank for now.
  const isWaiting = () => (
    Boolean(host.needsAccount) && SavedHistory.isThere && !arrived && !SavedHistory.resultsProblem);
  // Without a connection from the start, it isn't known who's signed in, but the last time it was someone.
  const isUnreachable = () => Account.state === 'failed' && Store.signedOut === false;
  const hasProblem = () => SavedHistory.resultsProblem || isUnreachable()
    || (Boolean(Account.user) && SavedHistory.hasFailed(month));

  // --- Drawing ------------------------------------------------------------------------
  // Returns what gives each day's look. It goes through the results once, instead of for every day.
  function looksNow() {
    if (!arrived) {
      const { solves } = Store;
      return (dayKey) => Records.lookOfDay(Records.onDay(solves, dayKey), false);
    }
    const daysWithResult = new Set(SavedHistory.results.map(({ dateKey }) => Dates.dayOf(dateKey)));
    return (dayKey) => Records.lookOfDay(SavedHistory.solutionsSoFar(dayKey), daysWithResult.has(dayKey));
  }
  const textOfLook = (look) => Records.LOOK_TEXTS[look];
  function noteNow() {
    if (isWaiting()) return 'Loading your history…';
    return (hasProblem() && host.problemNote) || host.note;
  }

  // Another player's history hasn't been on show yet.
  function followPlayer() {
    if (SavedHistory.uid === uid) return;
    uid = SavedHistory.uid;
    arrived = false;
  }
  // Draws the rest of what's in the dialog too.
  function draw() {
    followPlayer();
    if (!host) return;
    // If it's still on show, it's about to close, and shouldn't change on its way out.
    if (host.needsAccount && !SavedHistory.isThere) return;
    // Everything comes in at once, so it waits for the days too, even if they turn out not to load.
    if (!arrived && SavedHistory.results && (SavedHistory.hasMonth(month) || SavedHistory.hasFailed(month))) {
      arrived = true;
      motion.reveal($(host.dialog), draw);
      return;
    }
    const hasLooks = arrived || !host.needsAccount;
    if (!hasLooks) key.close();
    $('key-open').hidden = !hasLooks; // There's nothing to explain yet.
    const grid = $('calendar-grid');
    grid.classList.toggle('loading', isWaiting());
    grid.inert = isWaiting();
    $('calendar-month-name').textContent = MONTHS[month];
    $('calendar-note').textContent = noteNow();
    drawMonth(grid, month, {
      lookOf: hasLooks ? looksNow() : () => '',
      onPick: (dayKey) => host.onPick(dayKey),
      textOf: textOfLook,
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

  // Whether a day's look may still change once its month has loaded. If the month on show doesn't load, the ones around
  // it aren't asked for either: see loadMonths.
  const isUnknown = (dayKey, look) => !look && !SavedHistory.solutionsFor(dayKey)
    && ![month, Dates.monthAndDay(dayKey).month].some(SavedHistory.hasFailed);
  // Gives days that are elsewhere the same looks, or none while those are unknown. Each button has its `data-day`.
  function drawDays(buttons) {
    const lookOf = looksNow();
    const marks = { today: Dates.dayOf(Dates.today()), playing: Dates.dayOf(state.key) };
    for (const button of buttons) {
      const look = lookOf(button.dataset.day);
      const isLoading = isUnknown(button.dataset.day, look);
      drawDayButton(button, look, textOfLook, isLoading ? {} : marks);
      button.classList.toggle('loading', isLoading);
    }
  }

  // `by` is 1 if it's a later month, or -1 if it's an earlier one.
  function turnTo(nextMonth, by) {
    motion.turnMonth(by, () => {
      month = nextMonth;
      loadMonths(); // before it's drawn, so that it doesn't show a problem from the last time
      draw();
    });
  }
  const turnBy = (by) => turnTo((month + by + 12) % 12, by);
  // Has a day's month there for when the calendar is back on show.
  function follow(dayKey) {
    const next = Dates.monthAndDay(dayKey).month;
    if (next === month) return;
    month = next;
    loadMonths();
    draw();
  }
  const monthOfToday = () => Dates.monthAndDay(Dates.dayOf(Dates.today())).month;
  // Goes the shorter way around the year.
  function goToToday() {
    const next = monthOfToday();
    turnTo(next, (next - month + 12) % 12 <= 6 ? 1 : -1);
    $('calendar-grid').querySelector('.today').focus({ preventScroll: true }); // The button is gone now.
  }

  SavedHistory.onChange(() => {
    const isNew = (Account.user?.uid ?? null) !== connected;
    connected = Account.user?.uid ?? null;
    if (isNew && host && $(host.dialog).open) loadMonths();
    host?.onHistory?.();
    draw();
  });

  $('calendar-back').addEventListener('click', () => turnBy(-1));
  $('calendar-next').addEventListener('click', () => turnBy(1));
  listenForSwipes($('calendar'), (by) => {
    key.close(); // A click on an arrow does this too.
    turnBy(by);
  });
  $('go-today').addEventListener('click', goToToday);

  return {
    open, draw, drawDays, follow,
    closeKey: key.close,
    get hasArrived() { return arrived; },
    get isWaiting() { return isWaiting(); },
    get hasProblem() { return hasProblem(); },
  };
}

// --- The archive ------------------------------------------------------------------------
// `play` opens the puzzle for a date such as '2026-12-22'.
function createArchive(state, dialogs, calendar, play) {
  const { $ } = Page;
  const host = {
    dialog: 'archive',
    parent: 'archive',
    note: 'Pick a day to play its puzzle.',
    problemNote: 'Your history couldn’t be loaded, but you can still pick a day to play.',
    onPick(dayKey) {
      $('archive').close();
      play(Store.lastDate(dayKey));
    },
  };
  return {
    open() {
      calendar.open(host, state.month);
      dialogs.open('archive');
    },
  };
}
