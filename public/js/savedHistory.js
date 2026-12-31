// The signed-in player's history, kept in this browser too, so that it's there before the account can be reached.
//
// Records are only ever added to an account, so what's kept here can lack some, but it's never wrong. It shows at once,
// and the account is asked for what's new. It goes away once the player signs out.
// Solves that are still on their way to the account count too, but Store keeps those.
//
// data = { uid, player, results, solutions }
//   uid = whose it is, or null
//   player = { name, email }
//   results = the account's results, or null if they've never loaded
//   solutions['12-22'] = the solutions found for that day, which is only there once that has loaded
const SavedHistory = (() => {
  const KEY = 'blockdays-history';
  const blank = (uid = null) => ({ uid, player: null, results: null, solutions: {} });
  function read() {
    try {
      return { ...blank(), ...JSON.parse(localStorage.getItem(KEY)) };
    } catch {
      return blank(); // Nothing saved yet, or storage is off.
    }
  }
  function write() {
    const text = data.uid && JSON.stringify(data);
    try {
      if (localStorage.getItem(KEY) === text) return; // Other tabs hear about every write.
      if (text) localStorage.setItem(KEY, text);
      else localStorage.removeItem(KEY);
    } catch {
      // This tab still has it. If there's no space for the new one, an old one shouldn't stay behind.
      try { localStorage.removeItem(KEY); } catch { /* Storage is off. */ }
    }
  }
  let data = read();

  const listeners = [];
  let wasCurrent = false; // isCurrent, when the listeners last heard
  function changed() {
    wasCurrent = isCurrent();
    listeners.forEach((listener) => listener());
  }

  // `newer` wins where both have the same record.
  const merge = (older, newer) => [...new Map([...older, ...newer].map((record) => [record.id, record])).values()]
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  // A day's result is only ever replaced by a faster one, so the faster of two is the latest.
  function mergeResults(older, newer) {
    const times = new Map(older.map(({ id, durationMs }) => [id, durationMs]));
    return merge(older, newer.filter(({ id, durationMs }) => !(times.get(id) < durationMs)));
  }

  // Other tabs save to the same place, so every change adds to what's there now.
  function add({ results = null, solutions = {} }) {
    const saved = read();
    const kept = data;
    data = { ...blank(kept.uid), player: kept.player };
    for (const from of [saved.uid === kept.uid ? saved : blank(), kept, { results, solutions }]) {
      if (from.results) data.results = mergeResults(data.results ?? [], from.results);
      for (const [dayKey, records] of Object.entries(from.solutions)) {
        data.solutions[dayKey] = merge(data.solutions[dayKey] ?? [], records);
      }
    }
    write();
  }

  // The player's solves that were waiting to be sent, as the records they'll become. They stay after that, since it
  // takes a moment to read them back. Where the account has the same record, that one counts, unless it's a day's
  // result and the waiting one is faster.
  let unsent = { results: new Map(), solutions: new Map() }; // by id
  const forgetUnsent = () => { unsent = { results: new Map(), solutions: new Map() }; };
  const isFaster = (record, other) => !other || record.durationMs < other.durationMs;
  function noteUnsent() {
    const addFirst = (records, id, record) => { if (!records.has(id)) records.set(id, { id, ...record }); };
    for (const { key, uid, daily, board, durationMs, hints, solvedOn } of Store.pending()) {
      if (uid && uid !== data.uid) continue;
      // They'll be saved after everything that's in the account by now.
      const record = { dateKey: key, durationMs, board, completedAt: Number.MAX_SAFE_INTEGER };
      const id = `${Dates.dayOf(key)}/${board.replaceAll('/', '~')}`;
      // Only a solution that's new to the player can be a day's result: see isKnown too.
      if (daily && !unsent.solutions.has(id)) unsent.results.set(id, { id: key, ...record });
      addFirst(unsent.solutions, id, { ...record, hints, solvedOn });
    }
  }
  noteUnsent();
  // `records` are the account's, or null if they haven't loaded. `idOf` gives their ids in `waiting`.
  function withUnsent(records, waiting, idOf) {
    if (!records || !waiting.length) return records;
    const ids = new Set(records.map(idOf));
    return [...records, ...waiting.filter(({ id }) => !ids.has(id))];
  }
  // Whether the account has this solution from another solve, as in account.js. That may only turn up once the day has
  // loaded, after the solve was sent.
  function isKnown({ dateKey, board, durationMs }) {
    const dayKey = Dates.dayOf(dateKey);
    return [...(data.solutions[dayKey] ?? []), ...Records.onDay(data.results, dayKey)].some((record) => (
      record.board === board && (record.dateKey !== dateKey || record.durationMs !== durationMs)));
  }
  function resultsNow() {
    if (!data.results || !unsent.results.size) return data.results;
    const byDate = new Map(data.results.map((result) => [result.id, result]));
    for (const result of unsent.results.values()) {
      if (!isKnown(result) && isFaster(result, byDate.get(result.id))) byDate.set(result.id, result);
    }
    return [...byDate.values()];
  }
  function solutionsNow(dayKey, records) {
    const waiting = [...unsent.solutions.values()].filter((record) => Dates.dayOf(record.dateKey) === dayKey);
    return withUnsent(records, waiting, ({ id }) => `${dayKey}/${id}`);
  }

  // Until it's connected, a player who was signed in the last time most likely still is.
  const isCurrent = () => Boolean(Account.user) || (Account.state !== 'ready' && Store.signedOut === false);
  const hasMonth = (month) => isCurrent() && Dates.daysOf(month).every((dayKey) => data.solutions[dayKey]);

  // --- Loading ------------------------------------------------------------------------
  // Everything that's read counts toward Firestore's quota, and a query counts even if it finds nothing.

  // Goes up whenever a player signs in or out. An answer from before that is no use, even for the same player:
  // it may only have the newest results, and the rest would never be asked for.
  let session = 0;

  // Resolves to null if it didn't work, or if the session is over by then.
  async function ask(load) {
    const asked = session;
    let answer = null;
    try {
      answer = await load();
    } catch (error) {
      console.warn('Couldn’t load history:', error);
    }
    return asked === session ? answer : null;
  }

  // Only asks for results that are newer than the ones here. A time that's still to come can't be right, and would
  // leave out everything before it.
  let resultsProblem = false;
  async function askResults() {
    const asked = session;
    const times = (data.results ?? []).map((result) => result.completedAt).filter((time) => time && time <= Date.now());
    const results = await ask(() => Account.results(times.length ? Math.max(...times) : null));
    if (asked !== session) return false;
    resultsProblem = !results;
    if (results) add({ results });
    changed();
    return Boolean(results);
  }
  // One at a time, so that the first load, which is the big one, is never done twice. If there's one already, it may
  // have started too early to have everything, so another one follows. Resolves to whether it worked.
  let loading = null;
  let following = null;
  function loadResults() {
    if (!Account.user) return Promise.resolve(false);
    if (!data.results) resultsProblem = false; // It's asked for again.
    if (loading) {
      const asked = session;
      following ??= loading.then(() => {
        if (asked !== session) return false;
        following = null;
        return loadResults();
      });
      return following;
    }
    const load = askResults().finally(() => { if (loading === load) loading = null; });
    loading = load;
    return load;
  }

  // Resolves to whether it worked, or to null while it isn't connected yet.
  async function loadDay(dayKey) {
    if (!Account.user) return Account.state === 'failed' ? false : null;
    const records = await ask(() => Account.solutions(dayKey));
    if (records) add({ solutions: { [dayKey]: records } });
    changed();
    return Boolean(records);
  }

  // Months are the most to read, so each is only asked for once per visit, unless it didn't work. After that, solves
  // sent from here add their day.
  const months = new Map(); // 'loading', 'loaded', or 'failed' for each month that was asked for
  const missed = new Set(); // days with a solve that was sent, but couldn't be read back
  async function loadMonth(month) {
    if (!Account.user || ['loading', 'loaded'].includes(months.get(month))) return;
    const asked = session;
    const dayKeys = Dates.daysOf(month);
    months.set(month, 'loading');
    dayKeys.forEach((dayKey) => missed.delete(dayKey));
    const loaded = await ask(() => Account.solutions(dayKeys[0], dayKeys.at(-1)));
    if (asked !== session) return;
    const isComplete = loaded && !dayKeys.some((dayKey) => missed.has(dayKey));
    months.set(month, isComplete ? 'loaded' : 'failed');
    if (loaded) {
      const ofDay = (dayKey) => loaded.filter(({ puzzleDayKey }) => puzzleDayKey === dayKey);
      add({ solutions: Object.fromEntries(dayKeys.map((dayKey) => [dayKey, ofDay(dayKey)])) });
    }
    changed();
  }

  // If a day can't be read after a solve was sent, its month counts as failed, so that it's asked for again.
  async function loadSent(dayKey) {
    const asked = session;
    if (await loadDay(dayKey) || asked !== session) return;
    missed.add(dayKey);
    const { month } = Dates.monthAndDay(dayKey);
    if (months.get(month) !== 'loading') months.set(month, 'failed');
    changed();
  }

  // --- Following the account ----------------------------------------------------------
  let connected = null; // whose account it's connected to
  let sent = 0; // how many of the solves that were sent to it are here too
  Account.onChange(() => {
    const { user, sentDays } = Account;
    const uid = user?.uid ?? null;
    if (Account.state === 'ready' && uid !== data.uid) {
      session++;
      const saved = read();
      data = saved.uid === uid ? saved : blank(uid); // Another tab may have loaded it already.
      resultsProblem = false;
      loading = null;
      following = null;
      months.clear();
      missed.clear();
      forgetUnsent();
      write();
    }
    noteUnsent();
    if (user && uid !== connected) {
      data.player = { name: user.displayName || user.email || 'Player', email: user.email ?? '' };
      add({});
      // Before the player asks for it, so there's usually nothing left to wait for.
      loadResults();
      const { month } = Dates.monthAndDay(Dates.dayOf(Dates.today()));
      if (!hasMonth(month)) loadMonth(month);
    } else if (user && sentDays.length > sent) {
      loadResults();
      // The connection is back, so what didn't work before is asked for again.
      for (const [month, state] of months) if (state === 'failed') loadMonth(month);
      new Set(sentDays.slice(sent)).forEach((dayKey) => loadSent(dayKey));
    }
    connected = uid;
    sent = sentDays.length;
    changed();
  });
  // Without a connection, only the other tabs can tell that the player signed out, or that someone signed in.
  wasCurrent = isCurrent();
  addEventListener('storage', () => {
    if (Account.state === 'ready') return;
    Store.refresh();
    // By the time this hears of it, someone else may have signed in already.
    const saved = read();
    if (isCurrent() === wasCurrent && saved.uid === data.uid) return;
    data = saved;
    forgetUnsent();
    noteUnsent();
    changed();
  });

  return {
    loadResults, loadDay, loadMonth, hasMonth,
    onChange: (listener) => listeners.push(listener),
    get uid() { return isCurrent() ? data.uid : null; },
    get player() { return isCurrent() ? data.player : null; },
    get results() { return isCurrent() ? resultsNow() : null; },
    // Null if that day hasn't loaded.
    solutionsFor: (dayKey) => (isCurrent() ? solutionsNow(dayKey, data.solutions[dayKey] ?? null) : null),
    // Whatever is known by now, even if that day hasn't loaded.
    solutionsSoFar: (dayKey) => (isCurrent() ? solutionsNow(dayKey, data.solutions[dayKey] ?? []) : []),
    get resultsProblem() { return resultsProblem; },
    hasFailed: (month) => Account.state === 'failed' || months.get(month) === 'failed',
    // Whether there's an account to show, even if only from here because there's no connection.
    get isThere() { return Account.isSignedIn || (isCurrent() && data.results !== null); },
  };
})();
