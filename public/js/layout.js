// Where everything belongs in the 3D scene: the board, the pieces, the buttons, and the Reset Game key. The board is in
// the middle, one square is 1 unit, and z points up. Nothing here moves; motion.js takes the pieces there.
// `isFlat` is for the 2D one, where only the opening screen is any different.
function createLayout(isFlat = false) {
  const { PIECES } = Puzzle;
  const { SIZES } = Shapes;

  const PIECE_HEIGHT = SIZES.pieceHeight;
  const PIECE_HALF = PIECE_HEIGHT / 2;
  const TABLE = -SIZES.frameBase;
  const HELD_Z = PIECE_HEIGHT * 1.5 + 0.45; // carried pieces clear the ones on the board
  const SELECTED_LIFT = PIECE_HEIGHT + 0.6; // how a selected piece stands out: it floats clear of its neighbors
  // How the opening screen looks. To try other values, open the page with ?intro (see admin/intro.js).
  // The camera goes as close as it can with everything still on the screen, so higher pieces also look smaller.
  const INTRO = {
    cameraHeight: 30, // degrees above the table; 90 looks straight down
    cameraTurn: 0, // degrees to the right that the camera has gone around the board
    fieldOfView: 30, // degrees; a wider one is closer, which makes near things bigger and far things smaller
    size: 1, // of the picture, where 1 just fits
    moveRight: 0, // the picture, in parts of the screen's width
    moveUp: 0, // the same in parts of its height
    pieceHeight: 6, // of the lowest piece's middle above the board
    pieceStep: 0, // between one piece's height and the next
    pieceSpread: 1, // how far the pieces are from the middle, where 1 has them side by side
    bobHeight: 1, // how far the pieces bob up, and down
    bobSeconds: 10, // there and back
    swayAngle: 30, // degrees the board sways to either side
    swaySeconds: 18, // there and back
  };
  // The same in 2D, for as much of it as there is. The pieces are above the board on the screen, where they lie as far
  // apart as their heights. A square of height is a square up. Each piece turns a little by itself, more than the board
  // sways.
  const FLAT_INTRO = {
    pieceHeight: 7.6, pieceStep: 0, pieceSpread: 1.14, bobHeight: 0.3, bobSeconds: 10,
    turnAngle: 5, // degrees each piece turns to either side while it bobs
    swayAngle: 2, swaySeconds: 10,
  };
  // Off the board, the selected piece lies on the stage at full size, with room for four squares either way.
  // The other pieces wait in a row under it, small enough to fit whichever way they're turned.
  const ROW = { scale: 0.28, spacing: 1.16 };
  const ROW_DROP = 2.85; // from the stage down to the row
  const BELOW = { x: 0, stage: -6.3 }; // the board
  const BESIDE = { x: -8.75, stage: 1.39 }; // on its left, on a wide screen
  const WIDE = matchMedia('(min-aspect-ratio: 5/4) and (min-width: 560px)'); // the same as for the opening screen in style.css
  let side = BELOW;
  // The round buttons lie under the row, as far apart as the pieces. style.css sets how big they are.
  const TOOLS = { size: 0.92, drop: 2 * ROW.scale + 0.3 + 0.92 / 2 };
  // The top of the See Results button, under a solved board, and how much room it gets.
  const RESULTS = { y: -4.65, height: 1.05 };
  // The key lies on the table, in the notch at the bottom right of the board.
  const KEY = { x: 2.04, y: -3.52, width: 3.4, height: 0.62, thickness: 0.3 };

  // Picks where the pieces off the board go on a page of the current size.
  function arrange() {
    side = WIDE.matches ? BESIDE : BELOW;
  }
  const toolsAt = () => ({ x: side.x, y: side.stage - ROW_DROP - TOOLS.drop });
  const resultsAt = () => ({ x: 0, y: RESULTS.y });

  // What has to fit on the screen while playing, and once it's solved.
  const BOARD = { left: -4.2, right: 4.2, bottom: -4.1, top: 4.1, height: 0.5 };
  const playArea = () => ({
    ...BOARD,
    left: Math.min(BOARD.left, side.x - 3 * ROW.spacing - 2 * ROW.scale),
    bottom: Math.min(BOARD.bottom, toolsAt().y - TOOLS.size / 2),
  });
  const solvedArea = () => ({ ...BOARD, bottom: RESULTS.y - RESULTS.height });
  // The middle of the table, from left to right.
  const middle = () => (playArea().left + BOARD.right) / 2;

  let intro = isFlat ? FLAT_INTRO : INTRO;
  // How high a piece hovers on the opening screen, before it bobs.
  const introHeight = (i) => intro.pieceHeight + ((i * 3) % PIECES.length) * intro.pieceStep;
  // What has to fit on the screen there, up to the highest a piece gets.
  function introArea() {
    const reach = 3.5 * intro.pieceSpread; // to the edges of the outer pieces
    if (isFlat) {
      // How far turning takes the end of a long piece.
      const turned = 2 * Math.sin(THREE.MathUtils.degToRad(intro.turnAngle));
      // The same for swaying and the board's corners.
      const swayed = BOARD.right * Math.sin(THREE.MathUtils.degToRad(intro.swayAngle));
      const right = Math.max(BOARD.right + swayed, reach + turned);
      const top = reach + intro.pieceHeight - PIECE_HALF + intro.bobHeight + turned;
      return { left: -right, right, bottom: BOARD.bottom - swayed, top };
    }
    return {
      left: -Math.max(4.4, reach),
      right: Math.max(4.4, reach),
      bottom: -Math.max(4.7, reach),
      top: Math.max(4.2, reach),
      height: intro.pieceHeight + (PIECES.length - 1) * intro.pieceStep + intro.bobHeight + PIECE_HALF,
    };
  }

  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  const rotationFor = (o) => new THREE.Quaternion().setFromAxisAngle(Z_AXIS, (-Math.PI / 2) * o.turns)
    .multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, o.flipped ? Math.PI : 0));

  // Where each piece belongs: { spot, x, y, z, scale }. The spots are
  // - intro: hovering over the board on the opening screen
  // - held: carried by the player, at `heldAt`
  // - board: on its squares, or floating above them while it's selected
  // - stage: off the board at full size, ready to play
  // - row: waiting under the stage, lined up in the order they have in `row`
  function placesFor(pieceStates, { mode, row, held, heldAt, selected }) {
    const waits = (i) => mode !== 'intro' && !pieceStates[i].at && i !== held && i !== selected;
    const waiting = row.filter(waits);
    return pieceStates.map(({ at }, i) => {
      if (waits(i)) {
        const x = side.x + (waiting.indexOf(i) - (waiting.length - 1) / 2) * ROW.spacing;
        return { spot: 'row', x, y: side.stage - ROW_DROP, z: TABLE + PIECE_HALF * ROW.scale + 0.005, scale: ROW.scale };
      }
      if (mode === 'intro') return { spot: 'intro', x: at.x * intro.pieceSpread, y: at.y * intro.pieceSpread, z: introHeight(i), scale: 1 };
      if (i === held && heldAt) return { spot: 'held', x: heldAt.x, y: heldAt.y, z: HELD_Z, scale: 1 };
      if (at) return { spot: 'board', x: at.x, y: at.y, z: PIECE_HALF + (i === selected ? SELECTED_LIFT : 0), scale: 1 };
      return { spot: 'stage', x: side.x, y: side.stage, z: TABLE + PIECE_HALF + 0.005, scale: 1 };
    });
  }

  return {
    isFlat, PIECE_HALF, TABLE, HELD_Z, BOARD, INTRO, KEY, Z_AXIS, Y_AXIS,
    arrange, toolsAt, resultsAt, playArea, solvedArea, introArea, middle, introHeight, rotationFor, placesFor,
    get intro() { return intro; },
    setIntro: (values) => { intro = values; },
  };
}
