// Runs ANY Minigame instance on the server (section 12.1): 60 Hz loop, inputs, snapshots,
// time cap + overtime, pause, forfeit. Knows no game by name.

import path from 'path';
import { consts } from '../shared/constant.js';
import { Minigame, MINIGAME_KINDS, CONTROL_TYPES } from '../shared/games/Minigame.js';
import { makeRng, randomSeed } from '../shared/games/util/random.js';

// predicted realtime games (meta.predict) get the full state every tick: the client corrects its own
// simulation with it, so a fresh state matters more than bandwidth
const SNAPSHOT_MS = { realtime: 1000 / 30, predict: 1000 / 60 - 1, turn: 1000 / 15, event: 1000 / 20, solo: 200 };
const MAX_STEPS_PER_TICK = 10;
const EARLY_INPUT_MS = 500;     // an input this long before GO is kept and applied at GO

// ---------------------------------------------------------------------------------------
// Registry checks and preparation (startup)
// ---------------------------------------------------------------------------------------

/** Throws one Error listing every problem, so the server refuses to start (12.4). */
export function validateRegistry(list) {
    const problems = [];
    if (!Array.isArray(list) || list.length === 0) problems.push('MINIGAMES must be a non-empty array.');
    const seen = new Map();
    (list || []).forEach((G, i) => {
        const label = (G && G.name) || `entry #${i}`;
        if (typeof G !== 'function' || !(G.prototype instanceof Minigame)) {
            problems.push(`${label} does not extend Minigame.`);
            return;
        }
        if (!Object.prototype.hasOwnProperty.call(G, 'meta') || !G.meta || typeof G.meta !== 'object') {
            problems.push(`${label} has no own "static meta".`);
            return;
        }
        const m = G.meta;
        if (typeof m.id !== 'string' || !/^[a-z][A-Za-z0-9]*$/.test(m.id)) problems.push(`${label}: meta.id must be camelCase text.`);
        if (typeof m.title !== 'string' || !m.title) problems.push(`${label}: meta.title is missing.`);
        if (typeof m.goal !== 'string' || !m.goal) problems.push(`${label}: meta.goal is missing.`);
        if (!MINIGAME_KINDS.includes(m.kind)) problems.push(`${label}: meta.kind must be one of ${MINIGAME_KINDS.join(', ')}.`);
        if (typeof m.maxDurationMs !== 'number' || !(m.maxDurationMs > 0)) problems.push(`${label}: meta.maxDurationMs must be a positive number.`);
        if (!m.howTo || typeof m.howTo.touch !== 'string' || typeof m.howTo.keys !== 'string') problems.push(`${label}: meta.howTo needs "touch" and "keys" text.`);
        if (!Array.isArray(m.controls)) problems.push(`${label}: meta.controls must be an array.`);
        else m.controls.forEach((c, k) => {
            if (!c || !CONTROL_TYPES.includes(c.type)) problems.push(`${label}: meta.controls[${k}].type must be one of ${CONTROL_TYPES.join(', ')}.`);
            if (!c || typeof c.id !== 'string' || !c.id) problems.push(`${label}: meta.controls[${k}] needs an id.`);
        });
        if (m.assets !== undefined && !Array.isArray(m.assets)) problems.push(`${label}: meta.assets must be an array.`);
        if (typeof m.id === 'string') {
            if (seen.has(m.id)) problems.push(`Duplicate minigame id "${m.id}" (${seen.get(m.id)} and ${label}).`);
            else seen.set(m.id, label);
        }
    });
    if (problems.length) {
        throw new Error('Minigame registry is invalid (shared/games/registry.js):\n  - ' + problems.join('\n  - '));
    }
}

/**
 * Loads the registry, validates it, and runs every game's serverPrepare once.
 * Returns { all, byId, prepared:Set<id>, pickable: Class[] }.
 */
