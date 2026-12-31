const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, settle } = require('../testing/fakePage.js');

const TODAY = '2026-12-22';
const KEY = 'save-the-date-history';
beforeEach(() => {
  mock.timers.enable({ apis: ['Date'] });
  mock.timers.setTime(new Date(2026, 11, 22, 12).getTime());
});
afterEach(() => mock.timers.reset());

async function openSignedIn() {
  const page = await openPage({ date: TODAY });
  await page.server.signIn('ann');
  return page;
}
// A refresh. With `isSlow`, it isn't connected until the next signIn.
function reopen({ server, storages }, { isSlow = false } = {}) {
  server.isSlow = isSlow;
  return openPage({ date: TODAY, before: { server, storages } });
}
const openElsewhere = ({ server }) => reopen({ server });

const isBlank = ({ $ }) => $('calendar-grid').classList.contains('loading');
const solved = ({ $ }) => $('profile-stats').children[0].children[1].textContent;
const isStarred = ({ $ }, day = 22) => $('calendar-grid').children[day - 1].classList.contains('starred');
const savedIn = ({ storages }) => JSON.parse(storages.localStorage.getItem(KEY));
const stamp = (...date) => ({ toMillis: () => new Date(...date).getTime() });
const addResult = ({ server }, dateKey, completedAt) => server.records
  .set(`users/ann/dailyResults/${dateKey}`, { dateKey, durationMs: 90000, completedAt });
async function readsOf({ server }, action) {
  const before = server.reads;
  await action();
  await settle();
  return server.reads - before;
}

test('after a refresh, the profile is there before the account can be reached', async () => {
  const before = await openSignedIn();
  await before.play(0);
  const page = await reopen(before, { isSlow: true });
  page.profile.open();
  assert.ok(!isBlank(page));
  assert.equal(page.$('player-name').textContent, 'ann');
  assert.equal(page.$('sign-out').hidden, true);
  assert.equal(solved(page), '1');
  assert.ok(isStarred(page));

  // The day it's on stays there once it's connected.
  page.$('calendar-grid').children[21].click();
  assert.match(page.$('day-found').textContent, /^1 of /);
  const news = page.$('day-news').textContent;
  await page.server.signIn('ann');
  assert.ok(page.$('profile').classList.contains('on-day'));
  assert.equal(page.$('day-news').textContent, news);
  assert.equal(page.$('sign-out').hidden, false);
});

test('a day that was opened before the account was connected still works after', async () => {
  const before = await openSignedIn();
  await before.play(0);
  await before.play(1);
  const page = await reopen(before, { isSlow: true });
  page.profile.open();
  page.$('calendar-grid').children[21].click();
  const first = page.$('day-solution-number').textContent;
  await page.server.signIn('ann');
  assert.ok(page.$('calendar-grid').children[21].classList.contains('current'));
  page.$('day-solution-next').click();
  assert.notEqual(page.$('day-solution-number').textContent, first);
});

test('a solve that was sent but couldn’t be read back is asked for again', async () => {
  const page = await openPage({ date: '2026-12-10' });
  await page.server.signIn('ann');
  const { records } = page.server;
  // The connection goes right after the solution is saved.
  records.set = (path, record) => {
    Map.prototype.set.call(records, path, record);
    if (path.includes('/solutions/')) queueMicrotask(() => { page.server.online = false; });
    return records;
  };
  await page.play(0, { hints: 1 });
  delete records.set;
  page.server.online = true;
  assert.equal(page.Store.pending().length, 0);
  assert.equal(savedIn(page).solutions['12-10'].length, 0);
  page.profile.open();
  await settle();
  assert.equal(savedIn(page).solutions['12-10'].length, 1);
  assert.ok(page.$('calendar-grid').children[9].classList.contains('beaten'));
  assert.equal(page.$('player-status').textContent.includes('couldn’t'), false);
});

