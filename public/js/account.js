// Google sign-in, and the history saved to a player's account.
//
// This uses the Firebase project of the original Blockdays, and has the history from there. firestore.rules never let
// records be deleted, and only let a day's result be changed, for a faster one:
//   users/{uid}/dailyResults/{2026-12-22} = the fastest solve on the day, without hints, with a solution new to them
//   users/{uid}/solutions/{board} = each different solution, of every day
//
// Solves wait in Store until they're uploaded, so none are lost while offline. While signed out, they only wait until
// the tab is closed. Each solve only goes to the account it was made with, or else to the first one that signs in.
const Account = (() => {
  const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';
  // The files, in the order they have to run, with their hashes. The browser refuses a file that doesn't match,
  // so another version needs new ones. For each file:
  //   curl -s https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js | openssl dgst -sha384 -binary | openssl base64 -A
  const SDK_FILES = {
    app: 'sha384-+qAK62g9QN3/svEPVxD7iHwif8nebCQV1sf/iTpd2MAi6+M44jT/dtvLhVKmWuwg',
    auth: 'sha384-K+SxO5bp1Ly6lZn4IFTEJfX5qYj0HF1mKtpUWL7YolF8aUpkBaOIiYnzqd8CGtcT',
    firestore: 'sha384-1D+psA9+eBh0sZb1dZzMtrc8jF+cpBwReO4zJHZjsV8DapiJu8UfYWk9i47mMDeo',
  };
  const CONFIG = {
    apiKey: 'AIzaSyD8vf03TFtULQHlWaFl_r8GiRGM0BF4q-s', // Identifies the project. It isn't a secret.
    authDomain: 'www.blockdays.net', // The site's own domain, which Google's sign-in screen shows.
    projectId: 'blockdays-iwnl',
    appId: '1:820219952354:web:4e745073c8a0157ae232bb',
  };

  // Google sign-in doesn't work on a page opened straight from a file.
  const supported = location.protocol.startsWith('http');
  let state = supported ? 'loading' : 'unsupported'; // then 'ready' or 'failed'
  let auth;
  let db;
  let user = null;

  const listeners = [];
  const changed = () => listeners.forEach((listener) => listener());

  // Where an account's records are.
  const resultsOf = (uid) => db.collection('users').doc(uid).collection('dailyResults');
  // A board leaves its date's two squares empty, so no two days share one.
  const solutionsOf = (uid) => db.collection('users').doc(uid).collection('solutions');

  // --- Boards -------------------------------------------------------------------
  // Saved boards have one character per square, with rows split by "/". Pieces are numbered as in the original, which
  // has them in a different order.
  const SAVED_IDS = [0, 4, 2, 1, 3, 5, 6, 7];
  const toRows = (cells) => {
    let start = 0;
    return Puzzle.ROW_LENGTHS.map((length) => {
      start += length;
      return cells.slice(start - length, start).join('');
    }).join('/');
  };
  // `owner` has the piece on each square, or "." for the two date squares.
  const toBoard = (owner) => toRows(owner.map((piece) => SAVED_IDS[piece] ?? '.'));

  // The piece on each square, as in Puzzle.listSolutions, from a saved board.
  const ownersOf = (board) => [...board.replaceAll('/', '')]
    .map((id) => (id === '.' ? id : SAVED_IDS.indexOf(Number(id)))).join('');

  // The oldest records list where each piece is, like "0@x,y|11/11/11;1@x,y|...".
  function boardOf({ board, canonicalKey, solution }) {
    if (board) return board;
    const placements = canonicalKey ?? solution?.canonicalKey;
    if (!placements) return null;
    const rows = Puzzle.ROW_LENGTHS.map((length) => Array(length).fill('.'));
    for (const placement of placements.split(';')) {
      const match = placement.match(/^([0-7])@(\d),(\d)\|([01/]+)$/);
      if (!match) return null;
      const [, piece, left, top, shape] = match;
      for (const [y, line] of shape.split('/').entries()) {
        for (const [x, filled] of [...line].entries()) {
          if (filled !== '1') continue;
          const row = rows[Number(top) + y];
          const col = Number(left) + x;
          if (!row || col >= row.length) return null;
          row[col] = piece;
        }
      }
    }
    return toRows(rows.flat());
  }

  // --- Saving -------------------------------------------------------------------
  // How saving went for each date: { state, daily }
  //   state = 'saving', 'saved', 'known' (already in the account), or 'failed'
  //   daily = whether it is the day's result, or just a solution. Until it's sent, whether it may be.
  const statuses = new Map();
  const sentDays = []; // the day of each solve that was sent since the page opened, such as '12-22'

  const isFor = (uid) => (solve) => !solve.uid || solve.uid === uid;

  function status(key) {
    if (!supported) return null;
    if (statuses.has(key)) return statuses.get(key);
    const waiting = Store.pending().filter((solve) => solve.key === key && (!user || isFor(user.uid)(solve)));
    return waiting.length ? { state: user ? 'saving' : 'waiting', daily: waiting.some((solve) => solve.daily) } : null;
  }

  // `daily` marks a solve of a puzzle without hints, made on its own day. `time` is in seconds, and
  // `on` is the date it was solved.
  function record({ key, owner, time, hints, on, daily }) {
    if (!supported) return;
    Store.queue({
      key, daily,
      ...(user && { uid: user.uid }),
      board: toBoard(owner),
      durationMs: Math.round(time * 1000),
      hints: Math.min(hints, 999), // the most that firestore.rules allows
      solvedOn: on,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
    });
    if (user) statuses.set(key, { state: 'saving', daily });
    sync();
  }

  // Resolves to whether the account has this very solve, and not an earlier one. A solve that's sent again may
  // have been partly saved the last time.
  async function addOnce(ref, solve) {
    const saved = await ref.get();
    if (saved.exists) return saved.data().board === solve.board && saved.data().durationMs === solve.durationMs;
    await ref.set({ ...solve, completedAt: firebase.firestore.FieldValue.serverTimestamp() });
    return true;
  }

  const FIRST_YEAR = 2025; // the first with results, as in firestore.rules
  // Saves a solve as the day's result if its solution is new to the player and no result for the day is as fast.
  // Resolves to whether this solve is the result, which it may be already if it's being sent again.
  async function saveResult(uid, solutionRef, result) {
    const { dateKey } = result;
    const ref = resultsOf(uid).doc(dateKey);
    const saved = await ref.get();
    const previous = saved.exists ? saved.data() : null;
    if (previous?.board === result.board && previous.durationMs === result.durationMs) return true;
    if ((await solutionRef.get()).exists || (previous && !(result.durationMs < previous.durationMs))) return false;
    // Some old solutions only have a result.
    const earlier = [];
    for (let year = FIRST_YEAR; year < Number(dateKey.slice(0, 4)); year++) {
      earlier.push(resultsOf(uid).doc(`${year}-${Dates.dayOf(dateKey)}`).get());
    }
    const results = [saved, ...await Promise.all(earlier)].filter(({ exists }) => exists);
    if (results.some((other) => boardOf(other.data()) === result.board)) return false;
    await ref.set({ ...result, completedAt: firebase.firestore.FieldValue.serverTimestamp() });
    return true;
  }

  // Resolves to whether the solve is the day's result, and whether it's a new solution. The result is saved first,
  // since it takes the solution not being there yet.
  async function upload(uid, { key, board, durationMs, hints, solvedOn, timezone, daily }) {
    const puzzleDayKey = Dates.dayOf(key);
    const { month, day } = Dates.monthAndDay(puzzleDayKey);
    const solutionRef = solutionsOf(uid).doc(board.replaceAll('/', '~'));
    const isResult = Boolean(daily) && await saveResult(uid, solutionRef,
      { dateKey: key, durationMs, puzzleMonth: month + 1, puzzleDay: day, timezone, board });
    const isDiscovery = await addOnce(solutionRef,
      { puzzleDayKey, board, dateKey: key, durationMs, ...(hints && { hints }), ...(solvedOn && { solvedOn }) });
    return { isResult, isDiscovery };
  }

  // Solves that couldn't be sent are tried again, less and less often, and when the connection is back.
  const SOONEST = 5000; // in ms
  const LATEST = 300000;
  let retryIn = SOONEST;
  let retry;

  async function uploadPending() {
    clearTimeout(retry);
    const uid = user?.uid;
    if (!uid) return;
    const failed = new Set(); // the solutions that couldn't be sent
    for (const solve of Store.pending().filter(isFor(uid))) {
      const id = `${Dates.dayOf(solve.key)}/${solve.board}`;
      let outcome = { state: 'failed', daily: solve.daily };
      if (failed.has(id)) { // The earlier solve has to be saved first, since it may have had hints.
        statuses.set(solve.key, outcome);
        continue;
      }
      try {
        const { isResult, isDiscovery } = await upload(uid, solve);
        outcome = { state: isResult || isDiscovery ? 'saved' : 'known', daily: isResult };
        Store.unqueue(solve);
        sentDays.push(Dates.dayOf(solve.key));
      } catch (error) {
        console.warn('Couldn’t save a solve to the account:', error);
        failed.add(id);
      }
      if (user?.uid !== uid) return;
      statuses.set(solve.key, outcome);
    }
    if (failed.size) retry = setTimeout(sync, retryIn);
    retryIn = failed.size ? Math.min(retryIn * 2, LATEST) : SOONEST;
  }
  // One upload at a time, so nothing is sent twice.
  let uploads = Promise.resolve();
  function sync() {
    changed();
    uploads = uploads.then(uploadPending).then(changed);
  }

  // --- Reading ------------------------------------------------------------------
  // From the server, because without a connection the default is to say there's nothing.
  // What's still on its way there is left out, since it may be refused.
  const readAll = async (query) => (await query.get({ source: 'server' })).docs
    .filter((doc) => !doc.metadata.hasPendingWrites)
    .map((doc) => recordOf(doc.id, doc.data()));
  // Only what the page uses, in a form that can be kept as text. `completedAt` is in ms.
  const recordOf = (id, data) => {
    const { puzzleDayKey, dateKey, durationMs, hints, solvedOn, completedAt } = data;
    const savedAt = completedAt?.toMillis?.() ?? null;
    return { id, puzzleDayKey, dateKey, durationMs, hints, solvedOn, board: boardOf(data), completedAt: savedAt };
  };
  // `since` leaves out the results saved before that time, in ms. The rules make that the server's time.
  const results = (since) => readAll(since
    ? resultsOf(user.uid).where('completedAt', '>=', new Date(since)).orderBy('completedAt')
    : resultsOf(user.uid).orderBy('dateKey'));
  // The solutions of the days from `first` to `last`, such as '12-01' to '12-31'.
  const solutions = (first, last = first) => readAll(solutionsOf(user.uid)
    .where('puzzleDayKey', '>=', first).where('puzzleDayKey', '<=', last));

  // --- Signing in ---------------------------------------------------------------
  // Resolves to a message if it didn't work.
  async function signIn() {
    try {
      await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
      return '';
    } catch (error) {
      console.warn('Sign-in failed:', error);
      return {
        'auth/popup-closed-by-user': 'Google sign-in was closed before it finished.',
        'auth/cancelled-popup-request': '',
        'auth/popup-blocked': 'The browser blocked the Google sign-in window.',
        'auth/unauthorized-domain': `Sign-in isn’t set up for ${location.hostname}.`,
        'auth/network-request-failed': 'Couldn’t reach Google. Check your connection.',
      }[error.code] ?? 'Google sign-in didn’t work. Try again.';
    }
  }
  const signOut = () => auth.signOut();

  const loadScript = ([name, hash]) => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${SDK}firebase-${name}-compat.js`;
    script.integrity = hash;
    script.crossOrigin = 'anonymous'; // Hashes are only checked with this.
    script.async = false; // They have to run in order.
    script.onload = resolve;
    script.onerror = () => {
      script.remove(); // It's added again for the next try.
      reject(new Error(`Couldn’t load ${script.src}`));
    };
    document.head.append(script);
  });

  // If it doesn't work, it's tried again, less and less often, and when the connection is back. The state stays
  // 'failed' until it works, so that nothing on the page goes back and forth.
  let connectIn = SOONEST;
  let reconnect;
  let isConnecting = false;

  async function connect() {
    if (isConnecting) return;
    isConnecting = true;
    clearTimeout(reconnect);
    try {
      await Promise.all(Object.entries(SDK_FILES).map(loadScript));
      firebase.initializeApp(CONFIG);
      auth = firebase.auth();
      db = firebase.firestore();
      auth.onAuthStateChanged((nextUser) => {
        state = 'ready';
        user = nextUser;
        Store.setSignedOut(!user, user?.uid);
        statuses.clear();
        sync();
      });
    } catch (error) {
      console.warn('Accounts are unavailable:', error);
      reconnect = setTimeout(connect, connectIn);
      connectIn = Math.min(connectIn * 2, LATEST);
      if (state !== 'failed') {
        state = 'failed';
        changed();
      }
    }
    isConnecting = false;
  }
  // Let the game appear first.
  if (supported) addEventListener('load', connect);
  addEventListener('online', () => {
    if (user) sync();
    connectIn = SOONEST; // also for a try that's still going on
    if (state === 'failed') connect();
  });

  return {
    record, status, results, solutions, ownersOf, signIn, signOut,
    onChange: (listener) => listeners.push(listener),
    get state() { return state; },
    get user() { return user; },
    // Until it's connected, a player who was signed in the last time most likely still is.
    get isSignedIn() { return Boolean(user) || (state === 'loading' && Store.signedOut === false); },
    get sentDays() { return sentDays; },
  };
})();
