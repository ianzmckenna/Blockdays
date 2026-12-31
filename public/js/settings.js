// The player's settings, kept in this browser. This runs before the page is drawn, so that
// it never appears in the wrong colors first.
//
// Each one is also a class on the page, for style.css: dark, flat, calm, no-timer, no-hints.
const Settings = (() => {
  const KEY = 'blockdays-settings';
  const DEFAULTS = {
    view: '3d', // or '2d'
    theme: 'system', // or 'light', or 'dark'
    calm: null, // reduced motion: true, false, or null to do as the device does
    timer: true,
    hints: true,
  };
  const darkDevice = matchMedia('(prefers-color-scheme: dark)');
  const calmDevice = matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;

  let values = { ...DEFAULTS };
  try {
    values = { ...values, ...JSON.parse(localStorage.getItem(KEY)) };
  } catch { /* Nothing saved yet, or storage is off. */ }

  let onlyFlat = false; // whether 3D didn't work, until the player tries it again
  const isFlat = () => onlyFlat || values.view === '2d';
  const isDark = () => (values.theme === 'system' ? darkDevice.matches : values.theme === 'dark');
  const isCalm = () => values.calm ?? calmDevice.matches;

  // Has Safari on iPhones color its bars again, every frame until the theme or a dialog has faded: see style.css.
  let recolorFrame = 0;
  function recolorBars(until = performance.now() + 500) {
    cancelAnimationFrame(recolorFrame); // Switching twice in a frame would undo itself.
    root.classList.toggle('recolor-bars');
    if (performance.now() < until) recolorFrame = requestAnimationFrame(() => recolorBars(until));
  }

  const listeners = [];
  function apply() {
    const { classList } = root;
    classList.toggle('dark', isDark());
    classList.toggle('flat', isFlat());
    classList.toggle('calm', isCalm());
    classList.toggle('no-timer', !values.timer);
    classList.toggle('no-hints', !values.hints);
    document.querySelector('meta[name="theme-color"]').content = isDark() ? '#1f2023' : '#fcfcfc'; // --page in style.css
    recolorBars();
    listeners.forEach((listener) => listener());
  }

  function set(name, value) {
    if (name === 'view') onlyFlat = false;
    // Choosing what the device does anyway goes back to following it.
    values[name] = name === 'calm' && value === calmDevice.matches ? null : value;
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch { /* It just won't be remembered. */ }
    apply();
  }

  // For a browser that can't draw in 3D. It isn't saved, since that may only be for now.
  function goFlat() {
    onlyFlat = true;
    apply();
  }

  for (const device of [darkDevice, calmDevice]) device.addEventListener('change', apply);
  apply();

  // While the colors fade from one theme to the other, the page also has the class "fading".
  for (const type of ['transitionrun', 'transitionend', 'transitioncancel']) {
    root.addEventListener(type, (e) => {
      if (e.target === root) root.classList.toggle('fading', root.getAnimations().length > 0);
    });
  }

  return {
    set,
    goFlat,
    recolorBars,
    // The colors to draw a piece in: { color, edge }.
    colorsOf: (piece, dark) => (dark ? piece.dark : piece),
    onChange: (listener) => listeners.push(listener),
    get view() { return isFlat() ? '2d' : '3d'; },
    get flat() { return isFlat(); },
    get lacks3D() { return onlyFlat; },
    get theme() { return values.theme; },
    get dark() { return isDark(); },
    // How far the colors have faded, from 0 (light) to 1 (dark). style.css sets the pace.
    get darkness() { return Number(getComputedStyle(root).getPropertyValue('--darkness')); },
    get calm() { return isCalm(); },
    get timer() { return values.timer; },
    get hints() { return values.hints; },
  };
})();
