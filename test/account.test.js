const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openPage, settle } = require('../testing/fakePage.js');

const TODAY = '2026-12-22';
const setNow = (...date) => mock.timers.setTime(new Date(...date).getTime());
beforeEach(() => {
  mock.timers.enable({ apis: ['Date'] });
  setNow(2026, 11, 22, 12);
});
afterEach(() => mock.timers.reset());

async function openSignedIn(date = TODAY) {
  const page = await openPage({ date });
  await page.server.signIn('ann');
  return page;
}
// The same accounts, but in a browser that has nothing saved.
const openElsewhere = ({ server }) => openPage({ date: TODAY, before: { server } });
const saved = ({ server }, part) => [...server.records]
  .filter(([key]) => key.includes(`/${part}/`)).map(([, data]) => data);
const results = (page) => saved(page, 'dailyResults');
const solutions = (page) => saved(page, 'solutions');

async function openDay(page, dayKey = TODAY.slice(5)) {
  page.profile.open();
  await settle();
  page.$('calendar-grid').children.find((button) => button.dataset.day === dayKey).click();
  await settle();
}
const plainText = ({ textContent }) => textContent.replaceAll('\u00a0', ' ');
const solveText = ({ $ }) => `${$('day-solution-time').textContent}, ${$('day-solution-hints').textContent}`;
const badge = ({ $ }, id = 'day-badge') => $(id).className.replace('badge', '').trim();
const figures = ({ $ }) => Object.fromEntries($('profile-stats').children.map(({ children: [name, value] }) => [name.textContent, value.textContent]));

// --- What's saved ---------------------------------------------------------------------

test('only fields that firestore.rules allows are sent', async () => {
  const page = await openSignedIn();
  await page.play(0, { hints: 2000 });
  await page.play(1);
  const rules = fs.readFileSync(path.join(__dirname, '../firestore.rules'), 'utf8');
  const [forResults, forSolutions] = [...rules.matchAll(/hasOnly\(\[([^\]]+)\]/g)].map(([, list]) => list.match(/\w+/g));
  assert.equal(results(page).length, 1);
  assert.equal(solutions(page).length, 2);
  const extrasIn = (records, allowed) => records.flatMap(Object.keys).filter((name) => !allowed.includes(name));
  assert.deepEqual(extrasIn(results(page), forResults), []);
  assert.deepEqual(extrasIn(solutions(page), forSolutions), []);
  assert.equal(solutions(page)[0].hints, 999);
  assert.ok(!('hints' in solutions(page)[1]));
});

test('a solve without hints is the day’s result, even after one with hints', async () => {
  const page = await openSignedIn();
  await page.play(0, { hints: 2, time: 100 });
  assert.equal(results(page).length, 0);
  await page.play(1, { time: 50 });
  await page.play(2, { time: 20 });
  assert.deepEqual(results(page).map(({ durationMs }) => durationMs), [20000]);
  await openDay(page);
  assert.equal(figures(page).Solved, '1');
  assert.equal(figures(page)['Current streak'], '1');
});

test('a slower solve, or a solution found before, leaves the day’s result as it is', async () => {
  const page = await openSignedIn('2026-12-20');
  await page.play(0);
  const elsewhere = await openPage({ date: '2025-12-22', before: { server: page.server } });
  await elsewhere.play(1);
  const today = await openElsewhere(page);
  await today.play(1, { time: 10 }); // found the year before
  assert.equal(results(today).length, 0);
  assert.equal(saving(today), 'This solution is already in your account.');
  await today.play(2, { time: 50 });
  assert.equal(saving(today), 'Saved to your history.');
  await today.play(3, { time: 60 });
  assert.equal(saving(today), 'Solution saved to your account.');
  await today.play(2, { time: 20 });
  assert.deepEqual(results(today).map(({ durationMs }) => durationMs), [50000]);
  await today.play(4, { time: 30 });
  assert.deepEqual(results(today).map(({ durationMs }) => durationMs), [30000]);
  await openDay(today);
  assert.equal(figures(today)['Best time'], '0:30');
});

test('a faster solve that’s still waiting to be sent shows as the day’s result', async () => {
  const page = await openSignedIn();
  await page.play(0, { time: 50 });
  page.profile.open();
  await settle();
  page.server.online = false;
  await page.play(1, { time: 30 });
  await page.play(2, { time: 40 });
  page.profile.open();
  await settle();
  assert.equal(figures(page)['Best time'], '0:30');
});

for (const when of ['signed in', 'signed out']) {
  test(`the same board without hints, after one with them, isn’t the day’s result: ${when}`, async () => {
    const page = await openPage({ date: TODAY });
    if (when === 'signed in') await page.server.signIn('ann');
    await page.play(0, { hints: 2, time: 100 });
    setNow(2026, 11, 22, 13);
    await page.play(0, { time: 50 });
    if (when === 'signed out') await page.server.signIn('ann');
    assert.equal(results(page).length, 0);
    assert.deepEqual(solutions(page).map(({ hints }) => hints), [2]);
    await openDay(page);
    assert.equal(figures(page)['Current streak'], '0');
    assert.equal(solveText(page), '1:40, 2 hints');
    assert.equal(badge(page), 'beaten on-time');
    assert.equal(page.$('day-best').textContent, '—');
  });
}

test('archive solves are never the day’s result', async () => {
  const page = await openSignedIn('2026-12-20');
  await page.play(0);
  assert.equal(results(page).length, 0);
  assert.deepEqual(solutions(page).map(({ dateKey, solvedOn }) => [dateKey, solvedOn]), [['2026-12-20', TODAY]]);
  await openDay(page, '12-20');
  assert.equal(badge(page), 'beaten hintless');
  assert.equal(page.$('day-best').textContent, '1:00');
});

test('a solution’s badge looks like its day would, and is empty with hints on another day', async () => {
  for (const [date, hints, look, label, time] of [
    [TODAY, 0, 'beaten hintless on-time starred', 'Solved on the day without hints', '1:00, No hints'],
    [TODAY, 1, 'beaten on-time', 'Solved on the day', '1:00, 1 hint'],
    ['2026-12-20', 0, 'beaten hintless', 'Solved without hints', '1:00, No hints'],
    ['2026-12-20', 2, '', 'Solved on another day with hints', '1:00, 2 hints'],
  ]) {
    const page = await openSignedIn(date);
    await page.play(0, { hints });
    await openDay(page, date.slice(5));
    assert.equal(badge(page), look);
    assert.equal(page.$('day-badge').ariaLabel, label);
    assert.equal(solveText(page), time);
  }
});

test('the badge goes by when a puzzle was solved, not when it was sent', async () => {
  const page = await openPage({ date: TODAY });
  await page.play(0);
  await page.play(1);
  setNow(2026, 11, 23, 0, 10);
  await page.server.signIn('ann');
  assert.deepEqual(solutions(page).map(({ solvedOn }) => solvedOn), [TODAY, TODAY]);
  await openDay(page);
  for (let i = 0; i < 2; i++) {
    assert.match(badge(page), /starred/);
    page.$('day-solution-next').click();
  }
});

