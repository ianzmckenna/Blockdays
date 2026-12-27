// The Reset Game key on the table. Only the look of it: the page has a see-through button in the same place.
function createResetKey(layout, rendering, view, wake) {
  const { TABLE, KEY } = layout;
  const { COLORS, DARK_COLORS } = Shapes;
  const { scene, addMesh, painted, themed, mixed, makeLabel, drawText } = rendering;

  const key = {
    group: new THREE.Group(),
    size: { value: 0, velocity: 0, target: 0 },
    press: { value: 0, velocity: 0, target: 0 },
    glow: { value: 0, velocity: 0, target: 0 },
  };
  key.group.position.set(KEY.x, KEY.y, TABLE);
  scene.add(key.group);
  key.mesh = addMesh(key.group, themed((dark) => {
    const { reset, resetEdge } = dark ? DARK_COLORS : COLORS;
    return Shapes.buildKeyGeometry(KEY.width, KEY.height, KEY.thickness, { face: reset, edge: resetEdge });
  }), painted(), { cast: true });
  key.label = makeLabel(key.group, 3, 0.6, KEY.thickness + 0.002, (g, unit) => {
    drawText(g, 'Reset Game', 1.5 * unit, 0.3 * unit, 0.31 * unit, '#ffffff');
  });
  // Vertex colors are multiplied by the material's, so a tint is the ratio of two colors.
  const resetTint = new THREE.Color();
  rendering.onFade(() => {
    key.label.material.color.copy(mixed('resetLabel'));
    const [face, edge] = [mixed('reset'), mixed('resetEdge')];
    resetTint.setRGB(edge.r / face.r, edge.g / face.g, edge.b / face.b, THREE.ColorManagement.workingColorSpace);
  });

  // Takes whether the pointer is over the real button, and whether it's pressed.
  function touch({ hover, press }) {
    if (hover !== undefined) key.glow.target = hover ? 1 : 0;
    if (press !== undefined) key.press.target = press ? 1 : 0;
    wake();
  }
  // Shows a press that was too quick to see, or that came from the keyboard.
  function tap() {
    key.press.value = Math.max(key.press.value, 0.8);
    wake();
  }

  // Moves the key forward in time. Returns whether it's still moving.
  function move(dt) {
    let moving = false;
    const step = (spring, stiffness, damping) => { if (moveSpring(spring, stiffness, damping, dt)) moving = true; };
    key.size.target = view.mode === 'intro' ? 0 : 1;
    step(key.size, 260, 22);
    step(key.press, 1900, 57);
    step(key.glow, 1400, 75);
    const size = Math.max(key.size.value, 0.0001);
    key.group.visible = size > 0.01;
    key.group.scale.set(size, size, size * (1 - key.press.value * 0.55));
    const glow = Math.max(key.glow.value, Math.min(key.press.value, 1));
    key.mesh.material.color.setScalar(1).lerp(resetTint, glow);
    return moving;
  }

  // Where the key is on the page, for lining up the real button.
  function area() {
    const cornerAt = (right, up) => new THREE.Vector3(
      KEY.x + (right * KEY.width) / 2, KEY.y + (up * KEY.height) / 2, TABLE + KEY.thickness);
    return view.areaOf([cornerAt(-1, -1), cornerAt(-1, 1), cornerAt(1, -1), cornerAt(1, 1)]);
  }

  return { touch, tap, move, area };
}
