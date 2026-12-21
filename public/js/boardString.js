// Board strings: the stored form of a solution.
//
// One character per cell, rows separated by "/". A digit is the id of the piece
// covering that cell, and "." is a blocked date cell. The rows match
// gameConstants.rowLengths (6, 6, 7, 7, 7, 7, 3).

// Keep in sync with validBoard() in firestore.rules
const BOARD_STRING_PATTERN = /^[0-7.]{6}\/[0-7.]{6}\/([0-7.]{7}\/){4}[0-7.]{3}$/;

function isValidBoardString(value) {
    return typeof value === 'string' && BOARD_STRING_PATTERN.test(value);
}

// Convert rows of piece ids (null = uncovered) to a board string
function toBoardString(boardRows) {
    return boardRows
        .map(row => row.map(pieceId => pieceId ?? '.').join(''))
        .join('/');
}

// Firestore document ids cannot contain "/"
function getBoardDocumentId(board) {
    return board.replaceAll('/', '~');
}

// Get the board string from a saved record, or null if it has no usable solution.
// Records saved before board strings hold a key like "0@x,y|11/11/11;1@x,y|...",
// either directly (discoveries) or inside a solution object (daily results).
function getRecordBoard(record) {
    if (isValidBoardString(record?.board)) return record.board;

    const legacyKey = record?.canonicalKey || record?.solution?.canonicalKey;
    return legacyKey ? legacyKeyToBoardString(legacyKey) : null;
}

function legacyKeyToBoardString(legacyKey) {
    const boardRows = gameConstants.rowLengths.map(length => Array(length).fill(null));

    for (const placement of legacyKey.split(';')) {
        const match = placement.match(/^([0-7])@(\d),(\d)\|([01/]+)$/);
        if (!match) return null;

        const [, pieceId, anchorX, anchorY, shapeKey] = match;
        const shapeRows = shapeKey.split('/');

        for (let y = 0; y < shapeRows.length; y++) {
            for (let x = 0; x < shapeRows[y].length; x++) {
                if (shapeRows[y][x] !== '1') continue;

                const row = boardRows[Number(anchorY) + y];
                const column = Number(anchorX) + x;
                if (!row || column >= row.length) return null;
                row[column] = pieceId;
            }
        }
    }

    return toBoardString(boardRows);
}