test('the results keep the badge a solution first got, and give a new one its own', async () => {
  for (const uid of ['ann', null]) {
    const page = await openPage({ date: TODAY });
    if (uid) await page.server.signIn(uid);
    const shown = () => {
      page.results.open();
      return badge(page, 'results-badge');
    };
    await page.play(0, { hints: 1 });
    await page.play(0);
    assert.equal(shown(), 'beaten on-time');
    await page.play(1);
    assert.equal(shown(), 'beaten hintless on-time starred');
    await page.play(1, { hints: 2 });
    assert.equal(shown(), 'beaten hintless on-time starred');
  }
});

test('the results get a repeated solution’s first badge from the account, once it has loaded', async () => {
  const page = await openPage({ date: '2025-12-22' });
  await page.server.signIn('ann');
  setNow(2025, 11, 30, 12);
  await page.play(0);
  setNow(2026, 11, 22, 12);
  const today = await openElsewhere(page);
  await today.play(0);
  today.results.open();
  await settle();
  assert.equal(badge(today, 'results-badge'), 'beaten hintless');
});

test('a solution says when it was first solved, without the time if it was sent on a later date', async () => {
  const solved = ({ $ }) => [$('day-solution-date'), $('day-solution-solved-at')].map(plainText);
  const page = await openPage({ date: '2026-12-20' });
  await page.server.signIn('ann');
  setNow(2026, 11, 22, 20, 14);
  await page.play(0);
  setNow(2026, 11, 22, 21);
  await page.play(0);
  await openDay(page, '12-20');
  assert.deepEqual(solved(page), ['Dec 22, 2026', 'Solved @ 8:14 PM']);
  assert.match(page.$('day-news').textContent, /Solved Dec 22, 2026 at 8:14.PM\./);

  for (const hints of [0, 1]) {
    setNow(2026, 11, 22, 12);
    const late = await openPage({ date: TODAY });
    await late.play(0, { hints });
    setNow(2026, 11, 23, 0, 10);
    await late.server.signIn('ann');
    await openDay(late);
    assert.deepEqual(solved(late), ['Dec 22, 2026', 'Solved']);
  }
});

test('the results have a badge for the solve on show, even once it’s opened again', async () => {
  for (const [date, hints, look] of [
    [TODAY, 0, 'beaten hintless on-time starred'], [TODAY, 1, 'beaten on-time'], ['2026-12-20', 0, 'beaten hintless'], ['2026-12-20', 1, ''],
  ]) {
    const page = await openPage({ date });
    await page.play(0, { hints });
    page.results.open();
    assert.equal(badge(page, 'results-badge'), look);
    assert.equal(page.$('results-solution-hints').textContent, hints ? '1 hint' : 'No hints');
  }

  const page = await openPage({ date: TODAY });
  await page.play(0);
  setNow(2026, 11, 23, 12);
  await page.play(1);
  page.moves.begin(page.Store.day(TODAY));
  page.results.open();
  assert.equal(badge(page, 'results-badge'), 'beaten hintless');
  delete page.state.game.on; // as in older games, which have nothing waiting to be sent
  page.Store.pending().forEach(page.Store.unqueue);
  page.results.open();
  assert.match(badge(page, 'results-badge'), /starred/);
});

test('pressing a badge says what it is for, unless it’s empty', async () => {
  for (const [date, hints, text] of [
    [TODAY, 0, 'On the day without hints'], [TODAY, 1, 'Solved on the day'], ['2026-12-20', 0, 'Solved without hints'], ['2026-12-20', 1, null],
  ]) {
    const page = await openSignedIn(date);
    await page.play(0, { hints });
    await openDay(page, date.slice(5));
    page.results.open();
    for (const name of ['day', 'results']) {
      const [button, bubble] = [page.$(`${name}-badge`), page.$(`${name}-bubble`)];
      assert.equal(button.disabled, !text);
      assert.ok(bubble.hidden);
      if (!text) continue;
      button.click();
      assert.ok(!bubble.hidden && button.ariaExpanded);
      assert.equal(page.$(`${name}-bubble-text`).textContent, text);
      button.click();
      assert.ok(bubble.hidden && !button.ariaExpanded);
    }
  }
});

test('a badge’s bubble closes when turning to another solution', async () => {
  const page = await openSignedIn();
  await page.play(0);
  await page.play(1);
  await openDay(page);
  page.$('day-badge').click();
  page.$('day-solution-next').click();
  assert.ok(page.$('day-bubble').hidden);
});

test('the arrows beside a solution only work when the day has others', async () => {
  const page = await openSignedIn();
  await page.play(0);
  await openDay(page);
  assert.ok(page.$('day-solution-back').disabled && page.$('day-solution-next').disabled);
  await page.play(1);
  await openDay(page);
  assert.ok(!page.$('day-solution-back').disabled && !page.$('day-solution-next').disabled);
});

test('the arrows beside the strip go from day to day, and the calendar follows', async () => {
  const page = await openSignedIn();
  await page.play(0);
  await openDay(page, '12-31');
  const strip = page.$('day-strip').children;
  const name = () => page.$('day-title').ariaLabel;
  const middle = () => strip.find((button) => button.ariaCurrent === 'date').dataset.day;
  page.$('day-next').click();
  await settle();
  assert.equal(name(), 'January 1');
  assert.equal(page.$('day-title').textContent, 'January');
  assert.equal(page.$('day-turned').textContent, 'January 1');
  assert.equal(middle(), '01-01');
  assert.equal(page.$('calendar-month-name').textContent, 'January');
  assert.equal(page.$('calendar-grid').querySelector('.current').dataset.day, '01-01');
  page.$('day-previous').click();
  page.$('day-previous').click();
  await settle();
  assert.equal(name(), 'December 30');
  assert.equal(page.$('calendar-month-name').textContent, 'December');
  // Pressing a day goes right to it, and the one in the middle stays.
  strip.find((button) => button.dataset.day === '12-28').click();
  assert.equal(name(), 'December 28');
  strip.find((button) => button.dataset.day === '12-28').click();
  assert.equal(name(), 'December 28');
});

test('going back only scrolls to the day if it’s another than the one that was opened', async () => {
  for (const [turns, scrolls] of [[0, 0], [3, 1]]) {
    const page = await openSignedIn();
    await openDay(page, '12-01');
    for (let i = 0; i < turns; i++) page.$('day-next').click();
    let count = 0;
    const button = page.$('calendar-grid').querySelector('.current');
    button.scrollIntoView = () => { count++; };
    page.$('day-back').click();
    assert.equal(count, scrolls);
    assert.equal(page.document.activeElement, button);
  }
});

test('letting go of the strip does nothing once the day isn’t on show anymore', async () => {
  const pull = (page, target, type, clientX) => target.listeners[type]?.forEach((listener) => listener(
    { type, pointerId: 1, isPrimary: true, button: 0, clientX, timeStamp: clientX }));
  for (const leave of [({ server }) => server.signIn(null), ({ server }) => server.signIn('bob'), ({ $ }) => $('profile').close()]) {
    const page = await openSignedIn();
    await openDay(page, '12-10');
    const { $, document } = page;
    const strip = $('day-strip');
    strip.setPointerCapture = () => {};
    strip.children.forEach((button, i) => { button.getBoundingClientRect = () => ({ left: 50 * i }); });
    pull(page, strip, 'pointerdown', 0);
    pull(page, strip, 'pointermove', 100);
    assert.equal(strip.style['--pulled'], 2);
    await leave(page);
    const name = $('day-title').ariaLabel;
    pull(page, document, 'pointerup', 100);
    await settle();
    assert.equal($('day-title').ariaLabel, name);
    await page.server.signIn('ann');
    await openDay(page, '12-10');
    assert.equal(strip.style['--pulled'], 0);
  }
});

