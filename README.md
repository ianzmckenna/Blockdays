# Blockdays

A daily block puzzle for the browser, in 3D or 2D, inspired by the wooden perpetual calendar in [inspo.jpg](inspo.jpg). Fit all eight pieces on the calendar so that only today's month and day are left showing.

Double-click [public/index.html](public/index.html) to play. There is nothing to install or build.

Signing in doesn't work from a file, so to use accounts, serve the `public` folder and open it at `localhost`:

```sh
npx http-server public -c-1
```

Add `?date=2026-07-04` to the address to open a past date. Solves are saved in the browser, except [while signed out](#accounts). Unfinished puzzles aren't saved: they last until another date is opened, or the page is refreshed or closed.

Every solution for a date has a number, such as #047, which the results and the shared text show. The numbers come from the order of `listSolutions` in [public/js/puzzle.js](public/js/puzzle.js), so changing that order, or the order of the pieces, would change numbers that players have already shared. A test checks for that.

Drag or flick the opening screen to spin the board, in 3D. `SPIN` in [public/js/camera.js](public/js/camera.js) sets how that feels.

## Settings

The gear icon opens the settings: 3D or 2D, theme, reduced motion, and whether to show the timer and the hint button. They're kept in the browser, separately from progress, and aren't part of an account. The theme and reduced motion follow the device until they're changed. The board changes between 3D and 2D right away, behind the settings. Shift+2 and Shift+3 go to 2D and 3D from the keyboard, on any screen.

2D draws the same scene flat, with the images from the original. A browser that can't draw in 3D gets it too. That isn't saved, so the game is back in 3D once the browser can. `FLAT_INTRO` in [public/js/layout.js](public/js/layout.js) sets how its opening screen looks. Going from 3D to 2D, the player's view moves to straight above the board, where both look the same, and one fades into the other on the last part of the way. Going to 3D is the same backwards. With reduced motion, it changes at once.

Hints rule out the gold badge, so the first one in each game asks to be confirmed, on past dates too. It stops asking for a day that already has its star in the calendar.

The dark theme's piece colors are the `dark` ones in [public/js/puzzle.js](public/js/puzzle.js), and its board colors are `DARK_COLORS` in [public/js/shapes.js](public/js/shapes.js). In 2D, the pieces are images with those colors already in them.

Switching themes fades the colors, over the time set by `--fade` in [public/style.css](public/style.css). For a new color variable to fade too, give it an `@property` line and add it to the `transition-property` list there.

## Adjusting the light

Add `?lights` to the address, on your own computer, for controls over the sun, soft light and shadows. **Zoomed out** shows where the sun is, and lets you drag it. The sun keeps its place on the player's screen, whichever way the board is turned. Changes are kept in your browser only. To make them real, press **Copy settings** and paste over `LIGHTING` in [public/js/lighting.js](public/js/lighting.js). Shadows in 2D follow the sun's place too. The dark theme uses the same light, with shadows on the table made stronger by `DARK_SHADOWS`.

## Adjusting the opening screen

Add `?intro` to the address, on your own computer, for controls over the camera, the size and place of the picture, how high the pieces hover, and how everything moves. In **Hold still**, drag to move the camera and scroll to change the size. **What players see** moves as usual. The camera always fits the board and pieces to the screen first, so check a phone-sized window too. To try it on a phone on the same Wi-Fi, open your computer's network address there, such as `http://192.168.1.20:8080/?intro`. As with the light, changes are kept in your browser only. To make them real, press **Copy settings** and paste over `INTRO` in [public/js/layout.js](public/js/layout.js).

## Accounts

The person icon opens the profile: stats, and a calendar of past solves, with the solutions found for each day. The archive has the same calendar, but picking a day there plays its puzzle. While signed out, or until the account's history has loaded, the archive has the days solved in that tab. While signed out, the person icon opens a page to sign in with Google instead. In the calendar, which has a key under its question mark, solved days are pale yellow, or bright yellow if a solution had no hints. Tabs on top mean one was found on the day itself, and a star means a single solution was both. Each solution has a badge with the same looks, which says what it's for in a bubble when it's pressed, or is empty if the solution was found on another day with hints. The bars icon opens the statistics, which are only a placeholder for now with a button to the profile, or the same sign-in page while signed out. It uses the same Firebase project as the original Blockdays, so **solves made here while signed in are added to the real history, for good**. The rules for that data are in [firestore.rules](firestore.rules).

- The fastest solve without hints of a puzzle on its own day is saved with its time, as the day's result. It has to be a solution the player hadn't found before, in any year. Solves of past dates and repeated solutions don't count toward it.
- A solution first found with hints stays marked that way, even if it's found again without any.
- Each solution has the date it was solved on the player's device, which decides the badge. Finding it again shows the same badge in the results.
- Solves that used hints are saved with the number of hints. They only count as solutions found, not toward streaks or records.
- Saving solutions needs the [firestore.rules](firestore.rules) in this version, which are deployed separately: `firebase deploy --only firestore:rules`. They only accept boards that are in the [generated lists of solutions](#solution-history-data), so those have to be there first.
- Solves made while signed out are kept until the tab is closed. Signing in before then adds them to the account.
- When players share a browser, each solve only goes to the account it was made with, or else to the first one that signs in.
- The account's history is also kept in the browser, so the profile and the archive have it right away, even before the account can be reached. It loads in the background after signing in, for the current month, and after that only new results are read again. The solutions of a month are read once per visit, when a calendar shows it, along with the months on either side if they aren't in the browser yet. Solves that haven't been sent yet show there too.
- Signing out takes the account's solves and history out of the browser, and off the board. Any that haven't been sent yet wait there for that player to sign in again.
- Other web addresses have to be added in the Firebase Console, under Authentication > Settings > Authorized domains.

## Installing and playing offline

The site can be installed as an app, which [public/manifest.webmanifest](public/manifest.webmanifest) describes. After the first visit, it also opens without a connection, or with a very slow one, from the copy that [public/sw.js](public/sw.js) keeps in the browser. Otherwise, every file still comes from the site, so a new version shows right away. A new version only opens with a very slow connection once all of it has arrived, since it can't be mixed with the copy. The account connects by itself once it can be reached. A new file that the game needs has to be added to the list in sw.js, which a test checks. None of this works from a file, or from another computer's network address.

## Tests

The tests cover the puzzle, the rules, saved solves, the timer, playing in more than one tab, the account and what's sent to it, the profile, the 2D view and the animation to and from it, and the shadows, which are the ones from three.js, only faster. They need [Node.js](https://nodejs.org) 24 or newer, and nothing else installed. GitHub runs them with the version in [.node-version](.node-version) before every deploy:

```sh
npm test
```

## Lint rules

[ESLint](https://eslint.org) looks for likely mistakes in the scripts and styles, and keeps them easy to read. The rules are in [eslint.config.mjs](eslint.config.mjs), and GitHub checks them for every pull request. They need `npm install` once:

```sh
npm run lint
```

`npm run lint:fix` also fixes what it can, such as spacing.

The scripts share names instead of importing them, so that the game opens from a file. For a new file in [public/js](public/js), add the name it shares to `PAGE_GLOBALS` in eslint.config.mjs and to `parts` in [public/js/game.js](public/js/game.js).

## Files

- [public/js/puzzle.js](public/js/puzzle.js) - the calendar, the pieces, and the solver behind hints and solution counts.
- [public/js/shapes.js](public/js/shapes.js) - the 3D models from the original Blockdays: board, pieces, date tiles, and Reset Game key. They are built in code, so there are no model files.
- [public/js/scene.js](public/js/scene.js) - puts the scene together from the files below, once for 3D and once for 2D, runs the animation, and goes between the two.
- [public/js/layout.js](public/js/layout.js) - where everything belongs in the scene.
- [public/js/lighting.js](public/js/lighting.js) - the sun and soft light. 2D only has shadows, which fall away from the same sun.
- [public/js/paints.js](public/js/paints.js) - the colors of everything in the scene, in both themes, and fading between them.
- [public/js/rendering.js](public/js/rendering.js) - for 3D: light, shadows, and drawing. It has shaders of its own, which draw everything solid in one go.
- [public/js/camera.js](public/js/camera.js) - for 3D: the player's view, and spinning the opening screen.
- [public/js/flatRendering.js](public/js/flatRendering.js) - for 2D: drawing the images from the original, and their shadows.
- [public/js/flatCamera.js](public/js/flatCamera.js) - for 2D: the player's view.
- [public/js/motion.js](public/js/motion.js) - when and how the pieces move. The constants at the top change the feel.
- [public/js/resetKey.js](public/js/resetKey.js) - the Reset Game key.
- [public/js/crossing.js](public/js/crossing.js) - the animation between 3D and 2D.
- [public/js/settings.js](public/js/settings.js) - the player's settings. It loads first, so the page never appears in the wrong colors.
- [public/js/dates.js](public/js/dates.js) - dates as text, such as `2026-12-22`, and the number of each puzzle.
- [public/js/store.js](public/js/store.js) - saved solves, streaks, and found solutions.
- [public/js/account.js](public/js/account.js) - Google sign-in, and saving to and reading from the account.
- [public/js/savedHistory.js](public/js/savedHistory.js) - the account's history, as kept in the browser, and when more of it loads.
- [public/js/game.js](public/js/game.js) - starts the game and connects its parts. It has the state they share, the timer, and going between the opening screen and a puzzle.
- [public/js/rules.js](public/js/rules.js) - where pieces can go, and what a hint does.
- [public/js/moves.js](public/js/moves.js) - everything a player can do to the pieces.
- [public/js/hintPrompt.js](public/js/hintPrompt.js) - asking before a game's first hint.
- [public/js/input.js](public/js/input.js) - turns the pointer, the keyboard, and the buttons around the board into moves.
- [public/js/board.js](public/js/board.js) - flat pictures of a solved board, for the results, the profile, and the help.
- [public/js/dialogs.js](public/js/dialogs.js) - opening and closing dialogs, the help, and the settings.
- [public/js/results.js](public/js/results.js) - the results of a solved puzzle, and sharing them.
- [public/js/records.js](public/js/records.js) - what the account's records say about a day or a solution, such as its best time and its looks in the calendar.
- [public/js/bubbles.js](public/js/bubbles.js) - the bubbles that explain the calendar and the badges.
- [public/js/calendars.js](public/js/calendars.js) - the calendar that the profile and the archive share, and the archive.
- [public/js/dayStrip.js](public/js/dayStrip.js) - the strip of days that goes from one day's solutions to another's.
- [public/js/swipes.js](public/js/swipes.js) - swiping over the calendar, a day's stats or its solution, instead of pressing the arrows.
- [public/js/profile.js](public/js/profile.js) - the account screens: signing in, the profile with the solutions for each day, and the statistics.
- [public/js/profileMotion.js](public/js/profileMotion.js) - how the profile and the calendar move once they've loaded, when a day or the calendar's key opens and closes, and between months, days, and a day's solutions.
- [public/js/page.js](public/js/page.js) - small helpers for adding to the page and wording times.
- [public/sw.js](public/sw.js) - keeps a copy of the game for playing offline.
- [public/manifest.webmanifest](public/manifest.webmanifest) and [public/icons](public/icons) - the name, colors and icons of the installed app. Android cuts the `maskable` icon to its own shape.
- [public/robots.txt](public/robots.txt) and [public/sitemap.xml](public/sitemap.xml) - for search engines. The address they should list is `https://www.blockdays.net/`, as in the `canonical` link in [index.html](public/index.html).
- [test](test) - the automated tests.
- [testing](testing) - the stand-ins for the page and the account that the tests use, so they never reach a real one.
- [public/admin](public/admin) - the controls for the light and the opening screen. They aren't deployed.
- [public/pieces](public/pieces) - the piece images from the original, for 2D and for the pictures of boards, turned to match `PIECES` in puzzle.js, with a copy in the dark theme's colors.
- [public/fonts](public/fonts) - the title and label fonts from the original.
- [public/vendor/three.min.js](public/vendor/three.min.js) - three.js r187, wrapped as a plain script so that no server is needed.
- [public/preview.png](public/preview.png) - the picture shown when the site is shared as a link.

## Firebase Account Setup

1. In the Firebase Console for `blockdays-iwnl`, open Authentication and click Get started if Auth has not been initialized yet.
2. Enable Google as an Authentication provider.
3. Add the deployed domain and local test domains, such as `localhost` and `127.0.0.1`, under Authentication > Settings > Authorized domains.
4. Copy the web app config and paste it into `CONFIG` in [public/js/account.js](public/js/account.js).
5. Deploy the updated [firestore.rules](firestore.rules) before relying on saved player history.

## Solution history data

Solutions are stored as board strings: one character per cell, with rows separated by `/`. A digit is the id of the piece covering that cell (see `SAVED_IDS` in [account.js](public/js/account.js)), and `.` is a blocked date cell. Records saved before this format hold a `canonicalKey` instead, which [account.js](public/js/account.js) converts when reading.

Every solution of each recurring puzzle day is in a list of board strings, `boards`, in `puzzleSolutions/{MM-DD}`. The game doesn't read the lists, since it finds solutions itself, and clients aren't allowed to. They are for [firestore.rules](firestore.rules), which refuse any board that isn't in its day's list. **Without a day's list, nothing can be saved for that day**, so after changing the pieces, the calendar, or how boards are written, the lists have to be made again before deploying the rules. The script that made them is no longer kept.

Each signed-in player's distinct completed solutions are stored at `users/{userId}/solutions/{solutionId}`, where the id is the board string with `/` replaced by `~`. A board leaves its date's two cells blank, so no two days share an id, and the day is in `puzzleDayKey`. The existing `users/{userId}/dailyResults/{YYYY-MM-DD}` record is the fastest of the day's results for that calendar year. A discovery that used hints also has their number, as `hints`. Later replay attempts can add unique discoveries and can only replace that time on the day itself.

## Deploying to Firebase Hosting

The `Content-Security-Policy` in [firebase.json](firebase.json) lists the only places the site can load things from. Anything new from another address has to be added there, including another `authDomain` in [account.js](public/js/account.js), under `frame-src`. It only applies once deployed, and not with `http-server`.

This project is configured for Firebase Hosting. The repo already includes host config files: [firebase.json](firebase.json) and [.firebaserc](.firebaserc). There are two methods of deployment set up for this project:

### GitHub Actions (Recommended)

The repo includes actions to preview on PRs and deploy on merge:
   - [.github/workflows/firebase-hosting-pull-request.yml](.github/workflows/firebase-hosting-pull-request.yml)
   - [.github/workflows/firebase-hosting-merge.yml](.github/workflows/firebase-hosting-merge.yml)

Pushing a commit to the `main` branch will automatically update the deployed site with the commit, but not the Firestore rules. There are ways to deploy to preview links by deploying to separate branches in the repository. Please see [here](https://firebase.google.com/docs/hosting/github-integration) for more details.

This is the preferred method of deployment, as it synchronizes the versions between GitHub and Firebase.

### Firebase CLI (Special Use Cases)

If there is a reason to desync the Firebase version from the GitHub version, you may use the Firebase CLI to deploy the code that you have locally.

Follow these steps to connect your local environment and deploy:

1. Install Firebase CLI
   ```sh
   npm install -g firebase-tools
   ```

2. Login to Firebase
   ```sh
   firebase login
   ```

3. Select the project
     ```sh
     firebase use blockdays-iwnl
     ```

4. Confirm hosting config
   - `firebase.json` is already set to serve the `public` directory and rewrite unknown routes to `index.html`:
     see [firebase.json](firebase.json).

5. Deploy to hosting
   ```sh
   firebase deploy --only hosting
   ```
   Without `--only hosting`, this deploys the [firestore.rules](firestore.rules) in your checkout too, over the live ones.

6. Deploy the Firestore rules, only when they've changed
   ```sh
   firebase deploy --only firestore:rules
   ```

## Contributing

Ian McKenna
