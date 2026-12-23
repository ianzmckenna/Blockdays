// The player's settings, kept in this browser. This runs before the page is drawn, so that
// nothing that's turned off flashes up first.
//
// Each one is also a class on the page, for style.css: calm, no-timer, no-hints.
const Settings = (() => {
  const KEY = 'blockdays-settings';
  const DEFAULTS = {
    calm: null, // reduced motion: true, false, or null to do as the device does
    timer: true,
    hints: true,
  };
  const calmDevice = matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;

  let values = { ...DEFAULTS };
  try {
    values = { ...values, ...JSON.parse(localStorage.getItem(KEY)) };
  } catch { /* Nothing saved yet, or storage is off. */ }

  const isCalm = () => values.calm ?? calmDevice.matches;

  const listeners = [];
  function apply() {
    const { classList } = root;
    classList.toggle('calm', isCalm());
    classList.toggle('no-timer', !values.timer);
    classList.toggle('no-hints', !values.hints);
    listeners.forEach((listener) => listener());
  }

  function set(name, value) {
    // Choosing what the device does anyway goes back to following it.
    values[name] = name === 'calm' && value === calmDevice.matches ? null : value;
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch { /* It just won't be remembered. */ }
    apply();
  }

  calmDevice.addEventListener('change', apply);
  apply();

  return {
    set,
    onChange: (listener) => listeners.push(listener),
    get calm() { return isCalm(); },
    get timer() { return values.timer; },
    get hints() { return values.hints; },
  };
})();
