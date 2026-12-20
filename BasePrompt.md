# Common Ground: rebuild specification

This document tells an AI (or a developer) how to rebuild the **Common Ground** web app exactly as it is now. It is the base for new versions. Build everything in sections 1–12 first, check it against section 13, and only then add new features (section 14).

The reference implementation is `index.html` in this folder. When this document and `index.html` disagree, `index.html` is the truth for the current version.

---

## 1. What the app is

A conversation card game played on one screen, passed around or shared between people.

- Cards are questions (and some "wild card" actions) split into **3 levels**.
- The player picks a level and **pulls** a random card from it.
- Cards come from **packs** (decks). The player switches packs on and off; all cards of the switched-on packs are shuffled together per level.
- A card is never repeated within a level until that level's deck is used up; then the level reshuffles.
- The card on the table is shown big. The **3 cards pulled before it** are shown in a "Previously pulled" list.
- The player can import extra packs from files, from a whole folder, or by pasting text.

## 2. Hard constraints

| Constraint | Detail |
|---|---|
| One file | Everything (HTML, CSS, JS, built-in pack data) is inside a single `index.html`. No external scripts, fonts, images or CDNs. |
| Runs from disk | Must work when opened by double-click (`file://`). So: no `fetch()` of local files, no ES modules, no service worker requirement. Built-in data is an inline `<script>` that sets `window.BUILTIN_PACKS`. |
| No build step | Plain ES5-style JavaScript (`var`, `function`), wrapped in one IIFE with `"use strict"`. No frameworks. |
| Mobile and PC | Responsive layout (section 5). Touch and mouse. Keyboard shortcuts on PC. |
| Private | Nothing is uploaded anywhere. Imported packs and settings are stored only in `localStorage`. |
| Safe rendering | All card and pack text is inserted with `textContent` / `createTextNode`, never `innerHTML`, because imported files are untrusted. |
| Storage may be blocked | Every `localStorage` call is wrapped in `try/catch`. If saving fails, show one toast (section 9) and keep working in memory. |

## 3. File layout

```
CommonGrounds/
  index.html            the whole app (built-in decks inline)
  README.md             user-facing instructions
  REBUILD_SPEC.md       this file
  packs/
    sample-pack.json    example import pack in the app pack format
```

`index.html` contains, in this order:

1. `<head>`: charset, viewport `width=device-width, initial-scale=1, viewport-fit=cover`, title `Common Ground · conversation cards`, `<meta name="theme-color" content="#f4f1ea">`, one `<style>` block.
2. `<body>`: the markup in section 6.
3. `<script>` #1: a comment describing the deck format, then `window.BUILTIN_PACKS = [ ... ];` (the built-in deck data).
4. `<script>` #2: the app, one IIFE.

## 4. Visual design

### 4.1 Design tokens (CSS custom properties on `:root`)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#f4f1ea` | page background (warm off-white) |
| `--ink` | `#141414` | text, dark buttons, card back |
| `--muted` | `#6b675f` | secondary text |
| `--line` | `#ddd6c8` | borders and dividers |
| `--card` | `#fffdf8` | card face and list items |
| `--panel` | `#efebe2` | level-tab track, paste fields, code chips |
| `--l1` | `#e9952b` | level 1 colour (amber) |
| `--l2` | `#1f8a7d` | level 2 colour (teal) |
| `--l3` | `#5b4bd6` | level 3 colour (violet) |
| `--accent` | starts `#e9952b` | set by JS to the **current level's** colour |
| `--shadow` | `0 18px 40px rgba(20,20,20,.14), 0 3px 8px rgba(20,20,20,.08)` | card, drawer, toast |

Elements that belong to one level (card, level tab, history item) get a local `--lvl` custom property set inline by JS to that level's hex.

### 4.2 Typography

- Font stack: `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`. Body line-height 1.4.
- Style is **bold minimal**: heavy weights (800–900), slight negative letter-spacing on big text, small uppercase labels with wide letter-spacing (`.08em`–`.12em`).
- Section headings (`h2`): `.78rem`, uppercase, letter-spacing `.12em`, weight 800, colour `--muted`.
- Card question text: weight 800, letter-spacing `-.015em`, line-height 1.18, size `clamp(1.35rem, 5.4vw, 1.9rem)`.
  - Text longer than 130 characters: class `long`, `clamp(1.15rem, 4.4vw, 1.5rem)`.
  - Text longer than 220 characters: class `xlong`, `clamp(1rem, 3.8vw, 1.25rem)`.