export async function loadMinigames(filesRoot) {
    const { MINIGAMES } = await import('../shared/games/registry.js');
    validateRegistry(MINIGAMES);
    const byId = new Map(MINIGAMES.map(G => [G.meta.id, G]));
    const prepared = new Set();
    for (const G of MINIGAMES) {
        const id = G.meta.id;
        const log = (...a) => console.log(`[game ${id}]`, ...a);
        try {
            const r = await G.serverPrepare({ filesDir: path.join(filesRoot, id), log });
            if (r === false) { console.warn(`[game ${id}] serverPrepare returned false: left out of duels`); continue; }
            prepared.add(id);
        } catch (err) {
            console.error(`[game ${id}] serverPrepare failed, game left out:`, err);
        }
    }
    const pickable = MINIGAMES.filter(G => G.meta.enabled !== false && prepared.has(G.meta.id));
    console.log(`[games] ${pickable.length} of ${MINIGAMES.length} minigames in the random pick: ${pickable.map(G => G.meta.id).join(', ')}`);
    return { all: MINIGAMES, byId, prepared, pickable };
}

/**
 * Weighted random game. playedIds = every game this room has played, oldest first.
 * Never one of the last duelRecentGames (fewer if fewer games exist). The rest: each earlier play
 * multiplies a game's chance by duelReplayWeight, so unplayed games are likelier, not guaranteed.
 */
export function pickGame(pickable, playedIds) {
    if (!pickable.length) return null;
    const avoid = Math.min(consts.duelRecentGames, pickable.length - 1);
    const recent = new Set(avoid > 0 ? playedIds.slice(-avoid) : []);
    const options = pickable.filter(G => !recent.has(G.meta.id));
    const plays = options.map(G => playedIds.filter(id => id === G.meta.id).length);
    const fewest = Math.min(...plays);      // count from the least played, so weights never shrink to 0
    const weights = plays.map(n => consts.duelReplayWeight ** (n - fewest));
    let roll = Math.random() * weights.reduce((sum, w) => sum + w, 0);
    for (let i = 0; i < options.length; i++) {
        roll -= weights[i];
        if (roll < 0) return options[i];
    }
    return options[options.length - 1];     // only reachable through rounding
}

// ---------------------------------------------------------------------------------------
// The runner
// ---------------------------------------------------------------------------------------

export class DuelRunner {
    /**
     * @param {object} o
     * @param {typeof Minigame} o.GameClass
     * @param {string[]} o.playerNames  [name0, name1]
     * @param {(playerIndex:number, type:string, data:object)=>void} o.send
     * @param {(winnerIndex:number, reason:string)=>void} o.onEnd
     * @param {()=>number} [o.clock]   server time source (tools/simulateGames.js passes a fake one)
     * @param {boolean} [o.manual]     true = no timers; the caller calls tick() itself
     */
    constructor({ GameClass, playerNames, send, onEnd, clock = Date.now, manual = false }) {
        this.clock = clock;
        this.manual = manual;
        this.GameClass = GameClass;
        this.meta = GameClass.meta;
        this.playerNames = playerNames;
        this.send = send;
        this.onEnd = onEnd;
        this.seed = randomSeed();
        this.extra = GameClass.pickExtra(makeRng(this.seed ^ 0x5bd1e995)) || {};
        this.game = null;
        this.readySet = new Set();
        this.startAt = null;
        this.started = false;          // the 60 Hz loop is running
        this.ended = false;
        this.paused = null;            // { since } while at least one player is offline
        this.away = new Map();         // player index -> { name, secondsLeft, timer }: everyone who is offline
        this.timer = null;
        this.readyTimer = null;
        this.lastTick = 0;
        this.acc = 0;
        this.lastSnapshotAt = 0;
        this.lastSnapshotJson = '';
        this.timeUpCalled = false;
        this.overtimeEnd = null;
        this.inputWindow = [{ t: 0, n: 0 }, { t: 0, n: 0 }];
        this.predict = this.meta.kind === 'realtime' && !!this.meta.predict;
        this.ack = [0, 0];             // predict: last input seq applied per player (sent with each state)
        this.queue = [];               // predict: inputs stamped with a game time still ahead of the server
        this.early = [];               // inputs from GO on a client whose clock is a few ms ahead of the first tick
    }

