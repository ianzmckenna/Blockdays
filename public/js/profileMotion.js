// How the profile moves: a day of the calendar grows into its page and back, and the key pops out of its arrow.
// With reduced motion, everything changes at once instead.
function createProfileMotion() {
  const { $, add } = Page;
  const EASE = 'cubic-bezier(.3, 0, .1, 1)';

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
  const key = createStage();

  // --- Between the profile and a day ------------------------------------------------------
  // Where a day is in the calendar, from the corner of the dialog.
  function placeOf(dayKey) {
    const button = $('history-month').querySelector(`[data-day="${dayKey}"]`);
    const { left, top, width, height } = button.getBoundingClientRect();
    const corner = $('profile').getBoundingClientRect();
    return { left: left - corner.left, top: top - corner.top, width, height, color: getComputedStyle(button).backgroundColor };
  }

  // A copy of the profile or the day's page, over the dialog, as it was when scrolled down that far.
  function addCopy(parent, pane, scrolled, height) {
    const copy = add(parent, 'div', 'profile-copy');
    copy.inert = true;
    copy.style.height = `${height}px`;
    const inside = add(copy, 'div');
    inside.style.padding = getComputedStyle($('profile')).padding;
    inside.style.marginTop = `${-scrolled}px`;
    pane.style.display = 'block';
    inside.append(pane);
    return { copy, inside };
  }

  // `change` shows the day's page, or the profile again if `opening` is false.
  function turnPage(dayKey, opening, change) {
    page.stop();
    if (Settings.calm) {
      change();
      return;
    }
    const dialog = $('profile');
    const pane = () => dialog.querySelector(dialog.classList.contains('on-day') ? '.history-day' : '.profile-main');
    let day = opening && placeOf(dayKey);
    const old = pane().cloneNode(true);
    const oldHeight = dialog.offsetHeight;
    const oldScroll = dialog.scrollTop;
    change();
    day ||= placeOf(dayKey);
    const newHeight = dialog.offsetHeight;
    const height = Math.max(oldHeight, newHeight);
    // Hiding the scroll bar would make everything wider for a moment.
    const hasScrollBar = dialog.offsetWidth > dialog.clientWidth;

    page.play((move, after) => {
      dialog.classList.add('moving');
      dialog.style.scrollbarGutter = hasScrollBar ? 'stable' : '';
      const layer = add(dialog, 'div', 'profile-layer');
      layer.style.top = `${dialog.scrollTop}px`;
      after(() => {
        layer.remove();
        dialog.classList.remove('moving');
        dialog.style.scrollbarGutter = '';
      });
      const duration = opening ? 400 : 340;
      const way = (small, large) => (opening ? [small, large] : [large, small]);
      if (oldHeight !== newHeight) move(dialog, { height: [`${oldHeight}px`, `${newHeight}px`] }, duration);
      if (opening) {
        move(addCopy(layer, old, oldScroll, height).copy, { opacity: [1, 0.25] }, duration);
        move(pane(), { opacity: [0, 0] }, duration); // The copy that grows stands in for it.
      }

      const lifted = add(layer, 'div', 'profile-lifted');
      const { copy, inside } = addCopy(lifted, opening ? pane().cloneNode(true) : old, opening ? 0 : oldScroll, height);
      const tint = add(copy, 'div', 'profile-tint');
      tint.style.background = day.color;
      const right = layer.offsetWidth - day.left - day.width;
      const bottom = height - day.top - day.height;
      move(copy, { clipPath: way(`inset(${day.top}px ${right}px ${bottom}px ${day.left}px round ${day.width * 0.22}px)`, 'inset(0px 0px 0px 0px round 10px)') }, duration);
      move(tint, { opacity: way(1, 0) }, duration * 0.5, { delay: duration * (opening ? 0.1 : 0.35), easing: 'linear' });
      inside.style.transformOrigin = `${day.left + day.width / 2}px ${day.top + day.height / 2}px`;
      move(inside, { opacity: way(0, 1), transform: way('scale(.82)', 'none') }, duration * 0.7, { delay: opening ? duration * 0.25 : 0 });
      if (!opening) move(lifted, { opacity: [1, 1, 0] }, duration, { easing: 'linear' });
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

  return { turnPage, showKey, stop() { page.stop(); key.stop(); } };
}
