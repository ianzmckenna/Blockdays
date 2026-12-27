const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { covered, listSolutions, locate, squares } = require('../public/js/puzzle.js');

const read = (file) => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');

// Otherwise the game stops without a word when a file is missing, and Play does nothing.
test('game.js checks that every script before it has loaded', () => {
  const scripts = [...read('index.html').matchAll(/<script src="(js\/\w+\.js)"/g)].map(([, file]) => file).filter((file) => file !== 'js/game.js');
  const [, parts] = read('js/game.js').match(/const parts = \[([^\]]+)\]/);
  const checked = [...parts.matchAll(/\(\) => (\w+)/g)].map(([, name]) => name);
  assert.ok(scripts.length > 10);
  for (const file of scripts) {
    const names = [...read(file).matchAll(/^(?:const|function) (\w+)/gm)].map(([, name]) => name);
    assert.ok(names.some((name) => checked.includes(name)), file);
  }
});

// Its picture has those squares drawn by hand, under the piece that's on its way in.
test('the help numbers the squares that the red piece goes on', () => {
  const [, calendar] = read('index.html').match(/<svg class="calendar"(.+?)<\/svg>/s);
  const drawn = [...calendar.matchAll(/<text x="(\d+)" y="(\d+)">(\d+)</g)].map(([, x, y, label]) => [label, Math.floor(x / 100) - 3, 3 - Math.floor(y / 100)]);
  const red = locate(listSolutions(0, 1)[0])[0];
  const goesOn = covered(0, red.o, red.at).sort((a, b) => a - b).map((index) => squares[index]);
  assert.deepEqual(drawn, goesOn.map(({ label, x, y }) => [label, x, y]));
});