test('screen readers hear that a day is empty, even if the one before it was too', async () => {
  const page = await openSignedIn();
  await openDay(page, '12-10');
  const news = page.$('day-news');
  const texts = [];
  Object.defineProperty(news, 'textContent', { get: () => texts.at(-1) ?? '', set(text) { texts.push(text); } });
  page.$('day-next').click();
  assert.equal(texts.length, 2);
  assert.equal(texts[0], '');
  assert.match(texts[1], /No solutions yet/);
});

test('the days in the strip look like in the calendar, and mark today and the one being played', async () => {
  const page = await openSignedIn();
  await page.play(0);
  await openDay(page, '12-21');
  const strip = page.$('day-strip').children;
  const looksOf = (dayKey) => strip.find((button) => button.dataset.day === dayKey).className;
  assert.equal(looksOf('12-21'), '');
  assert.equal(looksOf('12-22'), 'beaten hintless on-time starred today playing');
  page.$('day-next').click();
  assert.equal(looksOf('12-22'), 'beaten hintless on-time starred today playing');
  assert.equal(strip.filter((button) => button.classList.contains('today')).length, 1);
  assert.equal(strip.filter((button) => button.classList.contains('playing')).length, 1);
});

test('going past days that are here already doesn’t ask the account for each of them', async () => {
  const page = await openSignedIn();
  await page.play(0);
  await openDay(page, '12-10');
  const { reads } = page.server;
  for (let i = 0; i < 5; i++) page.$('day-next').click();
  await settle();
  assert.equal(page.server.reads, reads);
  const waiting = page.timers.filter(({ delay, isCleared }) => delay === 500 && !isCleared);
  assert.equal(waiting.length, 1);
  waiting[0].run();
  await settle();
  assert.equal(page.server.reads, reads + 1);
});

test('a day isn’t asked for once the player has left it', async () => {
  for (const leave of [({ $ }) => $('day-back').click(), ({ $ }) => $('profile').close()]) {
    const page = await openSignedIn();
    await openDay(page, '12-10');
    page.$('day-next').click();
    const { reads } = page.server;
    leave(page);
    page.timers.filter(({ delay, isCleared }) => delay === 500 && !isCleared).forEach(({ run }) => run());
    await settle();
    assert.equal(page.server.reads, reads);
  }
});

test('going past days whose month is still loading doesn’t ask for each of them too', async () => {
  const page = await openSignedIn();
  await openDay(page, '12-10');
  let answer;
  page.server.hold = new Promise((resolve) => { answer = resolve; });
  const { reads } = page.server;
  for (let i = 0; i < 60; i++) page.$('day-next').click(); // to February 8, whose month wasn't here yet
  assert.equal(page.$('day-title').ariaLabel, 'February 8');
  assert.deepEqual(partsOf(page), ['day-blank']);
  answer();
  await settle();
  // It came in with its month. January was here already, and March is next to it.
  assert.deepEqual(partsOf(page), ['day-outline', 'day-empty']);
  assert.equal(page.server.reads, reads + 2); // one for each empty month
});

test('a hint waits until a dragged piece is let go of, so pieces never overlap', async () => {
  const page = await openSignedIn();
  const { state, moves, Puzzle, Rules } = page;
  const [first] = Puzzle.listSolutions(state.month, state.day);
  Puzzle.locate(first).slice(0, 6).forEach(({ o, at }, piece) => {
    state.game.pieces[piece].o = o;
    moves.put(piece, at);
  });
  state.drag = { piece: 6, id: 1, lifted: false, spot: null };
  moves.hint();
  moves.lift();
  moves.hint();
  assert.equal(state.game.hints, 0);
  assert.equal(state.game.order.length, 6);
  state.drag = null;
  moves.hint();
  moves.hint();
  assert.equal(Rules.owners(state).join(''), first);
  await settle();
  assert.deepEqual(solutions(page).map(({ hints }) => hints), [2]);
});

// --- Sharing a browser ------------------------------------------------------------------

const ownersOfRecords = ({ server }) => [...server.records.keys()].map((key) => key.split('/').slice(1, 3).join(' ')).sort();

for (const [name, fail, recover] of [
  ['offline', (server) => { server.online = false; }, (server) => { server.online = true; }],
  ['refused', (server) => { server.refuses = 'users'; }, (server) => { server.refuses = null; }],
]) {
  test(`a solve that couldn’t be sent waits for its own player: ${name}`, async () => {
    const page = await openSignedIn();
    fail(page.server);
    await page.play(0);
    await page.server.signIn(null);
    recover(page.server);
    await page.server.signIn('bob');
    assert.deepEqual(ownersOfRecords(page), []);
    assert.equal(page.Account.status(TODAY), null);
    assert.equal(page.Store.pending().length, 1);
    await page.server.signIn('ann');
    assert.deepEqual(ownersOfRecords(page), ['ann dailyResults', 'ann solutions']);
    assert.equal(page.Store.pending().length, 0);
  });
}

test('a signed-out solve stays with the first player to sign in, even if it couldn’t be sent then', async () => {
  const page = await openPage({ date: TODAY });
  await page.play(0);
  page.server.online = false;
  await page.server.signIn('ann');
  await page.server.signIn(null);
  page.server.online = true;
  await page.server.signIn('bob');
  assert.deepEqual(ownersOfRecords(page), []);
  await page.server.signIn('ann');
  assert.deepEqual(ownersOfRecords(page), ['ann dailyResults', 'ann solutions']);
});

for (const when of ['signed in', 'signed out']) {
  test(`each player who shares a browser gets the day’s result: first one ${when}`, async () => {
    let page = await openPage({ date: TODAY });
    if (when === 'signed in') await page.server.signIn('ann');
    await page.play(0, { time: 60 });
    if (when === 'signed out') await page.server.signIn('ann');
    await page.server.signIn(null);
    page.moves.resetGame();
    await page.server.signIn('bob');
    await page.play(1, { time: 50 });
    await page.play(2, { time: 40 });
    assert.equal(saving(page), 'Saved to your history.');
    await page.server.signIn('ann');
    page = await openPage({ date: TODAY, before: page });
    await page.play(3, { time: 30 });
    const times = [...page.server.records].filter(([key]) => key.includes('dailyResults')).map(([key, { durationMs }]) => [key.split('/')[1], durationMs]);
    assert.deepEqual(times, [['ann', 30000], ['bob', 40000]]);
    assert.equal(page.Store.pending().length, 0);
  });
}

test('solving again while signed out gives the next player to sign in the day’s result', async () => {
  const page = await openSignedIn();
  await page.play(0);
  await page.server.signIn(null);
  await page.play(1, { time: 50 });
  await page.server.signIn('bob');
  assert.deepEqual(ownersOfRecords(page), ['ann dailyResults', 'ann solutions', 'bob dailyResults', 'bob solutions']);
});

// --- When it can't be saved right away ---------------------------------------------------

// The next time that failed solves are sent again.
const retryOf = ({ timers }) => timers.filter(({ delay, isCleared }) => delay >= 5000 && !isCleared).at(-1);
const saving = (page) => {
  page.profile.drawSaving();
  return page.$('saving-status').textContent;
};

