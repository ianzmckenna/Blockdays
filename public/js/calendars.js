// The calendars in the dialogs: a month of days, and the archive of every puzzle.

// The days of a month, such as '12-22'. In a leap year, to include February 29.
const daysOf = (m) => Array.from({ length: new Date(2024, m + 1, 0).getDate() }, (_, i) => Store.keyFor(new Date(2024, m, i + 1)).slice(5));

// Fills in a month of day buttons, the same in any year. `statusOf` and `onPick` are given days
// such as '12-22'. The status is the button's class, and `textOf` puts it in words.
function drawMonth(grid, m, statusOf, onPick, textOf = (status) => status) {
  const { MONTHS } = Puzzle;
  const dayKeys = daysOf(m);
  // The same month keeps its buttons, and so the player's place, and any animation they're in.
  if (grid.children[0]?.dataset.day !== dayKeys[0]) {
    grid.replaceChildren();
    for (const [i, dayKey] of dayKeys.entries()) {
      const button = Page.add(grid, 'button', '', i + 1);
      button.dataset.day = dayKey;
      button.addEventListener('click', () => onPick(dayKey));
    }
  }
  for (const [i, dayKey] of dayKeys.entries()) {
    const status = statusOf(dayKey);
    grid.children[i].className = status;
    grid.children[i].ariaLabel = `${MONTHS[m]} ${i + 1}${status ? `, ${textOf(status)}` : ''}`;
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