### 4.3 Brand

Header left: a 26×26 px dark rounded square (`border-radius:7px`) with an inner square (inset 7px) in `--accent`, then the wordmark **Common** + **Ground**, where "Ground" is an `<em>` (not italic) coloured `--accent`. Weight 900, `1.35rem` (`1.15rem` on mobile). The accent colour transitions over `.3s` when the level changes.

### 4.4 Buttons

- `chip-btn`: pill (`border-radius:999px`), `1.5px solid var(--ink)` border, padding `7px 14px`, weight 700, `.9rem`. Hover: inverted (ink background, bg-coloured text).
- `solid-btn`: full width, padding `11px 14px`, radius 12px, ink background, bg-coloured text, weight 800. Hover: opacity .88.
- `link-btn`: underlined text button, `.86rem`, weight 700, `margin-top:10px`.
- All buttons: `font:inherit; background:none; border:0; padding:0` reset first. Focus ring: `outline: 3px solid var(--accent); outline-offset: 3px` on `:focus-visible`.

## 5. Layout and breakpoints

CSS grid on `.app`, `min-height:100dvh` (with `100vh` fallback first).

| Width | Grid | Packs panel | History |
|---|---|---|---|
| > 1120px | columns `300px minmax(0,1fr) 310px`, rows `auto 1fr` | left column, sticky (`top:61px`, `max-height:calc(100dvh - 61px)`, scrolls) | right column, left border |
| 761–1120px | columns `290px minmax(0,1fr)`, rows `auto auto 1fr` | left, spans rows 2–3 | under the card in column 2, top border; list and heading max-width 460px, centred |
| ≤ 760px | one column | **off-canvas drawer** from the left: fixed, `width:min(88vw,350px)`, full height, `transform:translateX(-102%)`, slides in (`.25s`) when `body.drawer-open`; a scrim (`rgba(20,20,20,.35)`) covers the page and closes it on tap | under the card |

On ≤ 760px also: the header **Packs (n)** button appears, the drawer's **×** close button appears, `main` padding becomes `16px 14px 24px`, card padding `18px 20px`, and the `Space` hint on the pull button is hidden.

The header is sticky at the top (`z-index:20`) with a bottom border, padding `14px 22px` (`12px 14px` on mobile).

`@media (prefers-reduced-motion: reduce)`: all transitions and animations off.

## 6. Markup (ids are used by the JS)

```
div.app
  header
    div.brand  (span.mark + "Common " + em "Ground")
    div.head-actions
      button.chip-btn.menu-btn#menuBtn   "Packs (n)"  aria-controls=packsPanel aria-expanded
      button.chip-btn#resetBtn           "New game"   title="Put every card back and clear the history"
  aside.packs#packsPanel  aria-label="Card packs"
    div.packs-head  h2 "Card packs" + button.drawer-close#drawerClose "×"
    p.intro.muted   (explains: switch on any mix; cards shuffle together per level; main deck starts on)
    div#packList    (rendered by JS, section 8.4)
    div.import-box
      h2 "Your own packs"
      p.muted  (lists accepted formats: .json, .js/.txt arrays, a decks folder, paste)
      button.solid-btn#importBtn   "Import pack files"
      button.solid-btn#folderBtn   "Import a decks folder"   (margin-top 8px)
      button.link-btn#pasteToggle  "Paste a pack instead"   aria-expanded aria-controls=pasteBox
      div.paste-box#pasteBox hidden
        input#pasteName  placeholder "Pack name" maxlength 60
        textarea#pasteText  rows 7, monospace 13px, spellcheck off
        button.solid-btn#pasteAdd "Add pasted pack"
      button.link-btn#templateBtn  "Download a pack template"
      input#fileInput  type=file multiple hidden accept=".json,.js,.mjs,.txt,application/json,text/javascript,text/plain"
      input#folderInput type=file hidden webkitdirectory directory multiple
    p.fine  "Built-in decks are fan-made remakes. Not affiliated with any commercial card game."
  main.stage
    div.levels#levels  role=group aria-label="Level"   (3 buttons rendered by JS)
    p.blurb#blurb
    div.card-wrap#cardWrap
      div.card.is-back#card  role=button tabindex=0 aria-label="Pull a card"
        div.card-top  span.lvl-tag#cardLevel + span.pack-tag#cardPack
        p.card-text#cardText  aria-live=polite
        div.card-bottom#cardBottom
    div.pull-row
      button.pull-btn#pullBtn  span#pullLabel + kbd "Space"
      p.status#status
  aside.history  aria-label="Previously pulled cards"
    h2 "Previously pulled"
    ol.history-list#historyList
div.scrim#scrim
div.toast#toast  role=status
```

