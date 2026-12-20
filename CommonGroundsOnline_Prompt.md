# Common Grounds Online: build specification

This document tells an AI (or a developer) how to build **Common Grounds Online**: a conversation card game for two people, inspired by "We're Not Really Strangers", where players race to find a good question and can fight over it in a short mini-game duel.

Two files come with this prompt:

- **`notes.pdf`**: hand-drawn wireframes of the exact UI. Section 5 describes every screen in words as well. When the words and the drawing disagree on layout, follow the drawing. When they disagree on behaviour, follow the words.
- **`BasePrompt.md`** (optional): the spec of the older single-file, single-player version. It is background only. Everything this build needs from it is repeated here; where it disagrees with this document, this document wins.

Build in the order of section 16. Check the result against section 17.

---

## 1. What the game is

- Questions are cards, split into **3 levels**: 1 Perception, 2 Connection, 3 Reflection.
- Cards come from **packs**. Packs are switched on and off; the cards of all switched-on packs are shuffled together per level.
- **Single player**: one person pulls cards from a deck on one screen, the same as the old version, with the new UI.
- **Online room (exactly 2 players)**: both players search for a question **at the same time** from one shared deck. Whoever presses **Accept** first has chosen a question. The other player gets a **STEAL?** popup showing that question:
  - **Nah**: the question opens for both. The chooser **asks** it, the player who said Nah **answers** it.
  - **Duel!!!**: a random mini-game starts for both players. The **winner asks** the question; the loser answers it.
- The question itself is answered outside the app (WhatsApp, a call, or in person). The app only shows who asks and who answers, and a **Close** button to continue searching.

## 2. Hard constraints

| Constraint | Detail |
|---|---|
| Stack | Node.js server with **Express 5** and **`ws` 8** (WebSockets). Browser client in plain JavaScript **ES modules** loaded with `<script type="module">` and an import map. No framework, no bundler, no build step, no TypeScript. |
| Folder structure | Same top level as the NetworkSync project: `client/`, `server/`, `shared/` (section 3). |
| Dependencies | Allowed: `express`, `ws`, `@dimforge/rapier2d-deterministic-compat` (2D physics), `@tonejs/midi` (reading MIDI files), `nodemon` (dev only). Nothing else without a good reason written in a code comment. |
| No external requests from the client | No CDNs, no Google Fonts, no analytics. System font stack only. Everything is served by this server. |
| Server is the authority | The server owns rooms, the shared deck, the duel result and the real-time game simulations. The client never decides who won. |
| Packs are read-only | Card packs live in `shared/packs.json`. The owner uploads that file by hand. There is **no** endpoint, message or UI that writes, uploads or edits packs. No client-side pack import. |
| Untrusted text | Card text, pack names and player names are always inserted with `textContent`, never `innerHTML`. |
| Mobile and PC | Portrait phone first. Touch and mouse. Keyboard shortcuts on PC. Every duel game is playable on both. |
| Hosting | Public internet behind HTTPS. The client picks `wss://` when the page is `https://`, else `ws://` (as NetworkSync does). Server port from `process.env.PORT`, default 3000. |
| Storage may be blocked | Every `localStorage` and cookie access is wrapped in `try/catch`. If saving fails, keep working in memory and show one toast. |

## 3. File layout

Keep the NetworkSync layout and conventions: `server/index.js` serves `client/` at `/` and `shared/` at `/shared`, and `shared/` holds code and data used by both sides.

```
OnlineCommonGrounds/
  package.json                 "type": "module"; scripts: start = node server/index.js, dev = nodemon server/index.js
  jsconfig.json                path alias "/shared/*" -> "./shared/*" (as NetworkSync)
  README.md                    run, deploy, packs.json format, minigameFiles format (section 14)
  client/
    index.html                 all screens and <template>s
    style/style.css
    scripts/
      main.js                  entry: socket, screen switching, wiring
      ui/                      cardTable.js, packsPanel.js, lobbyModal.js, stealPopup.js, questionView.js, toast.js, motion.js
      duel/                    generic duel screen, controls and net sync; knows no game by name (section 12.1)
  server/
    index.js                   express + ws, message routing
    rooms.js                   room state machine (section 9)
    duelRunner.js              runs any Minigame instance (section 12.1)
    packs.js                   loads and validates shared/packs.json, watches it for changes
    utils/ip.js                getLocalIP() (from NetworkSync, for the startup log)
  shared/
    constant.js                consts, screens, apiUrls, LEVELS, timings
    networkMessages.js         messageType whitelist + networkMessage class (NetworkSync pattern)
    gameClasses.js             room and player classes
    deck.js                    normalizePack, shuffle, Deck class (used by single player AND by the server)
    packs.json                 THE card packs (uploaded by hand)
    games/                     Minigame.js base class, registry.js (the MINIGAMES array), one class file per game (section 12)
    minigameFiles/             extra files for minigames, one folder per game id
      pianoTiles/
        songs.json             song list (section 14.2)
        *.mp3, *.mid           audio + melody pairs
```

The `node_modules` Rapier file is exposed the same way as NetworkSync: `app.get('/vendor/rapier.mjs', ...)` plus an import map entry in `index.html`.

## 4. Visual style and motion

### 4.1 Style

**Modern, flat, animated.** Solid colour fills, no gradients, no textures, thin borders, generous round corners, bold type. Shadows only to lift the moving card and popups, and soft.

Design tokens (CSS custom properties on `:root`):

| Token | Value | Use |
|---|---|---|
| `--bg` | `#f4f1ea` | page background (warm off-white, like the paper in notes.pdf) |
| `--ink` | `#141414` | text, dark buttons, card backs |
| `--muted` | `#6b675f` | secondary text |
| `--line` | `#ddd6c8` | borders, dividers |
| `--card` | `#fffdf8` | card faces, popups, list items |
| `--panel` | `#efebe2` | side panel, input fields |
| `--l1` / `--l2` / `--l3` | `#e9952b` / `#1f8a7d` / `#5b4bd6` | level colours (amber, teal, violet) |
| `--accent` | set by JS | the current level's colour |
| `--p1` / `--p2` | `#3267e2` / `#f25c5c` | player colours in duels (from NetworkSync) |
| `--lift` | `0 14px 32px rgba(20,20,20,.14)` | moving card, popups |