test('a solve is in the account as soon as the puzzle is finished', async () => {
  const page = await openSignedIn();
  await page.play(0);
  assert.equal(solutions(page).length, 1);
  assert.equal(page.Store.pending().length, 0);
  assert.equal(retryOf(page), undefined);
});

test('a refused solve survives a reset and a refresh, and is sent once it’s accepted', async () => {
  const page = await openSignedIn();
  page.server.refuses = '/solutions';
  await page.play(0, { hints: 1 });
  assert.match(saving(page), /saved on this device/);
  page.moves.resetGame();
  const stillRefused = await openPage({ date: TODAY, before: page });
  assert.equal(stillRefused.Store.pending().length, 1);
  assert.equal(solutions(page).length, 0);
  page.server.refuses = null;
  const accepted = await openPage({ date: TODAY, before: stillRefused });
  assert.equal(accepted.Store.pending().length, 0);
  await openDay(accepted);
  assert.match(accepted.$('day-found').textContent, /^1 of /);
});

test('a failed solve is sent again without a refresh, less and less often', async () => {
  const page = await openSignedIn();
  page.server.refuses = '/solutions';
  await page.play(0);
  const delays = [];
  for (let i = 0; i < 8; i++) {
    const { run, delay } = retryOf(page);
    delays.push(delay / 1000);
    run();
    await settle();
  }
  assert.deepEqual(delays, [5, 10, 20, 40, 80, 160, 300, 300]);
  page.server.refuses = null;
  retryOf(page).run();
  await settle();
  assert.equal(solutions(page).length, 1);
  assert.equal(results(page).length, 1);
  // Its result was saved the first time, so this is still that solve.
  assert.equal(saving(page), 'Saved to your history.');
});

test('a solve made offline is sent when the connection is back', async () => {
  const page = await openSignedIn();
  page.server.online = false;
  await page.play(0);
  assert.equal(page.Store.pending().length, 1);
  page.server.online = true;
  await page.fire('online');
  assert.equal(page.Store.pending().length, 0);
  assert.equal(solutions(page).length, 1);
  assert.equal(retryOf(page), undefined);
});

test('a solution found with hints isn’t the day’s result, even if it couldn’t be sent at first', async () => {
  const page = await openSignedIn();
  page.server.online = false;
  await page.play(0, { hints: 2 });
  await page.play(0);
  let asked = 0;
  Object.defineProperty(page.server, 'online', { get: () => asked++ > 0 }); // Only the first request fails.
  await page.fire('online');
  assert.equal(page.Store.pending().length, 2);
  assert.match(saving(page), /saved on this device/);
  retryOf(page).run();
  await settle();
  assert.equal(page.Store.pending().length, 0);
  assert.equal(results(page).length, 0);
  assert.deepEqual(solutions(page).map(({ hints }) => hints), [2]);
});

test('a page that opened without a connection connects once there is one, and sends its solves', async () => {
  const before = await openSignedIn();
  before.server.isBlocked = true;
  const page = await openPage({ date: TODAY, before });
  assert.equal(page.Account.state, 'failed');
  await page.play(0);
  assert.equal(page.Store.pending().length, 1);
  page.server.isBlocked = false;
  await page.fire('online');
  assert.equal(page.Account.state, 'ready');
  assert.equal(page.Store.pending().length, 0);
  assert.equal(solutions(page).length, 1);
  assert.equal(retryOf(page), undefined);
});

// A slow connection never says that it's back.
test('a page that couldn’t connect goes on trying by itself, less and less often', async () => {
  const before = await openSignedIn();
  before.server.isBlocked = true;
  const page = await openPage({ date: TODAY, before });
  await page.play(0);
  const delays = [];
  for (let i = 0; i < 3; i++) {
    const retry = retryOf(page);
    delays.push(retry.delay);
    retry.isCleared = true; // It's done.
    retry.run();
    await settle();
    assert.equal(page.Account.state, 'failed');
  }
  assert.deepEqual(delays, [5000, 10000, 20000]);
  await page.fire('online'); // but it isn't really back yet
  assert.equal(retryOf(page).delay, 5000);
  page.server.isBlocked = false;
  retryOf(page).run();
  await settle();
  assert.equal(page.Account.state, 'ready');
  assert.equal(page.Store.pending().length, 0);
});

// --- Reading it back ------------------------------------------------------------------

const addResult = ({ server }, dateKey, data) => server.records
  .set(`users/ann/dailyResults/${dateKey}`, { dateKey, durationMs: 90000, ...data });

for (const year of [2025, 2026]) {
  test(`a solution that only has a result from ${year} isn’t new`, async () => {
    const page = await openSignedIn();
    await page.play(0);
    const [{ board }] = results(page);
    page.server.records.clear();
    addResult(page, `${year}-12-22`, { board });
    const today = await openElsewhere(page);
    await today.play(0, { time: 10 });
    assert.deepEqual(results(today).map(({ durationMs }) => durationMs), [90000]);
    await openDay(today);
    assert.equal(figures(today)['Best time'], '1:30');
    await today.play(1, { time: 20 });
    assert.equal(today.server.records.get(`users/ann/dailyResults/${TODAY}`).durationMs, 20000);
  });
}

test('a repeated solution that was solved before signing in doesn’t stay as the day’s result', async () => {
  const page = await openPage({ date: '2025-12-22' });
  await page.server.signIn('ann');
  setNow(2025, 11, 30, 12);
  await page.play(0);
  await page.server.signIn(null);
  setNow(2026, 11, 22, 12);
  const today = await openElsewhere(page);
  await today.play(0, { time: 10 });
  await today.server.signIn('ann');
  await openDay(today);
  assert.equal(results(today).length, 0);
  assert.equal(figures(today).Solved, '0');
  assert.equal(figures(today)['Best time'], '—');
});

test('the results have the same badge as the profile for a result that was found before', async () => {
  const page = await openPage({ date: '2025-12-22' });
  await page.server.signIn('ann');
  setNow(2025, 10, 30, 12);
  await page.play(0);
  const [{ board }] = solutions(page);
  addResult(page, '2025-12-22', { board, completedAt: { toMillis: () => new Date(2025, 11, 22, 12).getTime() } });
  setNow(2026, 11, 22, 12);
  const today = await openElsewhere(page);
  await today.play(0);
  today.results.open();
  await settle();
  assert.equal(badge(today, 'results-badge'), 'beaten hintless on-time starred');
  await openDay(today);
  assert.equal(badge(today), 'beaten hintless on-time starred');
});

test('an old result without a solution still has its time', async () => {
  const page = await openPage({ date: TODAY });
  addResult(page, '2026-08-20');
  await page.server.signIn('ann');
  page.state.month = 7;
  await openDay(page, '08-20');
  assert.equal(page.$('day-best').textContent, '1:30');
  assert.match(page.$('day-empty').textContent, /solution wasn’t saved/);
  assert.equal(page.$('day-outline').hidden, false);
});

test('a day without solutions says so, until there is one', async () => {
  const page = await openSignedIn();
  await openDay(page);
  assert.match(page.$('day-news').textContent, /^No solutions yet\. Solve this day/);
  assert.deepEqual(['day-outline', 'day-solution'].map((id) => page.$(id).hidden), [false, true]);
  await page.play(0);
  await openDay(page);
  assert.equal(page.$('day-empty').textContent, '');
  assert.deepEqual(['day-outline', 'day-solution'].map((id) => page.$(id).hidden), [true, false]);
});