Paste fields use `font-size:16px` so iOS does not zoom in on focus.

## 7. Components in detail

### 7.1 Level tabs

- Grid of 3 equal buttons inside a rounded track (`--panel` background, radius 16px, padding 5px, gap 6px, max-width 460px).
- Each button shows three lines: the number (weight 900), the level name (`.82rem`, 700), and `"<n> left"` (`.72rem`, muted).
- Selected tab: `aria-pressed="true"`, background `--lvl`, white text.
- Below the tabs: `#blurb`, the current level's description, centred, muted, `.9rem`, max-width 420px.

Level definitions (`LEVELS` constant):

| Level | Name | Colour | Blurb |
|---|---|---|---|
| 1 | Perception | `#e9952b` | First impressions, and the assumptions we make about each other. |
| 2 | Connection | `#1f8a7d` | The rarely asked questions, to connect on a deeper level. |
| 3 | Reflection | `#5b4bd6` | Reflect on the game and on each other. |

### 7.2 The card

- `.card-wrap`: `width:min(100%, 400px, calc(56dvh * 5 / 7))`, `aspect-ratio:5/7`, `perspective:1200px`. Two pseudo-elements draw a "deck" behind the card: ink-coloured rounded rectangles at opacity .12 (`rotate(-3.5deg) translate(-6px,6px)`) and .07 (`rotate(4deg) translate(8px,8px)`).
- `.card`: absolutely fills the wrap, `--card` background, radius 24px, `--shadow`, flex column, padding `22px 24px`, **12px top border in `--lvl`**, pointer cursor, no text selection.
- Top row: left `"Level N · Name"` in `--lvl`; right the pack name with a 10px colour dot, muted, ellipsis when too long. Both `.78rem`, uppercase, weight 800.
- Middle: the question text, vertically centred, `overflow-wrap:anywhere`.
- Bottom: `"★ Wild card"` for wild cards (in `--lvl`), otherwise empty.

Card states (exactly one at a time, set by replacing `className`):

| State | Class | Look and content |
|---|---|---|
| Card back (no card pulled yet this game) | `card is-back` | ink background; top-left `"Level N · Name"` for the **selected** level; big two-line wordmark "Common" / "**Ground**" (Ground in `--lvl`), `clamp(2rem,9vw,2.8rem)`, weight 900; bottom `"Tap to pull a card"` in `#a8a397` |
| Question | `card` | as described above |
| Wild card | `card is-wild` | adds an inset 3px ring in `--lvl` (`box-shadow: var(--shadow), inset 0 0 0 3px var(--lvl)`) and the bottom label |

While no card has been pulled, changing the level redraws the back in the new level colour. After a card is pulled, the face keeps **its own** level colour even if the player switches level.

### 7.3 Flip animation

On each pull (and on New game):

1. Add `flip-out`: `transform: rotateY(90deg) scale(.95)`, transition `.16s ease-in`.
2. After 160 ms: fill the new content (this resets `className`), force a reflow (`void card.offsetWidth`), add `flip-in`: keyframes from `rotateY(-90deg) scale(.95)` to `none`, `.34s cubic-bezier(.2,.8,.25,1)`.
3. After 340 ms more: remove `flip-in`, clear the `busy` flag.

Pulls are ignored while `busy` is true. With reduced motion, the content swaps instantly.

### 7.4 Pull button and status

- `.pull-btn`: full width (max 400px), padding `16px 20px`, radius 16px, ink background, card-coloured text, weight 900, `1.1rem`, a solid **6px "lip" shadow in `--accent`** under it (`box-shadow:0 6px 0 var(--accent)`). On `:active` it moves down 4px and the lip shrinks to 2px.
- Label (`#pullLabel`): `"Pull a Level N card"`, or `"Reshuffle Level N and pull"` when the level has cards but none left.
- `kbd` hint `"Space"` (hidden on mobile).
- `#status` line, one of:
  - `"Every deck is switched off. Open Packs and switch one on."`
  - `"No Level N cards in the selected packs."`
  - `"<left> of <total> Level N cards left · <pulled> pulled this game"`