Typography: `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`. Headings and buttons weight 800–900, slight negative letter-spacing on big text, small uppercase labels with `.1em` letter-spacing. Card question text weight 800, line-height 1.18, `clamp(1.3rem, 5.4vw, 1.8rem)`; over 130 characters `clamp(1.1rem, 4.4vw, 1.45rem)`; over 220 characters `clamp(1rem, 3.8vw, 1.2rem)`.

Buttons: pill buttons in the header (`border-radius: 999px`, `1.5px solid var(--ink)`), solid ink buttons in popups (radius 12px). Focus ring `3px solid var(--accent)` on `:focus-visible`.

### 4.2 Motion rules (apply to every animation in the app)

1. **Easing is cubic or exponential only.** Define and use only these:
   - `--ease-out-expo: cubic-bezier(.16, 1, .3, 1)` for things arriving or settling (default).
   - `--ease-in-out-cubic: cubic-bezier(.65, 0, .35, 1)` for things travelling from one place to another.
   - `--ease-in-expo: cubic-bezier(.7, 0, .84, 0)` for things leaving the screen.
   - No `linear` (except progress bars and game loops), no bounce, no overshoot.
2. **Sequential animations overlap by 200 ms.** The next step starts 200 ms **before** the previous one ends: `start(n) = start(n-1) + duration(n-1) - 200`. Never wait for `animationend` / `transitionend` before starting the next step.
3. **Interruptible.** If a new animation must start on an element that is still moving, call `commitStyles()` and `cancel()` on the running animation and start the new one from where the element is now. Nothing jumps.
4. Build all of this with the **Web Animations API** (`element.animate()`) through one helper in `client/scripts/ui/motion.js`:

```js
// steps: [{ el, keyframes, duration, easing }]
// Starts each step 200 ms before the previous one ends. Returns a Promise that
// resolves when the last step finishes. Respects prefers-reduced-motion.
export function flow(steps, overlap = 200) { ... }
```

5. Durations: small UI (buttons, toasts) 180–260 ms; screen and popup transitions 320–420 ms; card travel 380–460 ms.
6. `@media (prefers-reduced-motion: reduce)`: `flow()` jumps straight to the end states; the idle bounce of the arrow stops.

## 5. Screens (see notes.pdf)

### 5.1 Header (every screen)

Left: the wordmark **Common Grounds** (weight 900; "Grounds" in `--accent`). Right: two pill buttons, **Packs** and **New Grounds**.

- **Packs** opens the side panel (5.6).
- **New Grounds** opens the lobby modal (5.7).

### 5.2 Card table: before the first pull (notes.pdf page 1, top)

From top to bottom:

1. **Three history slots** in a row (left to right: d, c, b). Before any pull they are empty placeholders: faint outlined rounded cards.
2. The text **"Pull first card"**, large and bold, centred.
3. A **down arrow** under it that bobs up and down forever (translateY 0 → 10px → 0, 1.4 s, `--ease-in-out-cubic`), pointing at the deck.
4. The **deck** at the bottom edge of the screen: a stack of card backs, half off-screen, with 2–3 backs visibly offset behind the top one.

Deck input:
- **Tap / click** the deck: pull a card from the current level (5.3).
- **Hold** the deck for 450 ms (touch or mouse): open the level picker (5.4). Show a thin progress ring or fill while holding so the hold is discoverable.
- PC keys: `Space` pulls, `1` `2` `3` choose a level directly, `L` opens the level picker, `Enter` presses Accept when it is visible.

Once a card has been pulled, the "Pull first card" text and arrow fade out and never come back until a new game.

### 5.3 Card table: a card on the table (notes.pdf page 2, top)

- **Slot a** (centre): the pulled card, large, 5:7 ratio, `--card` face, 12px top border in the card's level colour. Top row: `Level N` on the left, a colour dot + pack name on the right (small uppercase, ellipsis). Middle: the question text, vertically centred. Bottom: `★ Wild card` for wild cards (and an inset 3px ring in the level colour), else empty.
- Under the card: an **Accept** button.
- **Slots d, c, b** at the top show the last 3 pulled cards in miniature (b newest, d oldest), face up, with the level colour on their top edge.

**Animation #1, deck → slot a (i → a)** when a card is pulled:
1. The top card of the deck lifts up out of the stack (280 ms, `--ease-out-expo`).
2. The remaining deck cards rotate and settle back into a neat stack, ready to be tapped again (300 ms).
3. The lifted card travels to slot a, **back showing**, scaling up to full size (420 ms, `--ease-in-out-cubic`).
4. The card flips over (rotateY 180°, 360 ms, `--ease-out-expo`) to show the question.

**Animation #2, history shift (a → b → c → d)** when another card is pulled while one is on the table:
- The card in a shrinks and moves to b; b moves to c; c moves to d.
- The card in d **stands still**, and the card coming from c slides **over** it and covers it. Only then is the old d card removed.
- Animation #2 and animation #1 run as one `flow()`: #1 starts 200 ms before #2 ends, so the history is still settling while the new card lifts out of the deck.

A new pull may start once the current flip is within 200 ms of finishing; earlier taps are ignored. Pulling again without pressing Accept means **skipping** that card: it goes into the history and stays out of the deck until reshuffle.

### 5.4 Level picker (notes.pdf page 1, bottom)

A full-screen view (header stays) with three big rows, each a bordered box split in two: the number on the left, the name on the right:

`1 | Perception`, `2 | Connection`, `3 | Reflection`

Under each name, small and muted: the level blurb and `"<n> left"`. The current level is filled with its colour. Tapping a row sets the level, sets `--accent`, and returns to the card table (slide down, 340 ms). The deck stays visible at the bottom, as in the drawing.

| Level | Name | Colour | Blurb |
|---|---|---|---|
| 1 | Perception | `#e9952b` | First impressions, and the assumptions we make about each other. |
| 2 | Connection | `#1f8a7d` | The rarely asked questions, to connect on a deeper level. |
| 3 | Reflection | `#5b4bd6` | Reflect on the game and on each other. |

### 5.5 STEAL? popup (notes.pdf page 2, bottom)

A centred modal card over a dimmed table:

- Title bar: **STEAL ?**
- Text: **"[Name] has chosen a card. Do you want to steal?"**
- A boxed copy of the chosen card's text (with level colour edge and pack name).
- Two buttons: **Duel!!!** (solid, level colour) and **Nah** (outline).

