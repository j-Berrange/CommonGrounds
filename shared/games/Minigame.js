// The base class of every duel minigame (section 12.1).
//
// ONE class per file in shared/games/, file name = class name, plus one line in registry.js.
// The same file runs on the server (authoritative simulation) and in the browser (drawing,
// prediction, solo play). It must not touch the DOM or Node APIs at import time, and
// render() only uses the canvas context it is given. Server-only work goes in
// `static async serverPrepare()` with a dynamic `await import(...)`.
//
// The framework (server/duelRunner.js, client/scripts/duel/*) only ever calls the methods
// below. Never edit the framework to add a game; see README "Adding a minigame".
//
// ---------------------------------------------------------------------------------------
// TIME
//   this.elapsedMs   game time in ms since GO. The framework keeps it up to date on both
//                    sides before step()/render(); it stops while the duel is paused.
//   this.startAt     server time (ms) of GO. Moves forward after a pause.
//   this.now()       current server time (ms). Use it to turn an input's `t` (server time)
//                    into game time: t - this.startAt.
//
// KINDS (meta.kind)
//   realtime  server steps at 60 Hz, snapshots at 30 Hz. The client does NOT step; it applies
//             interpolated snapshots (keys listed in meta.interpolate are blended) and draws
//             its own paddle/body from its own input (prediction, in onInput on the client).
//   turn      server applies moves and steps timers; client applies the latest snapshot.
//   event     server owns all timing and counting; client sends taps.
//   solo      each client runs its own copy (the client calls step()), sends progress with
//             getProgress(); the server instance only receives reports (onReport) and decides
//             in isFinished()/onTimeUp(). The opponent's score is shown in the top bar.
//
// PREDICTION (meta.predict = true, realtime only) - for fast physics games
//   The client runs the SAME simulation as the server, so its own input shows at once:
//   this.sim is true on the server AND on a predicting client: build the world (Rapier too) and
//   step whenever this.sim is true. The server sends getState() (not getSnapshot) 60 times a
//   second with ack = the last input seq it applied per player. The client then:
//     setState(state); replays its own inputs the server has not applied yet; steps forward
//     (step(dt) at 60 Hz) from the state's time to now; and keeps stepping every frame.
//   getState() must hold EVERYTHING step() reads (bodies with velocities, timers, phase, targets
//   of both players), as plain JSON; setState(s) must restore it exactly (Rapier: set translation,
//   linvel, angvel of every body). Restoring must be EXACT: a client restored from a state and fed
//   the same inputs must step exactly like the server (keep the simulation on the rounding grid of
//   getState, use Math.sqrt not Math.hypot, no Rapier where contacts matter: it cannot be restored).
//   Drawing: visualState() returns { key: [x, y] or [x, y, angle] } for every moving thing drawn.
//   The framework keeps a timeline of server states and predicted ticks and draws each key at its
//   own time (timeWeights(): the opponent in the server's recent past, own objects predicted, a
//   shared ball in between depending on whose it is). Corrections fade out (own ~70 ms, others
//   ~150 ms) and snap only when resetMark() changes (goal, new round). render() draws through
//   this.vis(key, x, y[, angle]) and may skip keys where this.shown(key) is false.
//   onInput() on the client is called with the player's own index: apply it to the sim
//   exactly as the server does. render() may still read view.now; this.elapsedMs is the sim time.
//
// WHAT THE CLIENT FRAMEWORK CALLS, PER KIND
//   every input     client: input = prepareInput(input); onInput(playerIndex, input) locally
//                   (prediction / solo play), then sends it to the server (not for solo).
//   realtime        each frame: applySnapshot(blended snapshot at server time - 100 ms), render().
//                   So applySnapshot must be cheap and must not reset local-only state.
//   turn, event     applySnapshot(latest) when a snapshot arrives; render() each frame.
//   solo            step(dt) and render() each frame; applySnapshot(latest) when one arrives
//                   (carries the opponent's score and any server-side phase, e.g. sudden death);
//                   getProgress() is sent ~4 times a second and once more when done is true.
//
// ARENA AND INPUTS
//   The arena is 540 x 960 (portrait). Player 0 = blue (colors.p1), player 1 = red (colors.p2).
//   meta.twoEnded: player 1's screen is rotated 180°, so in canonical coordinates player 0's
//   side is the BOTTOM half and player 1's side is the TOP half. All inputs arrive already
//   un-rotated into canonical coordinates: pointer/drag/grid x,y are arena coordinates, and
//   joystick vectors and swipe directions are turned 180° for player 1 too.
//   Input shapes (one per declared control):
//     pointer  { id, x, y, down }             drag   { id, phase: "start"|"move"|"end", x, y }
//     joystick { id, x, y } each -1..1, x right, y DOWN (screen), sent on change and at release (0,0)
//     button   { id, down }                    swipe  { id, dir: "up"|"down"|"left"|"right" }
//     tap      { id, t }  t = server time ms   lanes  { id, lane, down, t }
//     grid     { id, x, y }
//   The server must treat every input as untrusted: check id, types, ranges and rates.
//
// CONTROL DECLARATIONS (meta.controls), built for touch and keyboard/mouse by controls.js
//   { type: "pointer", id }        touch: press and drag on the arena (down=true, release sends
//                                  down=false). Mouse: every move is sent, down = button held.
//   { type: "drag", id }           press, move, release on the arena (touch or mouse).
//   { type: "joystick", id, side: "left"|"right", keys: "wasd"|"arrows"|"both"|"none" }
//                                  on-screen stick in the controls strip under the arena.
//                                  keys default: "both" for a left stick, "none" for a right one.
//   { type: "button", id, label, keys: ["Space", "KeyK", "Mouse0", ...] }
//                                  on-screen button in the controls strip; key codes are
//                                  KeyboardEvent.code values; "Mouse0" = left click on the arena.
//   { type: "swipe", id, keys: "arrows" }   swipe on the arena; arrow keys and WASD on keyboard.
//   { type: "tap", id, keys: ["Space"] }    tap/click anywhere on the arena, or the keys.
//   { type: "lanes", id, count, keys: ["KeyD", ...] }   the arena split into `count` vertical
//                                  lanes; touch/click a lane, or keys[i] for lane i. Sends
//                                  down=true on press and down=false on release (hold notes).
//   { type: "grid", id }           a tap/click at a point of the arena.
//   Any control may add  devices: "touch" | "desktop"  (default: both) to exist on one kind of
//   device only, e.g. a right aim stick on touch, and a pointer aim + Mouse0 button on desktop.
//   The device kind comes from matchMedia('(pointer: coarse)'); the intro screen shows
//   meta.howTo.touch or meta.howTo.keys to match.
//
// RENDER
//   render(ctx, view) draws the whole 540 x 960 arena in canonical coordinates; the framework
//   already rotated the context for player 1 in twoEnded games (view.flipped = true). Use
//   util/draw.js text() so text stays upright. view.colors: bg, ink, muted, line, card, panel,
//   p1, p2, accent. view.touch is true on touch devices (pointer: coarse): use it to leave out
//   keyboard hints there. The top bar (names, scores from this.scores, time left, getHud()) is
//   drawn by the framework, not by the game.
//
// ASSETS (client)
//   loadAssets(api): api.fileUrl(name) -> "/shared/minigameFiles/<id>/<name>";
//   api.audioContext() -> one shared, already-resumed AudioContext (or null if unavailable).
//
// SOUND (client only; names and volumes: client/scripts/audio/sounds.js)
//   List the names the game uses in meta.sounds, so they are loaded before GO. The duel screen itself
//   plays the countdown, the last seconds, win/lose and the music. this.snd is null on the server and in
//   the harness: always go through these helpers, never touch audio directly.
//   this.sfx(name, { vol, rate, delay, jitter })   plays once (delay in seconds)
//   soundFrame(me)                 called every frame during play: timed sounds and loops
//                                  (this.sfxLoop(name, { vol, rate }) every frame while it should sound)
//   this.turnChime(mine, delay)    plays "your-turn" when mine becomes true
//   soundEvents(prev, cur, me)     PREDICTED games: compare two getState() results one tick apart and return
//                                  [{ s: name, k: key of visualState(), vol, rate, delay, jitter, gap, sure }].
//                                  Never call sfx() in step() there: steps are replayed. The framework plays
//                                  each one once, when object k is drawn at that tick. sure: true waits for the
//                                  server (goals, round ends). gap = ms within which two are the same (110).
//
// CONTRACT FOR ENDING
//   isFinished() returns null, or { winner: 0|1, reason: "win" }.
//   onTimeUp(final) is called when meta.maxDurationMs is reached (final = false). It returns
//     { winner: 0|1 }, or { overtimeMs: n } to keep playing a sudden-death phase for up to n ms
//     (isFinished() still ends it early). When that overtime runs out (or the total overtime
//     passes consts.duelMaxOvertimeMs) it is called again with final = true and then MUST
//     return { winner: 0|1 }: apply the last tie-break (e.g. this.rng) so there is always one.
//
// OPTIONAL HOOKS (all have safe defaults here)
//   prepareInput(input)        client: change/extend an input right before it is sent.
//   botInput(playerIndex, rng) debug bot (DEBUG_DUELS=1 and tools/simulateGames.js): return a
//                              smarter input, false to send nothing this time, or null to let
//                              the bot send a random input built from meta.controls.
//   getHud()                   short status line for the top bar, e.g. "Round 2 of 3".
//   onPause() / onResume()     client: the duel was paused / resumed (stop audio etc.).
//   static customControls(api) build unusual controls yourself (api = see controls.js). Send the position of
//                              something that keeps moving with api.send(input, true): those are limited to
//                              one per consts.duelMoveEveryMs, so a fast screen cannot flood the server.
// ---------------------------------------------------------------------------------------

