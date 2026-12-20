# Handoff: Common Grounds Online

Written 2026-12-21 at the end of session 3. This file replaces all earlier handoffs. It is the full context a new session needs.

## 1. Where things are

- **Repository:** `https://github.com/j-Berrange/CommonGrounds`.
- **Worktree used so far:** `C:\ExternData\ClaudesDump\OnlineCommonGrounds\.claude\worktrees\handoff-prompt-review-b62c24`.
- **Branch:** `claude/handoff-prompt-review-b62c24`, pushed. Its last commit before this handoff is `3032a27`. **The user merges into `main` on GitHub themselves; never merge locally.**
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

## 3. OPEN ISSUE: Air Hockey opponent and puck teleport (do this first)

### What the user sees

"Game play lags fine while one player is playing and hitting. But if player 2 is moving and hits the ball while moving, the ball and player 2 teleport on player 1's screen."

### How prediction works now (`meta.predict`, all 7 realtime games)

- **Client simulation:** each client runs the same simulation as the server. It runs ahead of the server by `lead() = clamp(rtt/2 + 30, 20, 250)` ms (`client/scripts/duel/duelScreen.js`, `lead()`, `advanceSim()`, `tick`).
- **Own inputs:** an input is applied locally at once, logged as `{ seq, at: simTime, input }`, and sent as `duelInput { input, seq, at }`.
- **Server timing:** the server queues an input until its game time reaches `at` (capped at +400 ms) and applies it in `flushQueue()` before each 60 Hz step (`server/duelRunner.js`).
- **Server state:** the server sends `duelState { t, s: game.getState(), ack: [lastSeq0, lastSeq1] }` at 60 Hz.
- **Reconciling** (`reconcile(d)`):
  - snap `d.t` to the 16.67 ms tick grid;
  - `setState(s)`;
  - replay own unacked inputs at their `at` times while stepping back up to `simTime`.
- **Smoothing:** the jump in each drawn object (`visualState()`) becomes a draw offset that decays with `exp(-dt/70)`. **Any jump over 140 px is snapped, not smoothed** (meant for goals and round resets). Games draw through `this.vis(key, x, y)`.
- **Measured** at `?lag=60` against the bot: own object corrected 0 px at the median in all 7 games. Opponent and puck: median 0, but max jumps of 25–117 px.

### Root cause (from reading the code; the numbers are not measured yet)

1. **Remote inputs are unknown during the lead window.**
   - On player 1's client, player 2's mallet target (`targets[1]`, in the state as `tg`) only changes when a server state arrives.
   - Between states, and in every replay, the client simulates player 2 heading for an old target. That target is about `rtt/2 + lead` ≈ rtt + 30 ms out of date.
   - The mallet moves up to 1500 px/s (`MALLET_SPEED` in `shared/games/AirHockey.js`). At 160 ms round trip, that is up to about 280 px of error.
2. **Hits by player 2 are not in player 1's prediction.**
   - When player 2's real mallet hits the puck, player 1's simulated mallet is somewhere else, so the predicted puck carries on in a straight line.
   - The next state moves the puck to where it really is, already travelling the new way. The puck can reach 1800 px/s.
3. **Jumps over 140 px are snapped** (`duelScreen.js` reconcile, `if (Math.hypot(dx, dy) > 140)`). Causes 1 and 2 easily pass 140 px, so they are drawn as teleports instead of being smoothed.
4. **A possible extra cause: Rapier is not fully restored by `setState`.**
   - `AirHockey.getState` holds positions, velocities and targets, but not Rapier's contact and warm-start data.
   - `setState` sets each kinematic mallet's translation and next translation to the same point, so the mallet has zero velocity in the first step after a reset.
   - Evidence: the harness drift is `avg ~1.8 px, max ~90 px` for airHockey. For the games with hand-written physics it is `~0.02–0.2 px`. HeadSoccer (also Rapier) shows max 11–55 px.
   - The harness client doesn't know the bot's inputs either, so this needs a clean test (below) before it is blamed.

### Suggested plan

1. **Measure first.**
   - Use `?lag=60` and either two tabs in a real room or `/?duel=airHockey` against the bot (the bot moves too).
   - Wrap `__duel.reconcile` (`window.__duel` exists on `/?duel=` pages) and log the correction per object (`m0`, `m1`, `puck`), and how many corrections were snapped (over 140).
   - Check that the large jumps line up with the opponent moving or hitting.
