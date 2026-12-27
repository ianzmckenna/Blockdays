// Flat pictures of a solved board, made of the board and piece images from the original Blockdays.
//
// The images are in pieces/, one for each theme. They're turned the way each piece is in Puzzle.PIECES.
const Board = (() => {
  // The board is behind the pieces: see style.css.
  function imagesOf(piece) {
    const name = piece.name.toLowerCase();
    return { light: `pieces/${name}.png`, dark: `pieces/${name}-dark.png` };
  }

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
      const tile = addTile('piece', at, piece.rows[0].length, piece.rows.length);
      const { light, dark } = imagesOf(piece);
      tile.style.setProperty('--light-image', `url("${light}")`);
      tile.style.setProperty('--dark-image', `url("${dark}")`);
      tile.style.transform = `rotate(${o.turns * 90}deg)${o.flipped ? ' scaleX(-1)' : ''}`;
    });
    for (const index of Puzzle.dateSquares(month, day)) {
      const square = Puzzle.squares[index];
      addTile('date-tile', square, 1, 1, labels ? square.label : undefined);
    }
  }

  // Loads the images ahead of time, so they don't pop in as a dialog opens.
  function preload() {
    for (const piece of Puzzle.PIECES) new Image().src = imagesOf(piece)[Settings.dark ? 'dark' : 'light'];
    new Image().src = `pieces/board${Settings.dark ? '-dark' : ''}.png`;
    new Image().src = 'pieces/date.png';
  }
  addEventListener('load', preload);

  return { draw };
})();