    async init() {
        this.game = new this.GameClass({
            seed: this.seed, playerNames: this.playerNames, playerIndex: null, extra: this.extra, isServer: true
        });
        this.game.attachClock(() => this.clock());
        await this.game.init();
    }

    /** duelIntro data for one player. */
    introFor(i) {
        const m = this.meta;
        return {
            gameId: m.id, title: m.title, goal: m.goal, kind: m.kind, howTo: m.howTo,
            seed: this.seed, playerIndex: i, extra: this.extra, playerNames: this.playerNames,
            maxDurationMs: m.maxDurationMs, twoEnded: !!m.twoEnded,
            ready: [this.readySet.has(0), this.readySet.has(1)], readyBy: this.readyBy || 0
        };
    }

    /** Sends the intro; starts anyway if a client never reports ready. */
    begin() {
        this.readyBy = this.clock() + consts.duelReadyTimeoutMs;
        for (const i of [0, 1]) this.send(i, 'duelIntro', this.introFor(i));
        if (!this.manual) this.readyTimer = setTimeout(() => { if (!this.startAt && !this.paused) this.scheduleStart(); }, consts.duelReadyTimeoutMs);
    }

    ready(i) {
        if (this.ended || this.startAt) return;
        this.readySet.add(i);
        // both intros show who has tapped Start
        const ready = [this.readySet.has(0), this.readySet.has(1)];
        for (const p of [0, 1]) this.send(p, 'duelReadyState', { ready });
        if (this.readySet.size >= 2 && !this.paused) this.scheduleStart();
    }

    scheduleStart() {
        if (this.startAt || this.ended) return;
        clearTimeout(this.readyTimer);
        this.startAt = this.clock() + consts.duelCountdownLeadMs;
        this.game.startAt = this.startAt;
        for (const i of [0, 1]) this.send(i, 'duelStart', { startAt: this.startAt });
        this.lastTick = this.clock();
        if (!this.manual) this.timer = setInterval(() => this.tick(), consts.duelTickMs);
    }

    /** What a reconnecting client needs to rebuild the duel. */
    resumeInfo(i) {
        return {
            intro: this.introFor(i),
            startAt: this.startAt,
            paused: !!this.paused,
            elapsedMs: this.game ? this.game.elapsedMs : 0,
            snapshot: this.safe(() => (this.predict ? this.game.getState() : this.game.getSnapshot()), {}),
            ack: this.ack.slice()
        };
    }

    tick() {
        if (this.ended) return;
        const now = this.clock();
        if (this.paused) { this.lastTick = now; return; }
        if (now < this.startAt) { this.lastTick = now; return; }
        if (!this.started) {
            this.started = true;
            this.lastTick = this.startAt;
            for (const args of this.early.splice(0)) this.input(...args);
            if (this.ended) return;
        }
        this.acc += now - this.lastTick;
        this.lastTick = now;
        const dt = consts.duelTickMs;
        let steps = 0;
        // solo games do not simulate here, so after a stall their clock can simply catch up
        const most = this.meta.kind === 'solo' ? Infinity : MAX_STEPS_PER_TICK;
        while (this.acc >= dt && steps < most) {
            this.acc -= dt;
            steps++;
            if (this.predict) {
                this.flushQueue(); if (this.ended) return;
                // exactly on the tick grid (n * dt), like the predicting clients, so timer checks agree
                this.game.elapsedMs = Math.round(this.game.elapsedMs / dt + 1) * dt;
            } else this.game.elapsedMs += dt;
            if (this.meta.kind !== 'solo') {
                if (!this.safe(() => { this.game.step(dt); if (this.predict) this.game.snapToState(); return true; }, false)) return this.fallbackEnd();
            }
            if (this.checkEnd()) return;
        }
        if (this.acc >= dt) {
            // never spiral after a long stall: skip that time, and tell the clients that the game clock moved
            this.startAt += this.acc;
            this.game.startAt = this.startAt;
            this.acc = 0;
            this.sendResumed();
        }
        this.maybeSnapshot(now);
    }

