const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Puzzle = require('../public/js/puzzle.js');
const read = (file) => fs.readFileSync(path.join(__dirname, '../public', file), 'utf8');

// An icon that's drawn once and used again would be blank, and a label would go unread.
test('everything the page refers to by its id is there', () => {
  const page = read('index.html');
  const ids = [...page.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
  assert.equal(new Set(ids).size, ids.length);
  const uses = [...page.matchAll(/ (?:href="#|aria-(?:labelledby|describedby|controls)=")([^"]+)"/g)];
  assert.ok(uses.length > 20);
  for (const [, id] of uses) assert.ok(ids.includes(id), id);
});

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

// Without its class there, a piece would just be missing from every picture of a solved board.
test('style.css has the picture of every piece in both themes', () => {
  const styles = read('style.css');
  for (const { name } of Puzzle.PIECES) {
    const piece = name.toLowerCase();
    for (const [rule, image] of [[`.board .${piece}`, `pieces/${piece}.png`], [`.dark .board .${piece}`, `pieces/${piece}-dark.png`]]) {
      assert.ok(styles.includes(`\n${rule} { background-image: url('${image}'); }`), rule);
      assert.ok(fs.existsSync(path.join(__dirname, '../public', image)), image);
    }
  }
});
