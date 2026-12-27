// Draws the scene: the light and shadows, the colors of both themes, text, the table and the board.

// Soft shadow edges are most of the cost of a frame. For every pixel, three.js looks at the shadow map in five
// spots, turned by a different angle, and averages them. This looks at the outer three first, and only takes the
// other two if those disagree, which is to say near an edge. It also turns all the spots at once.
// If a new three.js no longer has the code this replaces, shadows look the same but are slower,
// and test/shadows.test.js fails. `chunks` is THREE.ShaderChunk.
function softenShadowsFaster(chunks) {
  const spots = [0, 1, 2, 3, 4].map((i) => {
    const distance = Math.sqrt((i + 0.5) / 5);
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const [x, y] = [Math.cos(angle), Math.sin(angle)].map((n) => (n * distance).toFixed(6));
    return `texture( shadowMap, vec3( shadowCoord.xy + turn * vec2( ${x}, ${y} ) * radius, shadowCoord.z ) )`;
  });
  chunks.shadowmap_pars_fragment = chunks.shadowmap_pars_fragment.replace(
    /shadow = \(\s*texture\([^;]*vogelDiskSample\( 4, 5, phi \)[^;]*\* 0\.2;/,
    `mat2 turn = mat2( cos( phi ), sin( phi ), - sin( phi ), cos( phi ) );
    shadow = ${spots[2]} + ${spots[3]} + ${spots[4]};
    if ( shadow > 0.0 && shadow < 3.0 ) shadow = ( shadow + ${spots[0]} + ${spots[1]} ) * 0.2;
    else shadow /= 3.0;`,
  );
}

// `wake` starts drawing again after everything was still.
function createRendering(canvas, layout, wake) {
  const { ROW_LENGTHS, squares } = Puzzle;
  const { COLORS, DARK_COLORS } = Shapes;
  const { TABLE } = layout;
  const { degToRad } = THREE.MathUtils;

  const BOARD_REACH = 5.5; // from the middle of the board to past its edges and their shadows
  const PIECE_REACH = 2.6; // the same from the middle of the longest piece
  // To try other values, open the page with ?lights (see admin/lights.js).
  // A surface facing straight up gets sunBrightness + skyBrightness. Those add up to exactly 1,
  // so the tops of the pieces show their true colors. Other sides are shaded by how far they face away.
  const LIGHTING = {
    sunDirection: 325, // where the sun is, in degrees clockwise from the top of the screen
    sunHeight: 70, // degrees above the table
    sunBrightness: 0.25,
    sunColor: '#ffffff',
    skyBrightness: 0.75, // soft light from above
    skyColor: '#ffffff',
    groundBrightness: 0.7, // soft light from below
    groundColor: '#ffffff',
    shadowSoftness: 4,
    tableShadow: 0.14, // how dark shadows on the table are
  };
  const DARK_SHADOWS = 3; // how much darker those are in the dark theme, where they'd hardly show
  const SHADOW_PIXELS = 1024; // each way, over the whole table
  // Pixels drawn per CSS pixel, each way. It starts at the first, and moves along if the device can't keep up.
  const SHARPNESS = [2, 1.5, 1.2];

  softenShadowsFaster(THREE.ShaderChunk);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Phones can take back a page's graphics memory while it's in the background, which clears the picture.
  // three.js loads everything again, but doesn't draw it.
  canvas.addEventListener('webglcontextrestored', wake);
  const scene = new THREE.Scene();

  const sky = new THREE.HemisphereLight();
  sky.position.set(0, 0, 1);
  scene.add(sky);
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_PIXELS, SHADOW_PIXELS);
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 5, far: 45 });
  sun.shadow.bias = -0.0001;
  scene.add(sun, sun.target);

  const painted = () => new THREE.MeshLambertMaterial({ vertexColors: true });
  const addMesh = (parent, geometry, material, { cast = false, receive = true } = {}) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  };

  // --- Theme --------------------------------------------------------------------
  // The colors fade along with the page's: 0 is light, 1 is dark, and in between is a mix.
  let darkness = Settings.dark ? 1 : 0;
  // A color by its name in shapes.js.
  const mixed = (name) => new THREE.Color(COLORS[name]).lerp(new THREE.Color(DARK_COLORS[name]), darkness);

  // Runs `paint` now, and again whenever the colors change.
  const painters = [];
  function onFade(paint) {
    painters.push(paint);
    paint();
  }

  // `build` makes the same shape for either theme, so only the colors of its corners have to change.
  const skins = [];
  function themed(build) {
    const geometry = build(Settings.dark);
    skins.push({ geometry, build, [Settings.dark ? 'dark' : 'light']: geometry.attributes.color.array.slice() });
    return geometry;
  }
  function paintSkins() {
    for (const skin of skins) {
      // The other theme's colors are only worked out once they're needed.
      skin.light ??= skin.build(false).attributes.color.array;
      skin.dark ??= skin.build(true).attributes.color.array;
      const { light, dark } = skin;
      const { color } = skin.geometry.attributes;
      for (let i = 0; i < light.length; i++) color.array[i] = light[i] + (dark[i] - light[i]) * darkness;
      color.needsUpdate = true;
    }
  }

  // --- Text -------------------------------------------------------------------
  const LABEL_FONT = 'FranklinText';
  const LABEL_SIZE = 0.288; // of the text on the board and the date tiles
  // Text on a see-through plane. `write` gets the canvas context and the pixels per square.
  // Text that changes with the theme is drawn in white, and tinted by its material.
  const labels = [];
  function makeLabel(parent, width, height, z, write) {
    const pixels = 192;
    const page = document.createElement('canvas');
    page.width = Math.ceil(width * pixels);
    page.height = Math.ceil(height * pixels);
    const map = new THREE.CanvasTexture(page);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const mesh = addMesh(parent, new THREE.PlaneGeometry(width, height), new THREE.MeshLambertMaterial({
      map, transparent: true, alphaTest: 0.004, // skips the empty parts, which cost as much to draw as the letters
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    mesh.position.z = z;
    mesh.redraw = () => {
      const g = page.getContext('2d');
      g.clearRect(0, 0, page.width, page.height);
      write(g, pixels);
      map.needsUpdate = true;
    };
    mesh.redraw();
    labels.push(mesh);
    return mesh;
  }
  // Centered by the height of the capitals rather than the font's line height.
  function drawText(g, text, x, y, size, color) {
    g.font = `${size}px ${LABEL_FONT}, "Franklin Gothic Medium", Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = color;
    g.fillText(text, x, y + g.measureText('H').actualBoundingBoxAscent / 2);
  }
  // Canvases don't redraw themselves once a font arrives.
  document.fonts?.load(`64px ${LABEL_FONT}`).then(() => {
    labels.forEach((label) => label.redraw());
    wake();
  }, () => { /* Keep the fallback font. */ });

  // --- Table and board ----------------------------------------------------------
  const table = addMesh(scene, new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ color: '#000000' }));
  // It only shows where there are shadows, so it's kept just big enough for them. Empty table costs as much to draw.
  function fitTable(pieces) {
    // How far a shadow falls for each unit of height.
    const spread = 1 / Math.tan(degToRad(lighting.sunHeight));
    let [left, right, bottom, top] = [-BOARD_REACH, BOARD_REACH, -BOARD_REACH, BOARD_REACH];
    for (const { group, lean, scale } of pieces) {
      const { x, y, z } = group.position;
      const reach = (PIECE_REACH + lean.position.z) * scale;
      const edge = reach + (z + reach - TABLE) * spread;
      left = Math.min(left, x - edge);
      right = Math.max(right, x + edge);
      bottom = Math.min(bottom, y - edge);
      top = Math.max(top, y + edge);
    }
    table.position.set((left + right) / 2, (bottom + top) / 2, TABLE);
    table.scale.set(right - left, top - bottom, 1);
  }

  let lighting;
  function setLighting(nextLighting) {
    lighting = nextLighting;
    const up = degToRad(lighting.sunHeight);
    sun.color.set(lighting.sunColor);
    sun.intensity = (Math.PI * lighting.sunBrightness) / Math.sin(up); // the same on the tops from any height
    sun.shadow.radius = (lighting.shadowSoftness * SHADOW_PIXELS) / 2048; // the same width at any number of pixels
    sky.color.set(lighting.skyColor).multiplyScalar(lighting.skyBrightness);
    sky.groundColor.set(lighting.groundColor).multiplyScalar(lighting.groundBrightness);
    sky.intensity = Math.PI;
    table.material.opacity = Math.min(lighting.tableShadow * (1 + (DARK_SHADOWS - 1) * darkness), 1);
  }
  setLighting(LIGHTING);

  // The sun goes around with the player's view, so the light and shadows keep their direction on the screen
  // while the board turns under them.
  function placeSun(yaw) {
    const around = degToRad(lighting.sunDirection) - yaw;
    const up = degToRad(lighting.sunHeight);
    // Sunlight is parallel, so only its direction matters. The distance just has to clear the pieces.
    sun.position.set(Math.sin(around) * Math.cos(up), Math.cos(around) * Math.cos(up), Math.sin(up)).multiplyScalar(25);
    // Shadows only reach so far from where it points.
    sun.target.position.x = layout.middle();
    sun.position.x += layout.middle();
  }

  const boardShape = themed((dark) => Shapes.buildBoardGeometry(ROW_LENGTHS, dark ? DARK_COLORS : COLORS));
  addMesh(scene, boardShape, painted(), { cast: true });
  const boardLabel = makeLabel(scene, 7, 7, 0.002, (g, unit) => {
    for (const { label, x, y } of squares) {
      drawText(g, label.toUpperCase(), (x + 3.5) * unit, (3.5 - y) * unit, LABEL_SIZE * unit, '#ffffff');
    }
  });
  onFade(() => boardLabel.material.color.copy(mixed('cellLabel')));

  // Follows the page as it fades to the other theme. Returns whether it's still fading.
  function fade() {
    const end = Settings.dark ? 1 : 0;
    if (darkness === end) return false;
    const now = Settings.darkness;
    if (now !== darkness) {
      darkness = now;
      setLighting(lighting);
      paintSkins();
      painters.forEach((paint) => paint());
    }
    return darkness !== end;
  }

  // --- Sharpness ----------------------------------------------------------------
  // Draws less sharply for as long as the device can't keep up. Once everything is still, it's sharp again.
  const pace = {
    sharpness: 0, // which of SHARPNESS
    gaps: [], total: 0, wanted: 0, // the latest frames
    before: Infinity, // how long a frame took at full sharpness, while finding out whether less helps
    settled: false,
  };
  function pixelRatio(still) {
    return Math.min(devicePixelRatio, SHARPNESS[still ? 0 : pace.sharpness]);
  }
  function setSharp(still) {
    if (renderer.getPixelRatio() !== pixelRatio(still)) renderer.setPixelRatio(pixelRatio(still));
  }
  // Takes the seconds between two frames, and how many it should have been. Decides on the sharpness every so often.
  function keepPace(seconds, wanted) {
    if (pace.settled) return;
    if (wanted !== pace.wanted) {
      if (pace.before < Infinity) pace.sharpness = 0; // hadn't found out yet whether being less sharp helps
      Object.assign(pace, { gaps: [], total: 0, wanted, before: Infinity });
    }
    pace.gaps.push(seconds);
    pace.total += seconds;
    if (pace.gaps.length < 10 || pace.total < 0.4) return;
    const usual = pace.gaps.sort((a, b) => a - b)[Math.floor(pace.gaps.length / 2)]; // so a hiccup doesn't count
    Object.assign(pace, { gaps: [], total: 0 });
    const late = usual > wanted * 1.4;
    if (late && pace.sharpness < SHARPNESS.length - 1) {
      if (!pace.sharpness) pace.before = usual;
      pace.sharpness++;
    } else {
      if (late && usual > pace.before * 0.9) {
        // Being less sharp hardly helped, so go back for good. Some phones limit every page to 30 frames a second.
        pace.sharpness = 0;
        pace.settled = true;
      }
      pace.before = Infinity;
    }
  }

  // Makes the picture as big as the page has room for. This clears it until the next frame.
  function resize(width, height) {
    renderer.setPixelRatio(pixelRatio(true));
    renderer.setSize(width, height, false);
  }

  // `still` is whether this is the last frame before everything rests.
  function draw(camera, pieces, still) {
    fitTable(pieces);
    setSharp(still);
    renderer.render(scene, camera);
  }

  return {
    scene, LIGHTING, LABEL_SIZE, painted, addMesh, themed, mixed, onFade, makeLabel, drawText,
    setLighting, placeSun, fade, keepPace, resize, draw,
  };
}

if (typeof module !== 'undefined') module.exports = { softenShadowsFaster };