test('a day that couldn’t be loaded says so only until its solutions are there', async () => {
  const page = await openPage({ date: '2026-06-10' });
  await page.server.signIn('ann');
  page.server.online = false;
  await page.play(0);
  page.profile.open();
  await settle();
  page.$('calendar-grid').children[9].click();
  await settle();
  assert.match(page.$('day-empty').textContent, /couldn’t be loaded/);
  page.server.online = true;
  await page.fire('online');
  assert.match(page.$('day-found').textContent, /^1 of /);
  assert.equal(page.$('day-empty').textContent, '');
});

test('signing out in another tab takes the history out of one that never connected', async () => {
  for (const dialog of ['archive', 'profile']) {
    const before = await openSignedIn();
    await before.play(0);
    const { initializeApp } = before.server.firebase;
    before.server.firebase.initializeApp = () => { throw new Error('offline'); };
    const page = await reopen(before);
    before.server.firebase.initializeApp = initializeApp;
    page[dialog].open();
    assert.ok(isStarred(page));

    const other = await reopen(before);
    await other.server.signIn(null);
    // Its own Store may hear before the event does.
    page.Store.refresh();
    page.archive.open();
    assert.ok(!isStarred(page));
    page[dialog].open();
    await page.fire('storage');
    assert.equal(page.SavedHistory.uid, null);
    assert.equal(page.$('profile').open, false);

    // Nor is it there for the next player.
    page.Store.setSignedOut(false, 'bob');
    assert.equal(page.SavedHistory.results, null);
  }
});

test('the profile closes when another tab signs out', async () => {
  const before = await openSignedIn();
  await before.play(0);
  before.server.firebase.initializeApp = () => { throw new Error('offline'); };
  const page = await reopen(before);
  page.profile.open();
  before.Store.setSignedOut(true);
  await page.fire('storage');
  assert.deepEqual([page.$('profile').open, page.$('login').open], [false, true]);
});

test('an answer from before signing out is dropped, even if the same player is back', async () => {
  const page = await openPage({ date: TODAY });
  for (let day = 1; day <= 20; day++) addResult(page, `2026-08-${10 + day}`, stamp(2026, 7, 10 + day));
  await page.server.signIn('ann');
  let release;
  page.server.hold = new Promise((resolve) => { release = resolve; });
  page.profile.open(); // only asks for new results
  await settle();
  await page.server.signIn(null);
  page.server.hold = null;
  page.server.online = false;
  await page.server.signIn('ann');
  page.server.online = true;
  release();
  await settle();
  assert.equal(page.SavedHistory.results, null);
  page.profile.open();
  await settle();
  assert.equal(solved(page), '20');
});

test('the archive also has it before the account can be reached', async () => {
  const before = await openSignedIn();
  await before.play(0);
  const page = await reopen(before, { isSlow: true });
  page.archive.open();
  assert.ok(isStarred(page));
});

test('a new browser loads the history before the profile is opened', async () => {
  const before = await openSignedIn();
  await before.play(0);
  const page = await openElsewhere(before);
  page.server.hold = new Promise(() => {});
  page.profile.open();
  assert.ok(!isBlank(page));
  assert.equal(solved(page), '1');
});

test('solves from another device turn up in a history that was saved', async () => {
  const before = await openSignedIn();
  await before.play(0);
  addResult(before, '2026-12-21', stamp(2026, 11, 22, 13));
  const page = await reopen(before, { isSlow: true });
  page.profile.open();
  assert.equal(solved(page), '1');
  await page.server.signIn('ann');
  assert.equal(solved(page), '2');
  assert.ok(isStarred(page, 21));
  assert.equal(savedIn(page).results.length, 2);
});

