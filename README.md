# Common Grounds Online

A conversation card game for two people. Questions are cards in three levels (1 Perception, 2 Connection, 3 Reflection). In an online room both players search the same deck at the same time; whoever presses **Accept** first has chosen a question, and the other player can say **Nah** (the chooser asks, they answer) or **Duel!!!** (a random mini-game decides who asks). The question itself is answered outside the app: in person, on a call or on WhatsApp.

Single player works fully in the browser and needs no WebSocket.

## 1. Run locally

Needs Node.js 20 or newer.

```
npm install
npm run dev
```

Open the address the server prints (`http://localhost:3000`, and the LAN address for a phone on the same Wi-Fi). `npm start` runs the server without nodemon. The port comes from the `PORT` environment variable, default 3000.

Other scripts:

| Command | What it does |
|---|---|
| `npm run debug` | Same as `dev`, with duel debugging on (`--debug-duels`). Open `/?duel=<id>` to play any minigame against a bot, for example `http://localhost:3000/?duel=headSoccer`. Setting `DEBUG_DUELS=1` does the same. |
| `npm run test:games` | Plays every minigame bot against bot, 6 times each, on a fake clock (takes seconds). Fails on any exception or a duel without exactly one winner. |
| `node tools/simulateGames.js headSoccer --runs 20 --verbose` | One game, more runs, with a log per run. |
| `node tools/simulateGames.js --file shared/games/Foo.js` | A game that is not in `registry.js` yet. |

## 2. Deploy

Any Node host with WebSocket support behind HTTPS works, for example Render, Railway, or a VPS with a reverse proxy (nginx, Caddy) in front of `npm start`.

- Set `PORT` if the host requires it.
- The client uses `wss://` when the page is served over `https://`, so put HTTPS in front of the server.
- The server pings every socket every 25 s, which keeps connections alive behind most proxies. A proxy must allow WebSocket upgrades on the same path as the page.
- Rooms live in memory. Free hosts that sleep drop all rooms when they sleep, and a restart drops them too.
- Single player still works when the WebSocket cannot connect.

## 3. The packs file: `shared/packs.json`

All cards come from this one file. The owner uploads it by hand. There is no route, message or screen that writes it.

The server reads the file at startup and again whenever it changes on disk (500 ms after the last change). Running rooms keep the cards they started with; new rooms and new single-player games get the new file. Every problem is logged on the server with the pack's index and name, and that pack is skipped; the rest still load. If the file is missing or is not valid JSON, the server keeps the last good packs (or starts with none), and the Packs panel shows "No card packs on the server yet."

The file is `{ "version": 1, "packs": [ ... ] }`. A bare top-level array of packs is accepted too.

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

### Fields

| Field | Required | Meaning |
|---|---|---|
| `id` | recommended | unique id; letters, digits and dashes. Made from the name if missing. A duplicate id gets `-2`, `-3`, ... and a warning. |
| `short_name` / `name` | yes | the name shown in the Packs panel (max 60 characters). `title` also works. |
| `description` | no | one line under the name (max 200 characters) |
| `players` | no | shown as "2+ players" when there is no description |
| `category` | no | the group in the Packs panel, for example "Main packs" or "Expansion packs". Empty means "Other packs". |
| `color` | no | `#rgb` or `#rrggbb` (anything else is ignored) |
| `core` | no | `true` = switched on by default |
| `levels` + `questions` | one of the two shapes | deck format: one question list per level name |
| `cards` | one of the two shapes | app format: `{ "text", "level", "type" }` objects or plain strings |

Other fields (`preview`, `backDesc`, `theme`, ...) are ignored, so decks from the old single-file version can be pasted in unchanged. A pack with no cards is skipped with a warning.

### How the level of a card is found

- **Deck format** (`levels` + `questions`): group `i` of `questions` belongs to `levels[i]`.
  - A level name containing "final" is level 3.
  - A level name containing "level 1", "level 2" or "level 3" is that level.
  - Otherwise, if the pack has more than one non-final group, group `i` is level `min(i + 1, 3)`.
  - If the pack has only one group, its cards are level 0.
  - A flat array of strings counts as one group.
