# Handoff: Common Grounds Online

Written 2026-12-21 at the end of session 4. This file replaces all earlier handoffs. It is the full context a new session needs.

## 1. Where things are

- **Repository:** `https://github.com/j-Berrange/CommonGrounds`.
- **Worktree used so far:** `C:\ExternData\ClaudesDump\OnlineCommonGrounds\.claude\worktrees\handoff-prompt-review-b62c24`.
- **Branch:** `claude/handoff-prompt-review-b62c24`. Session 4's prediction rework is committed on it but **not pushed** (the user pushes or asks for a push). **The user merges into `main` on GitHub themselves; never merge locally.**
- **Spec:** `C:\ExternData\ClaudesDump\OnlineCommonGrounds\CommonGroundsOnline_Prompt.md` is the source of truth. The build order is spec section 16 and the checklist is spec section 17. Everything in the spec is built.
- **The user is testing on real phones against a real server now.**

## 2. The user's rules

- Talk in facts. Do not shift answers to please the user.
- **Never write file content through a shell heredoc** (`cat <<EOF`, here-strings). It breaks on this machine. Use the Write/Edit tools, or write a scratch file and copy it. Commit messages: write them to a scratch file and run `git commit -F <file>`. Tell any subagent this rule too.
- Never publish anything (Artifacts, Docs, uploads) unless asked.
- Replies medium-short.
- **Git:** one commit per finished piece of work. Messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Push only when the user asks; they usually do ("commit and push"). Never merge to `main`.
- **Phones only.** Test at Samsung S25 (360 × 780 CSS px) and iPhone 13 (390 × 844). No desktop layouts. The UI must also work at any other height in between (the user resizes the browser pane, e.g. 353 × 731, 390 × 662).
- Sonnet 5.5 subagents are allowed for well-scoped work (one file each worked well, with a check command they must pass).
- The user is a programmer.

## 3. RESOLVED in session 4: opponent and puck teleport (all predicted games)

### What the user saw

In Air Hockey, when player 2 moved and hit the puck, player 2's mallet and the puck teleported on player 1's screen.

### Causes, measured

Baseline with the old code, `/?duel=airHockey&lag=60`, round trip 122 ms, 1768 server states:

- Own mallet: corrections max 9.8 px, 0 snaps.
- Opponent mallet: 0 px while its target was still. While it moved: median 86 px, max 317 px, 169 snaps over 140 px.
- Puck near the opponent: median 12.8 px, p90 273 px, max 505 px. 133 snaps in total.

The four causes:

1. The client cannot know the opponent's inputs, so the opponent's position was a guess about rtt + 30 ms old.
2. The opponent's hits were therefore missing from the client's prediction.
3. Every correction over 140 px was snapped instead of smoothed.
4. `setState` did not restore the simulation exactly. Rapier loses its contact data on a restore, and every game rounds its state in `getState`. Node test (same inputs for both players after `setState`): the old Air Hockey puck drifted 10 px on average and up to 372 px.

### The fix

1. **Exact restore.**
   - Air Hockey and Head Soccer now use hand-written physics (no Rapier). Air Hockey: circle puck, infinite-mass mallets with swept positions, 4 substeps, wall planes, bevels and posts. Head Soccer: px units, gravity, 4 substeps, crossbars as boxes, impulses by mass.
   - New `Minigame.snapToState()` = `setState(getState())`. The server and the client call it after every `step`, so both always sit on the state's rounding grid.
   - The server game clock runs exactly on the tick grid: `elapsedMs = Math.round(elapsedMs / dt + 1) * dt` (`server/duelRunner.js`). The client replay uses the same formula.
   - `Math.sqrt` instead of `Math.hypot` in simulation code, because `hypot` can differ between V8 and Safari.
   - Result: over 120 ticks, 0 differing state fields in all 7 predicted games.
2. **Timeline drawing** (`client/scripts/duel/duelScreen.js`: `tl`, `record`, `updateDraw`, `display`, `sample`).
   - The client keeps two timelines: `tl.auth` (server states, the exact past) and `tl.pred` (its own predicted ticks).
   - Each drawn key is shown at its own time τ = past + w × (now − past).
   - `past` = elapsed − lag, where lag is the 90th percentile of state arrival age + 4 ms, eased.
   - `now` is interpolated between the last two predicted ticks, so motion is smooth on 120/144 Hz screens.
   - Weights come from each game's `timeWeights(vs, me)`. Own keys (`ownKeys(me)`) are always 1. The opponent is 0 (drawn in the past, so it is exact). A shared ball uses `Minigame.sideW(dMe, dOpp, scale)`: predicted near me, past near the opponent. Opponents in contact games use `Minigame.nearW(d, near, far)`: past when far from me, blended toward predicted when close.
   - Weight changes are rate-limited, so a key's drawn time runs at most 2× and at least 0.5× real speed. Nothing jumps when a weight changes.
