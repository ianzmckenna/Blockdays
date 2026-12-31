// Draws the scene: the light and shadows, the colors of both themes, text, the table and the board.
//
// Drawing takes three passes over the picture at most, one for each way of drawing: everything solid, the shadows on
// the table, and the text. While a piece is held, there's a fourth, for where it would land. The shadow map comes
// before them, but only if something moved.

// --- Shaders ---------------------------------------------------------------------
// The programs that run on the graphics card. three.js has some of its own, but they take twice as long, since they
// work out for every pixel what only has to be known at the corners.

// Soft shadow edges are most of the cost of a frame. For every pixel, three.js looks at the shadow map in five
// spots, turned by a different angle, and averages them. This looks at the outer three first, and only takes the
// other two if those disagree, which is to say near an edge. It also turns all the spots at once.
// test/shadows.test.js checks that they're the same spots.
const SHADOW_SPOTS = [0, 1, 2, 3, 4].map((i) => {
  const distance = Math.sqrt((i + 0.5) / 5);
  const angle = i * Math.PI * (3 - Math.sqrt(5));
  const [x, y] = [Math.cos(angle), Math.sin(angle)].map((n) => (n * distance).toFixed(6));
  return `textureLod( shadowMap, vec3( spot.xy + turn * vec2( ${x}, ${y} ), spot.z ), 0.0 )`;
});
const SHADOW_SHADER = `
  uniform highp sampler2DShadow shadowMap;
  uniform float softness;
  in vec3 spot; // on the shadow map, and how far from the sun
  // How much of the sun reaches this pixel, from 0 to 1.
  float sunlit() {
    float angle = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.283185307;
    vec2 way = vec2( cos( angle ), sin( angle ) ) * softness;
    mat2 turn = mat2( way.x, way.y, - way.y, way.x );
    float light = ${SHADOW_SPOTS[2]} + ${SHADOW_SPOTS[3]} + ${SHADOW_SPOTS[4]};
    if ( light == 0.0 || light == 3.0 ) return light / 3.0;
    return ( light + ${SHADOW_SPOTS[0]} + ${SHADOW_SPOTS[1]} ) * 0.2;
  }`;

// Where the board hides the table, as [left, bottom, right, top], clear of its rounded corners. It's not all of it.
const UNDER_BOARD = [[-3.85, -2.85, 3.85, 1.85], [-3.85, -2.85, 2.85, 3.85], [-3.85, -3.85, -0.15, 3.85]];

