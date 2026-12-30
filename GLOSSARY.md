# Glossary

What to call things on the front end: first the terms that apply everywhere, then each screen, then each dialog.

Every term has one name, taken from the code. **Other names** lists everything else the code, its comments, the README and the text on the page call it, so a long list means the term has drifted. Names in quotes are words from comments or text. [Words with several meanings](#words-with-several-meanings) has the opposite problem: one name for different things.

- [High-level terms](#high-level-terms)
- Screens: [Intro](#intro), [Play](#play), [Solved](#solved)
- Dialogs: [Shared parts](#shared-parts), [Help](#help), [Hint prompt](#hint-prompt), [Results](#results), [Statistics](#statistics), [Login](#login), [Profile](#profile), [Archive](#archive), [Settings](#settings)
- [Admin panels](#admin-panels)
- [Words with several meanings](#words-with-several-meanings)

## High-level terms

### The game

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Puzzle** | What there is to solve for one date. | `Puzzle` | `game`, `day` |
| **Game** | One go at a puzzle: where the pieces are, the time and the hints. | `state.game`, `Rules.blank` | `Store.day`, `setDay`, "unfinished puzzle", "new attempt" |
| **Date** | A day in one year, such as `2026-12-22`. | `state.key`, `dateKey` | `key`, "day" |
| **Day** | A day in any year, such as `12-22`. | `dayKey` | `puzzleDayKey`, `profileDay`, `data-day`, "date" ("Found for this date") |
| **Board** | The calendar that the pieces go on. | `buildBoardGeometry` | "the calendar", "calendar board", "tray" |
| **Square** | One of the board's 43 places: 12 months and 31 days. | `Puzzle.squares` | `cell`, `cells`, `cellLabel` |
| **Piece** | One of the eight blocks. | `PIECES` | `actor` (a piece or a date tile that moves), `shapes` |
| **Date tiles** | The two dark tiles that cover the date being played. | `tiles`, `.date-tile` | `dateSquares`, `buildBlockedGeometry`, "blocked date", "blocked squares" |
| **Solution** | An arrangement of all eight pieces that solves a day. | `listSolutions`, `solutions` | `owners`, `owner`, `board`, `found`, `discoveries`, `answer` |
| **Solve** | One time that a player finished a puzzle. | `addSolve`, `pending` | `record`, `first`, "completion", "attempts" |
| **Result** | The account's record of a player's fastest solve of a puzzle on its own day, without hints, with a solution that was new to them. | `dailyResults`, `Account.results` | `daily`, `wins`, "the day's result" |
| **History** | Everything an account has saved, and the browser's copy of it. | `SavedHistory` | "past solves", "player history" |
| **Hint** | Places a piece, or points out one in the way. | `#hint`, `Rules.hint` | — |
| **Player** | Whoever is playing, signed in or not. | `.player` | `user`, `uid` |

### The page

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Screen** | What fills the window: the intro, play or solved. | `view.mode` | "page" |
| **Dialog** | A box that opens over a screen. | `dialog`, `createDialogs` | "page" ("a page to sign in"), "screens" ("the account screens") |
| **Scene** | The board, the pieces and the table, in 3D or 2D. | `#scene`, `createScene` | `canvas`, `view`, "the picture", "Puzzle board" |
| **2D** | The scene drawn flat, with the images from the original. | `Settings.flat`, `.flat`, `#flat-scene` | "flat", `view: '2d'` |
| **Picture** | One way to draw the scene: 3D or 2D. Only one shows at a time, except during a crossing. | `createPicture`, `pictureFor` | — |
| **Crossing** | The animation from 3D to 2D or back. | `createCrossing`, `cross` | "one turns into the other" |
| **Table** | The surface under the board, which only shows shadows. | `TABLE`, `fitTable` | — |
| **Wide screen** | A window at least 560px wide and at least 5:4. | `WIDE` | "on wide screens" |
| **Beside** | The layout on a wide screen: the splash or the pieces are to the left of the board. | `BESIDE` | `isBeside`, "on its left" |
| **Below** | The layout on any other screen: the splash or the pieces are under the board. | `BELOW` | "under it" |
| **Dark theme** | The dark colors. | `Settings.dark`, `.dark` | `darkness`, `DARK_COLORS` |
| **Calm** | The setting that stops things from moving. | `Settings.calm`, `.calm` | "reduced motion", "Reduce motion" |

The code never says "landscape" or "widescreen". A phone on its side usually counts as a wide screen, but a nearly square window doesn't, even though it's landscape.

## Screens

### Intro

The first screen: the pieces hover over the board, and the splash is beside or below it.

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Intro** | The whole screen. | `body.intro`, `INTRO`, `showIntro`, mode `'intro'` | "opening screen" (most comments, the README and the name button) |
| **Splash** | The text and buttons, without the scene. | `#splash` | "the title", `--title` |
| **Title** | The big "Blockdays". | `#splash h1` | — |
| **Tagline** | "Block out everything but today." | `.tagline` | — |
| **Play button** | Says Play, Continue or Admire. | `#play` | — |
| **Archive button** | Opens the archive. | `#splash-archive` | — |
| **Splash date** | The date to play. | `#splash-date` | — |
| **Puzzle number** | The day of the year, such as No. 356, not counting February 29, which is No. 366. | `#splash-number` | `Dates.numberFor` |
| **June 31** | How the pieces over the board are arranged: for a date that doesn't exist, so they never give one away. A new game starts with them turned the same way. | `JUNE_31` | — |
| **Sway** | The board slowly turning by itself. In 2D, it only turns a little, and the pieces don't turn along. | `swayAngle`, `swayed` | `liveliness`, `lively` |
| **Bob** | The pieces going up and down, one after another. In 2D, each one turns a little too. | `bobHeight`, `bobbed`, `turnAngle` | "hovering" |
| **Spin** | The player turning the board, by a drag or a flick, in 3D. | `SPIN`, `spinBy` | `flickSpin`, `yaw`, "turned the opening screen" |

### Play

The screen for playing, with the header on top.

**Header**

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Header** | The bar along the top. The intro doesn't show it. | `header` | — |
| **Heading** | The left of the header: the name and the date. | `.heading` | — |
| **Name** | "Blockdays", which goes back to the intro. | `.name`, `#go-back` | "Back" |
| **Header date** | The date being played. | `#date` | — |
| **Timer** | The time so far. | `#timer` | `elapsed`, `time`, `durationMs`, `clockText`, "the clock" |
| **Nav** | The four buttons on the right: Statistics, Profile, Settings and How to play. | `nav`, `#open-stats`, `#open-profile`, `#open-settings`, `#open-help` | `.icon`, "bars icon", "person icon", "gear icon" |

Up to 700px wide, the header is tighter, with the date under the name. The code has no name for that, and it's separate from beside and below.

**Pieces**

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Selected** | The piece that the tools are for. | `state.selected` | `activePiece`, `pick`, "the one taking its place" |
| **Stage** | Where the selected piece lies at full size, off the board. | spot `'stage'` | "ready to play" |
| **Row** | The small pieces waiting under the stage. A piece dragged onto one of them trades places with it, and so does the piece on the stage when one of them is picked. | `ROW`, spot `'row'`, `game.row` (their order), `putInRow` | `waiting`, `line`, "lined up" |
| **Held** | Over the board but not placed, by either of the next two. | spot `'held'`, `heldAt` | `overBoard`, `HELD_Z`, "hovering", "floats" |
| **Dragged** | Held with a mouse or finger. | `state.drag`, `body.dragging` | `lifted`, `lift` |
| **Carried** | Held with the keyboard. | `state.carried`, `carry` | `toggleHover`, "Lift" (in the help) |
| **Placed** | On its squares on the board. | `put`, `placedPieces`, spot `'board'` | `place`, "land" |
| **Ghost** | The outline that shows where a held piece would land. | `showGhost` | `footprint`, `buildFootprintGeometry` |
| **Turn** | Rotating a piece a quarter turn. | `turnLeft`, `turnRight`, `#turn-left`, `#turn-right` | `reorient`, "Rotate" (in the help), "Rotate left", "Rotate right" |
| **Flip sideways** | Turning a piece over, left to right. | `flipSideways`, `#flip-sideways` | "Flip" (in the help), "flip it left or right" |
| **Flip over** | Turning a piece over, top to bottom. | `flipOver`, `#flip-over` | "Flip" (in the help), "Flip upside down", "flip it forward or backward" |
| **Shake** | A piece or date tile showing that it's in the way. | `shake`, `shakeBlockers` | `nudge`, `blockers`, `blame` |

**Controls**

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Tools** | The five round buttons under the row, with the hint in the middle. | `.tools.playing`, `.tool` | `TURNS` (without the hint), "round buttons", "buttons around the board" |
| **Reset key** | The red Reset Game key on the table. | `createResetKey`, `KEY`, `#reset` | `resetGame`, "red key", "Reset Game key" |
| **Footer** | Can't be seen. It only keeps the scene off the edges of the screen. | `footer` | — |

### Solved

The play screen once the puzzle is solved: the pieces lock, and the board moves to the middle.

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Solved** | The screen itself. | mode `'solved'`, `solvedArea` | `body.done`, `finish` |
| **Celebrate** | The pieces and date tiles jumping, before the results open. | `celebrate` | "ripple", `kick` |
| **See results** | The button under the board. | `#open-results`, `.tools.solved` | `resultsAt`, `resultsSpot` |

## Dialogs

### Shared parts

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Title** | The heading of a dialog. | `dialog h2`, `#results-title` | — |
| **Close button** | The X in the corner. | `.close` | — |
| **Lead** | The large text under the title. | `.lead` | — |
| **Caption** | Small gray text. | `.caption` | `note` |
| **Pill** | A text button. The black kind is **solid**. | `.pill`, `.pill.solid` | — |
| **Shading** | What dims the screen behind a dialog. | `body::after` | "backdrop" |
| **Board picture** | A flat drawing of a solved board. | `Board.draw`, `.board` | "flat pictures", "a picture of a solved board" |

### Help

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Help** | The How To Play dialog. | `#help`, `seenHelp` | "How To Play", "How to play" |
| **Example** | The picture at the top: a solved January 1, or July 1 on January 1, with the red piece being dragged into place. | `#example`, `drawExample` | — |
| **Example board** | The board picture in it. January 1's is solution #001. | `#example-board` | — |
| **Example calendar** | The empty board under the example's pieces, with every month and day. | `#example-calendar` | "The calendar" |
| **Pointer** | The arrow that drags the red piece in, or a finger on touchscreens. | `.pointer` | `.cursor`, `.finger` |
| **Turns** | The pictures of the tools under Rotate, Flip and Hint, with their keys. | `.turns` | "Pictures of the buttons" |
| **Shortcuts** | The rest of the keyboard keys: Pick a piece, Lift, Move, Place, Reset, and 2D or 3D. Touchscreens don't show any keys. | `.shortcuts` | `.keys`, `#keys` (all the keys, for screen readers) |

### Hint prompt

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Hint prompt** | The bubble over the hint button that asks before a game's first hint. Unlike other dialogs, it has no shading, and the timer goes on. | `#hint-prompt`, `createHintPrompt` | "bubble" |
| **Prompt badge** | The badge that the game can still earn: `starred` today, and `hintless` on a past date. | `#hint-prompt-badge` | "gold badge" |

### Results

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Results** | The Solved! dialog. | `#results`, `createResults` | — |
| **Solve block** | The board picture, the solution number and its badge. | `.solve`, `#results-board`, `#results-badge` | — |
| **Found cards** | The time with its hints, and how many solutions were found. The day page has them too, with the best time. | `.found-cards`, `#results-solution-time`, `#results-solution-hints` | `.stat-cards` |
| **Solution number** | Such as #047. | `#results-solution-number`, `solutionLabel` | `number` |
| **Order** | The colors of the pieces, in the order they were placed. | `#order`, `game.order` | `swatch` |
| **Found** | How many of a day's solutions the player has found. | `#results-found`, `foundCount` | `foundFor`, "counts" |
| **Found bar** | The yellow bar under it. | `.found-bar`, `#results-found-bar` | `#day-found-bar` (on the day page) |
| **Saving** | Whether the solve reached the account, and Save with Google. | `#saving`, `drawSaving` | `status` |
| **Countdown** | The time until the next puzzle. | `#results-countdown` | `untilTomorrow` |

### Statistics

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Statistics** | The dialog, only a placeholder for now. | `#stats`, `openStats` | "leaderboard" (what it's going to have) |
| **Bars** | The picture of blocks. | `.stats-bars` | — |

### Login

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Login** | The Sign In dialog, in place of the profile and statistics while signed out. | `#login`, `openLogin` | "Sign In", "a page to sign in", "sign-in page" |
| **Login days** | The picture of three days. | `.login-days` | "a few pages of the calendar" |

### Profile

The profile shows either the **profile main** or the **day page**. Both are the same dialog.

**Profile main**

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Profile main** | Everything except the day page. | `.profile-main` | "the profile", "the rest of the profile" |
| **Player row** | The player's name, their email and Sign out. | `.player`, `#player-name`, `#player-status` | — |
| **Stats** | The four **stat cards** at the top: Solved, Current streak, Best time and Best streak. Each label is beside its number, or they're all under them if one doesn't fit. | `#profile-stats`, `.stat-cards`, `.stacked` | `drawFigures`, "the figures", "The numbers at the top of the profile" |

**Calendar**, which the archive shares

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Calendar** | The days of one month, with the pager and the key. | `#calendar`, `createCalendar` | — |
| **Pager** | The month's name, with an arrow on either side. | `.pager`, `#calendar-back`, `#calendar-next` | `.month-title`, `#calendar-month-name`, `turnMonth`, `turnTo` |
| **Month** | The grid of days. | `.month`, `#calendar-grid`, `drawMonth` | `grid` |
| **Day**, or **day cell** | One day in the grid. | `#calendar-grid button` | "day buttons", "the cell", "calendar page" |
| **Today** | The day with its number in a circle. | `.today`, `Dates.today` | "today's circle" |
| **Playing** | The day with a border, whose puzzle is open. | `.playing` | "the day being played" |
| **Today button** | Goes to today's month. It's only there in other months. | `#go-today`, `goToToday` | "Go to today" |
| **Key** | The bubble that explains today, playing and the days' looks. | `#month-key`, `createBubble` | `#month-looks`, `.mark` (today and playing), "bubble" |
| **Key button** | The question mark that opens it. | `#key-open` | "question mark" |
| **Note** | The line under the days. | `#calendar-note` | — |
| **Wave** | The shimmer over the days and stats while they load, here and on the day page. | `wave`, `.loading` | `isWaiting`, "blank" |

**Day page**, which opens when a day is picked

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Day page** | Everything about the picked day. | `#profile-day`, `.on-day`, `openDay` | "the day's page", "A day in the profile", `turnPage` |
| **Picked day** | The day it's about. In the calendar, it looks like the others. | `profileDay` | `.current`, "the day that was open" |
| **Back button** | Goes back to profile main. | `#day-back` | — |
| **Day title** | The picked day's month. Screen readers get the day too. | `#day-title` | — |
| **Day strip** | The picked day, a bit bigger, with the days around it on either side. The outermost ones fade out. As in the calendar, the day being played has a border, and today's number is in a circle. | `#day-strip`, `createDayStrip` | "strip of days" |
| **Day arrows** | Go to the day before or after, from right above the solution's arrows. | `#day-previous`, `#day-next`, `turnDay` | — |
| **Pull** | Dragging the strip along, to the day that ends up in the middle. | `pullStrip`, `--pulled` | "swipe" |
| **Day cards** | Best time, which leaves out solves with hints, and how many of the day's solutions were found, with the found bar. They're the results' found cards. | `.found-cards`, `#day-best`, `#day-found` | `.stat-cards` |
| **Day solution** | One solution at a time, with arrows on either side. | `#day-solution`, `turnSolution` | `shown` |
| **Day picture** | Its board picture and the arrows. | `.day-picture`, `#day-board` | — |
| **Solution label** | The solution number and its badge, above the picture. | `#day-solution-label`, `#day-solution-number` | — |
| **Badge** | The square beside its number, and under it in the results, with the looks of a day. It's empty for a solution found with hints on another day. | `#day-badge`, `#results-badge`, `drawBadge`, `Records.lookOfSolution` | — |
| **Badge bubble** | Says what the badge is for, once it's pressed. An empty badge has none. | `#day-bubble`, `#results-bubble`, `createBadge`, `Records.KEY_TEXTS` | "bubble" |
| **Solution time** | How long the solution took, with its hints, under the picture. | `#day-solution-time`, `#day-solution-hints` | — |
| **Solved date** | When the solution was first solved. The time is when it was saved, and it's left out if that was on a later date. | `#day-solution-date`, `#day-solution-solved-at`, `Records.whenSolved` | — |
| **Day outline** | The board's outer and inner walls in dots, in place of the day solution while there's none to show. "No solutions yet" is above it, and what's going on is under it. | `#day-outline`, `#day-empty` | "no solutions", "empty state" |
| **Day blank** | Gray shapes in place of the day solution until it has loaded, with the wave passing over them. | `#day-blank` | "blank" |
| **Dots** | Which solution is on show. | `#day-dots` | Words, such as 2 of 9, for more than `MOST_DOTS` |
| **Swipe** | Moving a finger sideways over the calendar, the day cards or the day solution. It's the same as pressing an arrow beside the month's name, a day arrow, or an arrow beside the picture. | `listenForSwipes` | — |

**Looks**, for a day or a badge, from `Records.lookOfDay` and `Records.lookOfSolution`

| Term | How it looks | What it means | Other names |
| --- | --- | --- | --- |
| **`beaten`** | Pale yellow | Solved on any date, even with hints | "Solved", `--page-color` |
| **`hintless`** | Bright yellow | Solved without hints | "Solved without hints" |
| **`on-time`** | Two tabs on top | Solved on its own date | "Solved on the day", `isOnTime`, `daily` |
| **`starred`** | A star | One solution was both | "On the day without hints" |

### Archive

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Archive** | The same calendar, but picking a day plays its puzzle. | `#archive`, `createArchive` | "library" (only in old commits) |

### Settings

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Setting** | One row. | `.setting` | — |
| **View** | Whether the scene is in 3D or 2D. | `view` | — |
| **Choices** | The 3D and 2D buttons, and the System, Light and Dark ones. A highlight slides to the chosen one. | `.choices`, `view`, `theme` | — |
| **Switch** | A setting that's on or off. | `.switch` | — |
| **Reduce motion** | Turns on calm. | `calm` | "reduced motion" |
| **Show timer** | Hides or shows the timer. | `timer`, `.no-timer` | — |
| **Show hint button** | Hides or shows the hint. | `hints`, `.no-hints` | — |

## Admin panels

Only for working on the game on your own computer. They aren't deployed.

| Term | What it is | In the code | Other names |
| --- | --- | --- | --- |
| **Admin panel** | The box of sliders that both of these use. | `createAdminPanel`, `#admin` | `studio`, "controls" |
| **Lighting** | For the sun, soft light and shadows. | `LightingAdmin`, `LIGHTING`, `?lights` | "Adjusting the light" |
| **Intro panel** | For the intro's camera and movement. | `IntroAdmin`, `INTRO`, `?intro` | "Opening screen" |

## Words with several meanings

Say which one you mean.

| Word | Meanings |
| --- | --- |
| **Board** | The board in the scene; a board picture (`.board`); a solution saved as text (`board` in account.js) |
| **Calendar** | The month of days in the profile and archive (`#calendar`); the puzzle's board, in puzzle.js, shapes.js and the help (`#example-calendar`) |
| **Cell** | A day in the calendar; a square of the board; one block of a piece |
| **Current** | The picked day in the calendar, and the dot of the solution on show (both `.current`); the streak that's still going ("Current streak") |
| **Day** | A day in any year; a day's button in the calendar; a game for one date (`Store.day`) |
| **Done**, **solved**, **beaten** | All mean solved: `done` for the game, `'solved'` for the screen, `beaten` for a day |
| **First** | The first solve of a date (`first`); solution #001 (`first` in rules.js) |
| **Hint** | The hint button; a tooltip in the admin panels (`hint`) |
| **History** | What an account has saved; the browser's copy of that (`SavedHistory`) |
| **Hover** | A held piece over the board; the pieces on the intro; the mouse over a button |
| **Key** | The calendar's key; the Reset key; a date (`state.key`); a keyboard key (`#keys`, `.keys`) |
| **Lift** | Starting to drag a piece (`lift`); holding a piece with the keyboard, in the help |
| **Page** | The web page (`--page`); the day page; the look of a solved day (`--page-color`) |
| **Place** | Putting a piece down (`place` in moves.js); where a piece belongs (`placesFor`); having a piece, or anything else solid, drawn where it is now (`place` in rendering.js) |
| **Picture** | One way to draw the scene (`createPicture`); a board picture |
| **Playing** | Being on the play screen (`state.playing`, `.tools.playing`); the calendar's day whose puzzle is open (`.playing`), even from the intro |
| **Record** | What's saved about a solve (`Records`); saving one (`Account.record`); a best time or streak, in Settings and the README |
| **Results** | The dialog; the account's records (`Account.results`) |
| **Row** | The waiting pieces; a line of the board (`ROW_LENGTHS`) |
| **Spin** | The player turning the intro; a date tile turning in the celebration (`tile.spin`) |
| **Stage** | Where the selected piece lies; a set of animations (`createStage` in profileMotion.js) |
| **Stats** | The profile's cards (`#profile-stats`); the statistics dialog (`#stats`) |
| **Title** | "Blockdays" on the splash; the whole splash, in comments; the heading of a dialog; the calendar's month (`.month-title`) |
| **Turn** | Rotating a piece; rotating or flipping one (`TURNS`, `.turns`); going to another month, day page, day or solution (`turnMonth`, `turnPage`, `turnDay`, `turnSolution`) |
| **View** | The whole scene (`view` in game.js, moves.js and input.js); only the camera (`view` in scene.js, motion.js and resetKey.js); the 3D or 2D setting (`Settings.view`) |
| **Wave** | The shimmer while the days load; the days turning to another month, one after another (`wave` in profileMotion.js) |
