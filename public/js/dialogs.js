// The dialogs over the board: opening and closing them, the help, the settings, and the statistics.
// The archive is in calendars.js, and the profile in profile.js.

// `timer` stops while a dialog is open.
function createDialogs(timer) {
  const { PIECES, squares, covered } = Puzzle;
  const { $, add, paint } = Page;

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
  function drawExample() {
    $('example').replaceChildren();
    const colorOf = new Map();
    PIECES.forEach((p, i) => covered(i, { turns: 0, flipped: false }, p.photoAt).forEach((c) => colorOf.set(c, p)));
    for (const s of squares) {
      const cell = add($('example'), 'span', colorOf.has(s.index) ? '' : 'today', colorOf.has(s.index) ? '' : s.label);
      cell.style.gridArea = `${4 - s.y} / ${s.x + 4}`;
      if (colorOf.has(s.index)) paint(cell, colorOf.get(s.index));
    }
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
    input.addEventListener('change', () => Settings.set(input.name, input.type === 'radio' ? input.value : input.checked));
  }
  // Also when the device changes, for the settings that follow it.
  Settings.onChange(drawSettings);

  drawExample();
  drawSettings();

  return { open, close };
}

// The statistics, which also show the result of a solved puzzle.
function createStats(state, dialogs, profile) {
  const { MONTHS, PIECES, countSolutions } = Puzzle;
  const { $, add, paint, plural, clockText, drawFigures } = Page;

  function open() {
    const stats = Store.stats();
    const done = state.game.done;
    $('stats-title').textContent = done ? 'Puzzle solved!' : 'Statistics';
    const total = countSolutions(state.month, state.day);
    const found = Store.foundCount(state.key);
    $('stats-lead').textContent = done
      ? `You solved ${MONTHS[state.month]} ${state.day} in ${clockText(state.game.elapsed)} with ${state.game.hints ? plural(state.game.hints, 'hint') : 'no hints'}. `
        + (found === total ? `That’s all ${plural(total, 'solution')} for this date!` : `${state.game.isNew ? 'You’ve now found' : 'You’d seen that one before. You’ve found'} ${found} of its ${total} solutions.`)
      : `${MONTHS[state.month]} ${state.day} has ${total} solutions. You’ve found ${found || 'none'}${found ? '' : ' so far'}.`;
    drawFigures($('stats-row'), stats, 'Best without hints', stats.best);
    $('order').replaceChildren();
    $('order').hidden = !done;
    if (done) {
      add($('order'), 'b', '', 'Your order');
      state.game.order.forEach((i) => { paint(add($('order'), 'span'), PIECES[i]); });
    }
    $('share').hidden = !done;
    profile.forgetProblem();
    profile.drawSaving();
    countdown();
    dialogs.open('stats');
  }

  function countdown() {
    const now = new Date();
    const left = Math.max(0, (new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 1000);
    $('countdown').textContent = `Next puzzle in ${Math.floor(left / 3600)}h ${Math.floor(left / 60) % 60}m`;
  }

  async function share() {
    const date = Store.dateFor(state.key).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    const text = `Blockdays\n${date}\n${clockText(state.game.elapsed)}, ${state.game.hints ? plural(state.game.hints, 'hint') : 'no hints'}\n`
      + state.game.order.map((i) => PIECES[i].emoji).join('');
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        $('share').textContent = 'Copied!';
        setTimeout(() => { $('share').textContent = 'Share'; }, 1800);
      }
    } catch (error) {
      if (error.name !== 'AbortError') $('share').textContent = 'Couldn’t copy';
    }
  }

  $('share').addEventListener('click', share);

  return { open };
}
