// The colors of everything in the scene, by the names that shapes.js uses, in either theme or on the way from one to
// the other. Both ways of drawing use these: rendering.js in 3D, and flatRendering.js in 2D.
function createPaints() {
  const { COLORS, DARK_COLORS } = Shapes;

  // Every paint that shapes.js has a name for, and two for each piece: its own name, and with "Edge" after it.
  const paintsOf = (dark) => ({
    ...(dark ? DARK_COLORS : COLORS),
    ...Object.fromEntries(Puzzle.PIECES.flatMap((piece) => {
      const { color, edge } = Settings.colorsOf(piece, dark);
      return [[piece.name, color], [`${piece.name}Edge`, edge]];
    })),
  });
  const colorsOf = (dark) => Object.values(paintsOf(dark)).map((color) => new THREE.Color(color));
  const [lightColors, darkColors] = [colorsOf(false), colorsOf(true)];
  const names = Object.keys(paintsOf(false));
  const numbers = new Map(names.map((name, i) => [name, i]));

  // The colors fade along with the page's: 0 is light, 1 is dark, and in between is a mix.
  let darkness = Settings.dark ? 1 : 0;
  function mixed(name) {
    const i = numbers.get(name);
    return lightColors[i].clone().lerp(darkColors[i], darkness);
  }

  // Runs `paint` now, and again whenever the colors change.
  const painters = [];
  function onFade(paint) {
    painters.push(paint);
    paint();
  }

  // Follows the page as it fades to the other theme. Returns whether it's still fading.
  function fade() {
    const end = Settings.dark ? 1 : 0;
    if (darkness === end) return false;
    const now = Settings.darkness;
    if (now !== darkness) {
      darkness = now;
      painters.forEach((paint) => paint());
    }
    return darkness !== end;
  }

  return { names, numbers, mixed, onFade, fade, get darkness() { return darkness; } };
}