import { makeRng } from './util/random.js';

export const MINIGAME_KINDS = Object.freeze(['realtime', 'turn', 'event', 'solo']);
export const CONTROL_TYPES = Object.freeze(['pointer', 'drag', 'joystick', 'button', 'swipe', 'tap', 'lanes', 'grid']);

export class Minigame {
    // ---- metadata: every subclass overrides this ----
    static meta = {
        id: 'base',                 // unique, camelCase, also the minigameFiles folder name
        title: 'Base',
        goal: 'One line shown on the intro screen.',
        kind: 'realtime',           // "realtime" | "turn" | "event" | "solo"
        maxDurationMs: 60000,       // time cap; the framework enforces it
        howTo: { touch: 'Drag your paddle.', keys: 'Move the mouse.' },
        controls: [],               // declared inputs, built by controls.js
        twoEnded: false,            // true = player 1 sees the arena rotated 180° (own side at the bottom)
        assets: [],                 // files in shared/minigameFiles/<id>/ the client must load before duelReady
        enabled: true,              // false = never picked at random (work in progress)
        sounds: [],                 // names of the sounds the game uses (see SOUND)
        interpolate: [],            // realtime: top-level snapshot keys whose numbers are blended between snapshots
        predict: false              // realtime: the client runs the simulation too (see PREDICTION)
    };

