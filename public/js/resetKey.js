// The Reset Game key on the table. Only the look of it: the page has a see-through button in the same place.
function createResetKey(layout, rendering, view, wake) {
  const { TABLE, KEY } = layout;
  const { lerp } = THREE.MathUtils;

  const key = {
    part: rendering.addPart(Shapes.buildKey(KEY.width, KEY.height, KEY.thickness)),
    size: { value: 0, velocity: 0, target: 0 },
    press: { value: 0, velocity: 0, target: 0 },
    glow: { value: 0, velocity: 0, target: 0 },
    isStill: false, // until something here changes
  };
  rendering.addLabel(key.part, 'Reset Game', { z: KEY.thickness + 0.002, paint: 'resetLabel' });

  // While the pointer is on it, all of it is as dark as its edge.
  let shine = 0;
  function paintKey() {
    const [face, edge] = [rendering.mixed('reset'), rendering.mixed('resetEdge')];
    const tint = edge.clone();
    for (const part of ['r', 'g', 'b']) tint[part] = lerp(1, edge[part] / face[part], shine);
    rendering.setPaint('reset', face.multiply(tint));
    rendering.setPaint('resetEdge', edge.multiply(tint));
  }
  rendering.onFade(paintKey);

  // Takes whether the pointer is over the real button, and whether it's pressed.
  function touch({ hover, press }) {
    if (hover !== undefined) key.glow.target = hover ? 1 : 0;
    if (press !== undefined) key.press.target = press ? 1 : 0;
    key.isStill = false;
    wake();
  }
  // Shows a press that was too quick to see, or that came from the keyboard.
  function tap() {
    key.press.value = Math.max(key.press.value, 0.8);
    key.isStill = false;
    wake();
  }

  // Moves the key forward in time. Returns whether it's still moving.
  function move(dt) {
    const target = view.mode === 'intro' ? 0 : 1;
    if (key.isStill && key.size.target === target) return false;
    key.size.target = target;
    const isSizing = moveSpring(key.size, 260, 22, dt);
    const isPressing = moveSpring(key.press, 1900, 57, dt);
    const isGlowing = moveSpring(key.glow, 1400, 75, dt);
    key.isStill = !isSizing && !isPressing && !isGlowing;

    const size = key.size.value > 0.01 ? key.size.value : 0;
    const { matrix } = key.part;
    const [wide] = matrix.elements;
    const tall = matrix.elements[10];
    matrix.makeScale(size, size, size * (1 - key.press.value * 0.55)).setPosition(KEY.x, KEY.y, TABLE);
    if (matrix.elements[0] !== wide || matrix.elements[10] !== tall) rendering.place(key.part);

    const nextShine = Math.max(key.glow.value, Math.min(key.press.value, 1));
    if (nextShine !== shine) {
      shine = nextShine;
      paintKey();
    }
    return !key.isStill;
  }

  // Where the key is on the page, for lining up the real button.
  const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([right, up]) => new THREE.Vector3(
    KEY.x + (right * KEY.width) / 2, KEY.y + (up * KEY.height) / 2, TABLE + KEY.thickness));

  return { touch, tap, move, corners };
}