### 7.5 Previously pulled list

- Shows `history[1..3]`: the 3 cards pulled **before** the one on the table, newest first.
- Each item: `--card` background, radius 14px, 7px left border in its level colour, light shadow. Meta row: `"Level N"` (plus `" · Wild"`) in level colour on the left, pack name on the right (`.7rem`, uppercase). Then the text (`.95rem`, 700).
- Items 2 and 3 fade: opacity .82 and .64.
- Wild items: inset 2px ring in level colour.
- Empty states (dashed border box, centred, muted):
  - no cards pulled: `"The last 3 cards before the one on the table will show up here."`
  - one card pulled: `"Your earlier cards will show up here."`

### 7.6 Packs panel

Packs are grouped into **categories** (collapsible sections), in the order each category first appears in the pack list (built-ins first, then imported).

Category header (`.cat-head`):
- A toggle button: arrow `▾` (rotated −90° when closed), the category name (uppercase, `.78rem`, weight 900), and `"<on>/<total> on"` right-aligned. Clicking folds/unfolds the section; the folded set is saved (section 9).
- If the category has more than 1 pack: a small pill button `"All on"` / `"All off"` (shows "All off" only when every pack in it is on). aria-label `"Switch on all <Category> packs"` / `"Switch off all ..."`.

Pack row (`.pack`, class `on` when active):
- One big toggle button (`aria-pressed`): a switch graphic (34×20 track, 14px knob; ink when on, `#cfc8ba` when off), then:
  - name line: colour dot (pack colour, default `#141414`), the name, and an `"Imported"` tag for imported packs;
  - meta line: `"<n> cards · L1 a · L2 b · L3 c"` plus `" · any d"` if it has level-0 cards;
  - description line, if any.
- Border `--line`, ink when on; radius 14px.
- Imported packs also get a `×` remove button (36px wide) to the right. It asks `confirm('Remove the imported pack "<name>" from this browser?')`.

The header button text is `"Packs (<number of active packs>)"`.

### 7.7 Toast

Fixed, bottom-centre, ink background, radius 12px, max-width `min(92vw,520px)`. Slides up 30px and fades in when `.show` is added; hides after 3.2 s. A new toast replaces the old one and restarts the timer.

## 8. Data

### 8.1 Normalised pack (what the app works with)

```js
{
  id: "deck-couples",          // slug, unique; imported packs are prefixed "imp-"
  name: "Couples",             // max 60 chars
  description: "2+ players",   // max 200 chars, may be ""
  category: "Expansion",       // display name, "" = shown under "Your packs"
  color: "#d1495b",            // or null
  core: false,                 // true = switched on by default
  builtin: true,               // or imported: true
  cards: [ { text: "...", level: 1, wild: false }, ... ]
}
```

- `level` is 1, 2, 3, or **0 = appears in every level**.
- Card text: whitespace collapsed to single spaces, trimmed, max 500 chars, empty cards dropped.
- A pack with no cards is rejected with the error `"<name>" has no cards`.
- `slug(s)`: lowercase, runs of non `[a-z0-9]` become `-`, trim dashes, max 40 chars, fallback `"pack"`.
- `validColor`: only `#rgb` or `#rrggbb`; anything else becomes `null`.

A card's runtime id is `"<packId>#<index in pack.cards>"`.

### 8.2 Built-in decks

`window.BUILTIN_PACKS` holds 23 decks in the **deck format** (8.3a) plus `id`, `category`, `color` and (main deck only) `core: true`. The card text is **not** part of this spec. Copy the whole `window.BUILTIN_PACKS = [ ... ];` script from the current `index.html`, or regenerate it from the `decks` folder it was built from.