    // ---- server side (prepare once at startup) ----
    /** ctx: { filesDir, log }. Return false to disable the game (e.g. its files are missing). */
    static async serverPrepare(ctx) { }
    /** Per-duel choices sent to both clients in duelIntro.extra (e.g. which track). */
    static pickExtra(rng) { return {}; }

    // ---- both sides ----
    constructor({ seed, playerNames, playerIndex, extra, isServer }) {
        this.seed = seed;
        this.playerNames = playerNames;
        this.playerIndex = playerIndex;        // null on the server
        this.extra = extra || {};
        this.isServer = isServer;
        const meta = this.constructor.meta || {};
        // true where step() runs the simulation: the server, and a predicting client
        this.sim = !!isServer || (meta.kind === 'realtime' && !!meta.predict);
        this.snd = null;                       // client: set by the duel screen (see SOUND)
        this._vis = {};                        // predict: visual correction offsets per key (client)
        this.rng = makeRng(seed);              // seeded random, never Math.random inside a game
        this.scores = [0, 0];
        this.elapsedMs = 0;
        this.startAt = 0;
        this.reports = [null, null];           // solo: last accepted report per player (server)
        this.opponentDone = false;             // solo: set on the client from snapshots
        this._clock = () => Date.now();
    }

    /** Framework only: sets the server-time clock. */
    attachClock(fn) { this._clock = fn; }
    /** Current server time in ms. */
    now() { return this._clock(); }

    /** Build the world. May be async (e.g. await loadRapier()). */
    init() { }
    /** Server: validate and apply. Client: apply own input for prediction. */
    onInput(playerIndex, input) { }
    /** Advance the simulation (server 60 Hz; client only for solo games). */
    step(dtMs) { }

    /** Small JSON the server sends as duelState. */
    getSnapshot() {
        if (this.constructor.meta.kind === 'solo') {
            return { scores: this.scores.slice(), done: this.reports.map(r => !!(r && r.done)) };
        }
        return {};
    }

    /** Client: receive server state. */
    applySnapshot(snapshot) {
        if (this.constructor.meta.kind === 'solo' && snapshot && Array.isArray(snapshot.scores)) {
            const other = this.playerIndex === 0 ? 1 : 0;
            this.scores[other] = snapshot.scores[other];
            this.opponentDone = !!(snapshot.done && snapshot.done[other]);
        }
    }

