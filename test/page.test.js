const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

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