| id | Name | Category | Players | Colour |
|---|---|---|---|---|
| core | Main Deck | Main Deck | 2+ | #141414 (core: on by default) |
| deck-family | Family | Expansion | 2+ | #e76f51 |
| deck-couples | Couples | Expansion | 2+ | #d1495b |
| deck-honestdating | Honest Dating | Expansion | 2 | #2a9d8f |
| deck-relationship | Relationship | Expansion | 2 | #8d6cab |
| deck-innercircle | Inner Circle | Expansion | 2+ | #3a86ff |
| deck-ownit | Own It | Expansion | 2+ | #c66532 |
| deck-breakup | Breakup | One Player + | 1+ | #5f86b5 |
| deck-healing | Healing | One Player + | 1+ | #af2637 |
| deck-forgiveness | Forgiveness | One Player + | 1+ | #275835 |
| deck-selfreflection | Self-reflection | One Player + | 1 | #c97986 |
| deck-selflove | Self-love | One Player + | 1 | #d0af3a |
| deck-exfriend | Ex-Friend | Online Released | 2 | #264653 |
| deck-sneaky | Sneaky Link | Online Released | 2 | #6a4c93 |
| deck-quarantine | Quarantine | Online Released | 2+ | #1982c4 |
| deck-raceandprivilege | Race & Privilege | Online Released | 2+ | #8ac926 |
| deck-voting | Voting | Online Released | 2+ | #ff595e |
| deck-bumbledate | Bumble Date | Crossover | 2 | #b5838d |
| deck-bumblebff | Bumble BFF | Crossover | 2 | #4361ee |
| deck-bumblebizz | Bumble Bizz | Crossover | 2 | #f4a261 |
| deck-cann | Cann | Crossover | 2 | #2b9348 |
| deck-valentino | Valentino | Crossover | 2+ | #9d4edd |
| deck-hbomax | HBO Max | Crossover | 2 | #ef476f |

Built-ins are normalised at startup with the same `normalizePack` as imports. A deck that fails is skipped with `console.error`. If none load, a placeholder empty "Core Deck" is added so the UI still renders.

### 8.3 Accepted input formats (`normalizePack` + `parseImport` + `parseText`)

**(a) Deck format** (detected when `questions` is an array):

```json
{
  "short_name": "Couples",
  "players": "2+",
  "levels": ["Level 1 Perception", "Level 2 Connection", "Level 3 Reflection", "Final Card"],
  "questions": [["..."], ["..."], ["..."], ["..."]]
}
```

- Name: `short_name`, else `name`, else `title`, else the file name.
- `questions` is one array per entry of `levels`. If `questions` is a flat array of strings, it is treated as one group.
- Level of group i (`deckLevel`): name contains "final" → 3; name contains "level 1/2/3" → that number; otherwise, if there is more than one non-final group → `min(i+1, 3)`; if there is only one non-final group → 0 (every level).
- A card whose text starts with `Wild Card` (any case) is a wild card, with that prefix removed.
- `cleanDeckText`: `[#hex](word)` → `word`; a trailing `<Show name>` → ` (Show name)`.
- `players` becomes the description `"<players> players"` when there is no `description`.
- Other fields (`preview`, `backDesc`, `theme`, ...) are ignored.

**(b) App pack format:**

```json
{
  "id": "my-pack", "name": "My Pack", "description": "...", "category": "Expansion", "color": "#d1495b",
  "cards": [
    { "text": "...", "level": 1 },
    { "text": "...", "level": 2, "type": "wild" },
    { "text": "no level = every level" }
  ]
}
```

- Card text may be in `text`, `question`, `prompt`, `card` or `content`; a card may also be a plain string.
- Card level from `level` or `lvl`. `parseLevel`: numbers 1–3 kept; strings → first digit 1–3 found (`"level 3"` → 3); anything else → 0.
- Wild if `wild: true` or `type` contains "wild".
- Also accepted in the same object: `levels: {"1":[...], "2":[...], "3":[...]}` (only when not deck format), keys `level1` / `level2` / `level3`, and `wild: {"1":[...], ...}` or `wild: [...]` (all wild).

**(c) Wrappers** (`parseImport`):
- An array where every item looks like a card (string, or object with a text field and no `cards`/`levels`) → one pack named after the file.
- Any other array → one pack per item (fallback names `"<file> 1"`, `"<file> 2"`, ...).
- `{ "packs": [ ... ] }` → one pack per item.
- An object with `general` and an object-valued `levels` but no `cards` is a level-instructions file: rejected with `"this is a level-instructions file, not a deck"`.

**(d) Text parsing order** (`parseText`, used for files and paste):
1. `JSON.parse`.
2. JavaScript array declarations: every `(export) const|let|var <name> = [ ... ]`. String literals at the top level of the array (`"`, `'`, or backtick; escapes decoded; `//` and `/* */` comments skipped) become cards. The variable name sets the level: contains `1`/`one`/`first` → 1, `2`/`two`/`second` → 2, `3`/`three`/`third`/`final` → 3, else 0. Names containing `wild` become wild cards.
3. JSON again after removing trailing commas before `]` or `}` (outside strings).
4. Otherwise error `"could not read it as JSON or as JavaScript arrays"`.

