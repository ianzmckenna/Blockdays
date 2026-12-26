// Progress, results, and streaks, kept in this browser.
//
// days['2026-12-22'] = { pieces, order, elapsed, hints, done, first }
//   first = { time, hints, on, uid } for the first time that date was solved, or the first without hints once there's one
//     uid = whose account that was with, if any. The first solve of another player who signs in here takes its place.
// found['12-22'] = the different solutions found for that date, in any year
// pending = solves that still have to be saved to an account (see account.js), with the uid of whose they are, if known
// signedOut = whether the player was signed out when that was last known, or null if it never was
//
// While the player is signed out, new solves are kept apart in `visit`, which has the same days, found, and
// pending. The browser drops it when the tab is closed. Signing in before then moves it in with the rest.
//
// Other tabs save to the same place, so every change starts from what's saved there now.
const Store = (() => {
  const KEY = 'save-the-date';
  const read = (storage, blank) => {
    try { return { ...blank, ...JSON.parse(globalThis[storage].getItem(KEY)) }; } catch { return blank; } // Nothing saved yet, or storage is off.
  };
  const write = (storage, value) => {
    try { globalThis[storage].setItem(KEY, JSON.stringify(value)); return true; } catch { return false; } // Play on without saving.
  };
  const noSolves = () => ({ days: {}, found: {}, pending: [] });
  let data = read('localStorage', { ...noSolves(), seenHelp: false, signedOut: null });
  let visit = read('sessionStorage', noSolves());

  let isSaved = true; // whether the last change could be saved. If not, this tab knows more than the browser does.
  function refresh() {
    if (isSaved) data = read('localStorage', data);
  }
  function change(edit) {
    refresh();
    const result = edit();
    isSaved = write('localStorage', data);
    write('sessionStorage', visit);
    return result;
  }
  const allDays = () => ({ ...data.days, ...visit.days });
  const allFound = (dayKey) => [...new Set([...(data.found[dayKey] ?? []), ...(visit.found[dayKey] ?? [])])];

  const withFirst = ({ first: _, ...day }, first) => (first ? { ...day, first } : day);
  const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // The first solve without hints, or else the first one. `b` is newer, and wins if it's another player's.
  const isOthers = (a, b) => Boolean(a.uid && b.uid && a.uid !== b.uid);
  const earliest = (a, b) => (a && (!b || (!isOthers(a, b) && (!a.hints || b.hints))) ? a : b);

  // Unfinished puzzles are always kept. A solve is too, unless it was made while signed out.
  // The game goes on changing `day`, so this keeps a copy.
  function setDay(key, day) {
    change(() => {
      const copy = structuredClone(day);
      const kept = data.days[key];
      delete visit.days[key];
      if (!data.signedOut) data.days[key] = withFirst(copy, earliest(kept?.first, copy.first));
      else if (!copy.done) {
        // Without what's left of an earlier solve that goes when the tab is closed.
        data.days[key] = withFirst(copy, kept?.first);
        if (copy.first && !isSame(copy.first, kept?.first)) visit.days[key] = copy;
      } else if (!kept?.done) {
        visit.days[key] = copy;
        if (kept?.first) data.days[key] = cleared(kept);
        else delete data.days[key];
      }
    });
  }
  // The same day before any moves, still marked as solved before.
  const cleared = (day) => ({ ...day, pieces: day.pieces.map((piece) => ({ ...piece, at: null })), order: [], elapsed: 0, hints: 0, done: false });

  // `uid` is who signed in. What was solved without an account becomes theirs, and stays so if someone else signs in later.
  function setSignedOut(value, uid) {
    const claimed = (solve) => (uid ? { uid, ...solve } : solve);
    change(() => {
      data.signedOut = value;
      if (value) return;
      for (const kept of [data, visit]) {
        for (const day of Object.values(kept.days)) if (day.first) day.first = claimed(day.first);
        kept.pending = kept.pending.map(claimed);
      }
      for (const [key, day] of Object.entries(visit.days)) data.days[key] = withFirst(day, earliest(data.days[key]?.first, day.first));
      for (const dayKey of Object.keys(visit.found)) data.found[dayKey] = allFound(dayKey);
      visit.pending.forEach((solve) => addTo(data.pending, solve));
    });
    // If that couldn't be saved, the tab still has them after a refresh.
    if (value || !isSaved) return;
    visit = noSolves();
    write('sessionStorage', visit);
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

  function addSolution(key, solution) {
    const dayKey = key.slice(5);
    return change(() => {
      const isNew = !allFound(dayKey).includes(solution);
      if (isNew) ((data.signedOut ? visit : data).found[dayKey] ??= []).push(solution);
      return { isNew, count: allFound(dayKey).length };
    });
  }

  // The day's result is a solve of its own, even if the same board was already found with hints.
  const sameSolve = (a, b) => a.key === b.key && a.board === b.board && Boolean(a.daily) === Boolean(b.daily) && a.uid === b.uid;
  function addTo(solves, solve) {
    const isCovered = (other) => sameSolve(other, solve) || sameSolve(other, { ...solve, daily: true });
    if (!solves.some(isCovered)) solves.push(solve);
  }
  function pending() {
    const all = [...data.pending];
    visit.pending.forEach((solve) => addTo(all, solve));
    return all;
  }
  function queue(solve) {
    change(() => {
      const all = pending();
      const { length } = all;
      addTo(all, solve);
      if (all.length > length) (data.signedOut ? visit : data).pending.push(solve);
    });
  }
  function unqueue(solve) {
    change(() => {
      for (const kept of [data, visit]) kept.pending = kept.pending.filter((other) => !sameSolve(other, solve));
    });
  }

  return {
    keyFor, dateFor, today, shift, lastDate, progress, streaks, addSolution, queue, unqueue, pending, setDay, setSignedOut, refresh,
    day: (key) => visit.days[key] ?? data.days[key],
    foundCount: (key) => allFound(key.slice(5)).length,
    get signedOut() { return data.signedOut; },
    get seenHelp() { return data.seenHelp; },
    set seenHelp(value) { change(() => { data.seenHelp = value; }); },
  };
})();

if (typeof module !== 'undefined') module.exports = Store;