- **App format** (`cards`): the text is in `text`, `question`, `prompt`, `card` or `content`, or the card is a plain string. The level comes from `level` or `lvl`: the numbers 1–3 are kept, a string gives the first digit 1–3 it contains, anything else is 0.

**Level 0 means "in every level"**: the card can be pulled at level 1, 2 and 3.

### Wild cards

A card is a wild card when its text starts with `Wild Card` (any case; that prefix is removed from the text), or, in the app format, when it has `"wild": true` or a `type` containing "wild" (any case). Wild cards show "★ Wild card" and a ring in the level colour.

### Text clean-up

Whitespace is collapsed and trimmed, text is cut at 500 characters, and empty cards are dropped. `[#hex](word)` becomes `word`, and a trailing `<Show name>` becomes ` (Show name)`.

## 4. The minigame files: `shared/minigameFiles/`

Extra files for duel games (sounds, images, levels) go here, one folder per game id: `shared/minigameFiles/<id>/`. No game uses this at the moment, so the folder does not exist yet.

### Quiz questions

The questions of the Billionaire Quiz duel are in `shared/games/quiz/questions.js`, one line each: `['Question?', 'Right answer', 'Wrong', 'Wrong', 'Wrong']`. The right answer always comes first in the file; the game shuffles the answers. A question can be up to 110 characters and an answer up to 30. The server checks the list when it starts: if a line is wrong, it logs which one and leaves the quiz out of the duels. Restart the server after a change (`npm run dev` does that by itself).

### Facts, guesses and riddles

Three more duels have their own list in `shared/games/quiz/`. Each works like the quiz list: one line per entry, checked when the server starts (format, lengths, duplicates), and a wrong line is logged and leaves that game out of the duels.

**Fact Blitz: `facts.js`** has two lists. A duel takes 7 or 8 questions from each.

- `TRUE_FALSE`: `['A true statement.', true]` or `['A false statement.', false, 'What is true instead.']`. A statement can be up to 100 characters, the correction (shown after the answer) up to 60. Between 40% and 60% of the statements must be true.
- `HIGHER_LOWER`: `['Which is taller?', 'Eiffel Tower', 330, 'Statue of Liberty', 93, 'm']`: question (up to 50), thing (up to 28), its value, other thing, its value, unit (up to 12, may be empty). The higher value wins, except for the questions in `LOWER_WINS` ("Which came first?"). The unit `'year'` shows a plain year. The two values may not be equal.

**Closest Guess: `guesses.js`**: `['How many keys does a piano have?', 88, 20, 200, 1, 'keys']`: question (up to 110), answer, lowest and highest value of the slider, step, unit (up to 16). The slider needs 15 to 1000 steps. The answer may not be near the middle (45% to 55% of the slider) or in the outer 5%, because that gives it away.

**Emoji Riddle: `riddles.js`**: `['🦁👑', 'THE LION KING', 'Film']`: 1 to 5 emojis, the answer, the category that is shown as a hint (up to 12). An answer has only A-Z and single spaces, 4 to 14 letters, and no word longer than 10. Only use emojis from Emoji 12 (2019) or earlier, and no flags, skin tones or joined emojis: older phones and Windows do not draw them.

### Sounds and music

Sound effects and music play on the main screen and in duels. Everything is mixed low, because players are usually on a video call, and the music is far below speech.

