// The strip of days on the day page: the picked day in the middle, and those around it on either side.
// Pressing one of them picks it, and so does pulling the strip along until it's in the middle.
// `calendar` is from calendars.js, and `motion` from profileMotion.js. `onPick` is given how many days to go.
function createDayStrip(calendar, motion, onPick) {
  const { $, add } = Page;
  const FURTHEST = 7; // how many days a pull can go
  const SPARE = 4; // how many more there are on either side, for the strip to never run out
  const MOST_SEEN = 3; // how many there are to see on either side: see .day-strip-box in style.css
  const strip = $('day-strip');

  const days = [];
  for (let away = -FURTHEST - SPARE; away <= FURTHEST + SPARE; away++) {
    const button = add(strip, 'button');
    add(button, 'span');
    button.style.setProperty('--away', away);
    button.style.setProperty('--steps', Math.max(0, away + MOST_SEEN)); // how far along it is in the wave
    button.tabIndex = -1; // The arrows are for the keyboard.
    button.ariaHidden = Math.abs(away) > MOST_SEEN;
    button.ariaCurrent = away ? 'false' : 'date';
    button.addEventListener('click', () => { if (away) onPick(away); });
    days.push({ button, away });
  }

  function draw(picked) {
    // The ones to see that were blank, and may have loaded by now.
    const blank = days.filter(({ button, away }) => (
      Math.abs(away) <= MOST_SEEN && button.classList.contains('loading') && button.dataset.day === Dates.near(picked, away)));
    motion.turnLoaded(blank.map(({ button }) => button), () => {
      for (const { button, away } of days) {
        button.dataset.day = Dates.near(picked, away);
        button.children[0].textContent = Dates.monthAndDay(button.dataset.day).day;
      }
      calendar.drawDays(days.map(({ button }) => button));
    });
  }

  // --- Pulling it along ---------------------------------------------------------------------
  const keepWithin = (count) => Math.max(-FURTHEST, Math.min(FURTHEST, count));
  let pull = null; // { id, x, startX, time, speed, from, dayWidth }, where `from` is only there once it moves
  let wasPulled = false; // Letting go of the strip can count as a click on a day.

  strip.addEventListener('pointerdown', (e) => {
    wasPulled = false;
    if (!e.isPrimary || e.button) return;
    pull = { id: e.pointerId, x: e.clientX, startX: e.clientX, time: e.timeStamp, speed: 0 };
  });
  strip.addEventListener('pointermove', (e) => {
    if (pull?.id !== e.pointerId) return;
    if (pull.from === undefined) {
      if (Math.abs(e.clientX - pull.startX) < 8) return; // It may still be a click.
      strip.setPointerCapture(e.pointerId);
      wasPulled = true;
      pull.from = motion.holdStrip();
      const [one, next] = days.slice(-2).map(({ button }) => button.getBoundingClientRect().left);
      pull.dayWidth = next - one;
    }
    // In pixels per millisecond, mostly from the last few moves.
    const speed = (e.clientX - pull.x) / Math.max(1, e.timeStamp - pull.time);
    Object.assign(pull, { speed: 0.6 * speed + 0.4 * pull.speed, x: e.clientX, time: e.timeStamp });
    motion.pullStrip(keepWithin(pull.from + (e.clientX - pull.startX) / pull.dayWidth));
  });
  function letGo(e) {
    if (pull?.id !== e.pointerId) return;
    const { from, speed, time, startX, dayWidth } = pull;
    pull = null;
    if (from === undefined) return;
    // A flick goes on a bit further, unless the finger stopped first.
    const further = e.type === 'pointerup' && e.timeStamp - time < 60 ? speed * 130 : 0;
    const by = keepWithin(-Math.round(from + (e.clientX - startX + further) / dayWidth));
    if (e.type === 'pointerup' && by) onPick(by);
    else motion.settleStrip();
  }
  // Anywhere on the page, since a mouse can leave the strip before it's pulled, and be let go of elsewhere.
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, letGo);
  strip.addEventListener('click', (e) => { if (wasPulled) e.stopPropagation(); }, true);

  return { draw };
}