Duel!!! opens the duel screen (section 11). Nah opens the question view (5.8) for both players.

Meanwhile the chooser sees a small waiting card instead: **"Waiting for [Name]…"** with their chosen card, so they know the offer is out.

### 5.6 Side panel (notes.pdf page 1, right)

Slides in from the left over the table, `width: min(86vw, 360px)`, with a dim scrim on the rest; tapping the scrim or pressing `Escape` closes it.

- **Lobby** section (top): the names of the players in the room, the host marked. **Hidden in single player.**
- **Packs** section: packs grouped by category. Categories are collapsible rows with `–` (open) / `+` (closed). The first category ("Main packs", from `core` packs) starts open; the others start closed. Each pack row: colour dot, name, card count, and a **toggle switch** on the right. Each category with more than one pack also has an "All on / All off" pill.
- In a room, only the **host** can toggle packs. The guest sees the same list with disabled switches and the line "The host picks the packs." When the host changes packs during a game, the server rebuilds the shared deck (keeping drawn cards drawn) and both players get the new counts.
- Collapsed categories and (in single player) the selected packs are saved in `localStorage`.

### 5.7 Lobby modal (notes.pdf page 3)

A centred modal card titled **Common Grounds** with an **×** close button. Three views, which cross-fade into each other:

1. **Menu**: buttons **Single player**, **Create Room**, **Join Room**.
   - **Single player**: leaves any room, resets the pulled cards and history, closes the modal. No multiplayer.
   - **Create Room**: asks for the display name (5.7.1), then creates a room on the server that uses **the host's currently selected packs**, then shows view 2.
   - **Join Room**: shows view 3.
2. **Room (host and guest)**: the room code in a big box ("CODE HERE" in the drawing), tap to copy, with a "Copied" toast. Under it **Player list**. At the bottom a **Start** button: enabled for the host only when 2 players are in; for the guest it is always disabled and labelled "Waiting for host".
3. **Join**: a text field ("type here") for the room code and a **Join** button. Join asks for the display name (5.7.1) if none is saved, then shows view 2.

Start: both players' modals close and both land on the card table (5.2) with an empty history.

#### 5.7.1 Display name (not in notes.pdf)

When creating or joining a room, a name field sits in the modal above the buttons, pre-filled from the cookie. Rules: 1–20 characters after trimming. The name is saved in the cookie `cg_name` (`encodeURIComponent`, `max-age=31536000`, `path=/`, `SameSite=Lax`) and loaded on startup. The server validates the name too.

### 5.8 Question view (not in notes.pdf)

Shown to both players after **Nah**, or after a duel result (11.4). It looks like the card table with the chosen card in slot a, plus:

- A banner above the card: **"You are asking"** (in `--ink`) or **"You are answering"** (in the level colour), and a smaller line naming the other player: "Sam answers" / "Sam asks".
- A **Close** button where Accept usually is.

Close returns that player to the card table; the question card moves into their history with animation #2. Each player closes independently. A player who has closed can pull and skip cards straight away, but their **Accept** stays disabled with the label "Waiting for [Name]…" until both players have closed the question.

Single player: Accept opens this same view with the banner **"Your question"** and a Close button.

### 5.9 Duel screens (not in notes.pdf)

Section 11.

### 5.10 Toasts

Bottom-centre stack, ink background, radius 12px, max-width `min(92vw, 520px)`, slide up and fade in, gone after 3.2 s, a close ×. Reuse the NetworkSync alert pattern (template clone, `info` / `success` / `error` types, a progress bar showing the lifetime).

### 5.11 Layout on PC

The card table is one centred column, max-width 480px, at full viewport height (`100dvh`, with `100vh` fallback first). The side panel and modals keep the sizes above. Above 1120px the side panel may stay open as a fixed left column, but it must look the same as the drawer.

## 6. Card packs: `shared/packs.json`

### 6.1 File format

The owner uploads this file by hand. The server reads it at startup and again whenever it changes on disk (`fs.watch`, 500 ms debounce). Rooms that are already running keep the cards they started with; new rooms and single player get the new file.

```json
{
  "version": 1,
  "packs": [
    {
      "id": "core",
      "short_name": "Main Deck",
      "description": "The base game",
      "players": "2+",
      "category": "Main packs",
      "color": "#141414",
      "core": true,
      "levels": ["Level 1 Perception", "Level 2 Connection", "Level 3 Reflection", "Final Card"],
      "questions": [
        ["Level 1 question", "Wild Card Do something"],
        ["Level 2 question"],
        ["Level 3 question"],
        ["Final card text"]
      ]
    },
    {
      "id": "deck-couples",
      "name": "Couples",
      "category": "Expansion packs",
      "color": "#d1495b",
      "cards": [
        { "text": "A level 1 question", "level": 1 },
        { "text": "A level 2 wild card", "level": 2, "type": "wild" },
        { "text": "No level, so it is in every level" }
      ]
    }
  ]
}
```

A bare top-level array of packs is accepted too. Both pack shapes are accepted (the "deck format" with `levels` + `questions`, and the "app format" with `cards`), so existing decks from the old version can be pasted in unchanged.

### 6.2 Normalising (`shared/deck.js`, `normalizePack`)

Every pack becomes:

```js
{
  id: "deck-couples",      // slug of id, else of the name; unique (a duplicate id gets "-2", "-3" and a warning)
  name: "Couples",         // short_name, else name, else title; max 60 chars
  description: "2+ players",  // description, else "<players> players", else ""; max 200 chars
  category: "Expansion packs",  // "" becomes "Other packs"
  color: "#d1495b",        // only #rgb or #rrggbb, else null
  core: false,             // true = switched on by default
  cards: [ { id: "deck-couples#0", text: "...", level: 1, wild: false } ]
}
```

Rules (unchanged from the old version):

- `level` is 1, 2, 3, or **0 = in every level**.
- Card text: whitespace collapsed, trimmed, max 500 chars, empty cards dropped. A pack with no cards is skipped with a warning.
- **Deck format**: group `i` of `questions` belongs to `levels[i]`. A level name containing "final" → 3; containing "level 1/2/3" → that number; otherwise, with more than one non-final group → `min(i+1, 3)`; with only one group → 0. A flat array of strings counts as one group.
- **App format**: text in `text`, `question`, `prompt`, `card` or `content`, or the card is a plain string. Level from `level` or `lvl`: numbers 1–3 kept, strings give the first digit 1–3 found, anything else is 0. Wild when `wild: true` or `type` contains "wild" (any case).
- A card whose text starts with `Wild Card` (any case) is wild, with that prefix removed.
- `cleanDeckText`: `[#hex](word)` → `word`; a trailing `<Show name>` → ` (Show name)`.
- Unknown fields (`preview`, `backDesc`, `theme`, ...) are ignored.