// `parts` and `paints` are how many there are of each.
function createShaders(parts, paints) {
  const START = 'precision highp float;';
  // Everything belongs to a part, which it moves along with.
  const PLACE = `${START}
    uniform mat4 projectionMatrix, viewMatrix, places[ ${parts} ];
    in vec3 position;
    in vec2 tag; // its part, and its paint`;
  const LIGHT = `
    uniform mat4 sunMatrix;
    uniform vec3 toSun, sunColor, skyColor, groundColor, paints[ ${paints} ];
    uniform float covered[ ${parts} ];
    out vec3 spot, bright, shaded; // its colors in the sun, and in a shadow
    out float unsure; // above 0 if it could be either
    void shine( vec3 at, vec3 facing ) {
      float sun = max( dot( facing, toSun ), 0.0 );
      vec3 paint = paints[ int( tag.y ) ];
      shaded = paint * mix( groundColor, skyColor, facing.z * 0.5 + 0.5 );
      bright = shaded + paint * sunColor * sun;
      spot = ( sunMatrix * vec4( at, 1.0 ) ).xyz;
      // Turned away from the sun, a shadow makes no difference. On top, most parts have nothing over them.
      unsure = sun > 0.0 && ( facing.z < 0.999 || covered[ int( tag.x ) ] > 0.0 ) ? 1.0 : 0.0;
    }`;
  // Screens don't take light, but the numbers for it that monitors have used all along (sRGB).
  const ENCODE = `
    vec3 encode( vec3 light ) {
      vec3 high = pow( light, vec3( 0.41666 ) ) * 1.055 - 0.055;
      return mix( high, light * 12.92, vec3( lessThanEqual( light, vec3( 0.0031308 ) ) ) );
    }`;
  return {
    solid: {
      vertexShader: `${PLACE}${LIGHT}${ENCODE}
        in vec3 normal;
        void main() {
          mat4 place = places[ int( tag.x ) ];
          vec4 at = place * vec4( position, 1.0 );
          shine( at.xyz, normalize( mat3( place ) * normal ) );
          bright = encode( bright );
          shaded = encode( shaded );
          gl_Position = projectionMatrix * ( viewMatrix * at );
        }`,
      fragmentShader: `${START}${SHADOW_SHADER}
        uniform float opacity;
        in vec3 bright, shaded;
        in float unsure;
        out vec4 color;
        void main() { color = vec4( unsure > 0.0 ? mix( shaded, bright, sunlit() ) : bright, opacity ); }`,
    },
    text: {
      vertexShader: `${PLACE}${LIGHT}
        in vec2 uv;
        out vec2 letter;
        void main() {
          mat4 place = places[ int( tag.x ) ];
          vec4 at = place * vec4( position, 1.0 );
          shine( at.xyz, normalize( place[ 2 ].xyz ) );
          letter = uv;
          gl_Position = projectionMatrix * ( viewMatrix * at );
        }`,
      fragmentShader: `${START}${SHADOW_SHADER}${ENCODE}
        uniform sampler2D words;
        in vec3 bright, shaded;
        in float unsure;
        in vec2 letter;
        out vec4 color;
        void main() {
          vec4 ink = texture( words, letter );
          if ( ink.a < 0.004 ) discard; // between the letters
          color = vec4( encode( ink.rgb * mix( shaded, bright, unsure > 0.0 ? sunlit() : 1.0 ) ), ink.a );
        }`,
    },
    // The table only shows where there are shadows, and empty table would cost as much to draw. So it's drawn as a
    // rectangle around the shadow of each box that the parts are made of.
    table: {
      vertexShader: `${START}
        uniform mat4 projectionMatrix, viewMatrix, sunMatrix, places[ ${parts} ];
        uniform vec3 drift; // how far a shadow falls for each unit of height, and how far its soft edge can go past it
        uniform float table; // how high it is
        in vec3 position, extent; // a box's middle, and how far it reaches from there
        in vec3 tag; // its part, and which corner of the rectangle this is
        out vec3 spot;
        const vec4 UNDER[ 3 ] = vec4[ 3 ]( ${UNDER_BOARD.map((box) => `vec4( ${box.map((n) => n.toFixed(2))} )`)} );
        void main() {
          mat4 place = places[ int( tag.x ) ];
          vec3 middle = ( place * vec4( position, 1.0 ) ).xyz;
          vec3 reach = mat3( abs( place[ 0 ].xyz ), abs( place[ 1 ].xyz ), abs( place[ 2 ].xyz ) ) * extent;
          float low = max( middle.z - reach.z - table, 0.0 );
          float high = max( middle.z + reach.z - table, 0.0 );
          vec2 wide = reach.xy + abs( drift.xy ) * ( high - low ) * 0.5 + drift.z;
          vec2 center = middle.xy + drift.xy * ( high + low ) * 0.5;
          vec4 at = vec4( center + tag.yz * wide, table, 1.0 );
          spot = ( sunMatrix * at ).xyz;
          gl_Position = projectionMatrix * ( viewMatrix * at );
          for ( int i = 0; i < 3; i ++ ) { // Folds it up if it's all under the board.
            vec4 under = UNDER[ i ];
            vec4 gap = vec4( center - wide - under.xy, under.zw - center - wide );
            if ( min( min( gap.x, gap.y ), min( gap.z, gap.w ) ) > 0.0 ) gl_Position = vec4( 0.0 );
          }
        }`,
      fragmentShader: `${START}${SHADOW_SHADER}
        uniform float opacity;
        out vec4 color;
        void main() { color = vec4( 0.0, 0.0, 0.0, opacity * ( 1.0 - sunlit() ) ); }`,
    },
    shadow: {
      vertexShader: `${PLACE}
        void main() {
          gl_Position = projectionMatrix * ( viewMatrix * ( places[ int( tag.x ) ] * vec4( position, 1.0 ) ) );
        }`,
      fragmentShader: `${START} void main() {}`,
    },
  };
}