test('only what’s new is read again', async () => {
  const before = await openSignedIn();
  for (let day = 1; day <= 20; day++) addResult(before, `2026-08-${10 + day}`, stamp(2026, 7, 10 + day));
  const page = await openElsewhere(before);
  const again = await reopen(page, { isSlow: true });
  assert.equal(await readsOf(again, () => again.server.signIn('ann')), 1); // the latest result
  // December, November, and January have nothing in them, but each day counts.
  assert.equal(await readsOf(again, () => again.profile.open()), 1 + 31 + 30 + 31);
  assert.equal(await readsOf(again, () => again.profile.open()), 1);
  assert.equal(await readsOf(again, () => again.archive.open()), 1);
  // A solve only adds its own day.
  assert.ok(await readsOf(again, () => again.play(0)) <= 3);
  assert.ok(isStarred(again));
});

test('the months on either side are there before they’re turned to', async () => {
  const page = await openSignedIn();
  page.server.records.set('users/ann/solutionDiscoveries/11-03/solutions/a',
    { dateKey: '2026-11-03', solvedOn: '2026-11-03', durationMs: 1000 });
  page.profile.open();
  await settle();
  page.server.hold = new Promise(() => {});
  page.$('calendar-back').click();
  assert.ok(isStarred(page, 3));
});

test('signing out takes the history out of the browser', async () => {
  const page = await openSignedIn();
  await page.play(0);
  assert.equal(savedIn(page).uid, 'ann');
  await page.server.signIn(null);
  assert.equal(savedIn(page), null);
  page.archive.open();
  assert.ok(!isStarred(page));
});

test('another account doesn’t get the history that was saved', async () => {
  const before = await openSignedIn();
  await before.play(0);
  before.server.user = null;
  const page = await reopen(before, { isSlow: true });
  page.profile.open();
  await page.server.signIn('bob');
  assert.equal(solved(page), '0');
  assert.ok(!isStarred(page));
  assert.equal(page.$('player-name').textContent, 'bob');
  assert.deepEqual([savedIn(page).uid, savedIn(page).results], ['bob', []]);
});

test('an answer for the last account is dropped if it comes after another signs in', async () => {
  const page = await openPage({ date: TODAY });
  addResult(page, TODAY, stamp(2026, 11, 22, 9));
  let release;
  page.server.hold = new Promise((resolve) => { release = resolve; });
  await page.server.signIn('ann');
  page.server.hold = null;
  await page.server.signIn('bob');
  release();
  await settle();
  page.profile.open();
  await settle();
  assert.equal(solved(page), '0');
  assert.deepEqual(savedIn(page).results, []);
});

test('without a connection from the start, the history that was saved is there', async () => {
  const before = await openSignedIn();
  await before.play(0);
  before.server.firebase.initializeApp = () => { throw new Error('offline'); };
  const page = await reopen(before);
  assert.equal(page.Account.state, 'failed');
  page.profile.open();
  assert.ok(page.$('profile').open);
  assert.ok(isStarred(page));
  assert.match(page.$('player-status').textContent, /couldn’t be loaded/);
  // A month that isn't there doesn't leave it waiting.
  page.state.month = 5;
  page.profile.open();
  assert.ok(!isBlank(page));
});

test('tabs keep what the others loaded', async () => {
  const one = await openSignedIn();
  const two = await reopen(one);
  addResult(two, '2026-12-20', stamp(2026, 11, 22, 13));
  two.profile.open();
  await settle();
  assert.equal(savedIn(two).results.length, 1);
  await one.SavedHistory.loadMonth(5); // which that tab doesn't have
  assert.equal(savedIn(one).results.length, 1);
  assert.ok(savedIn(one).solutions['06-01']);
  assert.ok(savedIn(one).solutions['12-22']);
});

test('a result from the future doesn’t hide the ones after it', async () => {
  const before = await openSignedIn();
  addResult(before, '2026-12-01', stamp(2027, 5, 1));
  const page = await openElsewhere(before);
  addResult(page, '2026-12-02', stamp(2026, 11, 22, 12, 30));
  page.profile.open();
  await settle();
  assert.equal(solved(page), '2');
});

