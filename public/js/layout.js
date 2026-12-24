// Where everything belongs in the 3D scene: the board, the pieces, and the Reset Game key. The board is in
// the middle, one square is 1 unit, and z points up. Nothing here moves; motion.js takes the pieces there.
function createLayout() {
  const { PIECES } = Puzzle;
  const { SIZES } = Shapes;

  const PIECE_HEIGHT = SIZES.pieceHeight;
  const PIECE_HALF = PIECE_HEIGHT / 2;
  const TABLE = -SIZES.frameBase;
  const HELD_Z = PIECE_HEIGHT * 1.5 + 0.45; // carried pieces clear the ones on the board
  const SELECTED_LIFT = PIECE_HEIGHT + 0.6; // how a selected piece stands out: it floats clear of its neighbors
  // On the opening screen, pieces hover just high enough to show the date tiles under them.
  const INTRO_Z = 4.4;
  const INTRO_STEP = 0.16; // between one piece's height and the next
  const INTRO_BOB = 0.2;
  const INTRO_TOP = INTRO_Z + (PIECES.length - 1) * INTRO_STEP + INTRO_BOB + PIECE_HALF; // the highest a piece gets
  // Below the board, the selected piece lies at full size, with room for four squares either way.
  // The other pieces wait in a row under it, small enough to fit whichever way they're turned.
  const STAGE_Y = -6.3;
  const ROW = { y: -9.15, scale: 0.28, spacing: 1.16 };
  // The key lies on the table, in the notch at the bottom right of the board.
  const KEY = { x: 2.04, y: -3.52, width: 3.4, height: 0.62, thickness: 0.3 };

  // How high a piece hovers on the opening screen, before it bobs.
  const introHeight = (i) => INTRO_Z + ((i * 3) % PIECES.length) * INTRO_STEP;

  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  const rotationFor = (o) => new THREE.Quaternion().setFromAxisAngle(Z_AXIS, (-Math.PI / 2) * o.turns)
    .multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, o.flipped ? Math.PI : 0));

  // Where each piece belongs: { spot, x, y, z, scale }. The spots are
  // - intro: hovering over the board on the opening screen
  // - held: carried by the player, at `heldAt`
  // - board: on its squares, or floating above them while it's selected
  // - stage: below the board at full size, ready to play
  // - row: waiting under the stage, lined up in the order they're numbered
  function placesFor(pieceStates, { mode, held, heldAt, selected }) {
    const waits = (i) => mode !== 'intro' && !pieceStates[i].at && i !== held && i !== selected;
    const waiting = PIECES.map((_, i) => i).filter(waits);
    return pieceStates.map(({ at }, i) => {
      if (waits(i)) {
        const x = (waiting.indexOf(i) - (waiting.length - 1) / 2) * ROW.spacing;
        return { spot: 'row', x, y: ROW.y, z: TABLE + PIECE_HALF * ROW.scale + 0.005, scale: ROW.scale };
      }
      if (mode === 'intro') return { spot: 'intro', ...PIECES[i].photoAt, z: introHeight(i), scale: 1 };
      if (i === held && heldAt) return { spot: 'held', x: heldAt.x, y: heldAt.y, z: HELD_Z, scale: 1 };
      if (at) return { spot: 'board', x: at.x, y: at.y, z: PIECE_HALF + (i === selected ? SELECTED_LIFT : 0), scale: 1 };
      return { spot: 'stage', x: 0, y: STAGE_Y, z: TABLE + PIECE_HALF + 0.005, scale: 1 };
    });
  }

  return {
    PIECE_HALF, TABLE, HELD_Z, INTRO_BOB, INTRO_TOP, ROW, KEY, Z_AXIS, Y_AXIS,
    introHeight, rotationFor, placesFor,
  };
}