Validation errors are logged on the server with the pack index and name and that pack is skipped; the rest still load. If the file is missing or not valid JSON, the server still starts, logs a clear error, and the client shows "No card packs on the server yet."

### 6.3 Serving

- `GET /api/packs` returns the normalised packs (`apiUrls.getPacks` in `shared/constant.js`).
- No route writes packs. `shared/packs.json` may also be fetched statically under `/shared`, which is fine: it is read-only.

## 7. Deck logic (`shared/deck.js`)

Same rules as the old version, wrapped in a `Deck` class so single player (client) and rooms (server) share one implementation:

```
poolFor(L)    = ids of all cards in active packs with level === L or level === 0
remaining(L)  = deck[L] ids not in drawn
rebuild()     = for L in 1..3: deck[L] = shuffle(poolFor(L) minus drawn)
reshuffle(L)  = remove poolFor(L) ids from drawn; deck[L] = shuffle(poolFor(L))
shuffle       = Fisher–Yates (Math.random is fine; no seed needed for cards)
pull(L)       = if poolFor(L) empty -> error; if remaining(L) === 0 -> reshuffle(L) and report it;
                pop ids until one is not in drawn; add it to drawn; return the card
```

A card is never repeated within a level until that level is used up. In a room there is **one** `Deck` on the server, so the two players can never pull the same card until a reshuffle.

Messages and labels:
- Reshuffle toast (to both players in a room): `"Level N reshuffled. Every card is back in the deck."`
- No active packs: `"Every pack is switched off. Open Packs and switch one on."`
- Level empty: `"The selected packs have no Level N cards."`
- Level picker counts: `"<left> left"` per level.

## 8. Networking

### 8.1 Patterns to keep from NetworkSync

- `shared/networkMessages.js`: a frozen `messageType` object, a `VALID` set, and a `networkMessage` class with `toJSON()` and `static from()` that throws on unknown types.
- Every client message except `hello` carries `userId`; the server checks that the player exists **and** that the message came on that player's own socket.
- Every incoming message is parsed in `try/catch`; handler errors are logged and answered with an `error` message, never crash the server.
- Room code generation loops until the code is unused.
- Host leaving closes the room and sends everyone else back with a reason.
- Client helpers: `$` element lookup that throws on missing ids, a `doc` object of elements, `showScreen()`, `alertPopup()`.

