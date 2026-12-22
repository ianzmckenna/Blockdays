// Progress, results, and streaks, kept in this browser.
//
// days['2026-12-22'] = { pieces, order, elapsed, hints, done, first }
//   first = { time, hints, on } for the first time that date was solved
// found['12-22'] = the different solutions found for that date, in any year
// pending = solves that still have to be saved to an account (see account.js)
const Store = (() => {
  const KEY = 'save-the-date';
  let data = { days: {}, found: {}, pending: [], seenHelp: false };
  try {
    data = { ...data, ...JSON.parse(localStorage.getItem(KEY)) };
  } catch { /* Nothing saved yet, or storage is off. */ }

  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* Play on without saving. */ }
  };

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
    const solved = Object.entries(data.days).filter(([, day]) => day.first);
    const onTime = new Set(solved.filter(([key, day]) => day.first.on === key).map(([key]) => key));
    const times = solved.filter(([, day]) => !day.first.hints).map(([, day]) => day.first.time);
    return { solved: solved.length, ...streaks(onTime), best: times.length ? Math.min(...times) : null };
  }

  function addSolution(key, solution) {
    const list = (data.found[key.slice(5)] ??= []);
    const isNew = !list.includes(solution);
    if (isNew) list.push(solution);
    return { isNew, count: list.length };
  }

  const sameSolve = (a, b) => a.key === b.key && a.board === b.board;
  function queue(solve) {
    if (data.pending.some((other) => sameSolve(other, solve))) return;
    data.pending.push(solve);
    save();
  }
  function unqueue(solve) {
    data.pending = data.pending.filter((other) => !sameSolve(other, solve));
    save();
  }

  return {
    keyFor, dateFor, today, shift, streaks, stats, addSolution, save, queue, unqueue,
    pending: () => [...data.pending],
    day: (key) => data.days[key],
    setDay: (key, day) => { data.days[key] = day; save(); },
    foundCount: (key) => data.found[key.slice(5)]?.length ?? 0,
    get seenHelp() { return data.seenHelp; },
    set seenHelp(value) { data.seenHelp = value; save(); },
  };
})();
