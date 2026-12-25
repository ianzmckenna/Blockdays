// The calendars in the dialogs: a month of days, and the archive of every puzzle.

// Fills in a month of day buttons, the same in any year. `statusOf` and `onPick` are given days
// such as '12-22'.
function drawMonth(grid, m, statusOf, onPick) {
  const { MONTHS } = Puzzle;
  const focused = grid.contains(document.activeElement) && document.activeElement.dataset.day;
  grid.replaceChildren();
  const days = new Date(2024, m + 1, 0).getDate(); // A leap year, to include February 29.
  for (let day = 1; day <= days; day++) {
    const dayKey = Store.keyFor(new Date(2024, m, day)).slice(5);
    const status = statusOf(dayKey);
    const button = Page.add(grid, 'button', status, day);
    button.dataset.day = dayKey;
    button.ariaLabel = `${MONTHS[m]} ${day}${status ? `, ${status}` : ''}`;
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