Additions:
- `ws` `maxPayload: 16 * 1024`. Drop clients that send more than 120 messages per second.
- Heartbeat: server pings every 25 s and terminates sockets that miss two pongs (keeps connections alive behind hosting proxies).
- Room codes: 6 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`. The join field upper-cases input and ignores spaces.

### 8.2 Reconnecting

Players switch to WhatsApp or a call to answer questions, and phones often kill the socket in the background. So:

- `welcome` gives the client a `resumeToken`, stored in `sessionStorage`.
- The client reconnects automatically (backoff 0.5 s, 1 s, 2 s, 4 s, max 8 s) and immediately on `visibilitychange` to visible, sending `resume { resumeToken }`.
- The server keeps a disconnected player and their room for **120 s** (outside duels). On resume it sends a full `roomState` so the client can redraw everything.
- During a duel, the game pauses for up to **15 s**; the other player sees "Waiting for [Name] to reconnect… 12". After that the disconnected player **forfeits** the duel.
- After the grace time the player is removed as if they left.

### 8.3 Clock sync

Real-time games and countdowns start at a server time. The client sends `ping { t0 }` 5 times on join, the server answers `pong { t0, serverTime }`, and the client takes the median offset. All `startAt` times are server times converted with that offset.

### 8.4 Messages

Client → server:

| Type | Data | Notes |
|---|---|---|
| `hello` | `{ name }` | first message; name validated |
| `resume` | `{ resumeToken }` | after a reconnect |
| `createRoom` | `{ packIds }` | the host's selected packs |
| `joinRoom` | `{ code }` | |
| `leaveRoom` | `{}` | |
| `startGame` | `{}` | host only, 2 players required |
| `setPacks` | `{ packIds }` | host only |
| `pull` | `{ level }` | |
| `accept` | `{ cardId }` | must be the card this player is holding |
| `stealAnswer` | `{ duel: true/false }` | only the offered player |
| `duelReady` | `{}` | client has loaded the game and assets |
| `duelInput` | game-specific | rate limited |
| `duelReport` | game-specific | only for solo-style games (12.1) |
| `closeQuestion` | `{}` | |
| `ping` | `{ t0 }` | |

Server → client:

| Type | Data |
|---|---|
| `welcome` | `{ userId, resumeToken }` |
| `roomState` | `{ code, phase, hostId, players:[{id,name,isHost,connected}], packIds, counts:{1:{left,total},2:…,3:…}, you:{heldCard, history}, offer, question, duel }` (full snapshot) |
| `players` | `{ players }` |
| `counts` | `{ counts }` |
| `cardPulled` | `{ card, counts }` (to the puller only) |
| `reshuffled` | `{ level }` |
| `stealOffer` | `{ fromName, card }` (to the other player) |
| `offerSent` | `{ toName, card }` (to the chooser) |
| `questionOpen` | `{ card, askerId, answererId }` |
| `questionClosed` | `{ byId, bothClosed }` |
| `duelIntro` | `{ gameId, title, howTo, seed, playerIndex, extra }` |
| `duelStart` | `{ startAt }` |
| `duelState` | game-specific snapshot |
| `duelPaused` / `duelResumed` | `{ waitingFor, secondsLeft }` |
| `duelEnd` | `{ winnerId, winnerName, reason }` (`reason`: `"win"`, `"forfeit"`, `"time"`) |
| `leftRoom` | `{ reason }` |
| `error` | `{ message }` |
| `pong` | `{ t0, serverTime }` |

A card sent to clients is a copy: `{ id, text, level, wild, packName, packColor }`.

## 9. Room state machine (`server/rooms.js`)

```
room {
  code, hostId, players: Map<userId, player>,
  phase: "lobby" | "searching" | "offer" | "duel" | "question",
  packIds, deck: Deck,              // built from the host's packs at createRoom, rebuilt on setPacks
  held: Map<userId, card|null>,     // the card on each player's table
  history: Map<userId, card[]>,     // newest first, max 60
  offer: { chooserId, targetId, card } | null,
  question: { card, askerId, answererId, closed: Set<userId> } | null,
  duel: { gameId, seed, state, startedAt, paused } | null,
  lastGameIds: []                   // last 3 duel games, to avoid repeats
}
```

| Phase | What can happen |
|---|---|
| `lobby` | join, leave, setPacks, startGame (host, 2 players) → `searching` |
| `searching` | both players `pull` freely. The **first** valid `accept` wins: phase → `offer`, `stealOffer` to the other player, `offerSent` to the chooser. Any later `accept` gets an error toast "[Name] chose first." |
| `offer` | nobody pulls. The target answers: **Nah** → `question` with asker = chooser, answerer = target. **Duel** → `duel`. The offer has no timeout. |
| `duel` | section 11. At the end: `question` with asker = winner, answerer = loser. |
| `question` | each player sends `closeQuestion`. A player who closed may `pull` again. When both have closed → `searching`. |

The accepted card counts as drawn. The other player's held card stays on their table through the whole offer/duel/question and is still there after Close.

If the guest leaves, the room goes back to `lobby` with the host alone; the code still works. If the host leaves, the room closes and the guest gets `leftRoom { reason: "The host left the room." }` and falls back to single player.

## 10. Single player

Runs fully in the browser with the same `Deck` class from `shared/deck.js` and the packs from `GET /api/packs`. No WebSocket needed. Selected packs, level and collapsed categories are saved in `localStorage` (`cg.active.v1`, `cg.level.v1`, `cg.collapsed.v1`). On first visit only `core` packs are on. History and drawn cards are not saved: reloading starts a new game. "Single player" in the lobby modal resets the pulled cards and history.

## 11. Duels

### 11.1 Flow

1. **Pick**: the server picks a random class from `MINIGAMES` (only `meta.enabled` games whose `serverPrepare` did not return `false`), never one of the last 3 played in this room (fewer if fewer games exist).
2. **Intro screen** (both players, overlapping transitions): the STEAL popup shrinks away while the duel screen expands in. It shows the game title big, a one-line goal, the controls for the player's device (touch or keyboard/mouse, detected with `matchMedia('(pointer: coarse)')`), and both names in `--p1` / `--p2`. Each client loads the game module and assets, then sends `duelReady`.
3. **Countdown**: when both are ready, the server sends `duelStart { startAt }` about 3.5 s ahead. Both clients show `3, 2, 1, GO` timed against server time.
4. **Play**: section 12.
5. **Result** (11.4).

### 11.2 Arena and rendering

- One `<canvas>` per duel, logical size **540 × 960** (portrait), scaled to fit and letterboxed in the page colour; `devicePixelRatio` handled.
- For games with `meta.twoEnded: true` (air hockey, ping pong, pool), each player sees **their own side at the bottom**: `duelScreen.js` rotates the canvas 180° for player index 1, and `controls.js` un-rotates pointer input. Game code always works in the canonical player-0 coordinates.
- Flat look: solid shapes, the `--p1` / `--p2` colours, `--ink` lines, `--bg` / `--panel` fields. No textures.
- A thin top bar shows both names, the score and the time left.

### 11.3 Fairness and limits

- Every game has a **time cap**. When it runs out, the higher score wins; a tie goes to the game's sudden-death rule.
- Every game has a defined **tie-break**, so `duelEnd` always names one winner.
- The server validates inputs (ranges, rates) and ignores impossible ones.

### 11.4 Result

The duel screen shows **"[Name] wins!"** large in that player's colour, and under it "[Name] asks the question." Hold for 2.2 s, then flow back (overlapping) to the card table in the question view (5.8): the card reappears in slot a with the "You are asking" / "You are answering" banner and the Close button.

## 12. Duel games

### 12.1 Minigames are classes in one array

**Main design goal: an AI agent (or a developer) must be able to add a new minigame at any time by writing one class in one new file and adding one line to an array.** Nothing else in the app (server, room logic, duel screen, lobby) may need to change. The duel framework only ever talks to the base class interface below, never to a specific game.

Files:

```
shared/games/
  Minigame.js          the base class (below)
  registry.js          export const MINIGAMES = [ QuickDraw, TugOfWar, AirHockey, ... ];
  QuickDraw.js         one class per game, one game per file, file name = class name
  AirHockey.js
  ...
  util/                shared helpers games may use: seeded random, vector math, Rapier world setup, collision helpers
client/scripts/duel/
  duelScreen.js        intro, countdown, canvas sizing, render loop, result (generic; knows no game by name)
  controls.js          builds touch controls and keyboard/mouse mapping from a game's declared controls
  netSync.js           snapshot buffer + interpolation, own-player prediction (generic)
server/
  duelRunner.js        runs any Minigame instance: 60 Hz loop, inputs, snapshots, time cap, pause, forfeit (generic)
```

Each game class lives in `/shared`, so the **same file** runs on the server (authoritative simulation) and in the browser (drawing, prediction, and solo play). A game file must not touch the DOM or Node APIs at import time; `render()` only uses the canvas context it is given. Server-only work (for example reading MIDI files) goes in `static async serverPrepare()` and uses a dynamic `await import(...)`, so the browser never loads it.

The base class (`shared/games/Minigame.js`):

```js
export class Minigame {
  // ---- metadata: every subclass overrides this ----
  static meta = {
    id: "base",                 // unique, camelCase, also the minigameFiles folder name
    title: "Base",
    goal: "One line shown on the intro screen.",
    kind: "realtime",           // "realtime" | "turn" | "event" | "solo" (see the table below)
    maxDurationMs: 60000,       // time cap; the framework enforces it
    howTo: { touch: "Drag your paddle.", keys: "Move the mouse." },
    controls: [],               // declared inputs, built by controls.js (list below)
    twoEnded: false,            // true = player 1 sees the arena rotated 180° (own side at the bottom)
    assets: [],                 // files in shared/minigameFiles/<id>/ the client must load before duelReady
    enabled: true               // false = never picked at random (work in progress)
  };