// Decides how sharply to draw: less so for as long as the device can't keep up. `count` is how many ways there are, 0
// being the sharpest.
function createPace(count) {
  const RETRY_AFTER = 5; // seconds of frames on time until it tries being sharper again

  let sharpness = 0;
  let gaps = []; // the latest frames
  let total = 0; // seconds they took
  let wanted = 0; // how many each should have
  let before = Infinity; // how long a frame took at full sharpness, while finding out whether less helps
  let isSettled = false;
  let onTime = 0; // seconds since it was late or got sharper
  let retryAfter = RETRY_AFTER;
  let hasRetried = false; // since it was late

  // Takes the seconds between two frames, and how many it should have been. Decides every so often.
  function take(seconds, nextWanted) {
    if (isSettled) return;
    if (nextWanted !== wanted) {
      if (before < Infinity) sharpness = 0; // hadn't found out yet whether being less sharp helps
      [gaps, total, wanted, before, onTime] = [[], 0, nextWanted, Infinity, 0];
    }
    gaps.push(seconds);
    total += seconds;
    if (gaps.length < 10 || total < 0.4) return;
    const usual = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)]; // so a hiccup doesn't count
    if (usual > wanted * 1.4) slowDown(usual);
    else speedUp(total);
    [gaps, total] = [[], 0];
  }

  function slowDown(usual) {
    // It may only have been slow for a moment before, but now being sharper was too much. So it waits longer next time.
    if (hasRetried) retryAfter *= 2;
    [hasRetried, onTime] = [false, 0];
    if (sharpness < count - 1) {
      if (!sharpness) before = usual;
      sharpness++;
      return;
    }
    if (usual > before * 0.9) {
      // Being less sharp hardly helped, so go back for good. Some phones limit every page to 30 frames a second.
      sharpness = 0;
      isSettled = true;
    }
    before = Infinity;
  }

  function speedUp(seconds) {
    before = Infinity;
    onTime += seconds;
    if (!sharpness || onTime < retryAfter) return;
    sharpness--;
    [hasRetried, onTime] = [true, 0];
  }

  return { take, get sharpness() { return sharpness; } };
}

