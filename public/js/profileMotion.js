// How the profile and the calendar move: a day of the calendar grows into its page in the profile and back, the days
// turn around once they've loaded and into those of another month, the day page slides on to another day and fills in
// once that has loaded, the pieces of a day's solution make way for the next one's, and bubbles pop out of their
// arrows.
// With reduced motion, everything changes at once instead.
function createProfileMotion() {
  const { $, add } = Page;
  const EASE = 'cubic-bezier(.3, 0, .1, 1)';
  const EASE_OUT = 'cubic-bezier(.2, .7, .2, 1)';

  // Plays sets of animations. `stop` finishes them at once, for the next one to start over, so quick taps never wait.
  function createStage() {
    const playing = new Set(); // what finishes each set
    // `build` is given `move`, to animate an element for some milliseconds, and `after`, for what to do at the end.
    // `start` is a time from performance.now, or else it starts with the next frame, whenever that comes.
    function play(build) {
      const moves = [];
      const endings = [];
      const finish = () => {
        if (!playing.delete(finish)) return;
        moves.forEach((animation) => animation.cancel());
        endings.forEach((ending) => ending());
      };
      playing.add(finish);
      build((element, frames, duration, { delay = 0, easing = EASE, fill = 'both', start } = {}) => {
        const animation = element.animate(frames, { duration, delay, easing, fill });
        if (start !== undefined) animation.startTime = start;
        moves.push(animation);
      }, (ending) => endings.push(ending));
      Promise.allSettled(moves.map((animation) => animation.finished)).then(finish);
    }
    return { play, stop: () => playing.forEach((finish) => finish()), get isPlaying() { return playing.size > 0; } };
  }
  const page = createStage();
  const month = createStage();
  const bubbles = createStage();
  const solution = createStage();
  const strip = createStage();
  const title = createStage(); // the month over the strip
  const arrival = createStage(); // what has loaded for a day

  // --- While something loads --------------------------------------------------------------
  // The color of something blank, with the wave where it is now.
  const colorNow = (element) => {
    const share = getComputedStyle(element, '::after').opacity * 100;
    return `color-mix(in srgb, var(--line) ${share}%, var(--soft))`;
  };
  // A copy that the wave has stopped in. A copy's own wave would start over.
  const BLANK = '.stat-cards.loading > div, .month .loading, .day-blank span';
  function freeze(element) {
    const copy = element.cloneNode(true);
    const all = (root) => [root, ...root.querySelectorAll('*')];
    const copies = all(copy);
    all(element).forEach((part, i) => {
      if (!part.matches(BLANK)) return;
      copies[i].classList.add('still');
      copies[i].style.background = colorNow(part);
    });
    return copy;
  }
  // Parts of the day page go blank at different times. This has them all go by when the first of them did.
  function joinWave() {
    if (Settings.calm) return;
    const waves = $('history-day').getAnimations({ subtree: true })
      .filter(({ animationName }) => animationName === 'wave');
    const start = Math.min(...waves.map(({ startTime }) => startTime ?? document.timeline.currentTime));
    waves.forEach((animation) => { animation.startTime = start; });
  }

  // While the day page opens, or goes on to another day or solution, `oncePageStops` has something wait for that.
  let waiting = null;
  const isPageMoving = () => page.isPlaying || strip.isPlaying || solution.isPlaying;
  function endWait() {
    const change = waiting;
    waiting = null;
    change?.();
  }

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
    inside.append(pane);
    return copy;
  }

  // What moves goes in a layer over what the dialog shows now, until the end.
  function addLayer(after) {
    const dialog = $('profile');
    const closeButton = dialog.querySelector('.close');
    // The scroll bar is gone while everything moves, and the button stays where it is once the bar is back.
    const scrollBar = dialog.offsetWidth - dialog.clientWidth;
    closeButton.style.right = `${parseFloat(getComputedStyle(closeButton).right) + scrollBar}px`;
    dialog.classList.add('moving');
    const layer = add(dialog, 'div', 'profile-layer');
    layer.style.top = `${dialog.scrollTop}px`;
    after(() => {
      layer.remove();
      dialog.classList.remove('moving');
      closeButton.style.right = '';
    });
    return layer;
  }

  // `change` shows the day's page, or the profile again if `opening` is false.
  function turnPage(dayKey, opening, change) {
    page.stop();
    month.stop(); // The copies can't have these halfway.
    solution.stop();
    strip.stop();
    pullStrip(0); // The profile can close in the middle of a pull.
    title.stop();
    arrival.stop();
    if (Settings.calm) {
      change();
      return;
    }
    const dialog = $('profile');
    const pane = () => dialog.querySelector(dialog.classList.contains('on-day') ? '.history-day' : '.profile-main');
    // As tall as it is now, since the space in a day's page depends on that.
    const copyPane = (copyOf = (element) => element.cloneNode(true)) => {
      const copy = copyOf(pane());
      copy.style.height = getComputedStyle(pane()).height;
      return copy;
    };
    let day = opening && placeOf(dayKey);
    const old = copyPane(freeze);
    // If there's a scroll bar, it leaves them less width.
    const view = () => ({ width: dialog.clientWidth, scrolled: dialog.scrollTop });
    const oldView = view();
    change();
    day ||= placeOf(dayKey);
    // Both are as tall. It's to the fraction of a pixel, so that nothing jumps at the end.
    const height = parseFloat(getComputedStyle(dialog).height);
    const newView = view();

    page.play((move, after) => {
      const layer = addLayer(after);
      const way = (small, large) => (opening ? [small, large] : [large, small]);
      const duration = opening ? 400 : 340;
      // Browsers can move and fade things apart from the rest of the page. In Safari, those then run ahead of what the
      // page has to draw itself, such as the window below. Variables always change along with the page, so everything
      // goes by those. --grown goes from 0, for the day in the calendar, to 1, for its page, and `mix` follows it.
      const mix = (small, large, unit = 'px') => `calc(${small}${unit} + ${large - small}${unit} * var(--grown))`;
      const grow = (element, styles) => {
        Object.assign(element.style, styles);
        move(element, { '--grown': way(0, 1) }, duration);
      };
      const now = copyPane();
      move(pane(), { opacity: [0, 0] }, duration); // The copies stand in for it.
      const [profile, dayPage] = opening ? [[old, oldView], [now, newView]] : [[now, newView], [old, oldView]];
      grow(addCopy(layer, ...profile, height), { opacity: mix(1, 0.35, '') });

      // A window opens from the day's square to the whole page.
      const lifted = add(layer, 'div', 'profile-lifted');
      const right = layer.offsetWidth - day.left - day.width;
      const bottom = height - day.top - day.height;
      const addWindow = (className, above, smallRound, largeRound) => {
        const element = add(lifted, 'div', className);
        element.style.height = `${height}px`;
        const sides = [mix(day.top - above, 0), mix(right, 0), mix(bottom, 0), mix(day.left, 0)];
        grow(element, { clipPath: `inset(${sides.join(' ')} round ${mix(smallRound, largeRound)})` });
        return element;
      };
      const box = addWindow('profile-box', 0, day.width * 0.22, 10);

      // What's in it is always as wide as the window. At first, it's the day as it is in the calendar, on its color.
      const scale = day.width / layer.offsetWidth;
      const contents = addCopy(box, ...dayPage, Math.max(height, day.height / scale));
      const front = add(contents, 'div', 'profile-front');
      const place = `translate(${mix(day.left, 0)}, ${mix(day.top, 0)})`;
      grow(contents, { transform: `${place} scale(${mix(scale, 1, '')})` });
      // The day has a window of its own, with room for the tabs that stick out at the top.
      addWindow('profile-face month', day.height * 0.15, 0, 0).append(day.face);
      front.style.background = getComputedStyle(day.face).backgroundColor;
      Object.assign(day.face.style, { width: `${day.width}px`, height: `${day.height}px` });
      Object.assign(day.face.style, { borderColor: 'transparent', backgroundColor: 'transparent' }); // The front has its color.
      grow(day.face, { transform: `${place} scale(${mix(1, 1 / scale, '')})` });
      // The number is mostly gone before the page comes through, so that they're hardly on top of each other.
      // The window moves the most at the start, both ways. So the fades come early when opening, late when going back,
      // and the window looks much the same at each size.
      const fade = (element, [start, end]) => {
        element.style.opacity = 'var(--shown)';
        move(element, { '--shown': way(1, 0) }, duration * (end - start),
          { delay: duration * start, easing: 'ease-in-out' });
      };
      fade(day.face, opening ? [0.065, 0.158] : [0.5, 0.8]);
      fade(front, opening ? [0.096, 0.304] : [0.25, 0.7]);
      const shadow = (strength) => `drop-shadow(0 2px 8px rgb(0 0 0 / ${strength}))`;
      const shadowDelay = opening ? 0 : duration * 0.7;
      move(lifted, { filter: way(shadow(0), shadow(0.3)) }, duration * 0.3, { delay: shadowDelay, easing: 'linear' });
      after(endWait);
    });
  }

  // --- Turning the days around --------------------------------------------------------------
  // The days of one month turn away, and those of the next turn up in their place. While they're still doing that, they
  // can already turn on to another month, so each wave of turning days can follow right behind the last.
  // `by` is which way they turn, as in turnMonth, and `delayOf` is when each day sets off.
  const TURN_AWAY = 150;
  const TURN_UP = 190;
  const LEAST_SHOWN = 60; // how long a day at least shows a month, when a wave from the other side catches up
  const WAVE_STEP = 24; // between one day setting off and the next, in a week or down a column
  let flips = []; // when each day has one month make way for the next, for the latest wave, by performance.now
  let wave = null; // that wave: when it began, and `by`
  function playMonth(build) {
    const mark = () => $('history-month').classList.toggle('turning', month.isPlaying);
    month.play((move, after) => {
      mark();
      after(mark);
      build(move, after);
    });
  }
  // Just past edge on, the back of a day is hidden. Exactly edge on, it would be a thin line.
  const turned = (degrees) => ({ transform: `perspective(260px) rotateY(${degrees}deg)` });
  function turnDays(move, oldGrid, grid, by, delayOf) {
    const now = performance.now();
    wave = { start: now, by };
    for (let i = 0; i < 31; i++) { // One of the months may have fewer days.
      const last = flips[i] ?? 0;
      flips[i] = Math.max(now + delayOf(i) + TURN_AWAY, last + LEAST_SHOWN);
      // It can't turn away before it has begun to turn up. It goes on from however far it has come.
      const duration = Math.min(TURN_AWAY, flips[i] - last);
      const day = oldGrid.children[i];
      const delay = flips[i] - now - duration;
      if (day) move(day, [turned(-91 * by)], duration, { delay, easing: 'ease-in', fill: 'forwards', start: now });
    }
    turnUp(move, grid);
  }
  // `from` is the first day that isn't turning up yet.
  function turnUp(move, grid, from = 0) {
    const now = performance.now();
    [...grid.children].slice(from).forEach((day, i) => {
      const delay = flips[from + i] - now;
      move(day, [turned(91 * wave.by), turned(0)], TURN_UP, { delay, easing: EASE_OUT, start: now });
    });
  }
  // Puts a copy of an element in its place, until the end.
  function addOld(after, old, current, className) {
    old.classList.add(className);
    old.inert = true;
    old.ariaLive = 'off';
    current.after(old);
    after(() => old.remove());
  }
  const placeOver = (old, current) => Object.assign(old.style,
    { top: `${current.offsetTop}px`, left: `${current.offsetLeft}px`, width: `${current.offsetWidth}px` });
  // One text, or more than that, slides a bit and fades away, and the next comes in from the side that `by` says, or
  // from below if `axis` is Y.
  // `current` is an element, or a list of those that `old` has a copy of.
  // The fades go by how far it has slid, not by time. Most of the slide is over so soon that fades of their own would
  // leave nothing there for a moment, and then have the next text show up all at once.
  const SLIDE = 320;
  function slideText(move, after, old, current, className, by, axis = 'X') {
    const parts = [current].flat();
    const slide = (element, frames) => move(element, frames, SLIDE, { easing: EASE_OUT });
    const aside = (x) => ({ transform: `translate${axis}(${x}px)`, opacity: 0 });
    const here = { transform: 'none', opacity: 1 };
    addOld(after, old, parts.at(-1), className);
    slide(old, [here, { opacity: 0, offset: 0.6 }, aside(-16 * by)]);
    for (const part of parts) slide(part, [aside(16 * by), { opacity: 0, offset: 0.3 }, here]);
  }

  // Stats come up in their cards, one card after another. `colors` are the cards' while they were blank, if they were.
  function raiseStats(move, cards, colors) {
    cards.forEach((card, i) => {
      if (colors) move(card, { backgroundColor: [colors[i], 'var(--soft)'] }, 200, { easing: 'linear' });
      for (const part of card.children) {
        const frames = { opacity: [0, 1], transform: ['translateY(9px)', 'none'] };
        move(part, frames, 260, { delay: i * 45, easing: EASE_OUT });
      }
    });
  }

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
    flips = [];
    // If it's there before the dialog is, it looks like it always was.
    if (Settings.calm || !dialog.open || dialog.getAnimations().some(({ animationName }) => animationName === 'rise')) {
      change();
      return;
    }
    const grid = $('history-month');
    const statsNow = () => [...dialog.querySelectorAll('#history-stats > div')];
    const wasBlank = grid.classList.contains('loading');
    const oldGrid = grid.cloneNode(true);
    const dayColors = wasBlank ? [...grid.children].map(colorNow) : [];
    const statColors = wasBlank ? statsNow().map(colorNow) : null;
    change();
    placeOver(oldGrid, grid);

    playMonth((move, after) => {
      // The wave stops where it is.
      if (wasBlank) {
        oldGrid.classList.add('still');
        [...oldGrid.children].forEach((day, i) => { day.style.background = dayColors[i]; });
      }
      addOld(after, oldGrid, grid, 'old-month');
      turnDays(move, oldGrid, grid, 1, (i) => ((i % 7) + Math.floor(i / 7)) * WAVE_STEP);
      raiseStats(move, statsNow(), statColors);
      if (!wasBlank) return;
      for (const id of ['key-open', 'history-note']) move($(id), { opacity: [0, 1] }, 240, { easing: 'linear' });
    });
  }

  // --- Between months -----------------------------------------------------------------------
  // The days turn around in a wave, with the other month on their backs. `by` is 1 for a later month, or -1 for an
  // earlier one, which `change` shows. Quick clicks each send a wave, and all of them play out.
  // Sooner than this after the last wave, in ms, the backs of its days can't be seen yet, so they just get the newest
  // month instead, on the same buttons. That way there are only ever a few waves at once, however fast the clicks are.
  const WAVE_GAP = 90;
  let isTurning = false; // while `change` runs
  function showOther(change) {
    isTurning = true;
    change();
    isTurning = false;
  }
  let oldName = null;
  function turnMonth(by, change) {
    if (Settings.calm) {
      month.stop();
      change();
      return;
    }
    const grid = $('history-month');
    const name = $('history-name');
    const keyButton = $('key-open'); // It's right beside the name.
    const isFollowing = month.isPlaying; // right behind another wave
    if (isFollowing && performance.now() - wave.start < WAVE_GAP) {
      const { length } = grid.children;
      showOther(change);
      if (grid.children.length > length) playMonth((move) => turnUp(move, grid, length)); // It has more days.
      return;
    }
    const oldGrid = grid.cloneNode(false);
    oldGrid.append(...grid.children); // the days themselves, since they may still be turning
    if (!isFollowing) oldName = name.cloneNode(true);
    const wasKeyHidden = keyButton.hidden;
    const keyLeft = keyButton.getBoundingClientRect().left;
    showOther(change);
    // Measured before anything else is added, so that the browser only has to lay the page out once for it.
    const shift = keyLeft - keyButton.getBoundingClientRect().left; // The name has another width now.
    placeOver(oldGrid, grid);

    playMonth((move, after) => {
      if (wasKeyHidden) move(keyButton, { opacity: [0, 1] }, 240, { easing: 'linear' });
      addOld(after, oldGrid, grid, 'old-month');
      if (isFollowing) {
        // The names would pile up, so there's only the newest.
        oldName?.remove();
        const transform = [`translateX(${16 * by}px)`, 'none'];
        move(name, { opacity: [0.4, 1], transform }, 160, { easing: EASE_OUT });
        move(keyButton, { transform }, 160, { easing: EASE_OUT });
      } else {
        slideText(move, after, oldName, name, 'old-name', by);
        if (!wasKeyHidden) move(keyButton, { transform: [`translateX(${shift}px)`, 'none'] }, 340);
      }

      // From the side of the button that was pressed, and a little later in each week.
      turnDays(move, oldGrid, grid, by, (i) => ((by > 0 ? 6 - (i % 7) : i % 7) + Math.floor(i / 7)) * WAVE_STEP);
    });
  }

  // --- Between days ---------------------------------------------------------------------------
  // The strip of days slides along until the new day is in the middle. The cards stay in place, and what they say makes
  // way for the next day's, like everything below them. So does the title, but only for another month.
  // --pulled is how many days it is to the right of where it belongs.
  const pullStrip = (days) => $('day-strip').style.setProperty('--pulled', days);
  // Has it stay where it is right now, and returns where that is.
  function holdStrip() {
    const pulled = Number(getComputedStyle($('day-strip')).getPropertyValue('--pulled'));
    strip.stop();
    pullStrip(pulled);
    return pulled;
  }
  function slideStrip(move, pulled) {
    pullStrip(0);
    move($('day-strip'), { '--pulled': [pulled, 0] }, SLIDE, { easing: EASE_OUT });
  }
  // It wasn't pulled far enough for another day.
  function settleStrip() {
    const pulled = holdStrip();
    if (Settings.calm) pullStrip(0);
    else {
      strip.play((move, after) => {
        slideStrip(move, pulled);
        after(endWait);
      });
    }
  }
  // `by` is how many days to go, and `change` shows the new one.
  function turnDay(by, change) {
    if (Settings.calm) {
      pullStrip(0);
      change();
      return;
    }
    const pulled = holdStrip() + by;
    page.stop();
    solution.stop();
    arrival.stop();
    const name = $('day-name');
    const about = $('day-about');
    const boxes = [...$('day-cards').children];
    const cards = boxes.map((card) => [...card.children]);
    const wasBlank = $('day-cards').classList.contains('loading');
    const colors = wasBlank ? boxes.map(colorNow) : [];
    const [nameBefore, ...cardsBefore] = [name, ...boxes].map((element) => element.cloneNode(true));
    const aboutBefore = freeze(about);
    cardsBefore.forEach((card) => card.classList.toggle('loading', wasBlank)); // They're hidden then.
    placeOver(nameBefore, name);
    placeOver(aboutBefore, about);
    aboutBefore.style.height = getComputedStyle(about).height; // It has space above and below what's in it.
    change();
    const way = Math.sign(by);
    // It's apart from the rest, so that going on to another day of the new month doesn't cut it short.
    if (name.textContent !== nameBefore.textContent) {
      title.stop();
      title.play((move, after) => slideText(move, after, nameBefore, name, 'old-text', way));
    }
    strip.play((move, after) => {
      slideStrip(move, pulled);
      slideText(move, after, aboutBefore, about, 'old-text', way);
      cards.forEach((parts, i) => slideText(move, after, cardsBefore[i], parts, 'old-text', way));
      if (wasBlank && !$('day-cards').classList.contains('loading')) {
        boxes.forEach((card, i) => move(card, { backgroundColor: [colors[i], 'var(--soft)'] }, 200, { easing: 'linear' }));
      }
      after(endWait);
    });
  }

  // --- Once a day has loaded ------------------------------------------------------------------
  // The stats come up like the profile's, and the solution, or what's in its place, slides in from below.
  function revealDay(change) {
    if (Settings.calm) {
      change();
      return;
    }
    const about = $('day-about');
    const cards = [...$('day-cards').children];
    const colors = cards.map(colorNow);
    const before = freeze(about);
    placeOver(before, about);
    before.style.height = getComputedStyle(about).height; // It has space above and below what's in it.
    change();
    arrival.play((move, after) => {
      raiseStats(move, cards, colors);
      slideText(move, after, before, about, 'old-text', 1, 'Y');
    });
  }
  // The days of the strip turn around like the calendar's. `days` are the blank ones, and `change` shows what has
  // loaded.
  function turnLoaded(days, change) {
    if (Settings.calm || !days.length) {
      change();
      return;
    }
    const before = days.map(freeze);
    change();
    const loaded = days.filter((day) => !day.classList.contains('loading'));
    if (!loaded.length) return;
    // Added to the transforms that put them in their places. Only one side of a day is ever there, since not every
    // browser hides the backs of what it turns.
    const turn = (degrees, visibility = 'visible') => ({ ...turned(degrees), composite: 'add', visibility });
    arrival.play((move, after) => {
      loaded.forEach((day, i) => {
        const old = before[days.indexOf(day)];
        const delay = i * WAVE_STEP;
        addOld(after, old, day, 'old-day');
        move(old, [turn(0), turn(-91, 'hidden')], TURN_AWAY, { delay, easing: 'ease-in' });
        move(day, [turn(91, 'hidden'), turn(0)], TURN_UP, { delay: delay + TURN_AWAY, easing: EASE_OUT });
      });
    });
  }

  // --- Between a day's solutions --------------------------------------------------------------
  // The keyframes of something that only changes for `duration` of the `total` milliseconds it takes. Browsers go over
  // the page again whenever an animation starts or ends. When they all do that together, that's only twice.
  const inTurn = (first, last, { delay, duration, total, easing }) => [
    first, { ...first, offset: delay / total, easing }, { ...last, offset: (delay + duration) / total }, last,
  ];

  // The pieces shrink away, and pop in where they are in the other solution, which `change` shows, one by one from the
  // top left. Those with the same place in both stay there. `from` and `to` are the places, as Puzzle.locate gives
  // them, and `by` is 1 for the next solution, or -1 for the previous one.
  function turnSolution(by, from, to, change) {
    page.stop();
    strip.stop();
    solution.stop();
    if (Settings.calm) {
      change();
      return;
    }
    const board = $('day-board');
    const texts = [$('day-label'), $('day-text')];
    const dots = $('day-dots');
    const isMoving = ({ o, at }, i) => {
      const old = from[i];
      return o.turns !== old.o.turns || o.flipped !== old.o.flipped || at.x !== old.at.x || at.y !== old.at.y;
    };
    const moving = to.map((_, i) => i).filter((i) => isMoving(to[i], i));
    const oldPieces = moving.map((i) => board.children[i].cloneNode(true));
    const oldTexts = texts.map((text) => text.cloneNode(true));
    const oldDot = [...dots.children].findIndex((dot) => dot.classList.contains('current'));
    change();
    texts.forEach((text, i) => placeOver(oldTexts[i], text));

    solution.play((move, after) => {
      for (const piece of oldPieces) {
        board.append(piece);
        move(piece, { opacity: [1, 0], scale: [1, 0.7] }, 130, { easing: 'ease-in' });
      }
      after(() => oldPieces.forEach((piece) => piece.remove()));
      const fromCorner = ({ at }) => at.x - at.y;
      const total = 110 + (moving.length - 1) * 38 + 260;
      moving.sort((a, b) => fromCorner(to[a]) - fromCorner(to[b])).forEach((i, turn) => {
        const pop = { delay: 110 + turn * 38, duration: 260, total, easing: 'cubic-bezier(.3, 1.45, .5, 1)' };
        move(board.children[i], inTurn({ scale: 0.55 }, { scale: 1 }, pop), total, { easing: 'linear' });
        const fade = { ...pop, duration: 90, easing: 'linear' };
        move(board.children[i], inTurn({ opacity: 0 }, { opacity: 1 }, fade), total, { easing: 'linear' });
      });

      texts.forEach((text, i) => slideText(move, after, oldTexts[i], text, 'old-text', by));
      after(endWait);
      const newDot = [...dots.children].findIndex((dot) => dot.classList.contains('current'));
      if (oldDot < 0 || newDot < 0) return; // It's in words.
      const [on, off] = [newDot, oldDot].map((i) => getComputedStyle(dots.children[i]).backgroundColor);
      move(dots.children[oldDot], { backgroundColor: [on, off] }, 200, { easing: 'linear' });
      move(dots.children[newDot], { backgroundColor: [off, on] }, 200, { easing: 'linear' });
    });
  }

  // --- Bubbles ------------------------------------------------------------------------------
  // `card` is the part of it to have in view.
  function showBubble(bubble, value, card) {
    bubbles.stop();
    const wasHidden = bubble.hidden;
    bubble.hidden = !value;
    // On short screens, it may not all be in view.
    if (value) card.scrollIntoView({ block: 'nearest', behavior: Settings.calm ? 'auto' : 'smooth' });
    if (Settings.calm || wasHidden !== value) return;
    bubble.hidden = false;
    bubbles.play((move, after) => {
      after(() => { bubble.hidden = !value; });
      move(bubble, { opacity: value ? [0, 1] : [1, 0] }, value ? 90 : 120, { easing: 'linear' });
      if (value) move(bubble, { transform: ['scale(.35)', 'none'] }, 280, { easing: 'cubic-bezier(.3, 1.45, .5, 1)' });
      else move(bubble, { transform: ['none', 'scale(.7)'] }, 130, { easing: 'ease-in' });
    });
  }

  function stop() {
    for (const stage of [page, month, bubbles, solution, strip, title, arrival]) stage.stop();
  }

  return {
    turnPage, turnMonth, turnDay, turnSolution, reveal, showBubble, stop,
    holdStrip, pullStrip, settleStrip,
    revealDay, turnLoaded, joinWave,
    oncePageStops(change) { waiting = change; },
    get isPageMoving() { return isPageMoving(); },
  };
}