  // ---- server side (prepare once at startup) ----
  static async serverPrepare(ctx) {}       // ctx: { filesDir, log }. Return false to disable the game (e.g. no usable songs).
  static pickExtra(rng) { return {}; }     // per-duel choices sent to both clients (e.g. which song or track)

  // ---- both sides ----
  constructor({ seed, playerNames, playerIndex, extra, isServer }) {
    this.seed = seed; this.playerNames = playerNames;
    this.playerIndex = playerIndex;        // null on the server
    this.extra = extra; this.isServer = isServer;
    this.rng = makeRng(seed);              // seeded random from util/, never Math.random inside a game
    this.scores = [0, 0];
  }
  init() {}                                // build the world
  onInput(playerIndex, input) {}           // server: validate and apply. Client: apply own input for prediction.
  step(dtMs) {}                            // advance the simulation (server 60 Hz; client for prediction/solo)
  getSnapshot() { return {}; }             // small JSON the server sends as duelState
  applySnapshot(snapshot) {}               // client: receive server state
  getProgress() { return null; }           // solo games: { score, done } shown to the opponent
  isFinished() { return null; }            // null, or { winner: 0 | 1, reason: "win" | "time" }
  onTimeUp() { return { winner: 0 }; }     // called at maxDurationMs; MUST return one winner (apply the tie-break)