2. **Determinism test** (separate from network effects): in Node, take a server state, call `setState` on a client copy, feed the same inputs for both players at the same ticks, step N ticks, and compare with the server.
   - If it diverges, Rapier is a cause. Then consider replacing Rapier in AirHockey with hand-written circle physics: puck against mallets and walls, swept or substepped. Sumo and PingPong already do this and drift 0.02–0.2 px.
   - HeadSoccer has the same risk.
3. **Extrapolate the remote player.**
   - Add the remote mallet's velocity (or target velocity) to `getState`.
   - When the client steps past the server time `t`, move the remote target along that velocity (dead reckoning), clamped to the remote player's half.
   - The same idea applies to every predicted game: remote stick, car or tank input stays "held".
4. **Smooth instead of snap.**
   - Replace the 140 px distance rule with an explicit reset marker in the state (e.g. a counter that goals and round starts increment). Snap only when it changes.
   - Use a longer decay (about 120–200 ms) for the puck and the remote mallet than for your own object.
5. **Optional, used by many air hockey and soccer games:**
   - Draw the remote mallet slightly in the past (interpolated) instead of predicted.
   - Blend the puck between predicted and interpolated depending on its distance to your own mallet: predicted near you, server-like near the opponent.
6. **Lower the lead:** try `rtt/2 + 10` or a jitter-based margin instead of the fixed +30. A shorter lead means smaller jumps from the opponent.
7. **Re-run** `node tools/simulateGames.js` (all must pass) and the browser measurement. Then test with two tabs at S25 size with `?lag=60` and `?lag=120`.

## 4. How to run and test

```powershell
npm install
npm run dev          # nodemon server/index.js, port 3000
npm run debug        # --debug-duels: http://localhost:3000/?duel=<id> plays any game against a bot
node tools/simulateGames.js                 # every game, bot vs bot, fake clock; predicted games also report drift and round-trip checks
node tools/simulateGames.js airHockey --runs 3
```

- `.claude/launch.json` has the preview config `cg-debug` (debug server, port 3000) for the in-app browser. **Restart it after any server or `shared/` change**: the server keeps old game code in memory. Last session a stale server produced fake "reconcile failed" errors.
- **Game ids (13):** quickDraw, tugOfWar, connectFour, memoryRace, hoops, airHockey, pingPong, sumo, lightCycles, tankRicochet, headSoccer, racing, pianoTiles. Pool was removed at the user's request.
- **URL options:**
  - `?lag=<ms>` delays every message both ways (0–1000), so `?lag=80` gives a 160 ms round trip.
  - `window.__duel` (the DuelScreen) exists when the URL has `duel`.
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
  games/util/physics.js  Rapier loader, PPM = 50
client/
  index.html        all screens; table: .history, .stage > .play-group (banner, slot a, Accept), .deck-area, options button
  style/style.css   layout variables at :root (--ar .85, --mini-ar 1.1, --banner-h, --act-h, --deck-area-h, --hist-top, --card-w)
  scripts/main.js   wiring and all server message handlers (roomState, duel*, steal/offer, busy states, loading screens)
  scripts/connection.js  WebSocket, reconnect, clock sync, rtt (median of 12), keepSyncing, waitFor(types), ?lag
  scripts/ui/cardTable.js  cards in a fixed #card-layer; slotT (translate+scale) and slotH (card grows taller in history)
  scripts/ui/busy.js       setBusy(button, label), showLoading(text)
  scripts/duel/duelScreen.js  duel screen: intro + Start step, loop, prediction (advanceSim/reconcile/decayVis/lead), pause, result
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

- The prediction on real phones over Wi-Fi or mobile data. The user is testing this now and found the issue in section 3.
- Two humans in every predicted game. Only Air Hockey was reported. Expect the same opponent jumps in Sumo, Tank, Head Soccer and Racing.
- The Tank turret angle is drawn unsmoothed.
- Controls after a reconnect: an arrow key did not move the tank in the test, possibly only because the page was emulating touch.
- On real phones: Hoops flick range, Tank sticks, Racing steering, Piano Tiles audio sync, `prefers-reduced-motion`.
- A faint, taller card-shaped rectangle behind the main card, once, in a user screenshot. It could not be reproduced by resizing with a question open. If it shows up again, ask what happened just before.