### 8.4 Importing

- **Files** (`#fileInput`): `.json`, `.js`, `.mjs`, `.txt`.
- **Folder** (`#folderInput`, `webkitdirectory`): every file in it.
  - Skipped by name: `index.js`, `index.mjs`, `instruction.json`, `package.json`, `package-lock.json`, and any other extension.
  - `categories.js` / `categories.mjs` are read first, not imported: each `displayName: '<Name>', decks: require('./<folder>')` maps folder → display name.
  - A file's category is the name of the folder it sits in (from `webkitRelativePath`); files at the top level of the picked folder get no category.
  - Folder → category name (`categoryName`): built-in map `maindeck`/`main` → "Main Deck", `expansion(s)` → "Expansion", `self` → "One Player +", `online` → "Online Released", `crossover` → "Crossover"; others are prettified (`newStuff` → "New Stuff", `_`/`-` → spaces, first letter capital, max 40 chars).
- **Paste**: `#pasteName` + `#pasteText`. If a name is typed and the text yields exactly one pack, the typed name and its slug replace the pack's own name and id. The textarea clears after a successful add. Empty text → toast `"Paste some pack text first."`.
- Every imported pack: id becomes `"imp-" + id` (without doubling the prefix), `imported: true`, `core: false`, and it is **switched on**. Same id as an existing imported pack → replaced (counted as "updated") and its drawn cards are forgotten.
- After an import: save, rebuild decks, re-render, and toast a summary, for example `"2 packs added. 1 updated. 87 cards loaded. Problem with bad.json: not valid JSON."` Errors name the file (`webkitRelativePath` or name). No usable files → `"No deck files found there."`.
- **Download a pack template** saves `pack-template.json` (a Blob download) containing the app pack format example with five cards (levels 1, 2, 3, a level-2 wild card, and one card with no level).

## 9. State and persistence

In memory:

| Variable | Meaning |
|---|---|
| `builtin`, `imported` | normalised packs; `allPacks()` = builtin then imported |
| `active` | `Set` of active pack ids (the main deck is switchable too) |
| `collapsed` | `Set` of folded category names |
| `level` | current level 1–3 |
| `decks` | `{1:[ids], 2:[ids], 3:[ids]}`, shuffled; the end of the array is the top of the deck |
| `drawn` | `Set` of card ids pulled since the last reset/reshuffle |
| `history` | pulled cards, newest first, max 60; `history[0]` is on the table; each entry stores a **copy**: `{text, wild, level, packName, packColor}` |
| `busy` | true during the flip animation |

`localStorage` keys:

| Key | Value |
|---|---|
| `cg.imported.v1` | array of imported packs `{id, name, description, category, color, cards}` |
| `cg.active.v2` | array of active pack ids |
| `cg.active.v1` | old key (when the main deck was always on); read once for migration only |
| `cg.level.v1` | last level |
| `cg.collapsed.v1` | array of folded category names |

Startup:
1. Normalise built-ins; load and re-normalise imported packs (silently drop broken ones; keep their saved id; mark `imported`).
2. `active` = saved `cg.active.v2`; if missing, `cg.active.v1` plus all `core` built-ins (first visit: only the Main Deck is on).
3. Remove active ids that no longer match any pack, and save.
4. `rebuild()`, `setLevel(level)`, render packs, history, status, and the card back.

History, `drawn` and the decks are **not** saved: reloading starts a new game.

If any save fails, show once (400 ms after the failure): `"This browser blocks local storage, so packs and settings won't be remembered after closing."`

## 10. Deck logic

```
poolFor(L)    = ids of all cards in active packs with level === L or level === 0
remaining(L)  = decks[L] ids that are not in drawn
rebuild()     = for L in 1..3: decks[L] = shuffle(poolFor(L) minus drawn)
reshuffle(L)  = remove poolFor(L) ids from drawn; decks[L] = shuffle(poolFor(L))
shuffle       = Fisher–Yates with Math.random
```

`pull()`:
1. If `busy`, ignore.
2. No active packs → toast `"Every deck is switched off. Open Packs and switch one on."`, stop.
3. `poolFor(level)` empty → toast `"The selected packs have no Level N cards."`, stop.
4. `remaining(level) === 0` → `reshuffle(level)` and toast `"Level N reshuffled. Every card is back in the deck."`.
5. Pop ids from `decks[level]` until one is not in `drawn` (level-0 cards sit in several decks, so a card drawn in one level must be skipped in the others).
6. Add it to `drawn`, push its copy onto the front of `history` (drop the oldest past 60), run the flip, re-render history, level counts and status.