3. **No distance snap.** Corrections become offsets that fade over 70 ms (own keys) or 150 ms (others). An offset snaps only when the sampled entry's `resetMark()` changes (goal, round reset). Default mark: score sum + round × 1000. PingPong and HeadSoccer override it, because their teleport happens when the pause ends, not when the score changes.
4. Light Cycles keeps both heads predicted (its trails are drawn from the predicted state), so it only declares `ownKeys`.

### Results

Windowed drawn-speed meter (≥16.7 ms windows, about 144 fps, round trip about 123 ms, `?lag=60`). A teleport shows as a speed far above the object's real maximum.

| Game | Object | Old max px/s | New max px/s |
|---|---|---|---|
| Air Hockey | opponent mallet (real max 1500) | 15649, 148 jumps | 2086, 0 jumps |
| Air Hockey | puck (real max 1800) | 30175, 240 jumps | 4092 (2× catch-up), 0 teleports |
| Sumo | opponent | 1361 | 745 |
| Ping Pong | opponent paddle | 13226, 13 jumps | 2296 |
| Ping Pong | ball | 1979 | 1506 |
| Head Soccer | ball (real max 1200) | 6902, 8 jumps | 2292 |
| Head Soccer | opponent | 1862 | 909 |
| Tank Ricochet | opponent | 422 | 148 |
| Tank Ricochet | bullets | 537 | 412 |
| Racing | other car | 736 | 437 |
| Light Cycles | opponent | 653 | 339 |

**Two-tab Air Hockey test** (two players in a real room, `--force-game=airHockey`, `?lag=60`, both driven by `botInput`, measured in the front tab):

- Ben, 390×844: opponent mallet max 1910 px/s, puck max 3630 px/s, 0 teleports.
- Ana, 360×780: opponent mallet max 1916 px/s, puck max 3990 px/s, 0 teleports.

Head Soccer's new physics was checked by eye at 360×780: heads land and collide, the ball bounces, goals count.

### Racing camera

The Racing camera now follows the car with a lerp (position time constant 90 ms, heading 150 ms; it snaps on a jump over 200 px or a gap over 500 ms). **The user approved it as final: do not add more smoothing.**

## 4. How to run and test

```powershell
npm install
npm run dev          # nodemon server/index.js, port 3000
npm run debug        # --debug-duels: http://localhost:3000/?duel=<id> plays any game against a bot
node tools/simulateGames.js                 # every game, bot vs bot, fake clock; predicted games also report drift and round-trip checks
node tools/simulateGames.js airHockey --runs 3
node server/index.js --debug-duels --force-game=airHockey   # every duel in every room is this game (debug only)
```

- `.claude/launch.json` has the preview config `cg-debug` (debug server, port 3000) for the in-app browser. **Restart it after any server or `shared/` change**: the server keeps old game code in memory. Last session a stale server produced fake "reconcile failed" errors.
- **Game ids (13):** quickDraw, tugOfWar, connectFour, memoryRace, hoops, airHockey, pingPong, sumo, lightCycles, tankRicochet, headSoccer, racing, pianoTiles. Pool was removed at the user's request.
- **URL options:**
  - `?lag=<ms>` delays every message both ways (0–1000), so `?lag=80` gives a 160 ms round trip.
  - `window.__duel` (the DuelScreen) exists when the URL has `duel` or `lag`, so a two-tab room opened with `?lag=60` can be measured from the console.
- **`--force-game=<id>`** (only together with `--debug-duels`): every duel uses that game. Use it for two-tab tests of one game. To get a duel in a room: one tab pulls a card (pointer events on `#deck`) and taps Accept, the other taps "Duel!!!", then both tap Start (`.duel-start`).
- **Driving a player from the console:** `setInterval(() => __duel.input(__duel.game.botInput(__duel.data.playerIndex, rng)), 33)`, where `rng` needs `range(a, b)` and `chance(p)`. A background tab's timers are throttled to 1 s, so its pings measure a fake round trip of about 2000 ms; only measure in the front tab.
- **Two players:** use two tabs. sessionStorage is per tab, so each tab is its own player. Background tabs freeze rAF and Web Animations, so bring the tab you measure to the front (`tabs_select`). The browser pane must be shown, or animations freeze.
- **Testing a pull without real taps:** the deck listens to `pointerdown` + `pointerup` (dispatch them on `#deck`). Clear sessionStorage before a single-player test, or the page resumes an old debug room.

## 5. File map (what matters)