// Tabs of one browser, which each only hear who's signed in once they're told.
async function openTabs(count) {
  const { server, storages } = await openPage({ date: TODAY });
  const tells = [];
  server.firebase.auth = () => ({
    onAuthStateChanged(listener) {
      tells.push(listener);
      listener(server.user);
    },
  });
  const tabs = [];
  for (let i = 0; i < count; i++) tabs.push(await reopen({ server, storages }));
  const signIn = async (i, uid) => {
    server.user = uid && { uid, displayName: uid };
    tells[i](server.user);
    await settle();
  };
  return { tabs, signIn, server };
}

test('a tab that hears of the sign-in later keeps what another tab loaded', async () => {
  const { tabs: [one, two], signIn, server } = await openTabs(2);
  addResult(one, '2026-12-20', stamp(2026, 11, 20, 13));
  await signIn(0, 'ann');
  one.profile.open();
  await settle();
  const before = savedIn(one);
  assert.equal(before.results.length, 1);
  server.hold = new Promise(() => {});
  await signIn(1, 'ann');
  assert.deepEqual(savedIn(two), before);
  two.profile.open();
  assert.equal(solved(two), '1');
});

test('a tab that never connected drops a player’s history even if someone else has signed in by then', async () => {
  const before = await openSignedIn();
  await before.play(0);
  const { initializeApp } = before.server.firebase;
  before.server.firebase.initializeApp = () => { throw new Error('offline'); };
  const page = await reopen(before);
  before.server.firebase.initializeApp = initializeApp;
  page.profile.open();
  page.$('calendar-grid').children[21].click();
  await settle();
  assert.ok(page.$('profile').classList.contains('on-day'));

  const other = await reopen(before);
  await other.server.signIn(null);
  await other.server.signIn('bob');
  await page.fire('storage'); // only now, as in a tab that was frozen
  assert.equal(page.SavedHistory.uid, 'bob');
  assert.ok(!page.$('profile').classList.contains('on-day'));
  assert.equal(page.$('player-name').textContent, 'bob');
  assert.equal(solved(page), '0');
  assert.ok(!isStarred(page));
});

test('a month that couldn’t be loaded is asked for again once a solve is sent', async () => {
  const page = await openSignedIn();
  page.server.records.set('users/ann/solutionDiscoveries/06-05/solutions/a',
    { dateKey: '2026-06-05', solvedOn: '2026-06-05', durationMs: 1000 });
  page.server.online = false;
  await page.play(0);
  page.state.month = 5;
  page.profile.open();
  await settle();
  assert.match(page.$('player-status').textContent, /couldn’t be loaded/);
  page.server.online = true;
  await page.fire('online');
  assert.ok(isStarred(page, 5));
  assert.ok(!page.$('player-status').textContent.includes('couldn’t'));
});

test('a month that’s asked for again doesn’t show the last problem', async () => {
  const page = await openSignedIn();
  page.profile.open();
  await settle();
  page.server.online = false;
  await page.SavedHistory.loadMonth(9);
  page.server.online = true;
  page.server.hold = new Promise(() => {});
  page.$('calendar-back').click();
  page.$('calendar-back').click();
  assert.equal(page.$('calendar-month-name').textContent, 'October');
  assert.ok(!page.$('player-status').textContent.includes('couldn’t'));
});

test('a damaged history counts as nothing saved, and without space the tab still has its own', async () => {
  const before = await openSignedIn();
  await before.play(0);
  before.storages.localStorage.setItem(KEY, '{"uid":');
  const page = await reopen(before);
  page.storages.localStorage.setItem = () => { throw new Error('full'); };
  page.profile.open();
  await settle();
  assert.equal(solved(page), '1');
});

test('the results count what was saved, before the account answers', async () => {
  const before = await openSignedIn();
  await before.play(0);
  const page = await reopen(before);
  page.server.hold = new Promise(() => {});
  await page.play(1);
  page.results.open();
  assert.match(page.$('results-found').textContent, /^2 of /);
});

// --- Solves that are still on their way ----------------------------------------------------

