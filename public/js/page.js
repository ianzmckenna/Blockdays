// Small helpers for the page around the board: finding and adding elements, and wording.
const Page = (() => {
  const $ = (id) => document.getElementById(id);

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
    const rest = `${String(Math.floor(s / 60) % 60)}:${String(s % 60).padStart(2, '0')}`;
    return s < 3600 ? rest : `${Math.floor(s / 3600)}:${rest.padStart(5, '0')}`;
  };

  // The row of numbers in the statistics and the profile.
  function drawFigures(list, { solved, streak, longest }, bestLabel, best) {
    list.replaceChildren();
    for (const [label, value] of [
      ['Solved', solved], ['Current streak', streak], ['Longest streak', longest], [bestLabel, best === null ? '–' : clockText(best)],
    ]) {
      const box = add(list, 'div');
      add(box, 'dt', '', label);
      add(box, 'dd', '', value);
    }
  }

  return { $, add, paint, plural, clockText, drawFigures };
})();
