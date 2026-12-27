// The panel that the controls in this folder share: a slider or color for each value, with ways to reset and copy them.
// Changes stay in this browser until they're pasted over the original in the code.
//
// - name: what the values are called in the code, where they're `defaults`
// - saved: where the changes are kept in localStorage
// - sections: [title, { [value's name]: { label, hint, min, max, step, unit, scale } }]; one without `min` is a color
// - views: the labels of two ways to look at the scene. `onView` is called with whether the first one is on.
// - side: where the panel starts, 'left' or 'right'
// - tip: how to use the first view
// - onChange: takes the values, and the names of the ones that were just changed. Returns a note to show under them.
//
// Call `draw` and `show` to start.
function createAdminPanel({
  title: heading, name: constant, defaults, saved: SAVED, sections, views: viewLabels, side, tip, onView, onChange,
}) {
  // Only what's been changed is saved, so everything else follows the code.
  const values = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED)) ?? {};
    for (const name of Object.keys(defaults)) {
      if (typeof saved[name] === typeof defaults[name]) values[name] = saved[name];
    }
  } catch { /* Start from the code's values. */ }

  const add = (parent, tag, className = '', text = '') => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    if (tag === 'button') element.type = 'button';
    parent.append(element);
    return element;
  };

  const style = add(document.head, 'link');
  style.rel = 'stylesheet';
  style.href = 'admin/panel.css';

  const panel = add(document.body, 'aside');
  panel.id = 'admin';
  panel.setAttribute('aria-label', heading);
  // Keep typing here from moving pieces.
  panel.addEventListener('keydown', (e) => e.stopPropagation());

  const top = add(panel, 'div', 'admin-top');
  add(top, 'h2', '', heading);
  // Gets the panel out of the way of what's under it.
  const move = add(top, 'button', 'admin-text admin-move', '⇄');
  function setSide(isLeft) {
    panel.classList.toggle('on-left', isLeft);
    move.title = `Move this panel to the ${isLeft ? 'right' : 'left'}`;
    move.setAttribute('aria-label', move.title);
  }
  move.addEventListener('click', () => setSide(!panel.classList.contains('on-left')));
  setSide(side === 'left');
  const collapse = add(top, 'button', 'admin-text', 'Hide');
  collapse.setAttribute('aria-expanded', 'true');
  collapse.addEventListener('click', () => {
    const collapsed = panel.classList.toggle('collapsed');
    collapse.textContent = collapsed ? 'Show' : 'Hide';
    collapse.setAttribute('aria-expanded', String(!collapsed));
  });

  const views = add(panel, 'div', 'admin-views');
  const viewButtons = viewLabels.map((label, i) => {
    const button = add(views, 'button', '', label);
    button.addEventListener('click', () => show(i === 0));
    return button;
  });
  const tipText = add(document.body, 'p', '', tip);
  tipText.id = 'admin-tip';
  function show(isFirst) {
    viewButtons.forEach((button, i) => button.setAttribute('aria-pressed', String((i === 0) === isFirst)));
    tipText.hidden = !isFirst;
    onView(isFirst);
  }

  const settings = add(panel, 'div', 'admin-settings');
  const rows = {};
  for (const [sectionTitle, fields] of sections) {
    add(settings, 'h3', '', sectionTitle);
    for (const [name, field] of Object.entries(fields)) rows[name] = makeRow(name, field);
  }
  const note = add(settings, 'p', 'admin-note');

  function makeRow(name, { label, hint = '', min, max, step, unit, scale = 1 }) {
    const row = add(settings, 'div', 'admin-row');
    const id = `admin-${name}`;
    const caption = add(row, 'label', '', label);
    caption.htmlFor = id;
    caption.title = hint;
    const inputs = [];
    const input = (parent, type) => {
      const element = add(parent, 'input');
      element.type = type;
      if (type !== 'color') Object.assign(element, { min, max, step });
      inputs.push(element);
      return element;
    };
    const isColor = min === undefined;
    if (isColor) {
      const picker = input(row, 'color');
      picker.id = id;
      picker.addEventListener('input', () => change({ [name]: picker.value }));
    } else {
      const box = add(row, 'div', 'admin-value');
      const number = input(box, 'number');
      number.id = id;
      add(box, 'span', '', unit);
      const slider = input(row, 'range');
      slider.setAttribute('aria-label', label);
      const read = (element) => {
        if (element.value === '') return;
        change({ [name]: THREE.MathUtils.clamp(Number(element.value), min, max) / scale }, element);
      };
      slider.addEventListener('input', () => read(slider));
      number.addEventListener('input', () => read(number));
      number.addEventListener('change', () => draw()); // tidy up anything out of range
    }
    const reset = add(row, 'button', 'admin-reset');
    reset.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 3v5h5"/></svg>';
    const original = isColor ? defaults[name] : `${Number((defaults[name] * scale).toFixed(2))}${unit}`;
    reset.title = `Reset to ${original}`;
    reset.setAttribute('aria-label', `Reset ${wordsOf(name)} to ${original}`);
    reset.addEventListener('click', () => change({ [name]: defaults[name] }));
    return {
      draw(typingIn) {
        for (const element of inputs) {
          if (element !== typingIn) element.value = isColor ? values[name] : Number((values[name] * scale).toFixed(2));
        }
        reset.disabled = values[name] === defaults[name];
      },
    };
  }
  // Such as "sun height" for sunHeight.
  function wordsOf(name) {
    return name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  }

  const bottom = add(panel, 'div', 'admin-bottom');
  const resetAll = add(bottom, 'button', 'pill', 'Reset all');
  resetAll.addEventListener('click', () => change(defaults));
  const copy = add(bottom, 'button', 'pill solid', 'Copy settings');
  copy.addEventListener('click', async () => {
    try {
      await copyText(asCode());
      copy.textContent = 'Copied!';
    } catch {
      copy.textContent = 'Couldn’t copy';
    }
    setTimeout(() => { copy.textContent = 'Copy settings'; }, 1800);
  });
  // Browsers only offer the clipboard to secure pages, which one opened over the network isn't.
  async function copyText(text) {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const area = add(panel, 'textarea', 'admin-copying');
    area.value = text;
    area.readOnly = true;
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    copy.focus();
    if (!copied) throw new Error('Nothing was copied');
  }
  const asCode = () => `  const ${constant} = {\n${Object.entries(values)
    .map(([name, value]) => `    ${name}: ${typeof value === 'string' ? `'${value}'` : value},\n`).join('')}  };`;

  function change(changes, typingIn) {
    for (const [name, value] of Object.entries(changes)) {
      values[name] = typeof value === 'number' ? Number(value.toFixed(4)) : value;
    }
    const changed = Object.entries(values).filter(([name, value]) => value !== defaults[name]);
    try {
      localStorage.setItem(SAVED, JSON.stringify(Object.fromEntries(changed)));
    } catch { /* It just won't be remembered. */ }
    draw(typingIn, Object.keys(changes));
  }

  function draw(typingIn, changed = []) {
    for (const row of Object.values(rows)) row.draw(typingIn);
    resetAll.disabled = Object.keys(defaults).every((name) => values[name] === defaults[name]);
    note.textContent = onChange(values, changed);
  }

  return { values, change, draw, show };
}

// Handles events on the scene before the game does, which would pick up pieces or spin the board. `handlers` has a
// function for each type of event, for as long as `isActive` returns true.
function takeOverScene(handlers, isActive) {
  const canvas = document.getElementById('scene');
  for (const [type, handle] of Object.entries(handlers)) {
    addEventListener(type, (e) => {
      if (e.target !== canvas || !isActive()) return;
      e.stopPropagation();
      handle(e);
    }, true);
  }
}
