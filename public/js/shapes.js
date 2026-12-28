// The 3D models from the original Blockdays (js/scene/outline.js, models.js, and theme.js),
// as one plain script so the game still opens without a server.
const Shapes = (() => {
  const { ShapeUtils, Vector2 } = THREE;

  // Colors and proportions, in board squares.
  const COLORS = {
    table: '#fcfcfc', // the page shows through it, so this is --page in style.css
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
    resetLabel: '#ffffff',
  };
  // The date tiles are the same in both themes, so the board has to stay light enough for them to stand out.
  const DARK_COLORS = {
    ...COLORS,
    table: '#1f2023',
    cell: '#4c4e56',
    cellLabel: '#9496a0',
    groove: '#303238',
    frame: '#62646d',
    frameEdge: '#3f4147',
    reset: '#a63a30',
    resetEdge: '#6e231c',
    resetLabel: '#f5e9e7',
  };
  const SIZES = {
    cellRadius: 0.2, // corner radius of a single cell
    pieceHeight: 0.9, // about as tall as a cell is wide, so pieces look like they're made of cubes
    pieceGap: 0.018, // sliver of air between a piece and its neighbors
    pieceBevel: 0.055, // doubles as the piece's outline
    frameRadius: 0.4,
    frameHeight: 0.3, // how far the frame rises above the cells
    frameBase: 0.2, // how far the board extends below the cells
    frameStroke: 0.08,
    sparkleHeight: 0.07,
    blockedRim: 0.1,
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
  function traceCells(rows) {
    const width = Math.max(...rows.map((row) => row.length));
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

      arcs.push(...getArcsAt(x - width / 2, y - height / 2, edge.direction, nextEdge.direction));
      edge = nextEdge;
    } while (edge !== firstEdge);

    return arcs;
  }

  // Get the arcs for a grid point, given the directions the outline enters and leaves it
  function getArcsAt(x, y, entering, leaving) {
    const radius = SIZES.cellRadius;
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
        corner(...centerIn(entering, inward), radius, reverse(entering), { startsAtNotch: true }),
      ];
    }

    // Turning right: an inner corner, where three cells meet with a notch between each pair
    return [
      cornerBefore,
      notchBetweenCells(entering),
      corner(...centerIn(entering, inward), radius, reverse(entering), { startsAtNotch: true, endsAtNotch: true }),
      notchBetweenCells(leaving),
      corner(...centerIn(entering, leaving), radius, inward, { startsAtNotch: true }),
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
        reverse(inward),
      );
    });
  }

  function roundRectangle(width, height, radius) {
    const right = width / 2;
    const top = height / 2;
    return roundPolygon([[-right, -top], [right, -top], [right, top], [-right, top]], radius);
  }

  // The four-pointed sparkle left over where the rounded corners of four cells meet
  function traceSparkle() {
    const radius = SIZES.cellRadius;
    return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => ({
      type: 'hollow',
      x: x * radius,
      y: y * radius,
      radius,
      // Runs from the tip on one axis to the tip on the next
      start: Math.atan2(-y, -x) + QUARTER_TURN / 2,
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
    // On a circle around the arc's middle, facing away from it (1) or toward it (-1)
    const addPointAround = ({ x, y }, radius, angle, facing) => {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      addPoint(x + cos * radius, y + sin * radius, facing * cos, facing * sin);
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
          addPointAround(arc, radius, angle, 1);
        } else if (arc.type === 'hollow') {
          const radius = arc.radius + inset;
          const overlap = Math.acos(arc.radius / radius);
          const angle = arc.start - overlap - (QUARTER_TURN - 2 * overlap) * progress;
          addPointAround(arc, radius, angle, -1);
        } else if (inset < 0 && arc.notch) {
          const { into, radius } = arc.notch;
          const depth = Math.sqrt((radius - inset) ** 2 - radius ** 2);
          addPoint(arc.x - into[0] * depth, arc.y - into[1] * depth, -into[0], -into[1]);
        } else {
          addPointAround(arc, inset, arc.start + arc.sweep * progress, -1);
        }
      }
    }

    return { points, normals };
  }

  // --- Solids -----------------------------------------------------------------
  const BEVEL_STEPS = 3;
  const FACING_UP = Math.PI / 2;

  // Cuts up a flat face into triangles, given as the numbers of their corners. three.js leaves long slivers that cross
  // all of it, and the graphics card works out the pixels along an edge twice, once for each side. So wherever two
  // triangles would share a shorter edge if they were split the other way, this does that.
  function cutUp(contour, holes) {
    const triangles = ShapeUtils.triangulateShape(contour, holes); // This can leave out the last point.
    const points = [contour, ...holes].flat();
    const sides = new Map(); // which triangle has the side from one point to another
    const sideOf = (a, b) => a * points.length + b;
    function addSides(i) {
      const [a, b, c] = triangles[i];
      sides.set(sideOf(a, b), i);
      sides.set(sideOf(b, c), i);
      sides.set(sideOf(c, a), i);
    }
    triangles.forEach((_, i) => addSides(i));
    const length = (a, b) => points[a].distanceToSquared(points[b]);
    // Whether they go around counterclockwise, as every triangle does.
    const isTriangle = (a, b, c) => {
      const { x, y } = points[a];
      return (points[b].x - x) * (points[c].y - y) - (points[b].y - y) * (points[c].x - x) > 1e-9;
    };

    // Splits a triangle and the one on a side of it the other way, if that's any better. Returns that one, or else -1.
    function turnAround(i, side) {
      const triangle = triangles[i];
      const a = triangle[side];
      const b = triangle[(side + 1) % 3];
      const c = triangle[(side + 2) % 3];
      const other = sides.get(sideOf(b, a)) ?? -1;
      if (other < 0) return -1;
      const d = triangles[other].find((point) => point !== a && point !== b);
      if (length(c, d) > length(a, b) - 1e-9 || !isTriangle(c, a, d) || !isTriangle(d, b, c)) return -1;
      sides.delete(sideOf(a, b));
      sides.delete(sideOf(b, a));
      triangles[i] = [c, a, d];
      triangles[other] = [d, b, c];
      addSides(i);
      addSides(other);
      return other;
    }
    const waiting = triangles.map((_, i) => i);
    while (waiting.length) {
      const i = waiting.pop();
      for (let side = 0; side < 3; side++) {
        const other = turnAround(i, side);
        if (other < 0) continue;
        waiting.push(i, other); // Their other sides may be able to now.
        break;
      }
    }
    return triangles;
  }

  // Collects painted surfaces into a single shape: { positions, normals, paints, indices }. A paint is the name of a
  // color, one for each vertex. rendering.js knows what color that is in either theme.
  class MeshBuilder {
    constructor() {
      this.positions = [];
      this.normals = [];
      this.paints = [];
      this.indices = [];
    }

    addVertex(x, y, z, normalX, normalY, normalZ, paint) {
      this.positions.push(x, y, z);
      this.normals.push(normalX, normalY, normalZ);
      this.paints.push(paint);
    }

    // Sweep a cross-section around an outline. Each step of the profile has an inset, a height (z), and
    // a tilt: 0 faces away from the shape, PI / 2 faces up, PI faces into the shape, -PI / 2 faces down.
    addProfile(arcs, profile, paint) {
      const firstVertex = this.positions.length / 3;
      let count = 0;

      profile.forEach(({ inset, z, tilt }) => {
        const { points, normals } = getRing(arcs, inset);
        count = points.length;
        points.forEach((point, index) => this.addVertex(
          point.x, point.y, z,
          normals[index].x * Math.cos(tilt), normals[index].y * Math.cos(tilt), Math.sin(tilt),
          paint,
        ));
      });

      // Across the profile first, and then along the outline. The graphics card remembers the last few vertices, and
      // this way they're the ones that come up again, so it hardly works out any of them twice.
      for (let index = 0; index < count; index++) {
        for (let ring = 0; ring < profile.length - 1; ring++) {
          const next = (index + 1) % count;
          const lower = firstVertex + ring * count;
          const upper = lower + count;
          this.indices.push(lower + index, lower + next, upper + next);
          this.indices.push(lower + index, upper + next, upper + index);
        }
      }
    }

    // Fill in an outline with a flat face. Returns its triangles, which another face with the same outline can use.
    addFace(arcs, { inset = 0, z, hole = null, facesDown = false, triangles = null }, paint) {
      const toVectors = ({ points }) => points.map(({ x, y }) => new Vector2(x, y));
      const contour = toVectors(getRing(arcs, inset));
      const holes = hole ? [toVectors(getRing(hole.arcs, hole.inset)).reverse()] : [];
      const cut = triangles ?? cutUp(contour, holes);
      const firstVertex = this.positions.length / 3;

      [contour, ...holes].flat().forEach(({ x, y }) => this.addVertex(x, y, z, 0, 0, facesDown ? -1 : 1, paint));
      cut.forEach(([a, b, c]) => {
        this.indices.push(firstVertex + a, firstVertex + (facesDown ? c : b), firstVertex + (facesDown ? b : c));
      });
      return cut;
    }

    // Add a solid with rounded edges. The rounded edge and sides share the edge paint, so from
    // above it looks like a sprite: a flat fill with a darker outline.
    addSlab(arcs, { bottom, top, gap = 0, bevel, rim = 0 }, facePaint, edgePaint) {
      const faceInset = gap + bevel + rim;
      const profile = [];
      if (rim) profile.push({ inset: faceInset, z: bottom, tilt: -FACING_UP });
      for (let step = 0; step <= BEVEL_STEPS; step++) {
        const tilt = (step / BEVEL_STEPS - 1) * FACING_UP;
        profile.push({ inset: gap + bevel * (1 - Math.cos(tilt)), z: bottom + bevel * (1 + Math.sin(tilt)), tilt });
      }
      profile.push(...getBevelProfile(gap, top, bevel));
      if (rim) profile.push({ inset: faceInset, z: top, tilt: FACING_UP });

      this.addProfile(arcs, profile, edgePaint);
      const triangles = this.addFace(arcs, { inset: faceInset, z: top }, facePaint);
      this.addFace(arcs, { inset: faceInset, z: bottom, facesDown: true, triangles }, facePaint);
    }

    // Add a tray: a rounded frame around a sunken well
    addTray(outerArcs, wellArcs, { bottom, top, floor, bevel, stroke }) {
      const outerProfile = [
        { inset: 0, z: bottom, tilt: 0 },
        ...getBevelProfile(0, top, bevel),
        { inset: stroke, z: top, tilt: FACING_UP },
      ];
      const lip = bevel / 2;
      const wellProfile = [{ inset: -stroke, z: top, tilt: FACING_UP }];
      for (let step = 0; step <= BEVEL_STEPS; step++) {
        const tilt = FACING_UP + (step / BEVEL_STEPS) * FACING_UP;
        wellProfile.push({ inset: -lip * (1 + Math.cos(tilt)), z: top - lip * (1 - Math.sin(tilt)), tilt });
      }
      wellProfile.push({ inset: 0, z: floor, tilt: Math.PI });

      this.addProfile(outerArcs, outerProfile, 'frameEdge');
      this.addFace(outerArcs, { inset: stroke, z: top, hole: { arcs: wellArcs, inset: -stroke } }, 'frame');
      this.addProfile(wellArcs, wellProfile, 'groove');
      this.addFace(wellArcs, { inset: -0.01, z: floor }, 'cell');
      this.addFace(outerArcs, { inset: 0, z: bottom, facesDown: true }, 'frameEdge');
    }

    build() {
      const { positions, normals, paints, indices } = this;
      return { positions, normals, paints, indices };
    }
  }

  // The rounded edge at the top of a solid
  function getBevelProfile(gap, top, bevel) {
    return Array.from({ length: BEVEL_STEPS + 1 }, (_, step) => {
      const tilt = (step / BEVEL_STEPS) * FACING_UP;
      return { inset: gap + bevel * (1 - Math.cos(tilt)), z: top - bevel * (1 - Math.sin(tilt)), tilt };
    });
  }

  function moveOutline(arcs, x, y) {
    return arcs.map((arc) => ({ ...arc, x: arc.x + x, y: arc.y + y }));
  }

  // Pieces are centered on all three axes, and look the same from both sides, so they can be flipped over
  function buildPiece(rows, paints) {
    const builder = new MeshBuilder();
    builder.addSlab(traceCells(rows), {
      bottom: -SIZES.pieceHeight / 2,
      top: SIZES.pieceHeight / 2,
      gap: SIZES.pieceGap,
      bevel: SIZES.pieceBevel,
    }, paints.color, paints.edge);
    return builder.build();
  }

  // The footprint shown on the board where a held piece will land, with the same outline as the piece itself
  function buildFootprint(rows, paints) {
    const builder = new MeshBuilder();
    const arcs = traceCells(rows);
    const outerInset = SIZES.pieceGap;
    const innerInset = SIZES.pieceGap + SIZES.pieceBevel;
    builder.addFace(arcs, { inset: innerInset, z: 0 }, paints.color);
    builder.addProfile(arcs, [
      { inset: outerInset, z: 0, tilt: FACING_UP },
      { inset: innerInset, z: 0, tilt: FACING_UP },
    ], paints.edge);
    return builder.build();
  }

  // The dark tile that covers a blocked date, centered like a piece
  function buildBlocked() {
    const builder = new MeshBuilder();
    builder.addSlab(traceCells([[1]]), {
      bottom: -SIZES.pieceHeight / 2,
      top: SIZES.pieceHeight / 2,
      gap: SIZES.pieceGap,
      bevel: SIZES.pieceBevel,
      rim: SIZES.blockedRim - SIZES.pieceBevel - SIZES.pieceGap,
    }, 'blocked', 'blockedEdge');
    return builder.build();
  }

  // The corners of the board. Its frame is half a cell wide and steps in wherever the rows get shorter.
  const outline = [[-4, -4], [0, -4], [0, -3], [4, -3], [4, 2], [3, 2], [3, 4], [-4, 4]];

  // The calendar board. The origin is at the center of the calendar, level with the cells.
  function buildBoard(rowLengths) {
    const builder = new MeshBuilder();
    const cells = rowLengths.map((length) => Array(length).fill(1));

    const frame = roundPolygon(outline, SIZES.frameRadius);

    builder.addTray(frame, traceCells(cells), {
      bottom: -SIZES.frameBase,
      top: SIZES.frameHeight,
      floor: 0,
      bevel: 0.06,
      stroke: SIZES.frameStroke,
    });

    // Add a sparkle wherever four cells meet
    for (let row = 1; row < rowLengths.length; row++) {
      for (let column = 1; column < Math.min(rowLengths[row - 1], rowLengths[row]); column++) {
        const sparkle = moveOutline(traceSparkle(), column - 3.5, 3.5 - row);
        builder.addProfile(sparkle, [
          { inset: 0, z: 0, tilt: 0 },
          { inset: 0, z: SIZES.sparkleHeight - 0.02, tilt: 0 },
          { inset: 0.008, z: SIZES.sparkleHeight, tilt: FACING_UP },
        ], 'groove');
        builder.addFace(sparkle, { inset: 0.008, z: SIZES.sparkleHeight }, 'groove');
      }
    }

    return builder.build();
  }

  // A key that can be pressed. The origin is at the center, level with the table.
  function buildKey(width, height, thickness) {
    const builder = new MeshBuilder();
    builder.addSlab(roundRectangle(width, height, Math.min(0.2, height / 3)), {
      bottom: 0,
      top: thickness,
      bevel: 0.06,
    }, 'reset', 'resetEdge');
    return builder.build();
  }

  return {
    COLORS, DARK_COLORS, SIZES, outline, buildPiece, buildFootprint, buildBlocked, buildBoard, buildKey,
  };
})();
