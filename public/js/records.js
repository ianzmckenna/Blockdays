// What the records of a player's solves say, and how they make a day of the calendar look.
//
// They come from the account, or from Store while signed out. Each has the `dateKey` of its puzzle, and most have
// `solvedOn`, `hints`, `durationMs`, `board`, and `completedAt`, which is in ms. The account only has results for
// puzzles solved on their own day, without hints.
const Records = (() => {
  const onDay = (records, dayKey) => records.filter((record) => Dates.dayOf(record.dateKey) === dayKey);

  // When a record was saved, or null if that isn't known, or it's still to be sent: see noteUnsent in savedHistory.js.
  function savedAt({ completedAt }) {
    const saved = new Date(completedAt ?? NaN);
    return Number.isNaN(saved.getTime()) ? null : saved;
  }
  // Older solutions only have the time they were saved.
  function solvedOn(record) {
    const saved = savedAt(record);
    return record.solvedOn ?? (saved && Dates.keyFor(saved));
  }
  const isOnTime = (record) => solvedOn(record) === record.dateKey;
  // Whether a solution was ever found on the day itself. `found` and `wins` are its records and its results.
  const wasOnTime = (found, wins) => wins.length > 0 || found.some(isOnTime);

  // When a puzzle was solved: the date's key, and the moment, if that's known. Records only have the moment they were
  // saved, which can be on a later date if the player was offline or signed out. Results, which don't have `solvedOn`,
  // are always from the puzzle's own date.
  function whenSolved(record, isResult) {
    const saved = savedAt(record);
    const on = isResult ? record.dateKey : solvedOn(record);
    return { on, at: saved && Dates.keyFor(saved) === on ? saved : null };
  }

  // In seconds, or null if none of them has a time.
  function bestTime(records) {
    const times = records.map((record) => record.durationMs / 1000).filter((time) => time > 0);
    return times.length ? Math.min(...times) : null;
  }

  // --- Looks --------------------------------------------------------------------------------
  // How a day looks once it's solved, as classes: 'beaten', with 'hintless' and 'on-time' for each that any solution
  // was, and 'starred' if one was both. A solution's badge has the same looks.
  const STARRED = 'beaten hintless on-time starred';
  const LOOK_TEXTS = {
    '': 'solved on another day with hints', // for a badge; an unsolved day has no text
    'beaten': 'solved',
    'beaten hintless': 'solved without hints',
    'beaten on-time': 'solved on the day',
    'beaten hintless on-time': 'solved on the day, and without hints',
    [STARRED]: 'solved on the day without hints',
  };

  // The same as the key in index.html has them, for the bubbles of the badges. An empty badge has none.
  const KEY_TEXTS = {
    'beaten hintless': 'Solved without hints',
    'beaten on-time': 'Solved on the day',
    [STARRED]: 'On the day without hints',
  };

  // `records` are the day's solutions, and `hasResult` is whether it also has a result.
  function lookOfDay(records, hasResult) {
    if (hasResult || records.some((record) => !record.hints && isOnTime(record))) return STARRED;
    if (!records.length) return '';
    const looks = ['beaten'];
    if (records.some((record) => !record.hints)) looks.push('hintless');
    if (records.some(isOnTime)) looks.push('on-time');
    return looks.join(' ');
  }

  // Unlike a day, a badge stays empty with hints on another day.
  function lookOfSolution(hints, onTime) {
    if (hints) return onTime ? 'beaten on-time' : '';
    return onTime ? STARRED : 'beaten hintless';
  }

  return { onDay, isOnTime, wasOnTime, whenSolved, bestTime, LOOK_TEXTS, KEY_TEXTS, lookOfDay, lookOfSolution };
})();

if (typeof module !== 'undefined') module.exports = Records;
