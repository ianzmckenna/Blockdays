// The dialogs over the board: opening and closing them, the help, and the settings.
// The results are in results.js, the archive in calendars.js, and the login, profile, and statistics in profile.js.

// `timer` stops while a dialog is open, unless it's the hint prompt.
function createDialogs(state, timer) {
  const { $ } = Page;

  function close() {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  }
  function open(id) {
    timer.tick();
    close();
    if (id === 'help') drawExample();
    $(id).showModal();
    Settings.recolorBars();
  }
  document.querySelectorAll('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (e) => { if (e.target === dialog && outside(dialog, e)) dialog.close(); });
    dialog.addEventListener('close', () => {
      if (dialog === $('hint-prompt')) timer.tick();
      else timer.restart();
      Settings.recolorBars();
    });
  });
  const outside = (dialog, e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  // --- Help ------------------------------------------------------------------------------------------
  // The solved board in the help: solution #001 for January 1.
  // It would give that date away, so show some other day's that day. The red piece, which the page
  // shows on its way in, goes in the same place either way.
  function drawExample() {
    const january = Puzzle.locate(Puzzle.JANUARY_1).map((place, piece) => ({ piece, ...place }));
    const [red] = january;
    const isSpoiler = state.month === 0 && state.day === 1;
    Board.draw($('example-board'), {
      month: isSpoiler ? 6 : 0, day: 1, labels: true,
      placements: isSpoiler ? [red, ...Puzzle.solve(6, 1, [red]).sort((a, b) => a.piece - b.piece)] : january,
    });
  }

  // All of the calendar's text, since the board can show up before the pieces that cover it.
  for (const { x, label } of Puzzle.squares) {
    Page.add($('example-calendar'), 'span', '', label).style.gridColumn = x + 4; // The next row starts where this goes back to 1.
  }

  // --- Settings -------------------------------------------------------------------------------------
  const settingInputs = document.querySelectorAll('#settings input');
  function drawSettings() {
    for (const input of settingInputs) {
      if (input.type === 'radio') input.checked = Settings[input.name] === input.value;
      else input.checked = Settings[input.name];
    }
  }
  for (const input of settingInputs) {
    input.addEventListener('change', () => {
      if (input.name === 'view') close(); // It would be in the way of seeing one turn into the other.
      Settings.set(input.name, input.type === 'radio' ? input.value : input.checked);
    });
  }
  // Also when the device changes, for the settings that follow it.
  Settings.onChange(drawSettings);

  drawSettings();

  return { open, close };
}
