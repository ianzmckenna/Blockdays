// The Reset Game key on the table. Only the look of it: the page has a see-through button in the same place.
function createResetKey(layout, rendering, view, wake) {
  const { TABLE, KEY } = layout;
  const { lerp, clamp } = THREE.MathUtils;
  // It rises out of the table like a piece of it that's pushed up, and turns red on the way. Going back in, it first
  // hops up as far as it bounced when it came out. Both take about as long.
  const RISE = 600; // how stiff the spring is
  const SINK = 330;
  const HOP = 15; // how fast it sets off, in its own thicknesses per second
  const RED_AT = 0.5; // how far out it has all of its color

  const key = {
    part: rendering.addPart(() => Shapes.buildKey(KEY.width, KEY.height, KEY.thickness), { is: 'key' }),
    rise: { value: 0, velocity: 0, target: 0 }, // 0 is level with the table, and 1 is all the way out
    press: { value: 0, velocity: 0, target: 0 },
    glow: { value: 0, velocity: 0, target: 0 },
    isStill: false, // until something here changes
  };
  key.part.matrix.makeScale(0, 0, 0); // Not there yet, so it's put in its place even if it's all the way out at once.
  rendering.addLabel(key.part, 'Reset Game', { z: KEY.thickness + 0.002, paint: 'resetLabel' });

  // While the pointer is on it, all of it is as dark as its edge.
  let shine = 0;
  let redness = 0; // from 0, the color of the table, to 1
  function paintKey() {
    const [face, edge] = [rendering.mixed('reset'), rendering.mixed('resetEdge')];
    const tint = edge.clone();
    for (const part of ['r', 'g', 'b']) tint[part] = lerp(1, edge[part] / face[part], shine);
    const table = rendering.mixed('table');
    const show = (name, color) => rendering.setPaint(name, table.clone().lerp(color, redness));
    show('reset', face.multiply(tint));
    show('resetEdge', edge.multiply(tint));
    show('resetLabel', rendering.mixed('resetLabel'));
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

  function moveRise(target, dt) {
    const { rise } = key;
    if (rise.target && !target) rise.velocity += HOP * clamp(rise.value, 0, 1);
    rise.target = target;
    const isMoving = moveSpring(rise, target ? RISE : SINK, 22, dt);
    if (target || rise.value > 0) return isMoving;
    Object.assign(rise, { value: 0, velocity: 0 }); // It's gone, so it doesn't bounce back out.
    return false;
  }

  const goal = () => (view.mode === 'intro' ? 0 : 1); // for `rise`
  // Puts it straight where it belongs, in or out of the table.
  function settle() {
    const target = goal();
    Object.assign(key.rise, { value: target, velocity: 0, target });
    key.isStill = false;
    wake();
  }

  // Moves the key forward in time. Returns whether it's still moving.
  function move(dt) {
    const target = goal();
    const { rise } = key;
    if (key.isStill && rise.target === target) return false;
    const isRising = moveRise(target, dt);
    const isPressing = moveSpring(key.press, 1900, 57, dt);
    const isGlowing = moveSpring(key.glow, 1400, 75, dt);
    key.isStill = !isRising && !isPressing && !isGlowing;

    // The table isn't drawn, so it wouldn't hide a key under it. Making the key thinner looks the same.
    const out = rise.value > 0.01 ? rise.value : 0;
    const size = out ? 1 : 0;
    const { matrix } = key.part;
    const [wide] = matrix.elements;
    const tall = matrix.elements[10];
    matrix.makeScale(size, size, out * (1 - key.press.value * 0.55)).setPosition(KEY.x, KEY.y, TABLE);
    if (matrix.elements[0] !== wide || matrix.elements[10] !== tall) rendering.place(key.part);

    const nextShine = Math.max(key.glow.value, Math.min(key.press.value, 1));
    const nextRedness = clamp(out / RED_AT, 0, 1);
    if (nextShine !== shine || nextRedness !== redness) {
      shine = nextShine;
      redness = nextRedness;
      paintKey();
    }
    return !key.isStill;
  }

  // Where the key is on the page, for lining up the real button.
  const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([right, up]) => new THREE.Vector3(
    KEY.x + (right * KEY.width) / 2, KEY.y + (up * KEY.height) / 2, TABLE + KEY.thickness));

  return { touch, tap, settle, move, corners };
}
