// The results of a solved puzzle, and sharing them.
// `motion` is from profileMotion.js.
function createResults(state, dialogs, profile, motion) {
  const { PIECES, listSolutions } = Puzzle;
  const { $, add, paint, clockText, solutionLabel, hintText, untilTomorrow } = Page;
  const badge = createBadge('results', 'results', motion);

  // Every solution for a date has a number, such as #047. listSolutions decides which.
  function number() {
    const solutions = listSolutions(state.month, state.day);
    return solutionLabel(solutions.indexOf(Rules.owners(state).join('')) + 1);
  }

  // The badge is the one the solution has in the profile, or else the one from the first solve that's waiting to be
  // sent, which while signed out is how this visit's are known. A new solution gets the one for the solve on show.
  function drawBadge() {
    const { game } = state;
    const dayKey = Dates.dayOf(state.key);
    const owners = Rules.owners(state).join('');
    const isThis = ({ board }) => Boolean(board) && Account.ownersOf(board) === owners;
    const waiting = Records.onDay(Store.pending()
      .filter(({ uid }) => !uid || uid === SavedHistory.uid)
      .map((solve) => ({ ...solve, dateKey: solve.key })), dayKey);
    const known = SavedHistory.solutionsSoFar(dayKey).filter(isThis);
    const found = known.length ? known : waiting.filter(isThis).slice(0, 1);
    // Some old solutions only have a result, which is always from the puzzle's own date.
    const wins = Records.onDay(SavedHistory.results ?? [], dayKey).filter(isThis);
    const sentAt = (record) => record.completedAt ?? Number.MAX_SAFE_INTEGER;
    const first = [...found, ...wins].sort((a, b) => sentAt(a) - sentAt(b))[0];
    // Games from before `on` was saved only have the date of the first solve.
    const solvedOn = game.on ?? game.first?.on;
    const isOnTime = first ? Records.wasOnTime(found, wins) : solvedOn === state.key;
    badge.draw(Records.lookOfSolution(first ? first.hints ?? 0 : game.hints, isOnTime));
  }

  // With an account, this counts what's saved there, like the profile does. The solve on show may still be on its way.
  let counts = 0;
  let countedFor; // whose solutions were counted
  let hasFailed = false; // whether that only counted this browser's, because the account couldn't be reached
  async function drawFound() {
    const { user } = Account;
    const { key } = state;
    const count = ++counts;
    countedFor = user?.uid;
    const total = Puzzle.countSolutions(state.month, state.day);
    const draw = (found) => {
      drawBadge(); // What's known about this solution arrives along with the count.
      $('results-found').textContent = `${found ?? '…'} of ${total}`;
      $('results-found-bar').style.setProperty('--found', (found ?? 0) / total);
    };
    const isRetry = hasFailed;
    hasFailed = false;
    if (!user) {
      draw(Store.foundCount(key));
      return;
    }
    const dayKey = Dates.dayOf(key);
    const owners = Rules.owners(state).join('');
    const countNow = () => profile.foundFor(dayKey)?.add(owners).size ?? null;
    if (countNow() || !isRetry) draw(countNow());
    const loads = await Promise.all([SavedHistory.loadResults(), SavedHistory.loadDay(dayKey)]);
    if (count !== counts) return;
    hasFailed = !loads.every(Boolean);
    // This browser may have found some that couldn't be sent yet.
    draw(hasFailed ? Math.max(countNow(), Store.foundCount(key)) : countNow());
  }
  Account.onChange(() => {
    const isOutdated = hasFailed || Account.user?.uid !== countedFor;
    if ($('results').open && isOutdated) drawFound();
  });

  function open() {
    const { game } = state;
    $('results-date').textContent = Dates.textOf(state.key);
    Board.draw($('results-board'), { month: state.month, day: state.day, placements: game.pieces });
    $('results-solution-time').textContent = clockText(game.elapsed);
    $('results-solution-hints').textContent = hintText(game.hints).replace('no', 'No');
    $('results-solution-number').textContent = number();
    badge.close();
    $('order').replaceChildren();
    for (const i of game.order) paint(add($('order'), 'span'), PIECES[i]);
    $('order').ariaLabel = game.order.map((i) => PIECES[i].name).join(', ');
    hasFailed = false;
    drawFound();
    $('results-countdown').textContent = untilTomorrow();
    $('share').textContent = 'Share';
    profile.forgetProblem();
    profile.drawSaving();
    dialogs.open('results');
  }

  async function share() {
    const { elapsed, hints, order } = state.game;
    const text = `Blockdays\n${Dates.textOf(state.key)}\n${clockText(elapsed)} (${hintText(hints)}) - ${number()}\n${
      order.map((i) => PIECES[i].emoji).join('')}\nhttps://www.blockdays.net`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        // The player closed it, or it's already open.
        if (['AbortError', 'InvalidStateError'].includes(error.name)) return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      $('share').textContent = 'Copied!';
    } catch {
      $('share').textContent = 'Couldn’t copy';
    }
    setTimeout(() => { $('share').textContent = 'Share'; }, 1800);
  }

  $('share').addEventListener('click', share);

  return { open };
}
