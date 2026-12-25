// The results of a solved puzzle, and sharing them.
function createResults(state, dialogs, profile) {
  const { PIECES, listSolutions } = Puzzle;
  const { $, add, paint, clockText, solutionLabel, hintText, untilTomorrow } = Page;

  const dateText = () => Store.dateFor(state.key).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  // Every solution for a date has a number, such as #047. listSolutions decides which.
  function numbers() {
    const solutions = listSolutions(state.month, state.day);
    const number = solutions.indexOf(Rules.owners(state).join('')) + 1;
    return { label: solutionLabel(number), total: solutions.length };
  }

  function open() {
    const { game } = state;
    const { label, total } = numbers();
    const found = Store.foundCount(state.key);
    $('results-date').textContent = dateText();
    Board.draw($('results-board'), { month: state.month, day: state.day, placements: game.pieces });
    $('results-time').textContent = clockText(game.elapsed);
    $('results-time').classList.toggle('long', game.elapsed >= 3600);
    $('results-hints').textContent = hintText(game.hints);
    $('results-number').textContent = label;
    $('order').replaceChildren();
    for (const i of game.order) paint(add($('order'), 'span'), PIECES[i]);
    $('order').ariaLabel = game.order.map((i) => PIECES[i].name).join(', ');
    $('results-found').textContent = `${found} of ${total}`;
    $('found-bar').style.setProperty('--found', found / total);
    $('results-countdown').textContent = untilTomorrow();
    $('share').textContent = 'Share';
    profile.forgetProblem();
    profile.drawSaving();
    dialogs.open('results');
  }

  async function share() {
    const { elapsed, hints, order } = state.game;
    const text = `Blockdays\n${dateText()}\n${clockText(elapsed)} (${hintText(hints)}) - ${numbers().label}\n`
      + order.map((i) => PIECES[i].emoji).join('');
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
