// Progress, results, and streaks, kept in this browser.
//
// days['2026-12-22'] = { pieces, order, elapsed, hints, done, first }
//   first = { time, hints, on } for the first time that date was solved
// found['12-22'] = the different solutions found for that date, in any year
// pending = solves that still have to be saved to an account (see account.js)
// signedOut = whether the player was signed out when that was last known
//
// While the player is signed out, new solves are kept apart in `visit`, which has the same days, found, and
// pending. The browser drops it when the tab is closed. Signing in before then moves it in with the rest.
const Store = (() => {
  const KEY = 'save-the-date';
  const read = (storage, blank) => {
    try { return { ...blank, ...JSON.parse(globalThis[storage].getItem(KEY)) }; } catch { return blank; } // Nothing saved yet, or storage is off.
  };
  const write = (storage, value) => {
    try { globalThis[storage].setItem(KEY, JSON.stringify(value)); } catch { /* Play on without saving. */ }
  };
  const noSolves = () => ({ days: {}, found: {}, pending: [] });
  const data = read('localStorage', { ...noSolves(), seenHelp: false, signedOut: false });
  let visit = read('sessionStorage', noSolves());

  const save = () => {
    write('localStorage', data);
    write('sessionStorage', visit);
  };
  const allDays = () => ({ ...data.days, ...visit.days });
  const allFound = (dayKey) => [...new Set([...(data.found[dayKey] ?? []), ...(visit.found[dayKey] ?? [])])];

  // Unfinished puzzles are always kept. A solve is too, unless it was made while signed out.
  function setDay(key, day) {
    const isKept = !data.signedOut || !day.first || data.days[key]?.first;
    const [to, from] = isKept ? [data, visit] : [visit, data];
    to.days[key] = day;
    delete from.days[key];
    save();
  }

  function setSignedOut(value) {
    data.signedOut = value;
    if (!value) {
      Object.assign(data.days, visit.days);
      for (const dayKey of Object.keys(visit.found)) data.found[dayKey] = allFound(dayKey);
      data.pending.push(...visit.pending);
      visit = noSolves();
    }
    save();
  }

  const pad = (n) => String(n).padStart(2, '0');
  const keyFor = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const dateFor = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const today = () => keyFor(new Date());
  const shift = (key, days) => {
    const date = dateFor(key);
    date.setDate(date.getDate() + days);
    return keyFor(date);
  };

  // The date to play for a day such as '12-22', whatever the year: today if it's today's puzzle,
  // or else the last one with any progress, or else the last time that day came around.
  function lastDate(dayKey) {
    const now = today();
    if (now.slice(5) === dayKey) return now;
    const days = allDays();
    const played = Object.keys(days)
      .filter((key) => key.slice(5) === dayKey && key <= now && (days[key].first || days[key].order.length));
    if (played.length) return played.sort().at(-1);
    let year = Number(now.slice(0, 4));
    // February 29 isn't in every year, so check that the date exists.
    while (`${year}-${dayKey}` > now || keyFor(dateFor(`${year}-${dayKey}`)) !== `${year}-${dayKey}`) year--;
    return `${year}-${dayKey}`;
  }

  // 'solved', 'started', or '' for a day such as '12-22', counting every year.
  function progress(dayKey) {
    const games = Object.entries(allDays()).filter(([key]) => key.slice(5) === dayKey).map(([, day]) => day);
    if (games.some((day) => day.first)) return 'solved';
    return games.some((day) => day.order.length) ? 'started' : '';
  }

  // `onTime` is the set of dates solved on the day itself. Others don't count.
  function streaks(onTime) {
    let longest = 0;
    for (const key of onTime) {
      if (onTime.has(shift(key, -1))) continue;
      let length = 1;
      while (onTime.has(shift(key, length))) length++;
      longest = Math.max(longest, length);
    }
    let end = today();
    if (!onTime.has(end)) end = shift(end, -1); // Today's puzzle may still be open.
    let streak = 0;
    while (onTime.has(shift(end, -streak))) streak++;
    return { streak, longest };
  }

  function stats() {
    const solved = Object.entries(allDays()).filter(([, day]) => day.first);
    const onTime = new Set(solved.filter(([key, day]) => day.first.on === key).map(([key]) => key));
    const times = solved.filter(([, day]) => !day.first.hints).map(([, day]) => day.first.time);
    return { solved: solved.length, ...streaks(onTime), best: times.length ? Math.min(...times) : null };
  }

  function addSolution(key, solution) {
    const dayKey = key.slice(5);
    const isNew = !allFound(dayKey).includes(solution);
    if (isNew) ((data.signedOut ? visit : data).found[dayKey] ??= []).push(solution);
    return { isNew, count: allFound(dayKey).length };
  }

  const sameSolve = (a, b) => a.key === b.key && a.board === b.board;
  const pending = () => [...data.pending, ...visit.pending];
  function queue(solve) {
    if (pending().some((other) => sameSolve(other, solve))) return;
    (data.signedOut ? visit : data).pending.push(solve);
    save();
  }
  function unqueue(solve) {
    for (const kept of [data, visit]) kept.pending = kept.pending.filter((other) => !sameSolve(other, solve));
    save();
  }

  return {
    keyFor, dateFor, today, shift, lastDate, progress, streaks, stats, addSolution, save, queue, unqueue, pending, setDay, setSignedOut,
    day: (key) => visit.days[key] ?? data.days[key],
    foundCount: (key) => allFound(key.slice(5)).length,
    get signedOut() { return data.signedOut; },
    get seenHelp() { return data.seenHelp; },
    set seenHelp(value) { data.seenHelp = value; save(); },
  };
})();

if (typeof module !== 'undefined') module.exports = Store;