// Which parts of the day page are on show, and the days of its strip that are blank.
const partsOf = (page) => ['day-blank', 'day-solution', 'day-outline', 'day-empty'].filter((id) => !page.$(id).hidden);
const blankDaysOf = (page) => page.$('day-strip').children.filter((day) => day.classList.contains('loading'))
  .map((day) => day.dataset.day);

test('the day page is blank until its solutions have loaded, instead of saying there are none', async () => {
  const page = await openPage({ date: TODAY });
  await page.server.signIn('ann');
  page.profile.open();
  await settle();
  let answer;
  page.server.hold = new Promise((resolve) => { answer = resolve; });
  for (let i = 0; i < 4; i++) page.$('calendar-back').click(); // The months next to today's are here already.
  page.$('calendar-grid').children[14].click();
  await settle();
  assert.deepEqual(partsOf(page), ['day-blank']);
  assert.ok(['day-cards', 'day-about'].every((id) => page.$(id).classList.contains('loading')));
  assert.doesNotMatch(page.$('day-news').textContent, /No solutions/);
  assert.ok(blankDaysOf(page).includes('08-15'));

  answer();
  await settle();
  assert.deepEqual(partsOf(page), ['day-outline', 'day-empty']);
  assert.ok(!['day-cards', 'day-about'].some((id) => page.$(id).classList.contains('loading')));
  assert.match(page.$('day-news').textContent, /No solutions yet/);
  assert.deepEqual(blankDaysOf(page), []);
});

test('no day stays blank if its month can’t be loaded', async () => {
  const page = await openPage({ date: TODAY });
  await page.server.signIn('ann');
  page.profile.open();
  await settle();
  page.server.online = false;
  for (let i = 0; i < 4; i++) page.$('calendar-back').click();
  page.$('calendar-grid').children[0].click(); // The strip has days of the month before it too.
  await settle();
  assert.match(page.$('day-empty').textContent, /couldn’t be loaded/);
  assert.deepEqual(partsOf(page), ['day-outline', 'day-empty']);
  assert.deepEqual(blankDaysOf(page), []);
});

test('a result without a time doesn’t stop the day from loading', async () => {
  const page = await openSignedIn();
  await page.play(0, { time: 0 });
  for (const key of page.server.records.keys()) if (key.includes('/solutions/')) page.server.records.delete(key);
  await openDay(page);
  assert.equal(solveText(page), '0:00, No hints');
});

test('a day’s starred solutions come first, then the rest, each in order of their numbers', async () => {
  const page = await openSignedIn();
  for (const [index, hints] of [[5, 0], [2, 1], [3, 0], [0, 1]]) await page.play(index, { hints });
  await openDay(page);
  const shown = [0, 1, 2, 3].map(() => {
    const number = page.$('day-solution-number').textContent;
    page.$('day-solution-next').click();
    return number;
  });
  assert.deepEqual(shown, ['#004', '#006', '#001', '#003']);
});