    maybeSnapshot(now, force = false) {
        if (!force && now - this.lastSnapshotAt < SNAPSHOT_MS[this.predict ? 'predict' : this.meta.kind]) return;
        const snap = this.safe(() => (this.predict ? this.game.getState() : this.game.getSnapshot()), null);
        if (snap === null) return;
        const json = JSON.stringify(snap);
        const cap = this.overtimeEnd ?? this.meta.maxDurationMs;
        // realtime always sends (the client interpolates on timestamps); others only on change
        if (!force && this.meta.kind !== 'realtime' && json === this.lastSnapshotJson && now - this.lastSnapshotAt < 1000) return;
        this.lastSnapshotAt = now;
        this.lastSnapshotJson = json;
        const data = { t: Math.round(this.game.elapsedMs * 10) / 10, cap, s: snap, hud: this.safe(() => this.game.getHud(), null) };
        if (this.predict) data.ack = this.ack.slice();
        for (const i of [0, 1]) this.send(i, 'duelState', data);
    }

    /** Returns true when the duel ended. */
    checkEnd() {
        const fin = this.safe(() => this.game.isFinished(), null);
        if (fin && (fin.winner === 0 || fin.winner === 1)) { this.end(fin.winner, fin.reason || 'win'); return true; }
        const t = this.game.elapsedMs;
        if (!this.timeUpCalled && t >= this.meta.maxDurationMs) {
            this.timeUpCalled = true;
            const r = this.safe(() => this.game.onTimeUp(false), null);
            if (r && (r.winner === 0 || r.winner === 1)) { this.end(r.winner, 'time'); return true; }
            if (r && r.overtimeMs > 0) {
                this.overtimeEnd = t + Math.min(r.overtimeMs, consts.duelMaxOvertimeMs);
                this.maybeSnapshot(this.clock(), true);
                return false;
            }
            return this.finalTimeUp();
        }
        if (this.overtimeEnd !== null && t >= this.overtimeEnd) return this.finalTimeUp();
        return false;
    }

    finalTimeUp() {
        const r = this.safe(() => this.game.onTimeUp(true), null);
        if (r && (r.winner === 0 || r.winner === 1)) this.end(r.winner, 'time');
        else this.fallbackEnd();
        return true;
    }

    /** Last resort so a buggy game can never leave a room stuck: higher score, else coin flip. */
    fallbackEnd() {
        const s = (this.game && this.game.scores) || [0, 0];
        const w = s[0] === s[1] ? (Math.random() < 0.5 ? 0 : 1) : (s[1] > s[0] ? 1 : 0);
        this.end(w, 'time');
        return true;
    }

    input(i, input, seq, at) {
        if (this.ended || this.paused) return;
        if (!input || typeof input !== 'object' || Array.isArray(input)) return;
        if (this.meta.kind === 'solo') return;
        if (!this.started) {
            if (this.startAt && this.clock() >= this.startAt - EARLY_INPUT_MS && this.early.length < 40) this.early.push([i, input, seq, at]);
            return;
        }
        // rate limit per player
        const w = this.inputWindow[i];
        const now = this.clock();
        if (now - w.t >= 1000) { w.t = now; w.n = 0; }
        if (++w.n > consts.duelInputsPerSecond) return;
        // predicted games: the client stamps the game time it applied the input at (it runs a little
        // ahead); apply it at that time, so both simulations agree on the player's own movement
        if (this.predict && Number.isFinite(at) && at > this.game.elapsedMs) {
            this.queue.push({ i, input, seq, at: Math.min(at, this.game.elapsedMs + 400) });
            return;
        }
        this.applyInput(i, input, seq);
    }

    applyInput(i, input, seq) {
        this.safe(() => this.game.onInput(i, input));
        if (Number.isInteger(seq) && seq > this.ack[i]) this.ack[i] = seq;
        this.checkEnd();
    }

