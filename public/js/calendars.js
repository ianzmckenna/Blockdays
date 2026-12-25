// The calendars in the dialogs: a month of days, and the archive of every puzzle.

// The days of a month, such as '12-22'. In a leap year, to include February 29.
const daysOf = (m) => Array.from({ length: new Date(2024, m + 1, 0).getDate() }, (_, i) => Store.keyFor(new Date(2024, m, i + 1)).slice(5));

// Fills in a month of day buttons, the same in any year. `statusOf` and `onPick` are given days
// such as '12-22'. The status is the button's class, and `textOf` puts it in words.
function drawMonth(grid, m, statusOf, onPick, textOf = (status) => status) {
  const { MONTHS } = Puzzle;
  const focused = grid.contains(document.activeElement) && document.activeElement.dataset.day;
  grid.replaceChildren();
  for (const [i, dayKey] of daysOf(m).entries()) {
    const day = i + 1;
    const status = statusOf(dayKey);
    const button = Page.add(grid, 'button', status, day);
    button.dataset.day = dayKey;
    button.ariaLabel = `${MONTHS[m]} ${day}${status ? `, ${textOf(status)}` : ''}`;
    button.addEventListener('click', () => onPick(dayKey));
    if (dayKey === focused) button.focus(); // Drawing it again would lose the player's place.
  }
}

// `play` opens the puzzle for a date such as '2026-12-22'.
function createArchive(state, dialogs, play) {
  const { MONTHS } = Puzzle;
  const { $ } = Page;

  let archiveMonth = 0;
  function open() {
    archiveMonth = state.month;
    drawArchive();
    dialogs.open('archive');
  }
  function drawArchive() {
    $('month-name').textContent = MONTHS[archiveMonth];
    drawMonth($('month'), archiveMonth, Store.progress, (dayKey) => {
      $('archive').close();
      play(Store.lastDate(dayKey));
    });
    $('month').querySelector(`[data-day="${state.key.slice(5)}"]`)?.classList.add('current');
  }
  const turnPage = (by) => {
    archiveMonth = (archiveMonth + by + 12) % 12;
    drawArchive();
  };

  $('month-back').addEventListener('click', () => turnPage(-1));
  $('month-next').addEventListener('click', () => turnPage(1));

  return { open };
}
