// The bubble that asks before a game's first hint, since the gold badge is only for a solution without any.
// It's a dialog, so the keys wait for it, and pressing anywhere else or Escape closes it. The timer goes on.
function createHintPrompt(state, dialogs, moves) {
  const { $, drawBadge } = Page;
  const prompt = $('hint-prompt');

  // Whether the day already has its star, as far as the calendar knows by now. Hints can't take that away.
  function isStarred() {
    const dayKey = Dates.dayOf(state.key);
    const records = [...SavedHistory.solutionsSoFar(dayKey), ...Records.onDay(Store.solves, dayKey)];
    const hasResult = Records.onDay(SavedHistory.results ?? [], dayKey).length > 0;
    return Records.lookOfDay(records, hasResult).split(' ').includes('starred');
  }

  // Points the bubble at the hint button, once it's open and has a width. input.js also calls this whenever the button
  // has moved.
  function place() {
    const { left, top, width } = $('hint').getBoundingClientRect();
    prompt.style.setProperty('--width', `${prompt.getBoundingClientRect().width}px`);
    prompt.style.setProperty('--hint-x', `${left + width / 2}px`);
    prompt.style.setProperty('--hint-y', `${top}px`);
  }

  // Gives a hint, or asks first if it's the game's first one.
  function request() {
    if (state.game.done || !state.playing || state.drag) return;
    if (state.game.hints || isStarred()) {
      moves.hint();
      return;
    }
    // The badge that this game can still earn. On a past date, that's the gold one without the star and tabs.
    drawBadge($('hint-prompt-badge'), Records.lookOfSolution(0, state.key === Dates.today()));
    dialogs.open('hint-prompt');
    place();
  }

  $('hint-prompt-yes').addEventListener('click', () => {
    dialogs.close();
    moves.hint();
  });
  $('hint-prompt-no').addEventListener('click', dialogs.close);

  return { request, place, get isOpen() { return prompt.open; } };
}
