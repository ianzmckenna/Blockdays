// Dates, which are written in two ways: a key such as '2026-12-22' for a date, and '12-22' for a day in any year.
const Dates = (() => {
  const pad = (n) => String(n).padStart(2, '0');
  const keyFor = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const dateFor = (key) => {
    const [year, month, day] = key.split('-').map(Number);
    return new Date(year, month - 1, day);
  };
  const today = () => keyFor(new Date());
  const shift = (key, days) => {
    const date = dateFor(key);
    date.setDate(date.getDate() + days);
    return keyFor(date);
  };
  // Whether a key is for a date that exists, unlike '2026-02-29'.
  const isReal = (key) => keyFor(dateFor(key)) === key;

  const dayOf = (key) => key.slice(5);
  // As Puzzle counts them: months from 0, and days from 1.
  function monthAndDay(dayKey) {
    const [month, day] = dayKey.split('-').map(Number);
    return { month: month - 1, day };
  }
  // Every day of a month, as in a leap year, to include February 29.
  function daysOf(month) {
    const count = new Date(2024, month + 1, 0).getDate();
    return Array.from({ length: count }, (_, i) => dayOf(keyFor(new Date(2024, month, i + 1))));
  }

  // The day that's this many days later, or earlier if it's negative. After December 31 comes January 1.
  const near = (dayKey, days) => dayOf(shift(`2024-${dayKey}`, days)); // a leap year, to include February 29

  // The puzzle's number, which is the same in any year: 1 to 365 for the days of a common year, or 366 for February 29.
  function numberFor(key) {
    const dayKey = dayOf(key);
    if (dayKey === '02-29') return 366;
    const sinceNewYear = dateFor(`2025-${dayKey}`) - dateFor('2025-01-01');
    return Math.round(sinceNewYear / 864e5) + 1; // rounded for changes of the clock
  }

  // Such as December 22, 2026.
  const textOf = (key) => dateFor(key).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  // Such as December 22.
  const dayTextOf = (key) => dateFor(key).toLocaleDateString('en-US', { month: 'long', day: 'numeric' });

  // Such as Dec 22, 2026.
  const shortTextOf = (key) => dateFor(key)
    .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  // Such as 8:14 AM.
  const clockOf = (date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .replace(/\s/, '\u00a0'); // Browsers have different spaces here.

  return {
    keyFor, dateFor, today, shift, isReal, dayOf, monthAndDay, daysOf, near, numberFor,
    textOf, dayTextOf, shortTextOf, clockOf,
  };
})();

if (typeof module !== 'undefined') module.exports = Dates;
