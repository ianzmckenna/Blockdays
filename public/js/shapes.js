// The 3D models from the original Blockdays (js/scene/outline.js, models.js, and theme.js),
// as one plain script so the game still opens without a server.
const Shapes = (() => {
  const { BufferAttribute, BufferGeometry, Color, ShapeUtils, Vector2 } = THREE;

  // Colors and proportions, in board squares.
  const COLORS = {
    cell: '#e6e6e6',
    cellLabel: '#c4c4c4',
    groove: '#b3b3b3',
    frame: '#f2f2f2',
    frameEdge: '#999999',
    blocked: '#1a1a1a',
    blockedEdge: '#333333',
    blockedLabel: '#ffffff',
    reset: '#e74c3c',
    resetEdge: '#c0392b',
    resetLabel: '#ffffff'
  };
  // The date tiles are the same in both themes, so the board has to stay light enough for them to stand out.
  const DARK_COLORS = {
    ...COLORS,
    cell: '#4c4e56',
    cellLabel: '#9496a0',
    groove: '#303238',
    frame: '#62646d',
    frameEdge: '#3f4147',
    reset: '#a63a30',
    resetEdge: '#6e231c',
    resetLabel: '#f5e9e7'
  };
  const SIZES = {
    cellRadius: 0.2,     // corner radius of a single cell
    pieceHeight: 0.9,    // about as tall as a cell is wide, so pieces look like they're made of cubes
    pieceGap: 0.018,     // sliver of air between a piece and its neighbors
    pieceBevel: 0.055,   // doubles as the piece's outline
    frameRadius: 0.4,
    frameHeight: 0.3,    // how far the frame rises above the cells
    frameBase: 0.2,      // how far the board extends below the cells
    frameStroke: 0.08,
    sparkleHeight: 0.07,
    blockedRim: 0.1
  };

  // --- Outlines ---------------------------------------------------------------
  // An outline is a closed, counter-clockwise loop of arcs joined by straight lines. Keeping
  // arcs instead of points means an outline can be inset or outset exactly, so bevels and
  // strokes always run parallel to the shape they belong to.
  //
  // There are two kinds of arc:
  //   - Corners bulge outwards and lose radius as the outline is inset.
  //   - Pinches point into the shape and gain radius as the outline is inset. They start as a
  //     sharp point (radius 0), such as the tip of the notch between two cells.


  const ARC_STEPS = 6;
  const QUARTER_TURN = Math.PI / 2;

  const leftOf = ([x, y]) => [-y, x];
  const reverse = ([x, y]) => [-x, -y];
  const angleOf = ([x, y]) => Math.atan2(y, x);

  function corner(x, y, radius, startDirection, { startsAtNotch = false, endsAtNotch = false } = {}) {
    return { type: 'corner', x, y, radius, start: angleOf(startDirection), startsAtNotch, endsAtNotch };
  }

  function pinch(x, y, startDirection, sweep, notch = null) {
    return { type: 'pinch', x, y, start: angleOf(startDirection), sweep, notch };
  }

  // Trace around a grid of cells (rows of 1s and 0s, like a piece's shape), centered on the origin.
  // Every cell keeps its own rounded corners, which is what gives pieces their notches.
  function traceCells(rows, radius = SIZES.cellRadius) {
    const width = Math.max(...rows.map(row => row.length));
    const height = rows.length;
    const edges = new Map();
    const keyOf = (x, y) => `${x},${y}`;

    // Collect the edges with a cell on only one side, keyed by where they start
    rows.forEach((row, rowIndex) => row.forEach((isFilled, column) => {
      if (!isFilled) return;

      const isEmpty = (c, r) => !rows[r]?.[c];
      const left = column;
      const bottom = height - rowIndex - 1; // y points up in the scene, but down in a shape
      const addEdge = (x, y, direction) => edges.set(keyOf(x, y), { x, y, direction });

      if (isEmpty(column, rowIndex + 1)) addEdge(left, bottom, [1, 0]);
      if (isEmpty(column + 1, rowIndex)) addEdge(left + 1, bottom, [0, 1]);
      if (isEmpty(column, rowIndex - 1)) addEdge(left + 1, bottom + 1, [-1, 0]);
      if (isEmpty(column - 1, rowIndex)) addEdge(left, bottom + 1, [0, -1]);
    }));

    // Walk the edges, adding the arcs for each grid point that is passed
    const arcs = [];
    const firstEdge = edges.values().next().value;
    let edge = firstEdge;
    do {
      const x = edge.x + edge.direction[0];
      const y = edge.y + edge.direction[1];
      const nextEdge = edges.get(keyOf(x, y));

      arcs.push(...getArcsAt(x - width / 2, y - height / 2, edge.direction, nextEdge.direction, radius));
      edge = nextEdge;
    } while (edge !== firstEdge);

    return arcs;
  }

  // Get the arcs for a grid point, given the directions the outline enters and leaves it
  function getArcsAt(x, y, entering, leaving, radius) {
    const inward = leftOf(entering);

    // Center of the corner that sits in the given quadrant around the grid point
    const centerIn = (a, b) => [x + (a[0] + b[0]) * radius, y + (a[1] + b[1]) * radius];
    const notchBetweenCells = (direction) => {
      const into = leftOf(direction);
      return pinch(x + into[0] * radius, y + into[1] * radius, reverse(direction), -Math.PI, { into, radius });
    };

    // Turning left: the outer corner of a single cell
    if (leaving[0] === inward[0] && leaving[1] === inward[1]) {
      return [corner(...centerIn(reverse(entering), inward), radius, reverse(inward))];
    }

    const cornerBefore = corner(...centerIn(reverse(entering), inward), radius, reverse(inward), { endsAtNotch: true });

    // Going straight: a notch between two cells
    if (leaving[0] === entering[0] && leaving[1] === entering[1]) {
      return [
        cornerBefore,
        notchBetweenCells(entering),
        corner(...centerIn(entering, inward), radius, reverse(entering), { startsAtNotch: true })
      ];
    }

    // Turning right: an inner corner, where three cells meet with a notch between each pair
    return [
      cornerBefore,
      notchBetweenCells(entering),
      corner(...centerIn(entering, inward), radius, reverse(entering), { startsAtNotch: true, endsAtNotch: true }),
      notchBetweenCells(leaving),
      corner(...centerIn(entering, leaving), radius, inward, { startsAtNotch: true })
    ];
  }

  // Round off the corners of a right-angled polygon (counter-clockwise points)
  function roundPolygon(points, radius) {
    return points.map(([x, y], index) => {
      const [previousX, previousY] = points.at(index - 1);
      const [nextX, nextY] = points[(index + 1) % points.length];
      const entering = [Math.sign(x - previousX), Math.sign(y - previousY)];
      const leaving = [Math.sign(nextX - x), Math.sign(nextY - y)];
      const inward = leftOf(entering);

      const isInnerCorner = leaving[0] !== inward[0] || leaving[1] !== inward[1];
      if (isInnerCorner) return pinch(x, y, inward, -QUARTER_TURN);

      return corner(
        x + (leaving[0] - entering[0]) * radius,
        y + (leaving[1] - entering[1]) * radius,
        radius,
        reverse(inward)
      );
    });
  }

  function roundRectangle(width, height, radius) {
    const right = width / 2;
    const top = height / 2;
    return roundPolygon([[-right, -top], [right, -top], [right, top], [-right, top]], radius);
  }

  // The four-pointed sparkle left over where the rounded corners of four cells meet
  function traceSparkle(radius = SIZES.cellRadius) {
    return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => ({
      type: 'hollow',
      x: x * radius,
      y: y * radius,
      radius,
      // Runs from the tip on one axis to the tip on the next
      start: Math.atan2(-y, -x) + QUARTER_TURN / 2
    }));
  }

  // Get the points of an outline and the directions they face, moved inwards by an inset.
  // Every ring of an outline has the same number of points, so rings can be stitched together.
  function getRing(arcs, inset = 0) {
    const points = [];
    const normals = [];

    const addPoint = (x, y, normalX, normalY) => {
      points.push({ x, y });
      normals.push({ x: normalX, y: normalY });
    };

    for (const arc of arcs) {
      for (let step = 0; step <= ARC_STEPS; step++) {
        const progress = step / ARC_STEPS;

        if (arc.type === 'corner') {
          const radius = arc.radius - inset;
          // When outset, neighboring corners run into each other before reaching the notch
          const overlap = inset < 0 ? Math.acos(arc.radius / radius) : 0;
          const start = arc.start + (arc.startsAtNotch ? overlap : 0);
          const end = arc.start + QUARTER_TURN - (arc.endsAtNotch ? overlap : 0);
          const angle = start + (end - start) * progress;
          addPoint(arc.x + Math.cos(angle) * radius, arc.y + Math.sin(angle) * radius, Math.cos(angle), Math.sin(angle));
        } else if (arc.type === 'hollow') {
          const radius = arc.radius + inset;
          const overlap = Math.acos(arc.radius / radius);
          const angle = arc.start - overlap - (QUARTER_TURN - 2 * overlap) * progress;
          addPoint(arc.x + Math.cos(angle) * radius, arc.y + Math.sin(angle) * radius, -Math.cos(angle), -Math.sin(angle));
        } else if (inset < 0 && arc.notch) {
          const { into, radius } = arc.notch;
          const depth = Math.sqrt((radius - inset) ** 2 - radius ** 2);
          addPoint(arc.x - into[0] * depth, arc.y - into[1] * depth, -into[0], -into[1]);
        } else {
          const angle = arc.start + arc.sweep * progress;
          addPoint(arc.x + Math.cos(angle) * inset, arc.y + Math.sin(angle) * inset, -Math.cos(angle), -Math.sin(angle));
        }
      }
    }

    return { points, normals };
  }

  // --- Solids -----------------------------------------------------------------
  const BEVEL_STEPS = 3;
  const FACING_UP = Math.PI / 2;

  // Collects colored surfaces into a single geometry
  class MeshBuilder {
    constructor() {
      this.positions = [];
      this.normals = [];
      this.colors = [];
      this.indices = [];
    }

    addVertex(x, y, z, normalX, normalY, normalZ, color) {
      this.positions.push(x, y, z);
      this.normals.push(normalX, normalY, normalZ);
      this.colors.push(color.r, color.g, color.b);
    }

    // Sweep a cross-section around an outline. Each step of the profile has an inset, a height (z), and
    // a tilt: 0 faces away from the shape, PI / 2 faces up, PI faces into the shape, -PI / 2 faces down.
    addProfile(arcs, profile, colorName) {
      const color = new Color(colorName);
      const firstVertex = this.positions.length / 3;
      let count = 0;

      profile.forEach(({ inset, z, tilt }) => {
        const { points, normals } = getRing(arcs, inset);
        count = points.length;
        points.forEach((point, index) => this.addVertex(
          point.x, point.y, z,
          normals[index].x * Math.cos(tilt), normals[index].y * Math.cos(tilt), Math.sin(tilt),
          color
        ));
      });

      for (let ring = 0; ring < profile.length - 1; ring++) {
        for (let index = 0; index < count; index++) {
          const next = (index + 1) % count;
          const lower = firstVertex + ring * count;
          const upper = lower + count;
          this.indices.push(lower + index, lower + next, upper + next);
          this.indices.push(lower + index, upper + next, upper + index);
        }
      }
    }

    // Fill in an outline with a flat face
    addFace(arcs, { inset = 0, z, hole = null, facesDown = false }, colorName) {
      const color = new Color(colorName);
      const getContour = (outline, contourInset) => getRing(outline, contourInset).points.map(({ x, y }) => new Vector2(x, y));
      const contour = getContour(arcs, inset);
      const holes = hole ? [getContour(hole.arcs, hole.inset).reverse()] : [];
      const firstVertex = this.positions.length / 3;
      const triangles = ShapeUtils.triangulateShape(contour, holes);

      [contour, ...holes].flat().forEach(({ x, y }) => this.addVertex(x, y, z, 0, 0, facesDown ? -1 : 1, color));
      triangles.forEach(([a, b, c]) => {
        this.indices.push(firstVertex + a, firstVertex + (facesDown ? c : b), firstVertex + (facesDown ? b : c));
      });
    }

    // Add a solid with rounded edges. The rounded edge and sides share the edge color, so from
    // above it looks like a sprite: a flat fill with a darker outline.
    addSlab(arcs, { bottom, top, gap = 0, bevel, rim = 0 }, faceColor, edgeColor) {
      const faceInset = gap + bevel + rim;
      const profile = [];
      if (rim) profile.push({ inset: faceInset, z: bottom, tilt: -FACING_UP });
      for (let step = 0; step <= BEVEL_STEPS; step++) {
        const tilt = (step / BEVEL_STEPS - 1) * FACING_UP;
        profile.push({ inset: gap + bevel * (1 - Math.cos(tilt)), z: bottom + bevel * (1 + Math.sin(tilt)), tilt });
      }
      for (let step = 0; step <= BEVEL_STEPS; step++) {
        const tilt = (step / BEVEL_STEPS) * FACING_UP;
        profile.push({ inset: gap + bevel * (1 - Math.cos(tilt)), z: top - bevel * (1 - Math.sin(tilt)), tilt });
      }
      if (rim) profile.push({ inset: faceInset, z: top, tilt: FACING_UP });

      this.addProfile(arcs, profile, edgeColor);
      this.addFace(arcs, { inset: faceInset, z: top }, faceColor);
      this.addFace(arcs, { inset: faceInset, z: bottom, facesDown: true }, faceColor);
    }

    // Add a tray: a rounded frame around a sunken well
    addTray(outerArcs, wellArcs, { bottom, top, floor, bevel, stroke }, colors) {
      const outerProfile = [
        { inset: 0, z: bottom, tilt: 0 },
        ...getBevelProfile(0, top, bevel),
        { inset: stroke, z: top, tilt: FACING_UP }
      ];
      const lip = bevel / 2;
      const wellProfile = [{ inset: -stroke, z: top, tilt: FACING_UP }];
      for (let step = 0; step <= BEVEL_STEPS; step++) {
        const tilt = FACING_UP + (step / BEVEL_STEPS) * FACING_UP;
        wellProfile.push({ inset: -lip * (1 + Math.cos(tilt)), z: top - lip * (1 - Math.sin(tilt)), tilt });
      }
      wellProfile.push({ inset: 0, z: floor, tilt: Math.PI });

      this.addProfile(outerArcs, outerProfile, colors.edge);
      this.addFace(outerArcs, { inset: stroke, z: top, hole: { arcs: wellArcs, inset: -stroke } }, colors.frame);
      this.addProfile(wellArcs, wellProfile, colors.groove);
      this.addFace(wellArcs, { inset: -0.01, z: floor }, colors.floor);
      this.addFace(outerArcs, { inset: 0, z: bottom, facesDown: true }, colors.edge);
    }

    build() {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
      geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normals), 3));
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
      geometry.setIndex(this.indices);
      geometry.computeBoundingSphere();
      return geometry;
    }
  }

  function getBevelProfile(gap, top, bevel) {
    return Array.from({ length: BEVEL_STEPS + 1 }, (_, step) => {
      const tilt = (step / BEVEL_STEPS) * FACING_UP;
      return { inset: gap + bevel * (1 - Math.cos(tilt)), z: top - bevel * (1 - Math.sin(tilt)), tilt };
    });
  }

  function moveOutline(arcs, x, y) {
    return arcs.map(arc => ({ ...arc, x: arc.x + x, y: arc.y + y }));
  }

  // Pieces are centered on all three axes, and look the same from both sides, so they can be flipped over
  function buildPieceGeometry(shape, colors) {
    const builder = new MeshBuilder();
    builder.addSlab(traceCells(shape), {
      bottom: -SIZES.pieceHeight / 2,
      top: SIZES.pieceHeight / 2,
      gap: SIZES.pieceGap,
      bevel: SIZES.pieceBevel
    }, colors.fill, colors.outline);
    return builder.build();
  }

  // The footprint shown on the board where a held piece will land, with the same outline as the piece itself
  function buildFootprintGeometry(shape, colors) {
    const builder = new MeshBuilder();
    const arcs = traceCells(shape);
    const outerInset = SIZES.pieceGap;
    const innerInset = SIZES.pieceGap + SIZES.pieceBevel;
    builder.addFace(arcs, { inset: innerInset, z: 0 }, colors.fill);
    builder.addProfile(arcs, [
      { inset: outerInset, z: 0, tilt: FACING_UP },
      { inset: innerInset, z: 0, tilt: FACING_UP }
    ], colors.outline);
    return builder.build();
  }

  // The dark tile that covers a blocked date
  function buildBlockedGeometry() {
    const builder = new MeshBuilder();
    builder.addSlab(traceCells([[1]]), {
      bottom: 0,
      top: SIZES.pieceHeight,
      gap: SIZES.pieceGap,
      bevel: SIZES.pieceBevel,
      rim: SIZES.blockedRim - SIZES.pieceBevel - SIZES.pieceGap
    }, COLORS.blocked, COLORS.blockedEdge);
    return builder.build();
  }

  // The calendar board. The origin is at the center of the calendar, level with the cells.
  function buildBoardGeometry(rowLengths, colors) {
    const builder = new MeshBuilder();
    const cells = rowLengths.map(length => Array(length).fill(1));

    // The frame is half a cell wide and steps in wherever the rows get shorter
    const frame = roundPolygon([
      [-4, -4], [0, -4], [0, -3], [4, -3], [4, 2], [3, 2], [3, 4], [-4, 4]
    ], SIZES.frameRadius);

    builder.addTray(frame, traceCells(cells), {
      bottom: -SIZES.frameBase,
      top: SIZES.frameHeight,
      floor: 0,
      bevel: 0.06,
      stroke: SIZES.frameStroke
    }, { edge: colors.frameEdge, frame: colors.frame, groove: colors.groove, floor: colors.cell });

    // Add a sparkle wherever four cells meet
    for (let row = 1; row < rowLengths.length; row++) {
      for (let column = 1; column < Math.min(rowLengths[row - 1], rowLengths[row]); column++) {
        const sparkle = moveOutline(traceSparkle(), column - 3.5, 3.5 - row);
        builder.addProfile(sparkle, [
          { inset: 0, z: 0, tilt: 0 },
          { inset: 0, z: SIZES.sparkleHeight - 0.02, tilt: 0 },
          { inset: 0.008, z: SIZES.sparkleHeight, tilt: FACING_UP }
        ], colors.groove);
        builder.addFace(sparkle, { inset: 0.008, z: SIZES.sparkleHeight }, colors.groove);
      }
    }

    return builder.build();
  }

  // A key that can be pressed. The origin is at the center, level with the table.
  function buildKeyGeometry(width, height, thickness, { face, edge }) {
    const builder = new MeshBuilder();
    builder.addSlab(roundRectangle(width, height, Math.min(0.2, height / 3)), {
      bottom: 0,
      top: thickness,
      bevel: 0.06
    }, face, edge);
    return builder.build();
  }

  return {
    COLORS, DARK_COLORS, SIZES, buildPieceGeometry, buildFootprintGeometry, buildBlockedGeometry,
    buildBoardGeometry, buildKeyGeometry
  };
})();