    /** Predicted games: inputs whose time has come (before the step from the current game time). */
    flushQueue() {
        if (!this.queue.length) return;
        const now = this.game.elapsedMs + 0.5;     // "at" is rounded to 0.1 ms; ticks are 16.67 ms apart
        const due = this.queue.filter(q => q.at <= now);
        if (!due.length) return;
        this.queue = this.queue.filter(q => q.at > now);
        for (const q of due) this.applyInput(q.i, q.input, q.seq);
    }

    report(i, report) {
        if (this.ended || !this.started) return;
        if (this.meta.kind !== 'solo' || !report || typeof report !== 'object') return;
        this.safe(() => this.game.onReport(i, report));
        this.checkEnd();
    }

    /** Player i went offline. The duel waits until nobody is offline; each one has their own grace time. */
    pause(i, waitingName) {
        if (this.ended || this.away.has(i)) return;
        const gone = { name: waitingName, secondsLeft: Math.round(consts.duelGraceMs / 1000), timer: null };
        this.away.set(i, gone);
        if (!this.paused) {
            this.paused = { since: this.clock() };
            this.queue = [];
            this.early = [];
            for (const p of [0, 1]) this.releaseInputs(p);
        }
        this.announceAway(i);
        gone.timer = setInterval(() => {
            gone.secondsLeft -= 1;
            if (gone.secondsLeft <= 0) { this.forfeit(i); return; }
            this.announceAway(i);
        }, 1000);
    }

    /** Tells the other player how long the duel still waits for player i. */
    announceAway(i) {
        const gone = this.away.get(i);
        if (gone) this.send(i === 0 ? 1 : 0, 'duelPaused', { waitingFor: gone.name, secondsLeft: gone.secondsLeft });
    }

    /** Player i is back (also after a drop that the server never noticed). */
    resume(i) {
        if (this.ended) return;
        const gone = this.away.get(i);
        if (!gone) { this.releaseInputs(i); return; }
        clearInterval(gone.timer);
        this.away.delete(i);
        if (this.away.size) { this.announceAway(i === 0 ? 1 : 0); return; }     // still waiting for the other one
        const shift = this.clock() - this.paused.since;
        this.paused = null;
        if (this.startAt) {
            this.startAt += shift;
            this.game.startAt = this.startAt;
            this.lastTick = this.clock();
        } else if (this.readySet.size >= 2 || this.clock() >= this.readyBy) {   // readyTimer does nothing during a pause
            this.scheduleStart();
        }
        this.sendResumed();
        this.maybeSnapshot(this.clock(), true);
    }

    /** The game runs, and its clock may have moved. */
    sendResumed() {
        for (const k of [0, 1]) this.send(k, 'duelResumed', { startAt: this.startAt, waitingFor: null, secondsLeft: 0 });
    }

    /** Lets go of every stick and button of player i. Their client sends again what is really held. */
    releaseInputs(i) {
        if (!this.game || this.meta.kind !== 'realtime') return;
        this.queue = this.queue.filter(q => q.i !== i);
        for (const c of this.meta.controls) {
            if (c.type === 'button') this.safe(() => this.game.onInput(i, { id: c.id, down: false, cancel: true }));
            else if (c.type === 'joystick') this.safe(() => this.game.onInput(i, { id: c.id, x: 0, y: 0, cancel: true }));
        }
    }

    forfeit(i) {
        this.end(i === 0 ? 1 : 0, 'forfeit');
    }

    end(winner, reason) {
        if (this.ended) return;
        this.ended = true;
        this.cleanup();
        this.onEnd(winner, reason);
    }

    cleanup() {
        clearInterval(this.timer);
        for (const gone of this.away.values()) clearInterval(gone.timer);
        clearTimeout(this.readyTimer);
        this.timer = this.readyTimer = null;
    }

    destroy() {
        this.ended = true;
        this.cleanup();
        this.safe(() => this.game && this.game.destroy());
    }

    safe(fn, fallback) {
        try { return fn(); }
        catch (err) {
            console.error(`[duel ${this.meta.id}] game error:`, err);
            return fallback;
        }
    }
}
