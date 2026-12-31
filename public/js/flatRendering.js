// Draws the scene in 2D, with the images from the original Blockdays. It stands in for rendering.js: the pieces move
// the same way, and this shows them from straight above. So a piece that flips over gets narrower and wider again, and
// one that's lifted gets a shadow and is a little bigger.
function createFlatRendering(canvas, layout, wake) {
  const { squares } = Puzzle;
  const { PIECE_HALF, TABLE, KEY } = layout;

  const LABEL_SIZE = 0.288; // of the text on the board and the date tiles, in squares
  const KEY_LABEL_SIZE = 0.3;
  const LONGEST_WAIT = 15; // seconds between tries to load an image
  const SHARPEST = 2; // pixels drawn per CSS pixel, each way
  const GROWTH = 0.07; // how much bigger a piece looks when it's lifted all the way
  // Shadows, in squares. They fall away from the sun in lighting.js, as if from `height` when a piece is lifted all the
  // way. How dark they are depends on the theme. The blur doesn't reach further than `margin`.
  const SHADOW = { height: 0.55, blur: 0.2, light: 0.2, dark: 0.55, margin: 0.6, pixels: 50 };

  const g = canvas.getContext('2d');
  const paints = createPaints();
  const colors = {}; // as CSS has them, by the names in shapes.js
  const setPaint = (name, color) => { colors[name] = color.getStyle(); };
  paints.onFade(() => paints.names.forEach((name) => setPaint(name, paints.mixed(name))));

  // --- Images -------------------------------------------------------------------
  // `wide` and `tall` are in squares.
  function loadLook(name, wide, tall, { hasDark = true } = {}) {
    const load = (file) => {
      const image = new Image();
      let wait = 1; // seconds until it tries again if it can't be loaded, such as without a connection
      image.onload = wake;
      image.onerror = () => {
        setTimeout(() => { image.src = `pieces/${file}.png`; }, wait * 1000);
        wait = Math.min(wait * 2, LONGEST_WAIT);
      };
      image.src = `pieces/${file}.png`;
      return image;
    };
    const light = load(name);
    return { wide, tall, light, dark: hasDark ? load(`${name}-dark`) : light, shadow: null };
  }
  const isLoaded = (image) => image.complete && image.naturalWidth > 0;
  // Whether all of them are there.
  const isReady = () => [board, ...looks.values()].every(({ light, dark }) => isLoaded(light) && isLoaded(dark));

  // Both themes' images have the same outline, so while they fade, the dark one shows more and more over the light one.
  function drawLook({ wide, tall, light, dark }, opacity = 1) {
    const { darkness } = paints;
    for (const [image, shown] of [[light, darkness < 1 ? 1 : 0], [dark, darkness]]) {
      if (!shown || !isLoaded(image)) continue;
      g.globalAlpha = opacity * shown;
      g.drawImage(image, -wide / 2, -tall / 2, wide, tall);
    }
    g.globalAlpha = 1;
  }

  // Blurring takes long, so each shadow is only made once. It's the image's, without the image itself.
  function shadowOf(look) {
    if (look.shadow || !isLoaded(look.light)) return look.shadow;
    const { margin, pixels, blur } = SHADOW;
    const picture = document.createElement('canvas');
    const [wide, tall] = [look.wide, look.tall].map((size) => size * pixels);
    picture.width = wide + 2 * margin * pixels;
    picture.height = tall + 2 * margin * pixels;
    const ink = picture.getContext('2d');
    ink.shadowColor = '#000000';
    ink.shadowBlur = 2 * blur * pixels;
    ink.shadowOffsetX = 2 * picture.width; // The image is that far off the side.
    ink.drawImage(look.light, margin * pixels - 2 * picture.width, margin * pixels, wide, tall);
    look.shadow = picture;
    return picture;
  }

  // --- Parts --------------------------------------------------------------------
  // The board, and everything that moves: the pieces, the date tiles, and the Reset Game key. Each has a matrix that
  // says where it is, the same as in 3D.
  const board = loadLook('board', 8, 8);
  const looks = new Map();
  const parts = [];
  let key;
  // Doesn't need the shape that `_build` makes, only what it is: a piece from Puzzle, 'date', or 'key'.
  function addPart(_build, { is }) {
    const part = { is, matrix: new THREE.Matrix4(), label: null };
    if (is === 'key') key = part;
    else parts.push(part);
    if (is === 'date' && !looks.has(is)) looks.set(is, loadLook('date', 1, 1, { hasDark: false }));
    else if (is.rows) looks.set(is, loadLook(is.name.toLowerCase(), is.rows[0].length, is.rows.length));
    return part;
  }
  // Writes on a part. Returns what changes that.
  function addLabel(part, text, { paint }) {
    part.label = { text, paint };
    return (nextText) => { part.label.text = nextText; };
  }

  // Where pieces would land. Returns what shows one where a matrix says, or hides it without one.
  const ghosts = new Map();
  let ghostOpacity;
  function addGhosts(_builds, opacity) {
    ghostOpacity = opacity;
    return (i, matrix = null) => {
      if (matrix) ghosts.set(Puzzle.PIECES[i], matrix.clone());
      else ghosts.delete(Puzzle.PIECES[i]);
    };
  }

  // --- Drawing ------------------------------------------------------------------
  const size = { width: 0, height: 0, ratio: 0 };
  function resize(width, height) {
    const ratio = Math.min(devicePixelRatio, SHARPEST);
    if (width === size.width && height === size.height && ratio === size.ratio) return;
    Object.assign(size, { width, height, ratio });
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  function clear() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
  }

  let view; // from flatCamera.js
  let tilted = null; // what drawTilted was given, while it draws
  // From here on, 1 is this many squares, right and down from the middle of a part, and turned along with it.
  // `top` is how high the side that shows is there. It only matters while looking at it from an angle.
  function moveTo(matrix, { squaresPerUnit = 1, grown = 1, right = 0, up = 0, top = 0 } = {}) {
    if (tilted) {
      tilt(matrix, { scale: squaresPerUnit * grown, right, up, top });
      return;
    }
    const { elements: e } = matrix;
    const raised = view.rise * Math.max(e[14] - PIECE_HALF, 0);
    const zoom = view.square * size.ratio;
    const x = size.width / 2 / view.square + e[12] - view.x + right;
    const y = size.height / 2 / view.square - (e[13] + raised - view.y + up);
    const scale = zoom * squaresPerUnit * grown;
    g.setTransform(e[0] * scale, -e[1] * scale, -e[4] * scale, e[5] * scale, x * zoom, y * zoom);
  }

  // The same as the camera in 3D sees it. It's so far away that near things hardly look any bigger than far ones, so
  // this only skews the images.
  const spot = new THREE.Vector3();
  function tilt(matrix, { scale, right, up, top }) {
    const { camera, yaw } = tilted;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const see = (x, y) => {
      spot.set(x, y, top).applyMatrix4(matrix);
      spot.x += right * cos - up * sin;
      spot.y += right * sin + up * cos;
      spot.project(camera);
      return { x: ((1 + spot.x) / 2) * canvas.width, y: ((1 - spot.y) / 2) * canvas.height };
    };
    const [middle, side, below] = [see(0, 0), see(1, 0), see(0, -1)];
    g.setTransform(
      (side.x - middle.x) * scale, (side.y - middle.y) * scale,
      (below.x - middle.x) * scale, (below.y - middle.y) * scale, middle.x, middle.y,
    );
  }

  // Each of `words` is { text, x, y }. Centered by the height of the capitals rather than the font's line height. It's
  // drawn at its full size, since fonts can't be smaller than a pixel.
  function write(words, matrix, { squaresTall, paint, grown, top }) {
    const pixels = view.square * size.ratio;
    moveTo(matrix, { squaresPerUnit: 1 / pixels, grown, top });
    g.font = `${squaresTall * pixels}px FranklinText, "Franklin Gothic Medium", Arial, sans-serif`;
    g.fillStyle = colors[paint];
    const down = g.measureText('H').actualBoundingBoxAscent / 2;
    for (const { text, x = 0, y = 0 } of words) g.fillText(text, x * pixels, down - y * pixels);
  }

  // Where the board is, along with what's on it. It only sways on the opening screen.
  const boardMatrix = new THREE.Matrix4();
  const boardWords = squares.map(({ label, x, y }) => ({ text: label.toUpperCase(), x, y }));
  const onBoard = (matrix) => boardMatrix.clone().multiply(matrix);
  function drawBoard() {
    moveTo(boardMatrix);
    drawLook(board);
    write(boardWords, boardMatrix, { squaresTall: LABEL_SIZE, paint: 'cellLabel' });
  }

  // It grows out of the table, and shrinks a little while it's pressed.
  function drawKey() {
    const out = key.matrix.elements[10];
    if (out <= 0) return;
    const grown = 0.85 + 0.15 * out;
    const edge = 0.04;
    const [wide, tall] = [KEY.width - edge, KEY.height - edge];
    const flat = onBoard(new THREE.Matrix4().setPosition(KEY.x, KEY.y, 0));
    const top = TABLE + KEY.thickness;
    moveTo(flat, { grown, top });
    g.beginPath();
    g.roundRect(-wide / 2, -tall / 2, wide, tall, 0.14);
    g.fillStyle = colors.reset;
    g.fill();
    g.strokeStyle = colors.resetEdge;
    g.lineWidth = edge;
    g.stroke();
    write([key.label], flat, { squaresTall: KEY_LABEL_SIZE, paint: key.label.paint, grown, top });
  }

  function drawPart(part) {
    const { is, matrix: own, label } = part;
    const { elements } = own;
    const matrix = is === 'date' ? onBoard(own) : tilted?.places.get(part) ?? own;
    const look = looks.get(is);
    // From 0, lying on the board or the table, to 1.
    const lifted = 1 - Math.exp(-1.5 * Math.max(elements[14] - PIECE_HALF - 0.01, 0));
    const grown = 1 + GROWTH * lifted * (1 - view.rise);
    const isFaceUp = elements[10] > 0;
    const top = isFaceUp ? PIECE_HALF : -PIECE_HALF;
    const shadow = lifted > 0.01 && shadowOf(look);
    if (shadow) {
      const { x, y } = Sun.drift();
      const height = SHADOW.height * lifted;
      moveTo(matrix, { grown, right: x * height, up: y * height, top });
      g.globalAlpha = lifted * (SHADOW.light + (SHADOW.dark - SHADOW.light) * paints.darkness);
      const [wide, tall] = [look.wide, look.tall].map((length) => length + 2 * SHADOW.margin);
      g.drawImage(shadow, -wide / 2, -tall / 2, wide, tall);
    }
    moveTo(matrix, { grown, top });
    drawLook(look);
    if (label && isFaceUp) write([label], matrix, { squaresTall: LABEL_SIZE, paint: label.paint, grown, top });
  }

  function draw(nextView) {
    view = nextView;
    resize(size.width, size.height); // The screen may have more or fewer pixels now.
    clear();
    g.imageSmoothingQuality = 'high'; // Changing the canvas's size resets these.
    g.textAlign = 'center';
    boardMatrix.makeRotationZ(tilted ? 0 : view.turn); // In 3D, the camera goes around the board instead.
    drawBoard();
    drawKey();
    for (const [piece, matrix] of ghosts) {
      moveTo(matrix);
      drawLook(looks.get(piece), ghostOpacity);
    }
    // The highest one comes last, over the others. At about the same height, they stay in the order they were added.
    const height = (part) => {
      const inTilted = tilted?.places.get(part);
      return inTilted ? inTilted.elements[14] : Math.round(part.matrix.elements[14] * 100) / 100;
    };
    for (const part of [...parts].sort((a, b) => height(a) - height(b))) drawPart(part);
  }
  // For crossing.js. The same, but the way 3D looks now: { camera, yaw, places }, where places has the matrix of each
  // piece.
  function drawTilted(nextView, nextTilted) {
    tilted = nextTilted;
    draw(nextView);
    tilted = null;
  }

  // Canvases don't redraw themselves once a font arrives.
  document.fonts?.load('64px FranklinText').then(wake, () => { /* Keep the fallback font. */ });

  const { mixed, onFade, fade } = paints;
  return {
    addPart, addLabel, addGhosts, mixed, setPaint, onFade, fade, resize, draw, drawTilted, clear, isReady,
    // Only 3D has these to do.
    place() {}, build() {}, keepPace() {}, warmUp() {},
  };
}
