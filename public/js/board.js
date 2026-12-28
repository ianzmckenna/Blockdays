// Flat pictures of a solved board, made of the board and piece images from the original Blockdays.
//
// The images are in pieces/, one for each theme. They're turned the way each piece is in Puzzle.PIECES.
// style.css says which one goes where, by these classes. The board itself is behind the pieces.
const Board = (() => {
  const classOf = (piece) => `piece ${piece.name.toLowerCase()}`;

  // Fills in an element that has the class "board". `placements` has each piece's { o, at }, as in a saved game.
  // `labels` writes the date on its two tiles.
  function draw(element, { month, day, placements, labels = false }) {
    element.replaceChildren();
    // `x` and `y` are the middle, in Puzzle's coordinates.
    const addTile = (className, { x, y }, width, height, text) => {
      const tile = Page.add(element, 'span', className, text);
      for (const [name, value] of Object.entries({ x: x + 3.5 - width / 2, y: 3.5 - y - height / 2, width, height })) {
        tile.style.setProperty(`--${name}`, value);
      }
      return tile;
    };
    placements.forEach(({ o, at }, i) => {
      const piece = Puzzle.PIECES[i];
      const tile = addTile(classOf(piece), at, piece.rows[0].length, piece.rows.length);
      tile.style.transform = `rotate(${o.turns * 90}deg)${o.flipped ? ' scaleX(-1)' : ''}`;
    });
    for (const index of Puzzle.dateSquares(month, day)) {
      const square = Puzzle.squares[index];
      addTile('date-tile', square, 1, 1, labels ? square.label : undefined);
    }
  }

  // Loads the images ahead of time, so they don't pop in as a dialog opens. A board that can't be seen has them all in
  // use from then on, in the theme's colors, so the browser never has to load them again.
  function preload() {
    const board = Page.add(document.body, 'div', 'board preload');
    for (const className of [...Puzzle.PIECES.map(classOf), 'date-tile']) Page.add(board, 'span', className);
  }
  addEventListener('load', preload);

  return { draw };
})();
