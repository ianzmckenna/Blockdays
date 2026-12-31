// Copies every player's solutions from users/{uid}/solutionDiscoveries/{12-22}/solutions/{id}, where they used to be,
// to users/{uid}/solutions/{board}. Nothing is deleted or overwritten, so it can be run again. See the README.
//
//   node scripts/copySolutions.js            only says what it would copy
//   node scripts/copySolutions.js --write    copies
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PROJECT = 'blockdays-iwnl';
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const DATABASE = `projects/${PROJECT}/databases/(default)`;
const API = `${emulator ? `http://${emulator}` : 'https://firestore.googleapis.com'}/v1/${DATABASE}/documents`;

// The oldest records say where each piece is instead of having a board, which account.js knows how to read.
function loadBoardOf() {
  const context = vm.createContext({ location: { protocol: 'file:' }, addEventListener() {} });
  for (const name of ['puzzle', 'account']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, `../public/js/${name}.js`), 'utf8'), context);
  }
  return vm.runInContext('Account.boardOf', context);
}
const boardOf = loadBoardOf();
// A value as the REST API has it, as a plain one. Only what records hold.
const plain = (value) => {
  if (value.mapValue) return plainFields(value.mapValue.fields);
  return value.stringValue ?? value.timestampValue ?? Number(value.integerValue ?? value.doubleValue);
};
const plainFields = (fields = {}) => Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, plain(value)]));

async function call(token, method, body) {
  const response = await fetch(`${API}:${method}`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method}: ${response.status} ${await response.text()}`);
  return response.json();
}

// Of two records of the same solution, the one that was saved first, and then the other. `a` may be missing.
function firstSaved(a, b) {
  if (!a) return [b];
  return a.savedAt <= b.savedAt ? [a, b] : [b, a];
}

// The new paths that are there, and what each old record is to become.
function sortOut(rows) {
  const existing = new Set();
  const copies = new Map(); // by the new path
  let found = 0;
  let dropped = 0; // records of a solution that was saved earlier too
  let faster = 0; // those of them that had a faster time without hints than the one that's kept
  const timeOf = ({ durationMs, hints }) => (hints ? Infinity : plain(durationMs));
  for (const { document, error } of rows) {
    // It can fail partway through, and what came before isn't everything.
    if (error) throw new Error(`runQuery: ${error.message}`);
    if (!document) continue;
    const parts = document.name.split('/documents/')[1].split('/');
    if (parts[0] !== 'users') continue;
    if (parts.length === 4) existing.add(parts.join('/'));
    if (parts.length !== 6 || parts[2] !== 'solutionDiscoveries') continue;
    found++;
    const [, uid,, dayKey,, id] = parts;
    const fields = { ...document.fields, puzzleDayKey: { stringValue: dayKey } };
    const board = boardOf(plainFields(fields));
    if (board) fields.board = { stringValue: board };
    const to = `users/${uid}/solutions/${board?.replaceAll('/', '~') ?? id}`;
    // Where two records are of the same solution, the first one that was saved is kept.
    const savedAt = fields.completedAt?.timestampValue ?? '';
    const other = copies.get(to);
    const [kept, left] = firstSaved(other, { fields, savedAt });
    copies.set(to, kept);
    if (!left) continue;
    dropped++;
    if (timeOf(left.fields) < timeOf(kept.fields)) faster++;
  }
  return { existing, copies, found, dropped, faster };
}

async function main() {
  const write = process.argv.includes('--write');
  const token = emulator ? 'owner' : execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
  // Every collection called "solutions", wherever it is: both the old ones and the new ones.
  const rows = await call(token, 'runQuery',
    { structuredQuery: { from: [{ collectionId: 'solutions', allDescendants: true }] } });
  const { existing, copies, found, dropped, faster } = sortOut(rows);
  const missing = [...copies].filter(([to]) => !existing.has(to));
  const players = new Set(missing.map(([to]) => to.split('/')[1]));
  console.log(`${found} old records: ${copies.size} different solutions, of which ${missing.length} `
    + `still have to be copied, for ${players.size} players.`);
  console.log(`${dropped} repeats of a solution are left out, ${faster} of them faster than the one that's kept.`);
  if (!write) {
    console.log('Nothing was written. Add --write to copy them.');
    return;
  }
  for (let i = 0; i < missing.length; i += 400) {
    await call(token, 'commit', {
      writes: missing.slice(i, i + 400).map(([to, { fields }]) => ({
        update: { name: `${DATABASE}/documents/${to}`, fields },
        currentDocument: { exists: false }, // Never overwrites one.
      })),
    });
  }
  console.log(`Copied ${missing.length}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