// `wake` starts drawing again after everything was still.
function createRendering(canvas, layout, wake) {
  const { ROW_LENGTHS, PIECES, squares } = Puzzle;
  const { COLORS, DARK_COLORS } = Shapes;
  const { TABLE } = layout;
  const { degToRad } = THREE.MathUtils;

  // To try other values, open the page with ?lights (see admin/lights.js).
  // A surface facing straight up gets sunBrightness + skyBrightness. Those add up to exactly 1,
  // so the tops of the pieces show their true colors. Other sides are shaded by how far they face away.
  const LIGHTING = {
    sunDirection: 330,
    sunHeight: 75,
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
  const SHADOW_REACH = 11; // how far from the middle of the table there are shadows, in squares
  // Pixels drawn per CSS pixel, each way. It starts at the first, and moves along while the device can't keep up.
  const SHARPNESS = [2, 1.5, 1.2];

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.sortObjects = false; // They're added in order.
  // Phones can take back a page's graphics memory while it's in the background, which clears the picture.
  // three.js loads everything again, but doesn't draw it.
  canvas.addEventListener('webglcontextrestored', () => {
    isShadowOld = true;
    wake();
  });
  const scene = new THREE.Scene();

  // --- Theme --------------------------------------------------------------------
  // Every paint that shapes.js has a name for, and two for each piece: its own name, and with "Edge" after it.
  const paintsOf = (dark) => ({
    ...(dark ? DARK_COLORS : COLORS),
    ...Object.fromEntries(PIECES.flatMap((piece) => {
      const { color, edge } = Settings.colorsOf(piece, dark);
      return [[piece.name, color], [`${piece.name}Edge`, edge]];
    })),
  });
  const colorsOf = (dark) => Object.values(paintsOf(dark)).map((color) => new THREE.Color(color));
  const [lightColors, darkColors] = [colorsOf(false), colorsOf(true)];
  const PAINTS = Object.keys(paintsOf(false));
  const paintNumbers = new Map(PAINTS.map((name, i) => [name, i]));
  const paints = new Float32Array(PAINTS.length * 3);

  // The colors fade along with the page's: 0 is light, 1 is dark, and in between is a mix.
  let darkness = Settings.dark ? 1 : 0;
  function mixed(name) {
    const i = paintNumbers.get(name);
    return lightColors[i].clone().lerp(darkColors[i], darkness);
  }
  const setPaint = (name, color) => color.toArray(paints, paintNumbers.get(name) * 3);

  // Runs `paint` now, and again whenever the colors change.
  const painters = [];
  function onFade(paint) {
    painters.push(paint);
    paint();
  }
  onFade(() => PAINTS.forEach((name) => setPaint(name, mixed(name))));

  // --- Parts --------------------------------------------------------------------
  // Everything solid is one mesh, so that it's drawn in one go: the board, the pieces, the date tiles, and the Reset
  // Game key. Each of those is a part, and has a matrix that says where it is.
  const parts = [];
  // `boxes` are what it's made of, roughly, as { x, y, wide, tall } from above. Otherwise it's one box.
  // `isHollow` is for a part that has more to it below its top, which it can cast shadows on.
  function addPart(shape, { boxes = null, isHollow = false } = {}) {
    const box = new THREE.Box3().setFromArray(shape.positions);
    const part = {
      index: parts.length, shape, boxes, isHollow,
      matrix: new THREE.Matrix4(),
      center: box.getCenter(new THREE.Vector3()), half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5),
      // The box around it where it is now: its middle, and how far it reaches from there.
      at: new THREE.Vector3(), reach: new THREE.Vector3(),
    };
    parts.push(part);
    return part;
  }
  // Has a part drawn where its matrix says.
  function place({ index, matrix, center, half, at, reach }) {
    const e = matrix.elements;
    places.set(e, index * 16);
    at.copy(center).applyMatrix4(matrix);
    const along = (row) => Math.abs(e[row]) * half.x + Math.abs(e[row + 4]) * half.y + Math.abs(e[row + 8]) * half.z;
    reach.set(along(0), along(1), along(2));
    isShadowOld = true;
  }

  const attribute = (List, values, size) => new THREE.BufferAttribute(new List(values), size);
  // The corners of the triangles of this many rectangles, which have four corners each.
  const twoTriangles = (count) => Array.from({ length: count }, (_, i) => (
    [0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner))).flat();
  // `pieces` are { shape, index }, index being which part each one belongs to.
  function joinShapes(pieces) {
    const count = (what) => pieces.reduce((sum, { shape }) => sum + shape[what].length, 0);
    const corners = count('paints');
    const positions = new Float32Array(corners * 3);
    const normals = new Float32Array(corners * 3);
    const tags = new Uint8Array(corners * 2);
    const indices = new Uint16Array(count('indices')); // enough for 65,535 corners, and there are about 24,000
    let first = 0; // corner of the shape
    let start = 0; // of its triangles
    for (const { shape, index } of pieces) {
      positions.set(shape.positions, first * 3);
      normals.set(shape.normals, first * 3);
      shape.paints.forEach((name, i) => tags.set([index, paintNumbers.get(name)], (first + i) * 2));
      shape.indices.forEach((i, at) => { indices[start + at] = first + i; });
      first += shape.paints.length;
      start += shape.indices.length;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('tag', new THREE.BufferAttribute(tags, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return geometry;
  }

  // --- Text -------------------------------------------------------------------
  // All of it is on one picture, in white: the board's calendar, with "Reset Game" where that has room to spare. The
  // date tiles use the same words. Each word gets a small see-through rectangle, no bigger than it has to be.
  const LABEL_FONT = 'FranklinText';
  const LABEL_SIZE = 0.288; // of the text on the board and the date tiles
  const WORD_PIXELS = 192; // per square
  const WORD_MARGIN = 0.05; // around a word, in squares, for its edges to be smooth from far away too
  const words = new Map(squares.map(({ label, x, y }) => (
    [label.toUpperCase(), { x: x + 3.5, y: 3.5 - y, size: LABEL_SIZE }])));
  words.set('Reset Game', { x: 5, y: 6.5, size: 0.31 });
  const page = document.createElement('canvas');
  page.width = 7 * WORD_PIXELS;
  page.height = 7 * WORD_PIXELS;
  const wordMap = new THREE.CanvasTexture(page);
  wordMap.colorSpace = THREE.SRGBColorSpace;
  wordMap.anisotropy = 8;

  // Centered by the height of the capitals rather than the font's line height.
  function writeWords() {
    const g = page.getContext('2d');
    g.clearRect(0, 0, page.width, page.height);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#ffffff';
    for (const [text, word] of words) {
      const [x, y] = [word.x * WORD_PIXELS, word.y * WORD_PIXELS];
      g.font = `${word.size * WORD_PIXELS}px ${LABEL_FONT}, "Franklin Gothic Medium", Arial, sans-serif`;
      const baseline = y + g.measureText('H').actualBoundingBoxAscent / 2;
      g.fillText(text, x, baseline);
      const size = g.measureText(text);
      const squaresOf = (pixels) => pixels / WORD_PIXELS + WORD_MARGIN;
      // How far it goes from its middle.
      word.left = -squaresOf(size.actualBoundingBoxLeft);
      word.right = squaresOf(size.actualBoundingBoxRight);
      word.top = squaresOf(y - baseline + size.actualBoundingBoxAscent);
      word.bottom = -squaresOf(baseline - y + size.actualBoundingBoxDescent);
    }
    wordMap.needsUpdate = true;
  }
  writeWords();

  const labels = [];
  // Puts a word on top of a part, with its middle at x and y. Returns what changes it to another word.
  function addLabel(part, text, { x = 0, y = 0, z, paint }) {
    const label = { part, text, x, y, z, paint, index: labels.length };
    labels.push(label);
    return (nextText) => {
      if (label.text === nextText) return;
      label.text = nextText;
      if (textMesh) fillLabel(label);
    };
  }
  function fillLabel({ text, x, y, z, index }) {
    const { position, uv } = textMesh.geometry.attributes;
    const word = words.get(text);
    const corners = [['left', 'bottom'], ['right', 'bottom'], ['right', 'top'], ['left', 'top']];
    for (const [corner, [across, up]] of corners.entries()) {
      position.setXYZ(index * 4 + corner, x + word[across], y + word[up], z);
      uv.setXY(index * 4 + corner, (word.x + word[across]) / 7, 1 - (word.y - word[up]) / 7);
    }
    position.needsUpdate = true;
    uv.needsUpdate = true;
  }
  // Canvases don't redraw themselves once a font arrives.
  document.fonts?.load(`64px ${LABEL_FONT}`).then(() => {
    writeWords();
    if (textMesh) labels.forEach(fillLabel);
    wake();
  }, () => { /* Keep the fallback font. */ });

  // --- Light --------------------------------------------------------------------
  // The sun's view of the table, which is what the shadow map is a picture of. It only has to have how far away
  // everything is.
  // Its outermost pixels stay empty. They stand for everything outside it, which then has no shadows.
  const INNER = 1 - 2 / SHADOW_PIXELS;
  const sun = new THREE.OrthographicCamera(...[-1, 1, 1, -1].map((side) => side * SHADOW_REACH * INNER), 5, 45);
  const shadowMap = new THREE.WebGLRenderTarget(SHADOW_PIXELS, SHADOW_PIXELS, {
    depthTexture: new THREE.DepthTexture(SHADOW_PIXELS, SHADOW_PIXELS, THREE.UnsignedIntType),
  });
  shadowMap.viewport.set(1, 1, SHADOW_PIXELS - 2, SHADOW_PIXELS - 2);
  Object.assign(shadowMap.depthTexture, {
    compareFunction: THREE.LessEqualCompare, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  // From where something is in the sun's view, from -1 to 1, to where it is on the shadow map, from 0 to 1. A little
  // closer to the sun, so that surfaces don't shade themselves.
  const ON_MAP = new THREE.Matrix4()
    .set(0.5 * INNER, 0, 0, 0.5, 0, 0.5 * INNER, 0, 0.5, 0, 0, 0.5, 0.4999, 0, 0, 0, 1);
  let isShadowOld = true;
  // How far a shadow falls for each unit of height, as x and y, and how far its soft edge can go past it, as z.
  const drift = new THREE.Vector3();

  // What the shaders are given. These are shared, and change in place.
  const light = {
    shadowMap: { value: shadowMap.depthTexture },
    sunMatrix: { value: new THREE.Matrix4() },
    softness: { value: 0 },
    toSun: { value: new THREE.Vector3() },
    sunColor: { value: new THREE.Color() },
    skyColor: { value: new THREE.Color() },
    groundColor: { value: new THREE.Color() },
    paints: { value: paints },
  };
  const tableShadow = { value: 0 }; // how dark it is now

  let lighting;
  let isLightOld = true; // whether the sun still has to follow `lighting`
  function setLighting(nextLighting) {
    lighting = nextLighting;
    const { sunHeight, sunBrightness, skyBrightness, groundBrightness, shadowSoftness } = lighting;
    const radius = (shadowSoftness * SHADOW_PIXELS) / 2048; // in pixels, and the same width at any number of them
    light.softness.value = radius / SHADOW_PIXELS;
    drift.z = ((radius + 2) * 2 * SHADOW_REACH) / SHADOW_PIXELS;
    // The same on the tops from any height.
    light.sunColor.value.set(lighting.sunColor).multiplyScalar(sunBrightness / Math.sin(degToRad(sunHeight)));
    light.skyColor.value.set(lighting.skyColor).multiplyScalar(skyBrightness);
    light.groundColor.value.set(lighting.groundColor).multiplyScalar(groundBrightness);
    darkenTable();
    isLightOld = true;
    placeSun(sunYaw);
  }
  function darkenTable() {
    tableShadow.value = Math.min(lighting.tableShadow * (1 + (DARK_SHADOWS - 1) * darkness), 1);
  }

  // The sun goes around with the player's view, so the light and shadows keep their direction on the screen
  // while the board turns under them.
  let sunYaw = 0;
  let middle = 0; // of the table, from left to right
  function placeSun(yaw) {
    if (yaw === sunYaw && layout.middle() === middle && !isLightOld) return;
    sunYaw = yaw;
    middle = layout.middle();
    isLightOld = false;
    const around = degToRad(lighting.sunDirection) - yaw;
    const up = degToRad(lighting.sunHeight);
    const toSun = light.toSun.value.set(Math.sin(around) * Math.cos(up), Math.cos(around) * Math.cos(up), Math.sin(up));
    // Sunlight is parallel, so only its direction matters. The distance just has to clear the pieces.
    sun.position.copy(toSun).multiplyScalar(25);
    // Shadows only reach so far from where it points, so that goes around with the view too.
    const [x, y] = [middle * Math.cos(yaw), middle * Math.sin(yaw)];
    sun.position.x += x;
    sun.position.y += y;
    sun.lookAt(x, y, 0);
    sun.updateMatrixWorld();
    light.sunMatrix.value.multiplyMatrices(ON_MAP, sun.projectionMatrix).multiply(sun.matrixWorldInverse);
    drift.x = -toSun.x / toSun.z;
    drift.y = -toSun.y / toSun.z;
    isShadowOld = true;
  }
  setLighting(LIGHTING);

  // A box around where a part's shadow falls at some height: its middle, and how far it reaches from there.
  const shade = new THREE.Vector4();
  function shadeAt(height, { at, reach }) {
    const low = Math.max(at.z - reach.z - height, 0);
    const high = at.z + reach.z - height;
    const [far, spread] = [(high + low) / 2, (high - low) / 2];
    return shade.set(at.x + drift.x * far, at.y + drift.y * far,
      reach.x + Math.abs(drift.x) * spread + drift.z, reach.y + Math.abs(drift.y) * spread + drift.z);
  }
  // Whether another part is over this one, on the way to the sun.
  function isCovered(part) {
    const { at, reach, isHollow } = part;
    if (isHollow) return true;
    const top = at.z + reach.z;
    return parts.some((other) => {
      if (other === part || other.at.z + other.reach.z <= top + 0.001) return false;
      const { x, y, z: wide, w: tall } = shadeAt(top, other);
      return Math.abs(x - at.x) < wide + reach.x && Math.abs(y - at.y) < tall + reach.y;
    });
  }

  function castShadows() {
    for (const part of parts) covered[part.index] = isCovered(part) ? 1 : 0;
    renderer.setRenderTarget(shadowMap);
    renderer.render(sunScene, sun);
    renderer.setRenderTarget(null);
    isShadowOld = false;
  }

  // --- Table and board ----------------------------------------------------------
  function buildTable() {
    const [positions, halves, tags] = [[], [], []];
    for (const { index, center, half, boxes } of parts) {
      for (const { x, y, wide, tall } of boxes ?? [{ x: center.x, y: center.y, wide: 2 * half.x, tall: 2 * half.y }]) {
        for (const corner of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          positions.push(x, y, center.z);
          halves.push(wide / 2, tall / 2, half.z);
          tags.push(index, ...corner);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', attribute(Float32Array, positions, 3));
    geometry.setAttribute('extent', attribute(Float32Array, halves, 3));
    geometry.setAttribute('tag', attribute(Int8Array, tags, 3));
    geometry.setIndex(twoTriangles(positions.length / 12));
    return geometry;
  }

  // The board hides the table under it, so only its edges matter for the shadows on there. They're as thick as what its
  // rounded corners leave open.
  const { outline, SIZES } = Shapes;
  const thick = SIZES.frameRadius * (1 - Math.SQRT1_2);
  const edges = outline.map(([x, y], i) => {
    const [nextX, nextY] = outline[(i + 1) % outline.length];
    const [right, up] = [Math.sign(nextX - x), Math.sign(nextY - y)]; // The board is on the left of this.
    return {
      x: (x + nextX - up * thick) / 2, y: (y + nextY + right * thick) / 2,
      wide: Math.abs(nextX - x) || thick, tall: Math.abs(nextY - y) || thick,
    };
  });
  const board = addPart(Shapes.buildBoard(ROW_LENGTHS), { boxes: edges, isHollow: true });
  for (const { label, x, y } of squares) addLabel(board, label.toUpperCase(), { x, y, z: 0.002, paint: 'cellLabel' });

  // --- Putting it together ----------------------------------------------------------
  // Once every part is there.
  let places;
  let covered; // 1 for each part that others may shade the top of, or else 0
  let textMesh = null;
  const sunScene = new THREE.Scene();
  let shaders;
  const material = (name, uniforms, options) => new THREE.RawShaderMaterial({
    ...shaders[name], uniforms, glslVersion: THREE.GLSL3, ...options,
  });
  function addMesh(parent, geometry, meshMaterial) {
    const mesh = new THREE.Mesh(geometry, meshMaterial);
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  }
  const seeThrough = { transparent: true, depthWrite: false };

  // Flat shapes, see-through and never in a shadow. Returns what shows one where a matrix says, or hides it
  // without one.
  let ghosts = null;
  function addGhosts(shapes, opacity) {
    ghosts = { shapes, opacity };
    return (i, matrix = null) => {
      if (matrix) ghosts.places.set(matrix.elements, i * 16);
      else ghosts.places.fill(0, i * 16, (i + 1) * 16); // which folds it up
      ghosts.mesh.visible = ghosts.places.some(Boolean);
    };
  }
  function buildGhosts() {
    const { shapes, opacity } = ghosts;
    // They're drawn just like the solid parts, but as if there were no others.
    const geometry = joinShapes(shapes.map((shape, index) => ({ shape, index })));
    const ghostPlaces = new Float32Array(places.length);
    const mesh = addMesh(scene, geometry, material('solid', {
      ...light, opacity: { value: opacity },
      places: { value: ghostPlaces }, covered: { value: new Float32Array(parts.length) },
    }, { ...seeThrough, side: THREE.DoubleSide }));
    mesh.visible = false;
    Object.assign(ghosts, { mesh, places: ghostPlaces });
  }

  function build() {
    places = new Float32Array(parts.length * 16);
    covered = new Float32Array(parts.length);
    shaders = createShaders(parts.length, PAINTS.length);
    parts.forEach(place);
    const where = { places: { value: places } };

    // The board comes last, since it's under everything else. What's behind something that's there already is skipped.
    const geometry = joinShapes([...parts].reverse());
    addMesh(scene, geometry, material('solid', {
      ...light, ...where, covered: { value: covered }, opacity: { value: 1 },
    }));
    addMesh(sunScene, geometry, material('shadow', where, { side: THREE.BackSide, colorWrite: false }));
    // There's nothing behind the table to mix it with. Where rectangles overlap, only the first one is drawn.
    addMesh(scene, buildTable(), material('table', {
      ...light, ...where, drift: { value: drift }, table: { value: TABLE }, opacity: tableShadow,
    }, { blending: THREE.NoBlending, depthFunc: THREE.LessDepth }));

    const textShape = new THREE.BufferGeometry();
    textShape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(labels.length * 12), 3));
    textShape.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(labels.length * 8), 2));
    textShape.setAttribute('tag', attribute(Uint8Array, labels.flatMap(({ part, paint }) => (
      Array(4).fill([part.index, paintNumbers.get(paint)]).flat())), 2));
    textShape.setIndex(twoTriangles(labels.length));
    textMesh = addMesh(scene, textShape, material('text', {
      ...light, ...where, covered: { value: covered }, words: { value: wordMap },
    }, { ...seeThrough, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    labels.forEach(fillLabel);
    if (ghosts) buildGhosts();
    // Has the graphics card get the shaders ready all at once, while the rest of the game starts up.
    for (const each of [sunScene, scene]) renderer.compile(each, sun);
  }

  // Follows the page as it fades to the other theme. Returns whether it's still fading.
  function fade() {
    const end = Settings.dark ? 1 : 0;
    if (darkness === end) return false;
    const now = Settings.darkness;
    if (now !== darkness) {
      darkness = now;
      darkenTable();
      painters.forEach((paint) => paint());
    }
    return darkness !== end;
  }

  // --- Sharpness ----------------------------------------------------------------
  const pace = createPace(SHARPNESS.length);
  // Makes the picture as big as the page has room for. That clears it until the next frame, and takes new memory, so
  // it's only done for another size.
  const size = { width: 0, height: 0, ratio: 0 };
  const ratioAt = (sharpness) => Math.min(devicePixelRatio, SHARPNESS[sharpness]);
  function resize(width, height, ratio = size.ratio || ratioAt(0)) {
    if (width === size.width && height === size.height && ratio === size.ratio) return;
    Object.assign(size, { width, height, ratio });
    renderer.setDrawingBufferSize(width, height, ratio);
  }

  // `still` is whether this is the last frame before everything rests.
  function draw(camera, still) {
    resize(size.width, size.height, ratioAt(still ? 0 : pace.sharpness));
    if (isShadowOld) castShadows();
    renderer.render(scene, camera);
  }

  return {
    scene, LIGHTING, addPart, place, addLabel, addGhosts, build, mixed, setPaint, onFade,
    setLighting, placeSun, fade, keepPace: pace.take, resize, draw,
  };
}

if (typeof module !== 'undefined') module.exports = { SHADOW_SHADER, createPace };
