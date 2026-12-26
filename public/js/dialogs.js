// The dialogs over the board: opening and closing them, the help, and the settings.
// The results are in results.js, the archive in calendars.js, and the login, profile, and statistics in profile.js.

// `timer` stops while a dialog is open.
function createDialogs(timer) {
  const { $ } = Page;

  function close() {
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  }
  function open(id) {
    timer.tick();
    close();
    $(id).showModal();
  }
  document.querySelectorAll('dialog').forEach((dialog) => {
    dialog.addEventListener('click', (e) => { if (e.target === dialog && outside(dialog, e)) dialog.close(); });
    dialog.addEventListener('close', () => { timer.restart(); });
  });
  const outside = (dialog, e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  // --- Help ------------------------------------------------------------------------------------------
  // The solved board in the help, arranged as in the photo.
  Board.draw($('example'), {
    month: 0, day: 1, labels: true,
    placements: Puzzle.PIECES.map((p) => ({ o: { turns: 0, flipped: false }, at: p.photoAt })),
  });

  // --- Settings -------------------------------------------------------------------------------------
  const settingInputs = document.querySelectorAll('#settings input');
  function drawSettings() {
    for (const input of settingInputs) {
      if (input.type === 'radio') input.checked = Settings[input.name] === input.value;
      else input.checked = Settings[input.name];
    }
  }
  for (const input of settingInputs) {
    input.addEventListener('change', () => Settings.set(input.name, input.type === 'radio' ? input.value : input.checked));
  }
  // Also when the device changes, for the settings that follow it.
  Settings.onChange(drawSettings);

  drawSettings();

  return { open, close };
}