for (const [name, isSlow] of [['is still connecting', true], ['can’t be reached', false]]) {
  test(`a solve shows next to the saved history while the account ${name}`, async () => {
    const before = await openSignedIn();
    addResult(before, '2026-12-20', stamp(2026, 11, 20, 12));
    const { initializeApp } = before.server.firebase;
    await reopen(before); // which saves that result
    if (!isSlow) before.server.firebase.initializeApp = () => { throw new Error('offline'); };
    const page = await reopen(before, { isSlow });
    assert.equal(page.Account.user, null);
    await page.play(0);

    page.archive.open();
    assert.ok(isStarred(page));
    assert.ok(isStarred(page, 20));
    page.profile.open();
    assert.equal(solved(page), '2');
    page.$('calendar-grid').children[21].click();
    assert.match(page.$('day-found').textContent, /^1 of /);

    // It's still there after a refresh, and isn't counted twice once it's sent.
    before.server.firebase.initializeApp = initializeApp;
    const next = await reopen(page, { isSlow: true });
    next.profile.open();
    assert.equal(solved(next), '2');
    await next.server.signIn('ann');
    assert.equal(next.Store.pending().length, 0);
    assert.equal(solved(next), '2');
    assert.equal(savedIn(next).results.length, 2);
  });
}

test('a solve that couldn’t be sent shows in the calendar, and stays while it’s read back', async () => {
  const page = await openSignedIn();
  page.server.online = false;
  await page.play(0);
  page.archive.open();
  await settle();
  assert.ok(isStarred(page));
  assert.deepEqual(savedIn(page).results, []); // Only what the account has is saved there.

  const looks = [];
  page.SavedHistory.onChange(() => looks.push(isStarred(page)));
  page.server.online = true;
  await page.fire('online');
  assert.equal(page.Store.pending().length, 0);
  assert.ok(looks.length > 1 && looks.every(Boolean));
});

test('a solve shows without a connection even if its month was never loaded', async () => {
  const before = await openSignedIn();
  before.server.firebase.initializeApp = () => { throw new Error('offline'); };
  const { server, storages } = before;
  const page = await openPage({ date: '2026-07-04', before: { server, storages } });
  await page.play(0, { hints: 1 });
  page.archive.open();
  assert.equal(page.SavedHistory.solutionsFor('07-04'), null);
  assert.ok(page.$('calendar-grid').children[3].classList.contains('beaten'));
});

test('a solve that couldn’t be sent isn’t shown to the next player', async () => {
  const page = await openSignedIn();
  page.server.refuses = 'users/ann';
  await page.play(0);
  await page.server.signIn('bob');
  page.profile.open();
  await settle();
  assert.equal(solved(page), '0');
  assert.ok(!isStarred(page));
  await page.server.signIn('ann');
  page.profile.open();
  await settle();
  assert.equal(solved(page), '1');
});

test('an unsent solve doesn’t change how a solution was first found', async () => {
  const page = await openSignedIn();
  await page.play(0, { hints: 2 });
  page.server.online = false;
  await page.play(0);
  page.profile.open();
  page.$('calendar-grid').children[21].click();
  await settle();
  assert.match(page.$('day-found').textContent, /^1 of /);
  assert.match(page.$('day-solution-hints').textContent, /^2 hints$/);
});

test('a tab with an older result keeps a faster one from another tab', async () => {
  const page = await openSignedIn();
  await page.play(0, { time: 50 });
  const saved = savedIn(page);
  const [result] = saved.results;
  // Another tab has a faster one by now, and one for the next day.
  saved.results = [
    { ...result, durationMs: 30000, completedAt: result.completedAt + 1000 },
    { ...result, id: '2026-12-23', dateKey: '2026-12-23', completedAt: result.completedAt + 2000 },
  ];
  page.storages.localStorage.setItem(KEY, JSON.stringify(saved));
  await page.SavedHistory.loadDay('12-22');
  assert.deepEqual(savedIn(page).results.map(({ durationMs }) => durationMs), [30000, 50000]);
});
