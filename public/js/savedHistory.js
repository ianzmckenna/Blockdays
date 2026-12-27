// The signed-in player's history, kept in this browser too, so that it's there before the account can be reached.
//
// Records are only ever added to an account, so what's kept here can lack some, but it's never wrong. It shows at once,
// and the account is asked for what's new. It goes away once the player signs out.
//
// data = { uid, player, results, solutions }
//   uid = whose it is, or null
//   player = { name, email }
//   results = the account's results, or null if they've never loaded
//   solutions['12-22'] = the solutions found for that day, which is only there once that has loaded
const SavedHistory = (() => {
  const KEY = 'save-the-date-history';
  const blank = (uid = null) => ({ uid, player: null, results: null, solutions: {} });
  function read() {
    try {
      return { ...blank(), ...JSON.parse(localStorage.getItem(KEY)) };
    } catch {
      return blank(); // Nothing saved yet, or storage is off.
    }
  }
  function write() {
    try {
      const text = JSON.stringify(data);
      if (localStorage.getItem(KEY) === text) return; // Other tabs hear about every write.
      localStorage.removeItem(KEY); // If there's no space for the new one, an old one shouldn't stay behind.
      if (data.uid) localStorage.setItem(KEY, text);
    } catch { /* This tab still has it. */ }
  }
  let data = read();

  const listeners = [];
  const changed = () => listeners.forEach((listener) => listener());

  // `newer` wins where both have the same record.
  const merge = (older, newer) => [...new Map([...older, ...newer].map((record) => [record.id, record])).values()]
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  // Other tabs save to the same place, so every change adds to what's there now.
  function add({ results = null, solutions = {} }) {
    const saved = read();
    const kept = data;
    data = { ...blank(kept.uid), player: kept.player };
    for (const from of [saved.uid === kept.uid ? saved : blank(), kept, { results, solutions }]) {
      if (from.results) data.results = merge(data.results ?? [], from.results);
      for (const [dayKey, records] of Object.entries(from.solutions)) {
        data.solutions[dayKey] = merge(data.solutions[dayKey] ?? [], records);
      }
    }
    write();
  }

  // Until it's connected, a player who was signed in the last time most likely still is.
  const isCurrent = () => Boolean(Account.user) || (Account.state !== 'ready' && Store.signedOut === false);
  const hasMonth = (month) => isCurrent() && Dates.daysOf(month).every((dayKey) => data.solutions[dayKey]);

  // --- Loading ------------------------------------------------------------------------
  // Everything that's read counts toward Firestore's quota, and a query counts even if it finds nothing.

  // Resolves to null if it didn't work, or if someone else has signed in by then.
  async function ask(load) {
    const { uid } = data;
    let answer = null;
    try {
      answer = await load();
    } catch (error) {
      console.warn('Couldn’t load history:', error);
    }
    return uid === data.uid ? answer : null;
  }

  // Only asks for results that are newer than the ones here. A time that's still to come can't be right, and would
  // leave out everything before it.
  let resultsProblem = false;
  async function askResults() {
    const { uid } = data;
    const times = (data.results ?? []).map((result) => result.completedAt).filter((time) => time && time <= Date.now());
    const results = await ask(() => Account.results(times.length ? Math.max(...times) : null));
    if (uid !== data.uid) return false;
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
      const { uid } = data;
      following ??= loading.then(() => {
        if (uid !== data.uid) return false;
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

  // Solutions are saved by day, so there's no asking for a month of them at once. That makes months the most to read,
  // so each is only asked for once per visit, unless it didn't work. After that, solves sent from here add their day.
  const months = new Map(); // 'loading', 'loaded', or 'failed' for each month that was asked for
  async function loadMonth(month) {
    if (!Account.user || ['loading', 'loaded'].includes(months.get(month))) return;
    const { uid } = data;
    const dayKeys = Dates.daysOf(month);
    months.set(month, 'loading');
    const loaded = await ask(() => Promise.all(dayKeys.map((dayKey) => Account.solutions(dayKey))));
    if (uid !== data.uid) return;
    months.set(month, loaded ? 'loaded' : 'failed');
    if (loaded) add({ solutions: Object.fromEntries(loaded.map((records, i) => [dayKeys[i], records])) });
    changed();
  }

  // --- Following the account ----------------------------------------------------------
  let connected = null; // whose account it's connected to
  let sent = 0; // how many of the solves that were sent to it are here too
  Account.onChange(() => {
    const { user, sentDays } = Account;
    const uid = user?.uid ?? null;
    if (Account.state === 'ready' && uid !== data.uid) {
      data = blank(uid);
      resultsProblem = false;
      loading = null;
      following = null;
      months.clear();
      write();
    }
    if (user && uid !== connected) {
      data.player = { name: user.displayName || user.email || 'Player', email: user.email ?? '' };
      add({});
      // Before the player asks for it, so there's usually nothing left to wait for.
      loadResults();
      const { month } = Dates.monthAndDay(Dates.dayOf(Dates.today()));
      if (!hasMonth(month)) loadMonth(month);
    } else if (user && sentDays.length > sent) {
      loadResults();
      new Set(sentDays.slice(sent)).forEach(loadDay);
    }
    connected = uid;
    sent = sentDays.length;
    changed();
  });

  return {
    loadResults, loadDay, loadMonth, hasMonth,
    onChange: (listener) => listeners.push(listener),
    get uid() { return isCurrent() ? data.uid : null; },
    get player() { return isCurrent() ? data.player : null; },
    get results() { return isCurrent() ? data.results : null; },
    // Null if that day hasn't loaded.
    solutionsFor: (dayKey) => (isCurrent() ? data.solutions[dayKey] : null) ?? null,
    get resultsProblem() { return resultsProblem; },
    hasFailed: (month) => Account.state === 'failed' || months.get(month) === 'failed',
    // Whether there's an account to show, even if only from here because there's no connection.
    get isThere() { return Account.isSignedIn || (isCurrent() && data.results !== null); },
  };
})();
