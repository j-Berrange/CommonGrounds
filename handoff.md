# Handoff: Common Grounds Online build

Written 2026-12-20 at the end of the first session. Everything below is the full context a new chat needs to continue.

## 1. The task

Build **Common Grounds Online** by following `CommonGroundsOnline_Prompt.md` (in this folder) exactly. Build order is spec section 16, the check list is spec section 17.

Inputs:

| What | Where |
|---|---|
| The spec (the source of truth) | `C:\ExternData\ClaudesDump\OnlineCommonGrounds\CommonGroundsOnline_Prompt.md` |
| Hand-drawn wireframes (notes.pdf in the spec) | `C:\Users\Computer v2\Downloads\Quickshare\Notes_261220_184504.pdf` (3 pages: page 1 first screen + level picker + side panel; page 2 card on table + animations #1/#2 + STEAL popup; page 3 lobby modal: menu / room / join) |
| Older single-player spec (background only) | `BasePrompt.md` in this folder |
| NetworkSync, the project whose patterns the spec copies | `C:\ExternData\Saves\JS\NetworkSync` (server/index.js, shared/networkMessages.js, constant.js, gameClasses.js, physics.js, client main.js alert pattern) |
| Old single-file version (source of the card packs) | `C:\ExternData\ClaudesDump\CommonGrounds\index.html` (`window.BUILTIN_PACKS`, lines ~240–1781) |

## 2. Decisions the user made (asked at the start)

1. **Card packs:** copy the 23 decks of the old version into `shared/packs.json` unchanged. Done (extracted with a vm script; 23 packs, 1103 cards).
2. **Piano tiles song:** generate a public-domain Für Elise MIDI + MP3 as a temporary debug song; the user adds real songs (MP3 + MIDI) later. Done by `tools/makeTestSong.js`.
3. **Git:** `git init` and commit after each build stage (local commits only, never push). Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
4. **Checkpoints:** build everything in one go, no stop for review.
5. **Extra instruction from the user:** "You are allowed and encouraged to use Sonnet 5.5 agents to write well scoped code projects and complete well scoped review work." (This was used for the 13 games, see section 6.)
6. The user is a programmer and said any question at any level is welcome.

User's standing rules (from their global CLAUDE.md) that matter here: talk in facts; never write files through shell heredocs (use the Write/Edit tools, or a scratch file then copy); never publish anything (no Artifacts/Docs/uploads) unless asked; medium-short replies.

## 3. Current state

Git commits (`git log --oneline`):
- `Stage 1: server skeleton, packs, deck, duel runner, QuickDraw, headless duel harness`
- `Stages 2-6 code: browser client, duel framework, all 14 minigames (browser testing in progress)` (the commit made with this handoff)

| Area | Code written | Tested |
|---|---|---|
| Server: Express 5 + ws, static serving, `/api/packs`, `/api/config`, packs load + `fs.watch`, hello/resume/heartbeat/rate limit | yes | server starts; packs load; not load-tested |
| `shared/deck.js` (normalizePack, Deck) | yes | Node test: 23 packs, no repeats over a full level, reshuffle reported |
| Room state machine (`server/rooms.js`) | yes | **not tested yet** (needs two browser tabs) |
| Duel runner + debug bot + harness | yes | all 14 games pass `node tools/simulateGames.js` |
| 14 minigames | yes | harness only; **none seen in a browser yet** |
| Browser client (all screens, motion, duel screen, controls, netSync) | yes | only: first screen (matches wireframe page 1) and a single pull (card lands in slot a correctly). Everything else untested. |
| README.md | **no** | |

## 4. How to run

```powershell
npm install
npm run dev          # nodemon server/index.js, port 3000 (PORT env overrides)
npm run debug        # same with --debug-duels: open http://localhost:3000/?duel=<id> to play any game vs a bot
npm start            # plain node
node tools/simulateGames.js                      # every game, 6 bot-vs-bot runs, fake clock (fast)
node tools/simulateGames.js pool8 --runs 20 --verbose
node tools/simulateGames.js --file shared/games/Foo.js   # a game not in registry.js yet
node tools/makeTestSong.js                       # regenerates the Für Elise test MIDI + MP3 (needs ffmpeg on PATH)
```

`.claude/launch.json` has a preview config `cg-debug` (node server/index.js --debug-duels, port 3000) for the in-app browser. Game ids: quickDraw, tugOfWar, connectFour, memoryRace, hoops, airHockey, pingPong, sumo, lightCycles, tankRicochet, headSoccer, pool8, racing, pianoTiles.

Note: the browser pane was **hidden** during the first test, which throttles animation frames while timers keep running. Show the pane before judging animation timing.

## 5. File map

```
package.json            type module; scripts start/dev/debug/test:games; nodemonConfig ignores packs.json + minigameFiles
jsconfig.json           "/shared/*" alias (as NetworkSync)
.gitignore              node_modules
.claude/launch.json     preview config "cg-debug"
handoff.md              this file
server/
  index.js              express static (client at /, shared at /shared), /vendor/rapier.mjs, GET /api/packs, GET /api/config,
                        WebSocket: hello / resume (resumeToken), per-socket 120 msg/s flood drop, userId+own-socket check,
                        heartbeat 25 s (2 missed pongs = terminate), 120 s grace timer on disconnect, refuses to start
                        if the minigame registry is invalid. DEBUG_DUELS=1 or --debug-duels.
  rooms.js              class Rooms: whole room state machine (section 9), duel start/end, debug duel room, leave/disconnect/resume
  duelRunner.js         validateRegistry(), loadMinigames() (runs serverPrepare once), pickGame() (not last 3), class DuelRunner
  duelBot.js            class DuelBot: random inputs from meta.controls, or game.botInput(); solo games run their own client copy
  packs.js              load + validate + watch shared/packs.json (500 ms debounce, keeps last good packs on bad JSON)
  utils/ip.js           getLocalIP (from NetworkSync)
shared/
  constant.js           consts (timings, limits), screens, apiUrls, LEVELS, storageKeys, texts (toast strings), cleanName()
  networkMessages.js    frozen messageType, VALID set, networkMessage class (NetworkSync pattern); adds debugDuel
  gameClasses.js        player, room data classes
  deck.js               slug, shuffle, parseLevel, cleanDeckText, normalizePack, normalizePacks, class Deck
  packs.json            the 23 decks (deck format with levels+questions)
  games/
    Minigame.js         base class; its header comment is THE contract (read it first)
    registry.js         MINIGAMES array (all 14 registered)
    QuickDraw.js ... PianoTiles.js   one class per game
    racing/tracks.js    3 Catmull-Rom tracks for Racing
    util/random.js      makeRng (mulberry32 + range/int/pick/chance/shuffle), randomSeed
    util/vec.js         2D helpers
    util/physics.js     loadRapier(), PPM=50, toM/toPx, addBoxWalls()
    util/draw.js        FONT, roundRect, circle, text() (stays upright when the arena is flipped), easeOutExpo
  minigameFiles/pianoTiles/  songs.json, fur-elise-test.mid, fur-elise-test.mp3
client/
  index.html            all screens + templates; import map for rapier
  style/style.css       tokens from spec 4.1, all layout; z-order: level picker 10 < deck-area 11 < card layer 12 < header 13 < duel 30 < panel 39/40 < modals 50 < toasts 60
  scripts/
    main.js             wiring: state, packs, pull/accept/close, level picker, modes, all server message handlers, keyboard, boot
    connection.js       WebSocket wrapper: hello/resume, backoff reconnect 0.5/1/2/4/8 s + on visibilitychange, clock sync (5 pings, median)
    storage.js          try/catch localStorage/sessionStorage/cookie with in-memory fallback and one toast
    ui/motion.js        EASE (3 curves), interrupt(), flow(steps, overlap=200) (nested arrays = parallel group), enter/leave, wait
    ui/toast.js         toasts (template clone, info/success/error, 3.2 s, progress bar, de-duplicated)
    ui/cardTable.js     CardTable: card layer, slots a-d, animation #1 + #2, presentInA, closeQuestion, restore, deck tap/hold input
    ui/packsPanel.js    side panel drawer, lobby players, categories, toggles, All on/off
    ui/lobbyModal.js    menu/room/join views with cross-fade, name inputs, room code, player list, Start
    ui/stealPopup.js    STEAL? popup (Duel!!!/Nah) and the chooser's waiting card
    ui/questionView.js  banner + Accept/Close/"Waiting for X…" button states
    duel/duelScreen.js  generic duel screen: intro, load game + assets, duelReady, countdown, rAF loop, top bar, pause, result
    duel/controls.js    builds controls from meta.controls (touch strip + keyboard/mouse), un-rotates for flipped player 1
    duel/netSync.js     snapshot buffer, blends meta.interpolate keys at (elapsed - 100 ms)
tools/
  simulateGames.js      headless harness (see section 4)
  makeTestSong.js       Für Elise test song generator (MIDI via @tonejs/midi, WAV synth, ffmpeg to MP3)
```

## 6. Design decisions and where the build extends the spec

All of these are deliberate; keep them unless there is a reason.

### Networking and rooms
- **Single player opens no WebSocket.** The client connects lazily on Create/Join, on boot when `sessionStorage` has a resume token, or for `/?duel=`.
- Message data shapes the spec leaves open: `duelInput { input }`, `duelReport { report }`, `duelState { t, cap, s, hud }` (t = server game time in ms, cap = current time cap incl. overtime, s = game snapshot, hud = server getHud()). `counts` also carries `packIds`. `error` may carry `code` (`badName`, `resumeFailed`, `unknownPlayer`) and `kind: 'info'`.
- **Duel player index 0 = the chooser (blue, --p1), 1 = the player who said Duel (red, --p2).**
- `roomState.you.history` sends the newest 3 only. `roomState.duel` = `runner.resumeInfo(i)` = `{ intro, startAt, paused, elapsedMs, snapshot }` so a reconnecting client can rebuild the duel.
- A guest leaving puts the room back to `lobby` (fresh deck, histories cleared), host gets roomState + an info toast. Host leaving closes the room (`leftRoom { reason: "The host left the room." }`).
- Resume: server keeps the player 120 s; `resume` swaps the socket, sends `welcome` (+ `resumed: true`) then `roomState`; during a duel the runner pauses (15 s countdown via `duelPaused`), then forfeits.
- **Debug duel:** client message `debugDuel { gameId }` (only with `--debug-duels` / `DEBUG_DUELS=1`). Server makes a hidden room with a bot player (`isBot`, no socket), a fake card, phase offer → duel. After the duel the normal question view opens; when the human closes it the room closes with `leftRoom "Debug duel finished. Reload the page to play again."`. `/api/config` returns `{ debugDuels, games }`.

### Minigame contract (see `shared/games/Minigame.js` header for the full text)
Extensions to the spec's base class, all with safe defaults:
- `init()` may be async (Rapier needs `await loadRapier()`).
- Framework-owned time fields: `this.elapsedMs` (game ms since GO, frozen while paused), `this.startAt` (server time of GO, moves after a pause), `this.now()` (server time; set via `attachClock`).
- **`onTimeUp(final)`**: at the cap it is called with `false` and may return `{ overtimeMs }` for sudden death; when that runs out (or the total passes `consts.duelMaxOvertimeMs` = 60 s) it is called with `true` and must return a winner. The runner also has a last-resort `fallbackEnd()` (higher score, else coin flip) if a game throws or misbehaves.
- `prepareInput(input)` (client, before send; QuickDraw adds the time DRAW! was drawn), `botInput(playerIndex, rng)` (return an input, `false` = send nothing now, `null` = random input), `getHud()` (top bar status line), `onPause()/onResume()` (client).
- Solo defaults in the base class: `onReport` + `validateReport` store reports and copy the score; default `getSnapshot/applySnapshot` share scores and done flags.
- Per kind, the client: realtime = does NOT step, calls `applySnapshot(blended)` every frame then `render`; turn/event = `applySnapshot` when a snapshot arrives; solo = `step(dt)` + `render` each frame, `getProgress()` sent ~4/s and immediately when done.
- Snapshot rate: realtime 30 Hz always; turn 15 Hz / event 20 Hz / solo 5 Hz only on change (resent once a second when unchanged).
- Control declarations gained: `devices: "touch" | "desktop"`, joystick `keys: "wasd"|"arrows"|"both"|"none"` (default both for a left stick, none for a right one), button keys may include `"Mouse0"` (left click on the arena), button `side` (default: right if there is a left stick, otherwise first half left / rest right). Lanes send down=true/false (hold). ConnectFour uses a 7-lane control so columns work by tap and by keys 1–7.
- On-screen controls strip (joysticks, buttons) only exists on touch devices (`(pointer: coarse)`); desktop uses keys/mouse.
- `api` for `loadAssets`: `fileUrl(name)`, `audioContext()` (one shared AudioContext, primed on the first pointer/key gesture in main.js).
- twoEnded: duelScreen rotates the canvas context 180° for player 1; controls un-rotate pointer coordinates, joystick vectors and swipe directions. `util/draw.js text()` keeps text upright.

### Test tooling
- `DuelRunner` and `DuelBot` take `clock` and `manual` options so `tools/simulateGames.js` can play whole duels in fast-forward with a fake clock. The harness routes every bot input through a client copy (`prepareInput` + `onInput`), round-trips snapshots through JSON into two client copies, renders both against a mock canvas, and fails on any exception or a missing/invalid winner.

### Client UI
- All cards live in one fixed `#card-layer` and move between slot rectangles via `transform: translate() scale()` with `transform-origin: 0 0`; every card is laid out at slot-a size and scaled down for b/c/d.
- `flow()` uses end-only keyframes where steps follow each other on one element, so the second step starts from wherever the first one is (continuous 200 ms overlaps). Finished animations are committed (`commitStyles` + `cancel`).
- Animation #1 durations: lift 280, deck settle 300, travel 420, flip 360; #2 shift 420 (all from spec 4.2). `busyUntil` = total − 200 ms (new pull allowed within 200 ms of the flip ending).
- The old d card is now removed when the c→d card's animation finishes (`CardTable.removeCovered()`), not on a timer. **This fix is written but not yet re-checked in the browser.**
- Target player during a question: their own held card steps aside (`hiddenHeld`) and comes back to slot a on Close.
- The header stays visible during duels (spec 5.1 "every screen"); Packs/New Grounds are disabled while a duel runs.
- Level picker opening fades the card layer out; closing fades it back.
- Packs: first category starts open, the others closed, unless `cg.collapsed.v1` is stored. The old decks' categories are "Main Deck", "Expansion", "One Player +", "Online Released", "Crossover" (spec examples say "Main packs"; the first category opening is what matters).
- "Single player" in the lobby re-fetches `/api/packs`, so an edited `packs.json` reaches a new single-player game without a restart (acceptance 5).

### Known library noise
Rapier prints `using deprecated parameters for the initialization function` once. It comes from inside `rapier.mjs` itself (minified), not from our `RAPIER.init({})` call. Harmless.

## 7. What the five Sonnet game agents built (their reports, condensed)

All files are theirs; none touched framework files. All pass the harness. None were seen in a browser.

- **TugOfWar** (event): rope = net counted taps, ±40 wins, max 15 counted taps/s per player (sliding window). 20 s cap, centred → 5 s overtime → rng.
- **ConnectFour** (turn): board as 42-char string, 10 s turn timer (random legal move), draw → cleared board, other player starts. Cap 240 s. Check: lane alignment with the 7 columns.
- **MemoryRace** (solo): 8 shape+colour pairs from the seed, strict `validateReport`. First done wins; 90 s cap: pairs, flips, rng.
- **Hoops** (solo): custom physics, side view, swish 3 / basket 2, hoop moves after 5 baskets. Tie → sudden-death rounds via snapshot fields `rd`/`bs`; `isFinished()` advances tied rounds. Cap 42 s. Check: flick feel (0.7–3.2 px/ms).
- **AirHockey** (realtime, twoEnded): Rapier, kinematic mallets capped at 1500 px/s, puck cap 1800 px/s, first to 5, 2 min, sudden death 60 s. Bot runs mostly end on the cap (weak bot, acceptable).
- **PingPong** (realtime, twoEnded): custom physics with ball height z, landing depth from forward paddle speed (`0.25 + fwd/2400`), curve from sideways speed, serve switches every 2, first to 7. Check: deep-shot feel, ball shadow when flipped.
- **Sumo** (realtime): custom physics, dash 1.5 s cooldown, platform shrinks after 10 s, best of 3, 45 s per round → closer to centre. Cap 148 s.
- **LightCycles** (realtime): 45×80 grid of 12 px, speed 9→18 cells/s, queued turns, trails as corner lists. Cap 150 s, overtime round, rng.
- **TankRicochet** (realtime): 6×9 maze from the seed (180° symmetric), 5 bounces, 3 bullets, touch: right stick release fires; desktop: mouse aim + click/Space. Check: aim/release on touch, own-tank prediction wobble.
- **HeadSoccer** (realtime): Rapier on the server only, buttons left/right/jump/kick, first to 3, 90 s, next goal wins.
- **Pool8** (turn, twoEnded): custom physics at 1/240 s, whole shot simulated on arrival, per-ball key-point tracks in the snapshot (≤ ~2.9 KB), ball-in-hand drag placement, 30 s shot clock, 6 min cap. Check: aim preview, playback timing, cue ball placement.
- **Racing** (realtime): 3 tracks, gates in order, camera follows own car, minimap, own-car prediction. Check: camera rotation, drivability of the 2 tight tracks.
- **PianoTiles** (solo): chart per spec 12.3 in `serverPrepare`; game time = song time + 2000 ms lead-in; Perfect/Good/OK 50/100/160 ms; combo ×2/×3/×4 at 10/25/50; tie-break score → maxCombo → misses → rng (no quick-draw round, a deliberate simplification to note in the README). Test song: 52 s, 280 tiles. Check: audio/tile sync, hit line at y 790.

## 8. Session 2 (2026-12-20): what was done and what is left

**The user's new rule: the game is played on phones only. Test at Samsung Galaxy S25 (360 × 780 CSS px) and iPhone 13 (390 × 844). No desktop checks.**

Done and verified in the in-app browser (commits after `7e915cd`):
- Single player: animation #2 timing measured (c reaches d at ~410 ms, old d removed ~460 ms, #1 starts at ~230 ms); Accept/question view/Close; reshuffle toast after all 50 level-3 cards; level picker by `L`, `1/2/3`, tap and 450 ms hold; packs panel toggles, All on/off, counts, localStorage.
- Rooms with two tabs: create/join (code input upper-cases, drops spaces), Start host-only, guest panel read-only, shared deck counts, simultaneous Accept race ("Hosty chose first."), STEAL popup, Nah banners, Close + "Waiting for Guesty…", host pack change mid-game, guest leave → lobby + toast, host leave → guest toast, duel disconnect → 15 s pause countdown → forfeit → question view, resume after reload into the question view.
- All 14 games opened by `/?duel=<id>` at 360 × 780 with touch emulation; Quick Draw, Connect Four (column taps), Memory Race (card taps), Hoops (flick scores), Air Hockey (mallet drag) played by input. Air hockey seen flipped for player 1 in a real room.
- README.md written (12.4 diffed identical to the spec). `.gitattributes` added.
- Acceptance #5 (live packs.json edit + broken pack skipped), #6 (no write routes, no fs writes), #18 (temporary FirstTap game via 12.4 only: `/?duel=firstTap` works, random pick ~1/15, then removed), #19 (duplicate id and non-Minigame class: server prints the reason and does not start) all checked.

Bugs fixed: question banner scrolled `#app` under the fixed card layer; packs panel lost focus on re-render; `/vendor/rapier.mjs` 404 under a dot-folder path (broke every game import); duel canvas sized during the .94 entrance scale (small, left-aligned); QuickDraw showed DRAW! during the countdown; header overflowed at 360 px; duel touch strip shrunk to `clamp(140px, 20vh, 190px)`; new `view.touch` (PianoTiles hides D F J K on touch).

Testing note: the browser pane was hidden all session. Screenshots right after navigation often show the card table ghosting through the duel screen; JS proved the DOM was opaque, so it is a capture artifact. Background tabs freeze Web Animations, so for two-tab tests bring the tab you check to the front.

Not verified yet (left for next):
1. On real phones: game feel (Hoops flick range, Pool aim, Tank sticks, Racing steering), Piano Tiles audio/tile sync, the 30 s phone-lock resume outside a duel (#13), `prefers-reduced-motion` live (#16; code path checked only), room-code copy toast.
2. Ping Pong, Sumo, Light Cycles, Tank, Head Soccer, Racing, Pool and Piano Tiles were only seen, not played by input.
3. Long player names: the duel top bar truncates "Hosty (you)" when a game's HUD text is long (Pool, Tank).

## 8b. Session 3 (2026-12-21): the 13-item feedback list

Done (commits `86a66f9` and the one after it):
- Table: card aspect `--ar: .9` (wider, shorter), card text in `cqw` units, shorter history cards; banner row reserved above slot a (no overlap at 360); Accept/Close 36 px tall; deck peeks 42 px (the literal "100 px lower" would push it off screen at 780 px); "Common Grounds" on the top deck card only.
- Options button bottom left (with level badge) replaces the long press; the level picker finishes closing before the table fades in (`flow` step `onEnd`).
- Pool removed (registry, file, README harness example). New Grounds focuses the Single player button, never the name input. Packs disabled in a running online game (`refreshTopButtons()`).
- Server feedback: `client/scripts/ui/busy.js` (`setBusy`, `showLoading`), `conn.waitFor(types)`, in-duel "Waiting for the server…" badge; `?lag=<ms>` adds delay both ways for testing.
- Duel intro waits until both players tap Start (`duelReady` / `duelReadyState`, 60 s safety start).
- Client-side prediction (`meta.predict`, see the PREDICTION section in `Minigame.js`): all 7 realtime games (Air Hockey, Ping Pong, Sumo, Light Cycles, Tank Ricochet, Head Soccer, Racing). The client runs the same simulation `rtt/2 + 30 ms` ahead, inputs carry `seq` and `at` (sim time), the server applies them at that tick and sends full state at 60 Hz with `ack`; the client resets, replays unacked inputs, and smooths the difference over ~70 ms. Key detail: both sides must stay exactly on the 16.67 ms tick grid (state time and `at` are rounded to 0.1 ms, so they are snapped back to the grid with a 0.5 ms tolerance); without that the own mallet was corrected ~10 px every state.
- Measured at `?lag=60`/`80` (160 ms round trip) at 360 × 780: own object corrected 0 px at the median in all 7 games; only the opponent and the ball jump when the opponent changes input. Harness: all 13 games pass, round-trip mismatches 0.
- Ties that used `this.rng` inside `step` are now deterministic (Sumo: player 0; Ping Pong auto-serve uses `pseudo()`), because the client's rng is not synced.

Not verified yet: prediction on real phones over Wi-Fi/mobile data; two-human rooms with prediction (only the bot was the opponent); Tank turret angle is drawn unsmoothed.

## 9. Original next steps from session 1 (kept for reference)

1. **Browser-test the single player table** with the pane visible, 375 px wide and desktop:
   - re-check animation #2: c card covers the old d before d disappears; #1 starts 200 ms before #2 ends;
   - Accept → "Your question" + Close → card shifts into history; reshuffle toast; level picker (hold 450 ms, `L`, `1/2/3`), accent colour + counts; packs panel toggles, All on/off, collapse persistence; toasts; `prefers-reduced-motion`.
2. **Rooms with two tabs** (sessionStorage is per tab, so two tabs = two players): create (6-char code, copy toast), join, Start only for host with 2 players, guest panel read-only, simultaneous pulls, accept race ("[Name] chose first."), STEAL popup, Nah → asking/answering banners, Close + "Waiting for [Name]…", host packs change mid-game, guest leave → lobby, host leave → guest toast + single player, reconnect (close a tab's socket / offline toggle).
3. **Every game in the browser** via `npm run debug` + `/?duel=<id>`, on a phone-sized and a desktop window: intro text per device, countdown, controls, flipped view for twoEnded (needs a real 2-player duel to see player 1), result → question view. Fix what the agents flagged (section 7). Consider a Sonnet agent per group of games for review/fixes.
4. **README.md** per spec section 14: run, deploy, `packs.json` format (14.1 table + level detection, level 0, wild cards, auto reload), `minigameFiles` (14.2 incl. songs.json table and the MuseScore note), and section 12.4 **word for word** under "Adding a minigame". Also document `npm run debug` / `--debug-duels`, the harness, and the pianoTiles tie-break simplification.
5. **Acceptance checklist (spec 17)**, especially: #18 add a temporary test game (first tap wins) using only the 12.4 steps, confirm it appears in random duels and `/?duel=`, then remove it; #19 duplicate id / non-Minigame class stops the server (validateRegistry exists, verify the message); #6 no route or message writes packs.
6. Small open items: packs panel re-render loses keyboard focus after a toggle (restore focus by pack id); optional docked side panel above 1120 px (spec says "may"); add `.gitattributes` (`* text=auto eol=lf`) to stop CRLF warnings; commit per stage.
