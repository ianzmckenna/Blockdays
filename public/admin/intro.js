// Controls for the opening screen, opened with ?intro on your own computer. Nothing here is deployed.
// Changes stay in this browser until they're pasted over INTRO in js/layout.js.
// `showIntro` lines everything up with new values, if the opening screen is open.
function IntroAdmin({ INTRO, setIntro }, showIntro) {
  const LOWEST = 15; // any lower, and the camera can end up under the table on a phone
  const DEGREES_PER_PIXEL = 0.3;

  const SIZE = { min: 50, max: 200 }; // percent
  const percent = { step: 1, unit: '%', scale: 100 };
  const seconds = { min: 1, max: 60, step: 0.1, unit: 's' };
  const SECTIONS = [
    ['Camera', {
      cameraHeight: { label: 'Height', hint: 'Degrees above the table. 90° looks straight down.', min: LOWEST, max: 90, step: 0.1, unit: '°' },
      cameraTurn: { label: 'Turn', hint: 'How far around the board the camera is, to the right', min: -180, max: 180, step: 1, unit: '°' },
      fieldOfView: { label: 'Perspective', hint: 'Field of view. Higher makes near things bigger and far things smaller. Lower is flatter.', min: 12, max: 60, step: 1, unit: '°' },
    }],
    ['Picture', {
      size: { label: 'Size', hint: '100% just fits on the screen', ...SIZE, ...percent },
      moveRight: { label: 'Move right', hint: 'In parts of the screen’s width', min: -50, max: 50, ...percent },
      moveUp: { label: 'Move up', hint: 'In parts of the screen’s height', min: -50, max: 50, ...percent },
    }],
    ['Pieces', {
      pieceHeight: { label: 'Height', hint: 'Of the lowest piece above the board, in squares', min: 0.5, max: 12, step: 0.1, unit: '' },
      pieceStep: { label: 'Height differences', hint: 'Between one piece and the next, in squares', min: 0, max: 1.5, step: 0.01, unit: '' },
      pieceSpread: { label: 'Spread', hint: '100% has them side by side', min: 100, max: 200, ...percent },
    }],
    ['Movement', {
      bobHeight: { label: 'Bobbing', hint: 'How far the pieces go up and down, in squares', min: 0, max: 1.5, step: 0.01, unit: '' },
      bobSeconds: { label: 'Time to bob', hint: 'There and back', ...seconds },
      swayAngle: { label: 'Swaying', hint: 'How far the board turns to either side', min: 0, max: 90, step: 0.1, unit: '°' },
      swaySeconds: { label: 'Time to sway', hint: 'There and back', ...seconds },
    }],
  ];
  const MOVEMENT = Object.keys(SECTIONS.find(([title]) => title === 'Movement')[1]);

  const canvas = document.getElementById('scene');
  let adjusting = false; // holding still, so that dragging moves the camera

  const { values, change, draw, show } = createAdminPanel({
    title: 'Opening screen',
    name: 'INTRO',
    defaults: INTRO,
    saved: 'blockdays-intro',
    sections: SECTIONS,
    views: ['Hold still', 'What players see'],
    side: 'left', // The board is on the right.
    tip: 'Drag to move the camera. Scroll to change the size.',
    onView(on) {
      adjusting = on;
      document.body.classList.toggle('intro-adjusting', on);
      apply();
    },
    onChange(_, changed) {
      // Movement can't be seen while holding still.
      if (adjusting && changed.length && changed.every((name) => MOVEMENT.includes(name))) show(false);
      else apply();
      return `The picture is fitted to the screen, so raising or spreading the pieces makes it smaller. Raise Size to make up for that.${
        Settings.calm ? ' Nothing bobs or sways now, because reduced motion is on.' : ''}`;
    },
  });

  function apply() {
    setIntro(adjusting ? { ...values, swayAngle: 0, bobSeconds: Infinity } : { ...values });
    showIntro();
  }

  // These run before the game's own handlers, which would spin the board.
  const clamp = (value, { min, max }) => Math.max(min, Math.min(max, value));
  let drag = null;
  const endDrag = (e) => { if (e.pointerId === drag?.id) drag = null; };
  const handlers = {
    pointerdown(e) {
      if (drag || e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    },
    pointermove(e) {
      if (e.pointerId !== drag?.id) return;
      const turn = values.cameraTurn - (e.clientX - drag.x) * DEGREES_PER_PIXEL;
      const height = values.cameraHeight + (e.clientY - drag.y) * DEGREES_PER_PIXEL;
      Object.assign(drag, { x: e.clientX, y: e.clientY });
      change({
        cameraTurn: Number((turn - 360 * Math.round(turn / 360)).toFixed(1)),
        cameraHeight: Number(clamp(height, { min: LOWEST, max: 90 }).toFixed(1)),
      });
    },
    pointerup: endDrag,
    pointercancel: endDrag,
    wheel(e) {
      if (!e.ctrlKey) change({ size: Number((clamp(values.size * 100 * Math.exp(-e.deltaY * 0.0005), SIZE) / 100).toFixed(3)) });
    },
  };
  for (const [type, handle] of Object.entries(handlers)) {
    addEventListener(type, (e) => {
      if (!adjusting || !document.body.classList.contains('intro') || e.target !== canvas) return;
      e.stopPropagation();
      handle(e);
    }, true);
  }

  draw();
  show(true);
}