Other actions:
- **Switch level** (tab click or keys 1/2/3): save level, set `--accent`, re-render tabs and status; if nothing is pulled yet, redraw the card back. The card on the table stays.
- **Toggle pack / All on / All off**: update `active`, save, `rebuild()` (keeps `drawn`), re-render.
- **Remove imported pack**: confirm, remove from `imported` and `active`, forget its drawn ids, save, rebuild, re-render, toast `Removed "<name>".`
- **New game**: clear `drawn` and `history`, rebuild, flip to the card back, re-render, toast `"New game. Every card is back in the deck."`

## 11. Input and accessibility

- Pull: click/tap `#pullBtn`; click/tap the card; `Enter` or `Space` while the card has focus; `Space` anywhere else on the page (not when focus is on a button, input or textarea, where Space keeps its normal meaning).
- Keys `1`, `2`, `3` switch level (ignored in inputs, and when Ctrl/Meta/Alt is held).
- `Escape` closes the drawer.
- Drawer: `#menuBtn` toggles `body.drawer-open` and its `aria-expanded`; `#drawerClose` and the scrim close it.
- `aria-pressed` on level tabs and pack toggles, `aria-expanded` on category toggles, the paste toggle and the menu button; `aria-live="polite"` on the card text; `role="status"` on the toast.

## 12. Known quirks in the current version

These exist in the current `index.html`. Keep or fix them on purpose.

- The fallback placeholder deck says `"packs/builtin-packs.js did not load."`, but the data is now inline; the message is out of date.
- CSS classes `.card.is-empty` and `.card-wrap.empty` are defined but never applied.
- `.card-text` declares `font-weight` twice (850, then 800); 800 wins.
- `cardIsWild` treats any `type` containing "wild" as wild, case-insensitive.
- Removing a pack does not remove its cards from the history list (history stores copies on purpose).

## 13. Acceptance checklist

A rebuild matches the current version when all of these pass:

1. Opening `index.html` from disk with no network shows the card back, 3 level tabs with counts, and the Main Deck on.
2. Pulling every card of a level gives no repeats; the next pull shows the reshuffle toast and the count goes back to full minus one.
3. After 5 pulls, the history list shows pulls 4, 3 and 2 (newest first), with fading opacity.
4. Switching a pack on/off changes the "left" counts immediately; switching all packs off disables pulling with the right message.
5. Category "All on / All off" and folding work, and folding survives a reload.
6. Importing `packs/sample-pack.json` adds a pack under "Your packs", switched on, with an "Imported" tag and a × button.
7. Importing a broken file shows `Problem with <file>: could not read it as JSON or as JavaScript arrays.`
8. Importing a decks folder creates one category per sub-folder, using `categories.js` names when present, and skips `index.js` and `instruction.json`.
9. Pasting `const levelOne = ["a","b"]; const wildTwo = ["c"];` creates a pack with 2 level-1 cards and 1 level-2 wild card.
10. At 375 px wide: one column, Packs drawer slides in from the left, the scrim closes it, history sits under the card.
11. With storage blocked (for example a `data:` page), the app still works and shows the storage toast once.
12. Wild cards show the inset ring and `"★ Wild card"`; long texts shrink their font.

## 14. Guidance for new versions

- Keep the single-file, works-from-disk rule unless the new version deliberately changes it; if it does, say so at the top of the new spec.
- Keep the normalised pack shape (8.1) as the internal contract. New input formats should convert into it inside `normalizePack` / `parseImport` / `parseText`, so the rest of the app does not change.
- When the saved data shape changes, bump the `localStorage` key version (`.v2` → `.v3`) and migrate from the old key, as `cg.active.v1` → `cg.active.v2` does.
- New per-card fields (for example tags or ids) should be optional so old imported packs keep loading.
- Natural extension points:
  - `pull()` for new draw rules (weighting, skipping, timers, turn order);
  - the `history` entry shape for richer history (full history view, favourites, notes);
  - `renderPacks()` / `packRow()` for pack management (search, edit, export);
  - `LEVELS` for level names, colours and blurbs;
  - section 4 tokens for themes (for example a dark mode that swaps `--bg`, `--ink`, `--card`, `--panel`, `--line`, `--muted`).
