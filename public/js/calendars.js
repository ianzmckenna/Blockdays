// The calendars in the dialogs: a month of days, and the archive of every puzzle.

// Fills in a month of day buttons, the same in any year. `statusOf` and `onPick` are given days
// such as '12-22'. Returns each day's status.
function drawMonth(grid, m, statusOf, onPick) {
  const { MONTHS } = Puzzle;
  grid.replaceChildren();
  const days = new Date(2024, m + 1, 0).getDate(); // A leap year, to include February 29.
  return Array.from({ length: days }, (_, i) => {
    const dayKey = Store.keyFor(new Date(2024, m, i + 1)).slice(5);
    const status = statusOf(dayKey);
    const button = Page.add(grid, 'button', status, i + 1);
    button.dataset.day = dayKey;
    button.ariaLabel = `${MONTHS[m]} ${i + 1}${status ? `, ${status}` : ''}`;
    button.addEventListener('click', () => onPick(dayKey));
    return status;
  });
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
    const statuses = drawMonth($('month'), archiveMonth, Store.progress, (dayKey) => {
      $('archive').close();
      play(Store.lastDate(dayKey));
    });
    $('month').querySelector(`[data-day="${state.key.slice(5)}"]`)?.classList.add('current');
    $('archive-progress').textContent = `${statuses.filter((status) => status === 'solved').length} of ${statuses.length} solved`;
  }
  const turnPage = (by) => {
    archiveMonth = (archiveMonth + by + 12) % 12;
    drawArchive();
  };

  $('month-back').addEventListener('click', () => turnPage(-1));
  $('month-next').addEventListener('click', () => turnPage(1));

  return { open };
}