  // ---- client only ----
  async loadAssets(api) {}                 // api.fileUrl(name) -> "/shared/minigameFiles/<id>/<name>"
  render(ctx, view) {}                     // view: { width: 540, height: 960, alpha, now, playerIndex, colors }
  destroy() {}                             // free physics worlds, audio, timers
}
```

Declared `controls` (built for both touch and keyboard/mouse by `controls.js`, which calls `onInput` locally and sends `duelInput`):

| Control | Example | Input the game receives |
|---|---|---|
| `{ type: "pointer", id: "aim" }` | mallet, paddle | `{ id, x, y, down }` in arena coordinates (already un-rotated for player 1) |
| `{ type: "drag", id: "shot" }` | pool cue, hoops flick | `{ id, phase: "start" \| "move" \| "end", x, y }` |
| `{ type: "joystick", id: "move", side: "left" }` | sumo, tanks | `{ id, x, y }` each -1..1; keys WASD/arrows map to it |
| `{ type: "button", id: "dash", label: "Dash", keys: ["Space"] }` | dash, kick, fire | `{ id, down }` |
| `{ type: "swipe", id: "turn", keys: "arrows" }` | light cycles | `{ id, dir: "up" \| "down" \| "left" \| "right" }` |
| `{ type: "tap", id: "tap", keys: ["Space"] }` | quick draw, tug of war | `{ id, t }` (`t` in server time) |
| `{ type: "lanes", id: "lane", count: 4, keys: ["KeyD","KeyF","KeyJ","KeyK"] }` | piano tiles | `{ id, lane, down, t }` |
| `{ type: "grid", id: "cell" }` | connect four, memory | `{ id, x, y }` in arena coordinates |

A game that needs something unusual may add `static customControls(api)` and build its own; the declared list is the default.

How each kind is synced (server-authoritative; all handled by `duelRunner.js` / `netSync.js`, not by the game):

| Kind | Server | Client |
|---|---|---|
| `realtime` | simulates at 60 Hz, sends snapshots at 30 Hz | sends input on change (max 60/s); draws the opponent and the ball ~100 ms in the past by interpolating snapshots; predicts its **own** paddle/car/body locally and eases it toward the server position |
| `turn` | applies moves, runs the shot simulation to rest, sends the result as keyframes | plays the keyframes back; only the active player can send input |
| `event` | owns all timing and counting | sends taps |
| `solo` | sends the same seed to both; receives live progress and the final report; checks the report is plausible (score not above the maximum possible, time not below the minimum possible) | each player plays their own copy locally; the opponent's live score/progress is shown in the top bar |

Use Rapier (`@dimforge/rapier2d-deterministic-compat`, as in NetworkSync) for rigid-body games. Grid games use plain code.

### 12.2 The games

| id | Game | Kind | Rules and win | Touch | PC | Cap / tie-break |
|---|---|---|---|---|---|---|
| `pool8` | 2D 8-ball pool | turn | Top-down table, 15 balls. Random breaker. First potted ball sets solids/stripes. Pot your group then the 8 to win; potting the 8 early loses. Scratch or no legal hit = opponent gets ball in hand. 30 s shot clock. | drag back from the cue ball to aim and set power, release to shoot | same with the mouse | 6 min: more of own group potted wins; tie → the next ball potted wins |
| `airHockey` | Air hockey | realtime | Each mallet stays in its own half. First to 5 goals. | drag the mallet | mouse | 2 min: higher score; tie → next goal wins |
| `pingPong` | Ping pong (top-down) | realtime | Paddles move freely in their own end zone; paddle speed at contact adds spin (curve). Ball must bounce once on the far side. Serve switches every 2 points. First to 7. | drag the paddle | mouse | 3 min: higher score; tie → next point wins |
| `sumo` | Sumo push | realtime | Two heavy pucks on a round platform that starts shrinking after 10 s. Push the other off. Best of 3 rounds. | virtual joystick + dash button (1.5 s cooldown) | WASD/arrows + Space dash | 45 s per round: closer to the centre wins the round |
| `lightCycles` | Light cycles | realtime | Grid arena; both bikes leave a wall; turn 90°; speed rises over time. Crash into any wall or trail and lose the round. Best of 3. | swipe to turn | arrows / WASD | 60 s per round: a draw (both crash on the same tick) replays the round |
| `tankRicochet` | Tank ricochet | realtime | Small maze generated from the seed. Bullets bounce up to 5 times; max 3 own bullets at once; one hit wins the round. Best of 3. | left joystick moves, right joystick aims, release to fire | WASD moves, mouse aims, click fires | 60 s per round: the round replays |
| `headSoccer` | Head soccer | realtime | Side view, big heads, bouncy ball, one goal each side. First to 3. | left / right / jump / kick buttons | A/D or arrows, W/Up jump, Space kick | 90 s: higher score; tie → next goal wins |
| `racing` | Top-down racing (F1 style) | realtime | One of 3 tracks (defined in `shared/games/racing/tracks.js`), 3 laps, checkpoints in order (no shortcuts), off-track slows you down, cars collide. First across the line after lap 3 wins. Show lap counter, position and a minimap. | left / right steering buttons, gas and brake buttons | arrows or WASD | 4 min: whoever is further along (laps, checkpoints, distance) wins |
| `hoops` | Hoops | solo | 40 s of free throws each, at the same time. Flick the ball toward the hoop; the hoop starts moving side to side after 5 baskets. Swish = 3, normal basket = 2. Highest score wins. | flick up | drag and release with the mouse | tie → 10 s sudden death, repeated until different |
| `pianoTiles` | Piano tiles | solo | Both play the same random song (12.3) at the same time, 4 lanes. Hit tiles as they reach the line: Perfect 3, Good 2, OK 1; a miss breaks the combo; combo multiplier up to ×4. A long note is a hold tile. Highest score wins. | tap / hold lanes | D F J K | song end or 75 s; tie → higher max combo, then fewer misses, then a quick draw round |
| `quickDraw` | Quick draw | event | Server picks a random delay of 1.5–5 s and a server-time moment to show **DRAW!**. Each client measures its own reaction time from the moment DRAW! was drawn (synced clock) and sends it; the faster wins the round. Tapping before DRAW! loses that round. Best of 5. | tap anywhere | Space or click | a tie in ms replays the round |
| `tugOfWar` | Tug of war | event | The rope moves toward whoever taps faster (server counts taps, max 15 per second counted per player). Pull the flag over your line. | tap fast | Space or click fast | 20 s: the rope's side wins; exactly centred → 5 s overtime |
| `connectFour` | Connect Four | turn | 7 × 6 grid, random first player, 10 s turn timer (a random legal move on timeout). Four in a row wins. | tap a column | click a column, or 1–7 | full board → rematch with the other player starting |
| `memoryRace` | Memory race | solo | Same 4 × 4 grid (8 pairs, flat icons drawn in canvas) from the seed. Each clears their own copy. First to clear all pairs wins (server compares finish times reported with the server clock). | tap cards | click cards | 90 s: more pairs found wins; tie → fewer flips wins |

### 12.3 Piano tiles assets

- Songs live in `shared/minigameFiles/pianoTiles/`: each song is an **MP3** (what players hear) plus a **MIDI** file (`.mid`, the melody; one note = one tile). `songs.json` lists them (format in section 14.2).
- At startup `PianoTiles.serverPrepare()` reads every song with `@tonejs/midi` (dynamic import) and builds a chart:
  1. Take the track named in `melodyTrack` (index or name), else the first track whose name contains "melody", else the track with the most notes.
  2. Each note is one tile. Notes that start within 60 ms of each other (chords) keep only the highest note.
  3. Lane: sort the distinct pitches of the melody and split them into 4 equal groups; low pitches on the left. If 3 tiles in a row would land in the same lane and the pitch changes, move the third to the nearest free lane so the lanes follow the melody's ups and downs.
  4. A note of 400 ms or longer becomes a hold tile.
  5. Apply `offsetMs`.
- `PianoTiles.pickExtra()` picks a random usable song and puts `{ songId, tiles }` (the chart) in `duelIntro.extra`. In `loadAssets()` the client loads the MP3 and resolves only when the audio can play through, so `duelReady` is sent after that.
- The client plays the MP3 with Web Audio and schedules tiles from `AudioContext.currentTime`, both started at `startAt`, so both players hear and see the song in sync.
- A song with a missing MP3 or an unreadable MIDI is skipped with a warning at startup. If no song is usable, `serverPrepare()` returns `false` and the game is left out of the random pick.

### 12.4 How to add a minigame (instructions for an AI agent)

Keep this section, word for word, in the README under "Adding a minigame".

1. Read `shared/games/Minigame.js` and one existing game of the same `kind` (for example `QuickDraw.js` for `event`, `AirHockey.js` for `realtime`, `ConnectFour.js` for `turn`, `MemoryRace.js` for `solo`). Copy its structure.
2. Create `shared/games/<ClassName>.js` with `export class <ClassName> extends Minigame`. Fill in `static meta` with a new unique `id`.
3. Implement `init`, `onInput`, `step`, `getSnapshot`, `applySnapshot`, `isFinished`, `onTimeUp` and `render`. Add `getProgress` for `solo` games. Use `this.rng`, never `Math.random`. Validate every input in `onInput` (ranges, rates, whose turn it is).
4. Make sure the game always ends with exactly one winner: a time cap in `meta.maxDurationMs`, and a tie-break in `onTimeUp`.
5. If the game needs files (sounds, images, songs, levels), put them in `shared/minigameFiles/<id>/`, list the ones the client needs in `meta.assets`, load them in `loadAssets`, and describe the folder format in the README.
6. Add one line to the array in `shared/games/registry.js`: `import { <ClassName> } from "./<ClassName>.js";` and add `<ClassName>` to `MINIGAMES`.
7. Test it without a second player: open `/?duel=<id>` while the server runs with `DEBUG_DUELS=1`. The server then starts a duel against a bot that sends random valid inputs (every game's `meta.controls` is enough for the bot to do that). Play it on a phone-sized window and on a PC window.
8. Do not edit `duelRunner.js`, `duelScreen.js`, `controls.js`, `netSync.js`, `rooms.js` or `main.js` to add a game. If the game truly needs a framework change, make the change generic (new control type, new hook on the base class with a default that does nothing) and document it in the base class.

The server checks the registry at startup and refuses to start, with a clear message, if two games share an `id`, a class does not extend `Minigame`, or `meta` is missing a required field.

## 13. Input and accessibility

- `Space` pulls (not while focus is on a button, input or textarea). `1` `2` `3` choose the level, `L` opens the picker, `Enter` presses Accept / Close when visible, `Escape` closes the side panel, the modal or the level picker (never a duel).
- `aria-pressed` on pack toggles and level rows, `aria-expanded` on category toggles and the Packs button, `aria-live="polite"` on the card text, `role="dialog"` + `aria-modal` on the modals, `role="status"` on toasts.
- Duel touch controls are at least 56 × 56 px and placed in the bottom third, away from the arena where possible.
- During a duel, `touch-action: none` on the canvas and controls, and no page scroll.

## 14. README.md (the app must ship with this)

The README explains, in plain English:

1. **Run locally**: `npm install`, `npm run dev`, open the printed address.
2. **Deploy**: any Node host with WebSocket support behind HTTPS (for example Render, Railway or a VPS with a reverse proxy). Set `PORT` if the host requires it. Free hosts that sleep drop the rooms when they sleep.
3. **The packs file**, section 14.1.
4. **The minigame files**, section 14.2.
5. **Adding a minigame**, section 12.4 word for word.

### 14.1 `shared/packs.json`

The full format from section 6.1, field by field:

| Field | Required | Meaning |
|---|---|---|
| `id` | recommended | unique id; letters, digits and dashes. Made from the name if missing. |
| `short_name` / `name` | yes | the name shown in the Packs panel (max 60 characters) |
| `description` | no | one line under the name (max 200 characters) |
| `players` | no | shown as "2+ players" when there is no description |
| `category` | no | the group in the Packs panel, for example "Main packs" or "Expansion packs" |
| `color` | no | `#rgb` or `#rrggbb` |
| `core` | no | `true` = switched on by default |
| `levels` + `questions` | one of the two shapes | deck format: one question list per level name |
| `cards` | one of the two shapes | app format: `{ "text", "level", "type" }` objects or plain strings |