    // ---- prediction (meta.predict) ----
    /** Server: full simulation state as plain JSON. Default: the snapshot. */
    getState() { return this.getSnapshot(); }
    /** Client: restore the simulation exactly to a getState() result. Default: applySnapshot. */
    setState(state) { this.applySnapshot(state); }
    /**
     * Predicted games, server and client, after every step: puts the simulation on the rounding grid
     * of getState(), so the state the server sends is exactly what it keeps simulating, and a client
     * restored from it steps exactly like the server. Override only with something equivalent.
     */
    snapToState() { this.setState(this.getState()); }
    /** Client: { key: [x, y] or [x, y, angle] } of everything drawn that moves, or null. */
    visualState() { return null; }
    /**
     * Client: at which time each object is drawn, { key: 0..1 }, from the current visualState vs.
     * 1 = the predicted present (own moves show at once, but the opponent's moves are guessed);
     * 0 = the server's recent past (exact, nothing guessed, but a round trip late).
     * The opponent is best drawn at 0, a shared ball near the opponent at 0 and near you at 1, so
     * the opponent's hits look right and yours feel instant. The framework moves each weight
     * gradually. Missing keys and the default (null) mean 1.
     */
    timeWeights(vs, me) { return null; }
    /** Client: keys of the player's own objects (always drawn predicted, corrections fade fast). */
    ownKeys(me) { return []; }
    /** Changes whenever objects are placed anew (goal, new round): corrections across it snap. */
    resetMark() { return (Number(this.scores[0]) || 0) + (Number(this.scores[1]) || 0) + (Number(this.round) || 0) * 1000; }
    /** Client: where to draw the object key (the game passes its simulated x, y[, angle]). */
    vis(key, x, y, a) {
        const d = this._disp && this._disp[key];
        if (d) { x = d[0]; y = d[1]; if (a !== undefined && d.length > 2) a = d[2]; }
        const o = this._vis[key];
        if (!o) return a === undefined ? [x, y] : [x, y, a];
        return a === undefined ? [x + o[0], y + o[1]] : [x + o[0], y + o[1], a + (o[2] || 0)];
    }
    /** Client: false while an object drawn in the past did not exist yet at that time (a new bullet). */
    shown(key) { return !(this._hidden && this._hidden[key]); }
    /** timeWeights helper: 1 at distance <= near, 0 at >= far, smooth in between. */
    static nearW(d, near, far) {
        const x = Math.max(0, Math.min(1, (far - d) / (far - near)));
        return x * x * (3 - 2 * x);
    }
    /** timeWeights helper for a shared ball: 1 when much closer to you than to the opponent, 0 the other way. */
    static sideW(dMe, dOpp, scale = 500) {
        const x = Math.max(0, Math.min(1, 0.5 + (dOpp - dMe) / scale));
        return x * x * (3 - 2 * x);
    }

    /** Solo games: { score, done, ... } shown to the opponent and reported to the server. */
    getProgress() { return null; }

    /** Solo games, client: everything of the own run that must survive a page reload, as plain JSON. */
    saveOwn() { return null; }
    /** Solo games, client: go on from a saveOwn() result (after init(), before the first snapshot). */
    loadOwn(saved) { }

    /** Server, solo games: a report arrived. Default: keep it if plausible and copy its score. */
    onReport(playerIndex, report) {
        if (!report || typeof report !== 'object') return;
        if (!this.validateReport(playerIndex, report)) return;
        const prev = this.reports[playerIndex];
        if (prev && prev.done) return;         // a finished run cannot change any more
        this.reports[playerIndex] = report;
        this.scores[playerIndex] = report.score;
    }

    /** Server, solo games: is this report possible? Override with the game's real limits. */
    validateReport(playerIndex, report) {
        return typeof report.score === 'number' && Number.isFinite(report.score) && report.score >= 0;
    }

    /** null, or { winner: 0 | 1, reason: "win" } */
    isFinished() { return null; }
    /** Called at maxDurationMs. See CONTRACT FOR ENDING above. */
    onTimeUp(final) { return { winner: this.scores[1] > this.scores[0] ? 1 : 0 }; }

    // ---- optional hooks ----
    prepareInput(input) { return input; }
    botInput(playerIndex, rng) { return null; }
    getHud() { return null; }
    onPause() { }
    onResume() { }

    // ---- sound (client; does nothing on the server) ----
    sfx(name, o) { if (this.snd) this.snd.play(name, o); }
    sfxLoop(name, o) { if (this.snd) this.snd.loop(name, o); }
    turnChime(mine, delay = 0) {
        if (mine && !this._chimed) this.sfx('your-turn', { delay });
        this._chimed = !!mine;
    }
    /** Client, every frame during play. */
    soundFrame(me) { }
    /** Client, predicted games: sounds between two states one tick apart. */
    soundEvents(prev, cur, me) { return null; }

    // ---- client only ----
    /** api.fileUrl(name) -> "/shared/minigameFiles/<id>/<name>" */
    async loadAssets(api) { }
    /** view: { width: 540, height: 960, alpha, now, serverNow, playerIndex, colors, flipped, paused, touch } */
    render(ctx, view) { }
    /** Free physics worlds, audio, timers. */
    destroy() { }
}