test('the day stays on the same solution when the history loads late', async () => {
  const page = await openSignedIn();
  for (const index of [0, 1, 2]) await page.play(index);
  page.profile.open();
  await settle();
  let release;
  page.server.hold = new Promise((resolve) => { release = resolve; });
  page.profile.open();
  page.server.hold = null;
  page.$('calendar-grid').children[21].click();
  await settle();
  page.$('day-solution-next').click();
  page.$('day-solution-next').click();
  const before = page.$('day-solution-number').textContent;
  assert.match(page.$('day-news').textContent, /^3 of 3\. Solution #/);
  release();
  await settle();
  assert.equal(page.$('day-solution-number').textContent, before);
  assert.match(page.$('day-news').textContent, /^3 of 3\./);
});

test('without a connection, the profile keeps its history and says so', async () => {
  const page = await openSignedIn();
  await page.play(0);
  page.profile.open();
  await settle();
  page.server.online = false;
  await openDay(page);
  // The calendar already had this day's solutions.
  assert.match(page.$('day-found').textContent, /^1 of /);
  page.state.month = 7;
  await openDay(page, '08-20');
  assert.equal(figures(page).Solved, '1');
  assert.match(page.$('player-status').textContent, /couldn’t be loaded/);
  assert.match(page.$('day-empty').textContent, /couldn’t be loaded/);
  assert.equal(page.$('day-empty').hidden, false);
  assert.equal(page.$('day-best').textContent, '—');
  assert.match(page.$('day-found').textContent, /^0 of /);
});

test('signing in from the profile shows the solve that was just sent', async () => {
  const page = await openPage({ date: TODAY });
  await page.play(0);
  page.profile.open();
  await page.server.signIn('ann');
  assert.equal(figures(page).Solved, '1');
});

test('drawing the calendar again keeps the focus on the same day', async () => {
  const page = await openSignedIn();
  await page.play(0);
  page.profile.open();
  await settle();
  page.profile.open();
  page.$('calendar-grid').children[4].focus();
  await settle();
  assert.equal(page.document.activeElement, page.$('calendar-grid').children[4]);
});

test('results and the profile count the same solutions', async () => {
  const page = await openSignedIn();
  await page.play(0);
  await page.play(1);
  // As if they had been found on another device.
  page.server.hold = null;
  const other = await openPage({ date: TODAY });
  for (const [key, record] of page.server.records) other.server.records.set(key, record);
  await other.server.signIn('ann');
  await other.play(2);
  other.results.open();
  await settle();
  assert.match(other.$('results-found').textContent, /^3 of /);
  await openDay(other);
  assert.equal(other.$('day-found').textContent, other.$('results-found').textContent);
});

test('results count again once the account can be reached', async () => {
  const page = await openSignedIn();
  await page.play(0);
  // As if that had been on another device.
  const other = await openPage({ date: TODAY });
  for (const [key, record] of page.server.records) other.server.records.set(key, record);
  other.server.online = false;
  await other.server.signIn('ann');
  await other.play(1);
  other.results.open();
  await settle();
  assert.match(other.$('results-found').textContent, /^1 of /);
  other.server.online = true;
  await other.fire('online');
  assert.match(other.$('results-found').textContent, /^2 of /);
});

test('results count this browser’s solutions while signed out', async () => {
  const page = await openPage({ date: TODAY });
  await page.play(0);
  page.results.open();
  assert.match(page.$('results-found').textContent, /^1 of /);
  assert.equal(page.$('results-solution-number').textContent, '#001');
});

// --- The profile while it loads --------------------------------------------------------

const isBlank = ({ $ }) => {
  const [stats, days] = [$('profile-stats'), $('calendar-grid')];
  assert.equal(stats.classList.contains('loading'), days.classList.contains('loading'));
  assert.equal(Boolean(days.inert), days.classList.contains('loading'));
  assert.equal($('key-open').hidden, days.classList.contains('loading'));
  return !$('profile-content').hidden && days.inert;
};

test('the profile is blank until both the history and the days are there', async () => {
  const { server, play } = await openSignedIn();
  await play(0);
  let release;
  server.hold = new Promise((resolve) => { release = resolve; });
  const page = await openElsewhere({ server });
  page.profile.open();
  await settle();
  assert.ok(isBlank(page));
  // It already has everything it's going to have.
  assert.equal(page.$('profile-stats').children.length, 4);
  assert.equal(page.$('calendar-grid').children.length, 31);
  assert.equal(page.$('calendar-month-name').textContent, 'December');
  assert.equal(page.$('player-name').textContent, 'ann');
  assert.match(page.$('calendar-note').textContent, /^Loading/);
  // Another month is blank too, and is waited for as well.
  page.$('calendar-back').click();
  await settle();
  assert.ok(isBlank(page));
  assert.equal(page.$('calendar-grid').children.length, 30);
  release();
  await settle();
  assert.ok(!isBlank(page));
  assert.equal(figures(page).Solved, '1');
  assert.match(page.$('calendar-note').textContent, /^Pick a day/);
  // It isn't blank again the next time.
  page.server.hold = new Promise(() => {});
  page.profile.open();
  await settle();
  assert.ok(!isBlank(page));
});

test('the profile is blank for another account until its own history is there', async () => {
  const page = await openSignedIn();
  await page.play(0);
  page.profile.open();
  await settle();
  page.server.hold = new Promise(() => {});
  await page.server.signIn('bob');
  assert.ok(isBlank(page));
  assert.equal(figures(page).Solved, '0');
});

test('without a connection, a profile that never loaded says so, and tries again the next time', async () => {
  const page = await openPage({ date: TODAY });
  page.server.online = false;
  await page.server.signIn('ann');
  page.profile.open();
  assert.ok(isBlank(page));
  await settle();
  assert.equal(page.$('profile-content').hidden, true);
  assert.match(page.$('player-status').textContent, /couldn’t be loaded/);
  page.server.online = true;
  page.profile.open();
  assert.ok(isBlank(page));
  await settle();
  assert.equal(page.$('profile-content').hidden, false);
  assert.ok(!isBlank(page));
});

test('while connecting, the profile is only blank for a player who was signed in the last time', async () => {
  const connecting = async (before) => {
    before.server.isSlow = true;
    const page = await openPage({ date: TODAY, before });
    page.profile.open();
    return page;
  };
  const { server: knownServer, storages: known } = await openSignedIn();
  known.localStorage.removeItem('blockdays-history'); // as before that was saved
  const page = await connecting({ server: knownServer, storages: known });
  assert.ok(isBlank(page));
  assert.equal(page.$('player-name').textContent, 'Connecting…');
  await page.server.signIn('ann');
  assert.ok(!isBlank(page));
  assert.equal(page.$('player-name').textContent, 'ann');

  const signedOut = await connecting(await openPage({ date: TODAY }));
  assert.equal(openDialog(signedOut), 'login');
  const { server, storages } = await openPage({ date: TODAY });
  storages.localStorage.setItem('blockdays', '{}'); // never been here
  assert.equal(openDialog(await connecting({ server, storages })), 'login');
});

// --- The login ------------------------------------------------------------------------

const openDialog = ({ $ }) => ['login', 'profile', 'stats', 'results'].filter((id) => $(id).open).join();

test('the profile button opens the login while signed out, and signing in and out goes between them', async () => {
  const page = await openPage({ date: TODAY });
  page.profile.open();
  assert.equal(openDialog(page), 'login');
  assert.ok(!page.$('login-sign-in').disabled);
  await page.server.signIn('ann');
  assert.equal(openDialog(page), 'profile');
  assert.equal(page.$('player-name').textContent, 'ann');
  assert.ok(!isBlank(page));
  await page.server.signIn(null);
  assert.equal(openDialog(page), 'login');
});

test('signing in or out doesn’t open anything over what the player is doing', async () => {
  const page = await openPage({ date: TODAY });
  await page.server.signIn('ann');
  assert.equal(openDialog(page), '');
  page.$('results').open = true;
  await page.server.signIn(null);
  assert.equal(openDialog(page), 'results');
  await page.server.signIn('ann');
  assert.equal(openDialog(page), 'results');
});

test('the statistics button opens the login while signed out, and signing in leads to the statistics', async () => {
  const page = await openPage({ date: TODAY });
  page.profile.openStats();
  assert.equal(openDialog(page), 'login');
  await page.server.signIn('ann');
  assert.equal(openDialog(page), 'stats');
  assert.equal(page.$('stats-lead').textContent, 'Coming soon.');
  await page.server.signIn(null);
  assert.equal(openDialog(page), 'login');
  // The login is for whichever was asked for last.
  page.profile.open();
  await page.server.signIn('ann');
  assert.equal(openDialog(page), 'profile');
});

test('the statistics have a button that opens the profile in their place', async () => {
  const page = await openSignedIn();
  page.profile.openStats();
  page.$('stats-profile').click();
  await settle();
  assert.equal(openDialog(page), 'profile');
  assert.ok(!isBlank(page));
});

test('while connecting, the statistics wait for a player who was signed in the last time', async () => {
  const before = await openSignedIn();
  before.server.isSlow = true;
  const page = await openPage({ date: TODAY, before });
  page.profile.openStats();
  assert.equal(openDialog(page), 'stats');
  assert.equal(page.$('stats-lead').textContent, 'Connecting…');
  await page.server.signIn(null);
  assert.equal(openDialog(page), 'login');
});

test('while connecting, the login waits, and makes way for the profile if the player turns out to be signed in', async () => {
  const before = await openPage({ date: TODAY });
  before.server.isSlow = true;
  const page = await openPage({ date: TODAY, before });
  page.profile.open();
  assert.equal(openDialog(page), 'login');
  assert.ok(page.$('login-sign-in').disabled);
  await page.server.signIn('ann');
  assert.equal(openDialog(page), 'profile');
});

test('a profile that was waiting for the account makes way for the login if the player turns out to be signed out', async () => {
  const before = await openSignedIn();
  before.server.isSlow = true;
  const page = await openPage({ date: TODAY, before });
  page.profile.open();
  assert.equal(openDialog(page), 'profile');
  await page.server.signIn(null);
  assert.equal(openDialog(page), 'login');
  assert.ok(!page.$('login-sign-in').disabled);
});

// --- The profile's calendar -----------------------------------------------------------

const looks = ({ $ }, day) => {
  const button = $('calendar-grid').children[day - 1];
  return ['beaten', 'hintless', 'on-time', 'starred'].filter((name) => button.classList.contains(name)).join(' ');
};
const labelOf = ({ $ }, day) => $('calendar-grid').children[day - 1].ariaLabel;
const openCalendar = async (page) => {
  page.profile.open();
  await settle();
};
const ARCHIVE_DAY = '2026-12-20';

for (const [name, date, solves, look, text] of [
  ['with hints on another day', ARCHIVE_DAY, [{ hints: 1 }], 'beaten', 'playing, solved'],
  ['without hints on another day', ARCHIVE_DAY, [{}], 'beaten hintless', 'playing, solved without hints'],
  ['with hints on the day', TODAY, [{ hints: 1 }], 'beaten on-time', 'today, playing, solved on the day'],
  ['without hints on the day', TODAY, [{}], 'beaten hintless on-time starred', 'today, playing, solved on the day without hints'],
]) {
  test(`a day solved ${name} looks like it in the calendar`, async () => {
    const page = await openSignedIn(date);
    for (const [i, solve] of solves.entries()) await page.play(i, solve);
    await openCalendar(page);
    const day = Number(date.slice(8));
    assert.equal(looks(page, day), look);
    assert.equal(labelOf(page, day), `December ${day}, ${text}`);
    assert.equal(looks(page, 5), '');
  });
}

test('turning to another month shows its days, and back again', async () => {
  const page = await openSignedIn();
  addResult(page, '2026-11-03');
  await page.play(0);
  await openCalendar(page);
  page.$('calendar-back').click();
  await settle();
  assert.equal(page.$('calendar-month-name').textContent, 'November');
  assert.equal(page.$('calendar-grid').children.length, 30);
  assert.equal(looks(page, 3), 'beaten hintless on-time starred');
  assert.equal(looks(page, 22), '');
  page.$('calendar-next').click();
  assert.equal(page.$('calendar-grid').children.length, 31);
  assert.equal(looks(page, 3), '');
  assert.equal(looks(page, 22), 'beaten hintless on-time starred');
  assert.equal(labelOf(page, 22), 'December 22, today, playing, solved on the day without hints');
});

test('the labels of the stats all go under their numbers if one doesn’t fit beside its own', async () => {
  const page = await openSignedIn();
  await page.play(0);
  page.profile.open();
  await settle();
  const stats = page.$('profile-stats');
  // Each card is 100px wide, with 10px of padding. `right` is where its label ends.
  const measure = async (rights) => {
    stats.children.forEach((card, i) => {
      const [label, number] = card.children;
      card.getBoundingClientRect = () => ({ left: 0, right: 100 });
      label.getBoundingClientRect = () => ({ left: 50, right: rights[i] });
      number.getBoundingClientRect = () => ({ left: 10, right: 40 });
    });
    await page.fire('resize');
    return stats.classList.contains('stacked');
  };
  assert.equal(await measure([70, 90, 60, 90]), false);
  assert.equal(await measure([70, 95, 60, 90]), true);
  assert.equal(await measure([70, 90, 60, 90]), false);
});

test('swiping over the calendar turns to another month, and closes its key', async () => {
  const page = await openSignedIn();
  await openCalendar(page);
  const { $ } = page;
  const swipe = (x) => {
    const send = (type, clientX) => $('calendar').listeners[type].forEach((listener) => listener(
      { pointerId: 1, isPrimary: true, pointerType: 'touch', button: 0, clientX, clientY: 0, timeStamp: 0 }));
    send('pointerdown', 0);
    send('pointermove', x);
    send('pointerup', x);
  };
  $('key-open').click();
  swipe(-60);
  assert.equal($('calendar-month-name').textContent, 'January');
  assert.equal($('month-key').hidden, true);
  swipe(60);
  swipe(60);
  assert.equal($('calendar-month-name').textContent, 'November');
});

test('only one solution that was both gets a star, not two that were one each', async () => {
  const page = await openSignedIn();
  await page.play(0, { hints: 1 });
  setNow(2026, 11, 24, 12);
  await page.play(1);
  await openCalendar(page);
  assert.equal(looks(page, 22), 'beaten hintless on-time');
  assert.equal(labelOf(page, 22), 'December 22, playing, solved on the day, and without hints');
});

test('an old result without a solution gets a star', async () => {
  const page = await openPage({ date: TODAY });
  addResult(page, '2025-12-03');
  await page.server.signIn('ann');
  await openCalendar(page);
  assert.equal(looks(page, 3), 'beaten hintless on-time starred');
});

test('the calendar changes when a solve arrives while it’s open', async () => {
  const page = await openSignedIn();
  await openCalendar(page);
  assert.equal(looks(page, 22), '');
  await page.play(0, { hints: 1 });
  assert.equal(looks(page, 22), 'beaten on-time');
  await page.play(1);
  assert.equal(looks(page, 22), 'beaten hintless on-time starred');
});

test('the calendar has what the page of a day found, such as solves from another device', async () => {
  const page = await openSignedIn();
  await openCalendar(page);
  const other = await openSignedIn();
  await other.play(0, { hints: 1 });
  for (const [key, record] of other.server.records) page.server.records.set(key, record);
  assert.equal(looks(page, 22), '');
  page.$('calendar-grid').children[21].click();
  await settle();
  assert.match(page.$('day-found').textContent, /^1 of /);
  assert.equal(looks(page, 22), 'beaten on-time');
  page.$('day-back').click();
  await openCalendar(page);
  assert.equal(looks(page, 22), 'beaten on-time');
});

test('other months are loaded when they’re turned to, and again if that didn’t work', async () => {
  const page = await openSignedIn();
  // As if that had been on another device.
  page.server.records.set('users/ann/solutions/a', { puzzleDayKey: '10-30', dateKey: '2026-10-30', durationMs: 1000 });
  await openCalendar(page);
  page.server.online = false;
  page.$('calendar-back').click();
  page.$('calendar-back').click();
  await settle();
  assert.equal(page.$('calendar-month-name').textContent, 'October');
  assert.equal(looks(page, 30), '');
  assert.match(page.$('player-status').textContent, /couldn’t be loaded/);
  page.server.online = true;
  page.$('calendar-next').click();
  page.$('calendar-back').click();
  await settle();
  assert.equal(looks(page, 30), 'beaten hintless');
  assert.doesNotMatch(page.$('player-status').textContent, /couldn’t be loaded/);
});

test('one account’s calendar isn’t shown to the next', async () => {
  const page = await openSignedIn();
  await page.play(0, { hints: 1 });
  await openCalendar(page);
  await page.server.signIn('bob');
  assert.equal(looks(page, 22), '');
});

// The days of the month on show that are marked as 'today' or as 'playing'.
const marked = ({ $ }, mark) => $('calendar-grid').children.filter((day) => day.classList.contains(mark)).map((day) => day.dataset.day);

test('the calendar marks today and the day being played, whether or not they’re solved', async () => {
  const page = await openPage({ date: ARCHIVE_DAY });
  for (const solve of [null, {}]) {
    if (solve) await page.play(0, solve);
    page.archive.open();
    assert.deepEqual([marked(page, 'today'), marked(page, 'playing')], [['12-22'], ['12-20']]);
    assert.equal(labelOf(page, 22), 'December 22, today');
    assert.equal(labelOf(page, 20), solve ? 'December 20, playing, solved without hints' : 'December 20, playing');
    assert.equal(labelOf(page, 21), 'December 21');
  }
  page.$('calendar-back').click();
  assert.deepEqual([marked(page, 'today'), marked(page, 'playing')], [[], []]);

  Object.assign(page.state, { key: TODAY, day: 22 });
  page.archive.open();
  assert.deepEqual([marked(page, 'today'), marked(page, 'playing')], [['12-22'], ['12-22']]);
  setNow(2026, 11, 23, 12);
  page.archive.open();
  assert.deepEqual([marked(page, 'today'), marked(page, 'playing')], [['12-23'], ['12-22']]);
});

test('no day of the profile is marked until it has loaded', async () => {
  const page = await openPage({ date: TODAY });
  let release;
  page.server.hold = new Promise((resolve) => { release = resolve; });
  await page.server.signIn('ann');
  page.profile.open();
  await settle();
  assert.deepEqual([marked(page, 'today'), marked(page, 'playing')], [[], []]);
  page.$('calendar-back').click();
  assert.equal(page.$('go-today').inert, true);
  release();
  await settle();
  assert.equal(page.$('go-today').inert, false);
  page.$('go-today').click();
  await settle();
  assert.deepEqual([marked(page, 'today'), marked(page, 'playing')], [['12-22'], ['12-22']]);
});

test('the Today button is there in other months, and goes back to today', async () => {
  const page = await openPage({ date: '2026-03-14' });
  const { $ } = page;
  page.archive.open();
  assert.equal($('calendar-month-name').textContent, 'March');
  assert.equal($('go-today').inert, false);
  $('go-today').click();
  assert.equal($('calendar-month-name').textContent, 'December');
  assert.equal($('go-today').inert, true);
  assert.equal(page.document.activeElement, $('calendar-grid').children[21]);
  assert.equal(page.played.length, 0);
  $('calendar-next').click();
  assert.equal($('calendar-month-name').textContent, 'January');
  assert.equal($('go-today').inert, false);
});

test('the calendar’s key opens and closes, without closing the profile', async () => {
  const page = await openSignedIn();
  await openCalendar(page);
  const { $ } = page;
  const press = (key) => {
    let isPrevented = false;
    $('profile').listeners.keydown.forEach((listener) => listener({ key, preventDefault() { isPrevented = true; } }));
    return isPrevented;
  };
  assert.equal($('month-key').hidden, true);
  assert.equal(press('Escape'), false);
  $('key-open').click();
  assert.equal($('month-key').hidden, false);
  assert.equal($('key-open').ariaExpanded, true);
  $('key-open').click();
  assert.equal($('month-key').hidden, true);
  $('key-open').click();
  assert.equal(press('Escape'), true);
  assert.equal($('month-key').hidden, true);
  assert.equal(page.document.activeElement, $('key-open'));
  $('key-open').click();
  $('profile').listeners.click.forEach((listener) => listener({ target: $('calendar-next') }));
  assert.equal($('month-key').hidden, true);
  $('key-open').click();
  await openCalendar(page);
  assert.equal($('month-key').hidden, true);
});

// --- The archive ------------------------------------------------------------------------
const openArchive = async (page) => {
  page.archive.open();
  await settle();
};
const isUnsolved = (page) => page.$('calendar-grid').children.every((_, i) => !looks(page, i + 1));

test('the archive has the same days as the profile, but picking one plays it', async () => {
  const page = await openSignedIn(ARCHIVE_DAY);
  await page.play(0);
  await openArchive(page);
  assert.equal(looks(page, 20), 'beaten hintless');
  assert.equal(page.$('key-open').hidden, false);
  assert.match(page.$('calendar-note').textContent, /play/);
  page.$('calendar-grid').children[19].click();
  assert.deepEqual(page.played, [ARCHIVE_DAY]);
  assert.equal(page.$('archive').open, false);
  assert.equal(page.$('profile').open, false);

  // The same day in the profile opens its page, and doesn't look picked in the archive afterwards.
  await openDay(page, ARCHIVE_DAY.slice(5));
  assert.equal(page.$('day-title').textContent, 'December');
  assert.equal(page.$('day-title').ariaLabel, 'December 20');
  assert.equal(page.$('profile').open, true);
  assert.equal(page.played.length, 1);
  await openArchive(page);
  assert.equal(looks(page, 20), 'beaten hintless');
  assert.ok(!page.$('calendar-grid').children[19].ariaPressed);
});

for (const [name, date, solves, look] of [
  ['with hints on another day', ARCHIVE_DAY, [{ hints: 1 }], 'beaten'],
  ['without hints on another day', ARCHIVE_DAY, [{}], 'beaten hintless'],
  ['with hints on the day', TODAY, [{ hints: 1 }], 'beaten on-time'],
  ['with hints and then without on the day', TODAY, [{ hints: 1 }, {}], 'beaten hintless on-time starred'],
]) {
  test(`while signed out, a day solved ${name} looks like it in the archive until the tab is closed`, async () => {
    const page = await openPage({ date });
    for (const [i, solve] of solves.entries()) await page.play(i, solve);
    const day = Number(date.slice(8));
    await openArchive(page);
    assert.equal(looks(page, day), look);
    assert.equal(looks(page, 5), '');
    assert.equal(page.$('key-open').hidden, false);
    assert.equal(page.$('calendar-grid').classList.contains('loading'), false);
    const refreshed = await openPage({ date, before: page });
    await openArchive(refreshed);
    assert.equal(looks(refreshed, day), look, 'after a refresh');
    const { localStorage } = page.storages;
    const { sessionStorage } = (await openPage({ date })).storages;
    const inNewTab = await openPage({ date, before: { server: page.server, storages: { localStorage, sessionStorage } } });
    await openArchive(inNewTab);
    assert.ok(isUnsolved(inNewTab));
  });
}

test('while signed out, unfinished puzzles look unsolved in the archive, and any day can be played', async () => {
  const page = await openPage({ date: TODAY });
  const [{ o, at }] = page.Puzzle.locate(page.Puzzle.listSolutions(11, 22)[0]);
  page.state.game.pieces[0].o = o;
  page.moves.put(0, at);
  await openArchive(page);
  assert.ok(isUnsolved(page));
  page.$('calendar-back').click();
  assert.equal(page.$('calendar-month-name').textContent, 'November');
  page.$('calendar-grid').children[2].click();
  assert.deepEqual(page.played, ['2026-11-03']);
});

test('signing in and out while the archive is open goes between the session’s days and the account’s', async () => {
  const page = await openPage({ date: TODAY });
  addResult(page, '2025-12-03');
  await page.play(0);
  await openArchive(page);
  assert.equal(looks(page, 22), 'beaten hintless on-time starred');
  assert.equal(looks(page, 3), '');
  await page.server.signIn('ann');
  assert.equal(looks(page, 22), 'beaten hintless on-time starred');
  assert.equal(looks(page, 3), 'beaten hintless on-time starred');
  await page.server.signIn(null);
  assert.ok(isUnsolved(page));
  assert.equal(page.$('archive').open, true);
  await page.play(1, { hints: 1 });
  await openArchive(page);
  assert.equal(looks(page, 22), 'beaten on-time');
});

test('the archive looks like it does while signed out until its days have loaded, or if they can’t be', async () => {
  const { server, play } = await openSignedIn();
  await play(0);
  let release;
  server.hold = new Promise((resolve) => { release = resolve; });
  const page = await openElsewhere({ server });
  const guest = await openPage({ date: TODAY });
  await openArchive(guest);
  await openArchive(page);
  const lookOf = ({ $ }) => [$('calendar-grid').className, $('calendar-grid').inert, $('key-open').hidden, $('calendar-note').textContent,
    $('calendar-grid').children.map((day) => day.ariaLabel)];
  assert.ok(isUnsolved(page));
  assert.deepEqual(lookOf(page), lookOf(guest));
  page.$('calendar-grid').children[20].click();
  assert.deepEqual(page.played, ['2026-12-21']);

  await openArchive(page);
  page.server.online = false;
  release();
  await settle();
  assert.ok(isUnsolved(page));
  assert.match(page.$('calendar-note').textContent, /couldn’t be loaded/);
  page.$('calendar-grid').children[19].click();
  assert.deepEqual(page.played, ['2026-12-21', ARCHIVE_DAY]);

  page.server.online = true;
  await openArchive(page);
  assert.equal(looks(page, 22), 'beaten hintless on-time starred');
  assert.match(page.$('calendar-note').textContent, /^Pick a day/);
});