```
server/
  index.js          express static (client at /, shared at /shared), /vendor/rapier.mjs, /api/packs, /api/config,
                    WebSocket hello/resume, flood limits, heartbeat, 120 s grace on disconnect
  rooms.js          room state machine, duel start/end, debug duel room, leave/disconnect/resume
                    (onResume: sendState THEN runner.resume, which matters for the client, see 6)
  duelRunner.js     DuelRunner: 60 Hz steps, input queue by `at` (predict), ready step (both tap Start, 60 s safety),
                    snapshots (predict: getState at 60 Hz with ack), pause/resume, time cap, overtime
  duelBot.js        bot inputs for debug duels and the harness
shared/
  constant.js       consts (duelReadyTimeoutMs 60000, duelInputsPerSecond 300, ...), texts
  networkMessages.js  message types (incl. duelReady, duelReadyState)
  games/Minigame.js   base class; its header comment is THE contract, including the PREDICTION section
  games/*.js          one class per game; registry.js lists them
  games/util/physics.js  Rapier loader, PPM = 50 (no game uses Rapier any more since session 4; loader and /vendor route are left in place)
client/
  index.html        all screens; table: .history, .stage > .play-group (banner, slot a, Accept), .deck-area, options button
  style/style.css   layout variables at :root (--ar .85, --mini-ar 1.1, --banner-h, --act-h, --deck-area-h, --hist-top, --card-w)
  scripts/main.js   wiring and all server message handlers (roomState, duel*, steal/offer, busy states, loading screens)
  scripts/connection.js  WebSocket, reconnect, clock sync, rtt (median of 12), keepSyncing, waitFor(types), ?lag
  scripts/ui/cardTable.js  cards in a fixed #card-layer; slotT (translate+scale) and slotH (card grows taller in history)
  scripts/ui/busy.js       setBusy(button, label), showLoading(text)
  scripts/duel/duelScreen.js  duel screen: intro + Start step, loop, prediction (advanceSim/reconcile/decayVis/lead),
                    timeline drawing (record/updateDraw/display/sample, see 3), pause, result
  scripts/duel/controls.js, netSync.js  touch controls; snapshot interpolation for non-predicted games
tools/simulateGames.js  headless harness (drift + JSON round-trip check for predicted games)
README.md           spec section 14
```

## 6. Done in session 3 (all pushed)

- **Table layout** (final form after several rounds with the user's drawings):
  - The history is pinned to the top and the deck to the bottom.
  - Banner, card and Accept/Close form one `.play-group`, centred in the space between.
  - Card height is 0.85 × its width. History cards are taller (1.1 × width): the card element grows its own height when it moves there (`slotH`), so its text is not stretched.
  - The "Your question / You are answering · Name asks" banner is one line, with long names cut by "…".
  - `--hist-top` moves the history down on tall phones (top padding 6 px at 760 px tall or less, growing to its 28 px maximum on the iPhone 13, which puts the history 22 px lower there).
  - Checked at 360×780, 390×844, 353×731 and 390×662 with no overlaps.
- **Options button** (bottom left, with a level badge) replaces the long press. The level picker closes fully before the table fades back in.
- **Other changes from the 13-item list:**
  - New Grounds never focuses the name field.
  - Packs is disabled during an online game.
  - "Common Grounds" is printed on the top deck card.
  - Accept/Close is 36 px tall.
- **Busy states:**
  - Spinners and labels on buttons that wait for the server.
  - A loading screen at boot, on resume and for debug duels.
  - An in-duel "Waiting for the server…" badge.
- **Duel Start step:** both players tap Start before the countdown begins.
- **Prediction:** all 7 realtime games (section 3).
  - Key fix: the server and the client stay on the exact tick grid.
  - Random tie-breaks inside `step` are now deterministic, because the client's rng isn't synced: Sumo ties go to player 0, and the Ping Pong auto-serve uses `pseudo()`.
- **Reconnect during a duel** (`3032a27`):
  - A running duel blocks the steal popup, the "Waiting for X…" popup, the lobby, packs and level picker.
  - Fixed the reconnected player's duel staying frozen: the newest `duelPaused`/`duelResumed` that arrives while the game is loading now wins over the snapshot.
  - Tested by reloading each player in a two-tab room.

## 7. Still not verified

- Session 4's prediction rework (section 3) on real phones over Wi-Fi or mobile data. The opponent is now drawn about one lag in the past: check that hits still feel fair to the user.
- `?lag=120` was not measured.
- Two-tab tests were run for Air Hockey only; the other six games were measured against the bot.
- Head Soccer's hand-written physics was only checked by eye against the bot: the feel (jump height, kick strength) may need tuning by the user.
- The Tank turret angle is drawn unsmoothed.
- Controls after a reconnect: an arrow key did not move the tank in the test, possibly only because the page was emulating touch.
- On real phones: Hoops flick range, Tank sticks, Racing steering, Piano Tiles audio sync, `prefers-reduced-motion`.
- A faint, taller card-shaped rectangle behind the main card, once, in a user screenshot. It could not be reproduced by resizing with a question open. If it shows up again, ask what happened just before.
