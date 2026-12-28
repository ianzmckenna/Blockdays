// Small helpers for the page around the board: finding and adding elements, and wording.
const Page = (() => {
  const $ = (id) => document.getElementById(id);

  let dialogs; // Searching the page for an open one would take longer, and this is asked for every frame.
  function isDialogOpen() {
    dialogs ??= [...document.querySelectorAll('dialog')];
    return dialogs.some((dialog) => dialog.open);
  }

  const add = (parent, tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    parent.append(element);
    return element;
  };

  // A flat square in a piece's colors. style.css picks the ones for the theme.
  const paint = (element, piece) => {
    element.classList.add('swatch');
    for (const [name, dark] of [['light', false], ['dark', true]]) {
      const { color, edge } = Settings.colorsOf(piece, dark);
      element.style.setProperty(`--${name}-color`, color);
      element.style.setProperty(`--${name}-edge`, edge);
    }
  };

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const clockText = (seconds) => {
    const s = Math.floor(seconds);
    const rest = `${Math.floor(s / 60) % 60}:${String(s % 60).padStart(2, '0')}`;
    return s < 3600 ? rest : `${Math.floor(s / 3600)}:${rest.padStart(5, '0')}`;
  };

  const solutionLabel = (number) => `#${String(number).padStart(3, '0')}`;
  const hintText = (hints) => (hints ? plural(hints, 'hint') : 'no hints');

  function untilTomorrow() {
    const now = new Date();
    const left = Math.max(0, (new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 1000);
    return `Next puzzle in ${Math.floor(left / 3600)}h ${Math.floor(left / 60) % 60}m`;
  }

  // The numbers at the top of the profile. `best` is in seconds, or null.
  function drawFigures(list, { solved, streak, longest, best }) {
    list.replaceChildren();
    const bestText = best === null ? '—' : clockText(best);
    for (const [label, value] of [
      ['Solved', solved], ['Current streak', streak], ['Best time', bestText], ['Best streak', longest],
    ]) {
      const box = add(list, 'div');
      add(box, 'dt', '', label);
      add(box, 'dd', '', value);
    }
  }

  // Gives a solution's badge one of the looks from Records, and returns that in words. An empty one can't be pressed.
  function drawBadge(badge, look) {
    const text = Records.LOOK_TEXTS[look].replace('s', 'S');
    badge.className = `badge ${look}`;
    badge.ariaLabel = text;
    badge.disabled = !look;
    return text;
  }

  return { $, isDialogOpen, add, paint, clockText, solutionLabel, hintText, untilTomorrow, drawFigures, drawBadge };
})();