- `client/scripts/audio/sounds.js` lists every effect with its volume, the songs, and the stand-ins (sounds without their own recording that use another one).
- `client/sounds/` and `client/music/` hold the files the game downloads. Make them from the original recordings with `node tools/prepareSounds.js "<folder>"` (needs ffmpeg; the originals are only read). It trims silence, makes all effects about equally loud and shrinks the songs.
- **New effect:** put `<name>.mp3` or `.wav` in the folder with the originals, add `<name>` to `SOUNDS` (and remove it from `STAND_INS`), run the tool.
- **Main screen effects:** `main-card-flip` plays when a card you pulled turns over, `popup` when the other player accepted a card and you are asked Nah or Duel. Their files in `client/sounds/` are the original recordings and the only copies: they are marked `original` in `SOUNDS`, the tool never touches them, and `vol` alone sets how loud they are.
- **New duel song:** put it in the `music` subfolder, add its name to `SONGS`, run the tool.
- **New menu song:** put the `.mp3` in `client/music/` yourself and add its name to `MENU_SONGS` with a gain that makes it as loud as the others. The tool never touches menu songs; the files in `client/music/` are the originals.
- **Mute:** the speaker button silences everything on that phone and is remembered. It is at the bottom right of the main screen, and in the header during a duel (in the place of Packs).
- **Volume:** `MASTER` and `MUSIC` at the top of `client/scripts/audio/audio.js`.
- **Menu music** starts at the first tap, because browsers allow no sound before one. The playlist is shuffled and never plays a song twice in a row.
- **Duel music:** the song and its starting point (somewhere in the first half) come from the duel's seed: random per duel, the same on both phones. When the duel's intro opens, the menu music fades out, and then the duel song fades in. It loops, and stops on a pause and at the result. Its place in the song follows the server clock since the intro, so both phones stay together.
- After the duel the menu playlist is shuffled again and fades in, at a random point in the first half of a song.

## 5. Adding a minigame

1. Read `shared/games/Minigame.js` and one existing game of the same `kind` (for example `QuickDraw.js` for `event`, `HeadSoccer.js` for `realtime`, `ConnectFour.js` for `turn`, `MemoryRace.js` for `solo`). Copy its structure.
2. Create `shared/games/<ClassName>.js` with `export class <ClassName> extends Minigame`. Fill in `static meta` with a new unique `id`.
3. Implement `init`, `onInput`, `step`, `getSnapshot`, `applySnapshot`, `isFinished`, `onTimeUp` and `render`. Add `getProgress` for `solo` games. Use `this.rng`, never `Math.random`. Validate every input in `onInput` (ranges, rates, whose turn it is).
4. Make sure the game always ends with exactly one winner: a time cap in `meta.maxDurationMs`, and a tie-break in `onTimeUp`.
5. If the game needs files (sounds, images, levels), put them in `shared/minigameFiles/<id>/`, list the ones the client needs in `meta.assets`, load them in `loadAssets`, and describe the folder format in the README.
   For sound effects, list their names in `meta.sounds` and follow the SOUND part of the header in `Minigame.js`.
6. Add one line to the array in `shared/games/registry.js`: `import { <ClassName> } from "./<ClassName>.js";` and add `<ClassName>` to `MINIGAMES`. It is then in the random pick (`meta.enabled: false` keeps it out). The pick never repeats a room's last 3 games and favours games the room has played less; both numbers are in `shared/constant.js` (`duelRecentGames`, `duelReplayWeight`).
7. Test it without a second player: open `/?duel=<id>` while the server runs with `DEBUG_DUELS=1`. The server then starts a duel against a bot that sends random valid inputs (every game's `meta.controls` is enough for the bot to do that). Play it on a phone-sized window and on a PC window.
8. Do not edit `duelRunner.js`, `duelScreen.js`, `controls.js`, `netSync.js`, `rooms.js` or `main.js` to add a game. If the game truly needs a framework change, make the change generic (new control type, new hook on the base class with a default that does nothing) and document it in the base class.

The server checks the registry at startup and refuses to start, with a clear message, if two games share an `id`, a class does not extend `Minigame`, or `meta` is missing a required field.

Before step 7 it also helps to run `node tools/simulateGames.js --file shared/games/<ClassName>.js`: it plays the game bot against bot in fast-forward and fails on any exception or a duel without one winner.

## 6. Layout of the code

```
client/      the browser app (plain ES modules, no build step)
server/      Express 5 + ws: rooms, duel runner, packs loading
shared/      code and data used by both sides: deck logic, messages, the minigames, packs.json
tools/       the game harness, the sound file tool
```