Plus: how levels are detected, what level 0 means, how wild cards are marked (`"Wild Card ..."` prefix or `"type": "wild"`), and a note that the server reloads the file automatically when it changes and logs any problems.

### 14.2 `shared/minigameFiles/`

All extra files for duel games live here, one folder per game. For now only `pianoTiles/` is used:

```
shared/minigameFiles/pianoTiles/
  songs.json
  fur-elise.mp3
  fur-elise.mid
```

```json
{
  "songs": [
    {
      "id": "fur-elise",
      "title": "Für Elise",
      "composer": "Beethoven",
      "mp3": "fur-elise.mp3",
      "mid": "fur-elise.mid",
      "melodyTrack": 0,
      "offsetMs": 0,
      "startAtMs": 0,
      "lengthMs": 75000
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `id` | unique, used in URLs |
| `title`, `composer` | shown on the intro screen |
| `mp3`, `mid` | file names in the same folder |
| `melodyTrack` | optional: MIDI track index or name holding the melody |
| `offsetMs` | optional: shifts every tile; positive = later. Use it when the MP3 has silence at the start that the MIDI does not. |
| `startAtMs`, `lengthMs` | optional: which part of the song is played in a duel (default from 0, 75 s) |

The README also says: MIDI type 0 or 1 both work; the MIDI and the MP3 must line up in time, and the easiest way to get that is to export the MP3 from the same MIDI (for example in MuseScore).

## 15. Decisions made for this version

These are deliberate. Change them on purpose.

- Rooms hold exactly 2 players.
- Both players search at the same time from one shared deck; the first Accept wins the race.
- Nah: chooser asks, Nah-sayer answers. Duel: winner asks, loser answers.
- Steal offers have no timeout.
- Accept stays disabled until both players have closed the current question.
- Pulling again without Accept skips the card (it counts as drawn).
- Single player Accept opens the question view with "Your question".
- Each player picks their own level, also in a room.
- No client pack import; packs only come from `shared/packs.json`.
- Disconnects have a 120 s grace (15 s during duels, then forfeit).

## 16. Build order

1. Server skeleton from the NetworkSync patterns: static serving, `/api/packs`, packs loading + watching, WebSocket hello/welcome, heartbeat.
2. `shared/deck.js` and single player with the full card table UI and both card animations (sections 4, 5.1–5.4, 5.6, 5.8, 7, 10).
3. Lobby modal, names cookie, create/join/start, player list in the side panel, reconnect.
4. Room phases: shared deck, simultaneous search, accept race, STEAL popup, Nah, question view, close.
5. Duel framework: `Minigame` base class, `registry.js`, `duelRunner.js`, `duelScreen.js`, `controls.js`, `netSync.js`, the `DEBUG_DUELS` bot, with `quickDraw` as the only game (intro, countdown, result, forfeit, return to question view).
6. The other games, each added **only** by the steps in 12.4, simplest first: `tugOfWar`, `connectFour`, `memoryRace`, `hoops`, `airHockey`, `pingPong`, `sumo`, `lightCycles`, `tankRicochet`, `headSoccer`, `pool8`, `racing`, `pianoTiles`.
7. README.

## 17. Acceptance checklist

1. `npm install && npm start` serves the app; the first screen matches notes.pdf page 1 (empty history slots, "Pull first card", bobbing arrow, deck).
2. Tapping the deck runs animation #1 (lift, deck settles, travel with back showing, flip). Pulling again runs animation #2 into #1 with a 200 ms overlap; the d card is covered by the c card before it disappears.
3. Holding the deck opens the level picker; picking a level changes the accent colour and the deck counts.
4. Pulling every card of a level gives no repeats; the next pull reshuffles with the toast.
5. Editing `shared/packs.json` on disk changes the packs for a new single-player game without restarting; a broken pack is skipped with a logged warning.
6. No HTTP route or WebSocket message can change `shared/packs.json`.
7. Create Room shows a 6-character code and the host's name; joining from a second device adds the name on both lists; Start is disabled until 2 players are in and never enabled for the guest.
8. The room uses the host's packs; the guest's Packs panel is read-only.
9. Both players can pull at once and never see the same card; the first Accept sends the STEAL popup to the other player; the other player's later Accept is refused.
10. Nah opens the question view for both: chooser "You are asking", other "You are answering".
11. Duel picks a random game (not one of the last 3), shows the intro with the right controls for the device, counts down in sync, and ends with "[Name] wins!", then the question view with the winner asking.
12. Each of the 14 games ends with exactly one winner, including on time-out and ties.
13. Locking one phone for 30 s outside a duel and coming back resumes the room; during a duel the game pauses and the absent player forfeits after 15 s.
14. Host leaving closes the room for the guest with a toast.
15. At 375 px wide every screen fits without horizontal scroll; every duel is playable by touch.
16. With `prefers-reduced-motion`, all animations jump to their end states.
17. Every animation uses only the three easing curves in section 4.2, and no sequential step waits for the previous one to finish.
18. A new test game (a class that extends `Minigame`, where the first tap wins) added by the 12.4 steps alone, with no other file changed, shows up in random duels and works with `/?duel=<id>`.
19. Duplicate game ids or a class that does not extend `Minigame` stop the server at startup with a clear message.
