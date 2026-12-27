// How the profile and the calendar move: a day of the calendar grows into its page in the profile and back, the days turn
// around once they've loaded and into those of another month, the pieces of a day's solution make way for the next one's,
// and the key pops out of its arrow.
// With reduced motion, everything changes at once instead.
function createProfileMotion() {
  const { $, add } = Page;
  const EASE = 'cubic-bezier(.3, 0, .1, 1)';
  const EASE_OUT = 'cubic-bezier(.2, .7, .2, 1)';

  // Plays one set of animations at a time. The next one, or `stop`, finishes the last at once, so quick taps never wait.
  function createStage() {
    let stop = () => {};
    // `build` is given `move`, to animate an element for some milliseconds, and `after`, for what to do at the end.
    function play(build) {
      const moves = [];
      const endings = [];
      const finish = () => {
        stop = () => {};
        moves.forEach((animation) => animation.cancel());
        endings.forEach((ending) => ending());
      };
      stop = finish;
      build((element, frames, duration, { delay = 0, easing = EASE } = {}) => {
        moves.push(element.animate(frames, { duration, delay, easing, fill: 'both' }));
      }, (ending) => endings.push(ending));
      Promise.allSettled(moves.map((animation) => animation.finished)).then(() => { if (stop === finish) finish(); });
    }
    return { play, stop: () => stop() };
  }
  const page = createStage();
  const month = createStage();
  const key = createStage();
  const solution = createStage();

  // --- Between the profile and a day ------------------------------------------------------
  // Where a day is in the calendar, from the corner of the dialog, and a copy of it.
  function placeOf(dayKey) {
    const button = $('history-month').querySelector(`[data-day="${dayKey}"]`);
    const { left, top, width, height } = button.getBoundingClientRect();
    const corner = $('profile').getBoundingClientRect();
    return { left: left - corner.left, top: top - corner.top, width, height, face: button.cloneNode(true) };
  }

  // A copy of the profile or the day's page, over the dialog, as it was at that width and when scrolled down that far.
  function addCopy(parent, pane, { width, scrolled }, height) {
    const copy = add(parent, 'div', 'profile-copy');
    copy.inert = true;
    copy.style.height = `${height}px`;
    const inside = add(copy, 'div');
    inside.style.width = `${width}px`;
    inside.style.padding = getComputedStyle($('profile')).padding;
    inside.style.marginTop = `${-scrolled}px`;
    pane.style.display = 'block';
    inside.append(pane);
    return copy;
  }

  // `change` shows the day's page, or the profile again if `opening` is false.
  function turnPage(dayKey, opening, change) {
    page.stop();
    solution.stop(); // The copies can't have it halfway.
    if (Settings.calm) {
      change();
      return;
    }
    const dialog = $('profile');
    const pane = () => dialog.querySelector(dialog.classList.contains('on-day') ? '.history-day' : '.profile-main');
    let day = opening && placeOf(dayKey);
    const old = pane().cloneNode(true);
    // Only one of the two may have a scroll bar, which leaves it less width.
    const view = () => ({ width: dialog.clientWidth, scrolled: dialog.scrollTop });
    // To the fraction of a pixel, so that nothing jumps at the end.
    const heightNow = () => parseFloat(getComputedStyle(dialog).height);
    const oldHeight = heightNow();
    const oldView = view();
    change();
    day ||= placeOf(dayKey);
    const newHeight = heightNow();
    const height = Math.max(oldHeight, newHeight);
    const newView = view();
    const closeButton = dialog.querySelector('.close');
    const closeRight = parseFloat(getComputedStyle(closeButton).right) + dialog.offsetWidth - dialog.clientWidth;

    page.play((move, after) => {
      dialog.classList.add('moving');
      closeButton.style.right = `${closeRight}px`; // where it is once the scroll bar is back
      const layer = add(dialog, 'div', 'profile-layer');
      layer.style.top = `${dialog.scrollTop}px`;
      after(() => {
        layer.remove();
        dialog.classList.remove('moving');
        closeButton.style.right = '';
      });
      const way = (small, large) => (opening ? [small, large] : [large, small]);
      const duration = opening ? 400 : 340;
      if (oldHeight !== newHeight) move(dialog, { height: [`${oldHeight}px`, `${newHeight}px`] }, duration);
      const now = pane().cloneNode(true);
      move(pane(), { opacity: [0, 0] }, duration); // The copies stand in for it.
      const [profile, dayPage] = opening ? [[old, oldView], [now, newView]] : [[now, newView], [old, oldView]];
      move(addCopy(layer, ...profile, height), { opacity: way(1, 0.35) }, duration);

      // A window opens from the day's square to the whole page, which may be shorter than the profile.
      const lifted = add(layer, 'div', 'profile-lifted');
      const right = layer.offsetWidth - day.left - day.width;
      const bottom = height - day.top - day.height;
      const below = height - (opening ? newHeight : oldHeight);
      const addWindow = (className, above, smallRound, largeRound) => {
        const element = add(lifted, 'div', className);
        element.style.height = `${height}px`;
        move(element, { clipPath: way(`inset(${day.top - above}px ${right}px ${bottom}px ${day.left}px round ${smallRound}px)`, `inset(0px 0px ${below}px 0px round ${largeRound}px)`) }, duration);
        return element;
      };
      const box = addWindow('profile-box', 0, day.width * 0.22, 10);

      // What's in it is always as wide as the window. At first, it's the day as it is in the calendar, on its color.
      const scale = day.width / layer.offsetWidth;
      const contents = addCopy(box, ...dayPage, Math.max(height, day.height / scale));
      const front = add(contents, 'div', 'profile-front');
      move(contents, { transform: way(`translate(${day.left}px, ${day.top}px) scale(${scale})`, 'translate(0px, 0px) scale(1)') }, duration);
      // The day has a window of its own, with room for the tabs that stick out at the top.
      addWindow('profile-face month', day.height * 0.15, 0, 0).append(day.face);
      front.style.background = getComputedStyle(day.face).backgroundColor;
      Object.assign(day.face.style, { width: `${day.width}px`, height: `${day.height}px`, borderColor: 'transparent', backgroundColor: 'transparent' });
      move(day.face, { transform: way(`translate(${day.left}px, ${day.top}px) scale(1)`, `translate(0px, 0px) scale(${1 / scale})`) }, duration);
      // The number is mostly gone before the page comes through, so that they're hardly on top of each other.
      const fade = (element, start, end) => move(element, { opacity: way(1, 0) }, duration * (end - start),
        { delay: duration * (opening ? start : 0.85 - end), easing: 'ease-in-out' });
      fade(day.face, 0.05, 0.35);
      fade(front, 0.15, 0.6);
      const shadow = (strength) => `drop-shadow(0 2px 8px rgb(0 0 0 / ${strength}))`;
      move(lifted, { filter: way(shadow(0), shadow(0.3)) }, duration * 0.3, { delay: opening ? 0 : duration * 0.7, easing: 'linear' });
    });
  }

  // --- Turning the days around --------------------------------------------------------------
  // `oldGrid` is a copy of the calendar as it was, and `by` is which way the days turn, as in turnMonth.
  function turnDays(move, oldGrid, grid, by, delayOf) {
    const turned = (degrees) => ({ transform: `perspective(260px) rotateY(${degrees * by}deg)` });
    [...oldGrid.children].forEach((day, i) => move(day, [turned(0), turned(-90)], 150, { delay: delayOf(i), easing: 'ease-in' }));
    [...grid.children].forEach((day, i) => move(day, [turned(90), turned(0)], 190, { delay: delayOf(i) + 150, easing: EASE_OUT }));
  }
  // Puts a copy of an element in its place, until the end.
  function addOld(after, old, current, className) {
    old.classList.add(className);
    old.inert = true;
    old.ariaLive = 'off';
    current.after(old);
    after(() => old.remove());
  }
  const placeOver = (oldGrid, grid) => Object.assign(oldGrid.style,
    { top: `${grid.offsetTop}px`, left: `${grid.offsetLeft}px`, width: `${grid.offsetWidth}px` });

  // --- Once the history has loaded ------------------------------------------------------------
  // The days turn around, in the direction of the wave if one was passing over them. In the profile, the stats come up.
  // `dialog` is the one that the calendar is in.
  function reveal(dialog, change) {
    // Turning to a month that's already there can be what it was waiting for. Then turnMonth moves the days.
    if (isTurning) {
      change();
      return;
    }
    month.stop();
    // If it's there before the dialog is, it looks like it always was.
    if (Settings.calm || !dialog.open || dialog.getAnimations().some(({ animationName }) => animationName === 'rise')) {
      change();
      return;
    }
    const grid = $('history-month');
    const statsNow = () => [...dialog.querySelectorAll('.stat-cards > div')];
    const colorsOf = (elements) => elements.map((element) => getComputedStyle(element).backgroundColor);
    const wasBlank = grid.classList.contains('loading');
    const oldGrid = grid.cloneNode(true);
    const dayColors = colorsOf([...grid.children]);
    const statColors = colorsOf(statsNow());
    change();
    placeOver(oldGrid, grid);

    month.play((move, after) => {
      // The wave stops where it is.
      if (wasBlank) [...oldGrid.children].forEach((day, i) => Object.assign(day.style, { animation: 'none', background: dayColors[i] }));
      addOld(after, oldGrid, grid, 'old-month');
      turnDays(move, oldGrid, grid, 1, (i) => ((i % 7) + Math.floor(i / 7)) * 24);
      const stats = statsNow();
      const newColors = colorsOf(stats);
      stats.forEach((stat, i) => {
        move(stat, { backgroundColor: [statColors[i], newColors[i]] }, 200, { easing: 'linear' });
        for (const part of stat.children) {
          move(part, { opacity: [0, 1], transform: ['translateY(9px)', 'none'] }, 260, { delay: i * 45, easing: EASE_OUT });
        }
      });
      if (wasBlank) for (const id of ['key-open', 'history-note']) move($(id), { opacity: [0, 1] }, 240, { easing: 'linear' });
    });
  }

  // --- Between months -----------------------------------------------------------------------
  // The days turn around in a wave, with the other month on their backs. `by` is 1 for a later month, or -1 for an
  // earlier one, which `change` shows.
  let isTurning = false; // while `change` runs
  function turnMonth(by, change) {
    month.stop();
    if (Settings.calm) {
      change();
      return;
    }
    const grid = $('history-month');
    const name = $('history-name');
    const help = $('key-open');
    const oldGrid = grid.cloneNode(true);
    const oldName = name.cloneNode(true);
    const wasHelpHidden = help.hidden;
    const helpLeft = help.getBoundingClientRect().left;
    isTurning = true;
    change();
    isTurning = false;
    placeOver(oldGrid, grid);

    month.play((move, after) => {
      addOld(after, oldGrid, grid, 'old-month');
      addOld(after, oldName, name, 'old-name');
      move(oldName, { opacity: [1, 0], transform: ['none', `translateX(${-16 * by}px)`] }, 200);
      move(name, { opacity: [0, 1], transform: [`translateX(${16 * by}px)`, 'none'] }, 240, { delay: 100, easing: EASE_OUT });
      // The question mark is next to the name, which has another width now.
      if (wasHelpHidden) move(help, { opacity: [0, 1] }, 240, { easing: 'linear' });
      else move(help, { transform: [`translateX(${helpLeft - help.getBoundingClientRect().left}px)`, 'none'] }, 340);

      // From the side of the button that was pressed, and a little later in each week.
      turnDays(move, oldGrid, grid, by, (i) => ((by > 0 ? 6 - (i % 7) : i % 7) + Math.floor(i / 7)) * 24);
    });
  }

  // --- Between a day's solutions --------------------------------------------------------------
  // The pieces shrink away, and pop in where they are in the other solution, which `change` shows, one by one from the top
  // left. Those with the same place in both stay there. `from` and `to` are the places, as Puzzle.locate gives them, and
  // `by` is 1 for the next solution, or -1 for the previous one.
  function turnSolution(by, from, to, change) {
    page.stop();
    solution.stop();
    if (Settings.calm) {
      change();
      return;
    }
    const board = $('day-board');
    const text = $('day-text');
    const dots = $('day-dots');
    const isMoving = ({ o, at }, i) => {
      const old = from[i];
      return o.turns !== old.o.turns || o.flipped !== old.o.flipped || at.x !== old.at.x || at.y !== old.at.y;
    };
    const moving = to.map((_, i) => i).filter((i) => isMoving(to[i], i));
    const oldPieces = moving.map((i) => board.children[i].cloneNode(true));
    const oldText = text.cloneNode(true);
    const oldDot = [...dots.children].findIndex((dot) => dot.classList.contains('current'));
    change();
    placeOver(oldText, text);

    solution.play((move, after) => {
      for (const piece of oldPieces) {
        board.append(piece);
        move(piece, { opacity: [1, 0], scale: [1, 0.7] }, 130, { easing: 'ease-in' });
      }
      after(() => oldPieces.forEach((piece) => piece.remove()));
      const fromCorner = ({ at }) => at.x - at.y;
      moving.sort((a, b) => fromCorner(to[a]) - fromCorner(to[b])).forEach((i, turn) => {
        const delay = 110 + turn * 38;
        move(board.children[i], { scale: [0.55, 1] }, 260, { delay, easing: 'cubic-bezier(.3, 1.45, .5, 1)' });
        move(board.children[i], { opacity: [0, 1] }, 90, { delay, easing: 'linear' });
      });

      addOld(after, oldText, text, 'old-text');
      move(oldText, { opacity: [1, 0], transform: ['none', `translateX(${-16 * by}px)`] }, 200);
      move(text, { opacity: [0, 1], transform: [`translateX(${16 * by}px)`, 'none'] }, 240, { delay: 100, easing: EASE_OUT });
      const newDot = [...dots.children].findIndex((dot) => dot.classList.contains('current'));
      if (oldDot < 0 || newDot < 0) return; // It's in words.
      const [on, off] = [newDot, oldDot].map((i) => getComputedStyle(dots.children[i]).backgroundColor);
      move(dots.children[oldDot], { backgroundColor: [on, off] }, 200, { easing: 'linear' });
      move(dots.children[newDot], { backgroundColor: [off, on] }, 200, { easing: 'linear' });
    });
  }

  // --- The key ------------------------------------------------------------------------------
  function showKey(value) {
    key.stop();
    const bubble = $('month-key');
    const wasHidden = bubble.hidden;
    bubble.hidden = !value;
    // On short screens, it may not all be in view.
    if (value) $('month-looks').scrollIntoView({ block: 'nearest', behavior: Settings.calm ? 'auto' : 'smooth' });
    if (Settings.calm || wasHidden !== value) return;
    bubble.hidden = false;
    key.play((move, after) => {
      after(() => { bubble.hidden = !value; });
      move(bubble, { opacity: value ? [0, 1] : [1, 0] }, value ? 90 : 120, { easing: 'linear' });
      if (value) move(bubble, { transform: ['scale(.35)', 'none'] }, 280, { easing: 'cubic-bezier(.3, 1.45, .5, 1)' });
      else move(bubble, { transform: ['none', 'scale(.7)'] }, 130, { easing: 'ease-in' });
    });
  }

  return { turnPage, turnMonth, turnSolution, reveal, showKey, stop() { page.stop(); month.stop(); key.stop(); solution.stop(); } };
}
