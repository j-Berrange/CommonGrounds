// The generic duel screen (11, 12.1): intro, countdown, canvas sizing, render loop, pause, result.
// Knows no game by name: it finds the class in the registry by the id the server sends.

import { consts } from '/shared/constant.js';
import { messageType } from '/shared/networkMessages.js';
import { flow, EASE, wait, reducedMotion } from '../ui/motion.js';
import { Controls, isTouchDevice } from './controls.js';
import { NetSync } from './netSync.js';
import { MoveThrottle } from './moveThrottle.js';
import { keepOwn, readOwn } from '/shared/games/util/keep.js';
import { DUEL_SOUNDS } from '../audio/sounds.js';
import { primeAudio, preload, play, GameSound, startDuelMusic, startMenuMusic, stopMusic, audioLog, audioState } from '../audio/audio.js';

const W = 540, H = 960;
let registryPromise = null;

/** Loads every game module once (prefetched when a room starts). */
export function loadRegistry() {
    if (!registryPromise) registryPromise = import('/shared/games/registry.js').then(m => m.MINIGAMES);
    return registryPromise;
}

function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

function cssColors() {
    const s = getComputedStyle(document.documentElement);
    const v = (n) => s.getPropertyValue(n).trim();
    return { bg: v('--bg'), ink: v('--ink'), muted: v('--muted'), line: v('--line'), card: v('--card'), panel: v('--panel'), p1: v('--p1'), p2: v('--p2'), accent: v('--accent') };
}

export class DuelScreen {
    /**
     * @param {object} o
     * @param {HTMLElement} o.root      the #duel section
     * @param {import('../connection.js').Connection} o.conn
     */
    constructor({ root, conn }) {
        this.root = root;
        this.conn = conn;
        this.active = false;
        this.game = null;
        this.moves = new MoveThrottle((v) => this.sendMove(v), consts.duelMoveEveryMs);
        this.audio = { log: audioLog, state: audioState };     // for debugging and tests
    }

    // ------------------------------------------------------------------ build
    build(intro) {
        const r = this.root;
        r.replaceChildren();
        const bar = el('div', 'duel-bar');
        const sideL = el('div', 'duel-side');
        const sideR = el('div', 'duel-side right');
        const me = intro.playerIndex, other = me === 0 ? 1 : 0;
        // you on the left, the opponent on the right, each in their own player colour
        this.nameEls = [null, null];
        this.scoreEls = [null, null];
        const fill = (side, i) => {
            const n = el('span', 'duel-name', i === me ? `${intro.playerNames[i]} (you)` : intro.playerNames[i]);
            const s = el('span', 'duel-score', '0');
            n.style.color = s.style.color = i === 0 ? 'var(--p1)' : 'var(--p2)';
            if (side === sideL) side.append(n, s); else side.append(s, n);
            this.nameEls[i] = n; this.scoreEls[i] = s;
        };
        fill(sideL, me);
        fill(sideR, other);
        const mid = el('div', 'duel-mid');
        this.timeEl = el('div', 'duel-time', '');
        this.hudEl = el('div', 'duel-hud', '');
        mid.append(this.timeEl, this.hudEl);
        bar.append(sideL, mid, sideR);

        this.arena = el('div', 'duel-arena');
        this.canvas = document.createElement('canvas');
        this.canvas.setAttribute('aria-label', intro.title);
        this.arena.appendChild(this.canvas);
        this.overlay = el('div', 'duel-overlay');
        this.arena.appendChild(this.overlay);
        // shown when the server goes quiet mid-duel (lag / buffering)
        this.lagEl = el('div', 'duel-lag');
        this.lagEl.setAttribute('role', 'status');
        this.lagEl.append(el('span', 'spinner'), el('span', '', 'Waiting for the server…'));
        this.lagEl.hidden = true;
        this.arena.appendChild(this.lagEl);
        this.strip = el('div', 'duel-controls');
        r.append(bar, this.arena, this.strip);
        this.ctx = this.canvas.getContext('2d');
        this.resizeObs = new ResizeObserver(() => this.fit());
        this.resizeObs.observe(this.arena);
    }

    fit() {
        if (!this.arena) return;
        // layout size, not getBoundingClientRect(): the screen's entrance animation scales it to .94,
        // and a ResizeObserver does not fire again when that transform ends
        const box = { width: this.arena.clientWidth, height: this.arena.clientHeight };
        const scale = Math.max(0.1, Math.min(box.width / W, box.height / H));
        const cw = W * scale, ch = H * scale;
        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        this.canvas.style.width = `${cw}px`;
        this.canvas.style.height = `${ch}px`;
        this.canvas.style.left = `${(box.width - cw) / 2}px`;
        this.canvas.style.top = `${(box.height - ch) / 2}px`;
        this.canvas.width = Math.round(cw * dpr);
        this.canvas.height = Math.round(ch * dpr);
        this.pxScale = scale * dpr;
    }

    // ------------------------------------------------------------------ intro (11.1 step 2)
    /** Shows the intro, loads the game + assets, then sends duelReady. */
    async intro(data, { resume = null } = {}) {
        if (resume && resume.startAt && this.keepsOwnRun(data)) { this.continueSolo(data, resume); return; }
        this.destroyGame();
        this.active = true;
        this.ended = false;
        this.data = data;
        this.startAt = null;
        this.paused = false;
        this.pauseEvent = null;     // newest duelPaused / duelResumed that arrived while the game was loading
        this.cap = data.maxDurationMs;
        this.serverHud = null;
        this.lastReportAt = 0;
        this.reportedDone = false;
        this.lastStateAt = 0;
        this.lastLeft = null;
        this.introAt = data.readyBy - consts.duelReadyTimeoutMs;      // server time, the same on both phones
        this.playMusic();
        this.flipped = !!data.twoEnded && data.playerIndex === 1;
        this.colors = cssColors();
        document.body.classList.add('in-duel');
        this.build(data);
        this.root.hidden = false;
        this.fit();
        if (!resume) {
            flow([{ el: this.root, keyframes: [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], duration: 380, easing: EASE.out }]);
        }

        // intro card
        const touch = this.touch = isTouchDevice();
        const o = this.overlay;
        o.className = 'duel-overlay';
        o.replaceChildren(
            el('p', 'duel-kicker', 'Duel'),
            el('h2', 'duel-title', data.title),
            el('p', 'duel-goal', data.goal),
            el('p', 'duel-howto', touch ? data.howTo.touch : data.howTo.keys)
        );
        const vs = el('div', 'duel-vs');
        vs.append(el('span', 'p1', data.playerNames[0]), el('small', '', 'vs'), el('span', 'p2', data.playerNames[1]));
        o.appendChild(vs);
        this.loadingEl = el('p', 'duel-loading', 'Loading…');
        o.appendChild(this.loadingEl);
        // one group, each line 40 ms after the previous one
        flow([[...o.children].map((c, i) => ({
            el: c, keyframes: [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }],
            duration: 320, easing: EASE.out, offset: i * 40
        }))]);

        const token = this.token = {};
        let loadFailed = false;
        try {
            const list = await loadRegistry();
            const G = list.find(x => x.meta.id === data.gameId);
            if (!G) throw new Error(`This page does not know the game "${data.gameId}". Reload the page.`);
            if (token !== this.token) return;
            this.G = G;
            preload([...DUEL_SOUNDS, ...(G.meta.sounds || [])]);
            const game = new G({ seed: data.seed, playerNames: data.playerNames, playerIndex: data.playerIndex, extra: data.extra, isServer: false });
            game.attachClock(() => this.conn.serverNow());
            await game.init();
            const api = {
                fileUrl: (name) => `/shared/minigameFiles/${encodeURIComponent(G.meta.id)}/${encodeURIComponent(name)}`,
                audioContext: () => primeAudio()
            };
            await game.loadAssets(api);
            if (resume && G.meta.kind === 'solo') {         // page reload: only this device knows the own run
                const own = readOwn(this.ownTag(data));
                if (own) try { game.loadOwn(own); } catch (e) { console.error('loadOwn failed', e); }
            }
            if (token !== this.token) { game.destroy(); return; }
            this.game = game;
            game.snd = this.snd = new GameSound();
            this.net = new NetSync(G.meta);
            // prediction: this client runs the simulation too and corrects it with the server's state
            this.predict = G.meta.kind === 'realtime' && !!G.meta.predict;
            this.simTime = 0;
            this.seq = resume && Array.isArray(resume.ack) ? Number(resume.ack[data.playerIndex]) || 0 : 0;   // the server counts on
            this.inputLog = [];
            // timeline for drawing: auth = server states (exact past), pred = predicted ticks after the newest one
            this.tl = { auth: [], pred: [], lastSt: -1, w: {}, lag: null, ages: [], past: 0, authS: null, evS: null, heard: [] };
            if (this.predict) this.conn.keepSyncing(true);
            this.controls = new Controls({
                meta: G.meta, custom: G.customControls, canvas: this.canvas, surface: this.arena, strip: this.strip,
                flipped: this.flipped, now: () => this.conn.serverNow(), emit: (input, move) => this.input(input, move)
            });
            this.fit();
        } catch (err) {
            console.error('duel load failed', err);
            loadFailed = true;
            // still send duelReady below, so the other player is not stuck; the server decides the duel
            if (this.loadingEl) this.loadingEl.textContent = 'Could not load this game on this device. Reload the page after the duel.';
        }
        if (token !== this.token) return;
        this.loop();
        if (resume && resume.startAt) {
            // already counted down or playing: no Start step
        } else {
            this.showStartButton(data, loadFailed);
        }

        if (resume) {
            // after a reconnect the server sends the room state (still paused) and THEN resumes the duel;
            // that duelResumed usually arrives while the game is loading, so it beats the snapshot
            const ev = this.pauseEvent;
            if (this.game && this.G.meta.kind === 'solo') this.game.elapsedMs = resume.elapsedMs;      // Hoops: a new round starts now
            if (resume.snapshot && this.game) this.onState({ t: resume.elapsedMs, cap: this.cap, s: resume.snapshot, ack: resume.ack });
            const startAt = ev && !ev.on && ev.d && ev.d.startAt ? ev.d.startAt : resume.startAt;
            if (startAt) this.start(startAt, { skipCountdown: this.conn.serverNow() > startAt });
            if (ev ? ev.on : resume.paused) this.setPaused(true, ev && ev.on ? ev.d : {});
            else this.setPaused(false);
        }
    }

    // ------------------------------------------------------------------ solo games: the own run lives here
    ownTag(data) { return `solo ${data.gameId} ${data.seed} ${data.playerIndex}`; }

    /** Is the duel that the server resumes the solo game that still runs on this screen? */
    keepsOwnRun(data) {
        return this.active && !this.ended && !!this.game && !!this.startAt && this.G.meta.kind === 'solo'
            && this.ownTag(this.data) === this.ownTag(data);
    }

    /** After a dropped connection: go on with the same game, only the clock and the opponent are new. */
    continueSolo(data, resume) {
        this.data = data;
        this.lastReportAt = 0;
        this.reportedDone = false;          // the last report may have been lost
        if (resume.snapshot) this.onState({ t: resume.elapsedMs, cap: this.cap, s: resume.snapshot });
        if (resume.paused) this.setPaused(true);         // duelResumed or duelPaused follows
        else this.onResumed({ startAt: resume.startAt });
    }

    /** The connection is gone. A solo game stops, because the server stops the clock for both players. */
    onOffline() {
        if (this.active && !this.ended && this.game && this.startAt && this.G.meta.kind === 'solo') this.setPaused(true);
    }

    /**
     * The intro stays up until BOTH players tapped Start (the server then sends duelStart).
     * A load failure still gets the button, so the other player is never stuck.
     */
    showStartButton(data, loadFailed) {
        const me = data.playerIndex, other = me === 0 ? 1 : 0;
        this.otherName = data.playerNames[other];
        if (this.loadingEl && !loadFailed) this.loadingEl.remove();
        const btn = el('button', 'block-btn solid duel-start', 'Start');
        btn.type = 'button';
        this.readyEl = el('p', 'duel-ready', '');
        this.startBtn = btn;
        this.overlay.append(btn, this.readyEl);
        this.readyState = Array.isArray(data.ready) ? data.ready.slice() : [false, false];
        this.readyBy = data.readyBy || 0;
        btn.addEventListener('click', () => {
            if (btn.disabled) return;
            primeAudio();
            btn.disabled = true;
            btn.textContent = 'Ready';
            this.readyState[me] = true;
            this.conn.send(messageType.duelReady, {});
            this.renderReady();
        });
        if (this.readyState[me]) { btn.disabled = true; btn.textContent = 'Ready'; }
        if (!reducedMotion()) btn.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: EASE.out });
        this.renderReady();
        clearInterval(this.readyTimer);
        this.readyTimer = setInterval(() => this.renderReady(), 1000);
    }

    renderReady() {
        if (!this.readyEl || !this.data) return;
        if (this.startAt) { clearInterval(this.readyTimer); return; }
        const me = this.data.playerIndex, other = me === 0 ? 1 : 0;
        const r = this.readyState || [false, false];
        let line;
        if (r[me] && r[other]) line = 'Both ready';
        else if (r[me]) line = `Waiting for ${this.otherName} to tap Start…`;
        else if (r[other]) line = `${this.otherName} is ready`;
        else line = `Both players tap Start`;
        const left = this.readyBy ? Math.ceil((this.readyBy - this.conn.serverNow()) / 1000) : 0;
        if (left > 0 && left <= 15) line += ` · starts by itself in ${left} s`;
        if (this.readyEl.textContent !== line) this.readyEl.textContent = line;
    }

    /** Server: who has tapped Start so far. */
    onReadyState({ ready }) {
        if (!Array.isArray(ready)) return;
        this.readyState = ready.slice();
        this.renderReady();
    }

    // ------------------------------------------------------------------ countdown (11.1 step 3)
    start(startAt, { skipCountdown = false } = {}) {
        this.startAt = startAt;
        clearInterval(this.readyTimer);
        if (this.readyEl) this.readyEl.textContent = 'Both ready';
        if (this.startBtn) { this.startBtn.disabled = true; this.startBtn.textContent = 'Ready'; }
        if (this.game) this.game.startAt = startAt;
        const o = this.overlay;
        const token = this.countdown = {};          // a newer start() replaces a countdown that still runs
        if (skipCountdown) {
            o.replaceChildren();
            o.className = 'duel-overlay clear';
            if (this.controls) this.controls.setEnabled(true);
            return;
        }
        if (this.controls) this.controls.setEnabled(false);
        const run = async () => {
            const until = async (t) => {
                let ms;
                while ((ms = t - this.conn.serverNow()) > 0) await new Promise(r => setTimeout(r, ms));
            };
            // a pause stops the countdown; onResumed() starts it again
            const stopped = () => !this.active || this.ended || this.paused || this.countdown !== token;
            await until(startAt - 3000);
            if (stopped()) return;
            o.className = 'duel-overlay dim';
            const num = el('div', 'duel-count', '');
            o.replaceChildren(num);
            for (const label of ['3', '2', '1', 'GO']) {
                const when = label === 'GO' ? startAt : startAt - Number(label) * 1000;
                await until(when);
                if (stopped()) return;
                num.textContent = label;
                if (label !== 'GO' && this.conn.serverNow() - when > 500) continue;      // started again half way
                play(label === 'GO' ? 'count-go' : 'count-beep');
                if (label === 'GO') {
                    o.className = 'duel-overlay clear';
                    if (this.controls) this.controls.setEnabled(true);
                }
                if (!reducedMotion()) {
                    num.animate([{ opacity: 0, transform: 'scale(1.35)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 320, easing: EASE.out });
                }
            }
            await wait(450);
            if (this.countdown === token && !this.ended && num.isConnected) {
                flow([{ el: num, keyframes: [{ opacity: 0, transform: 'scale(.9)' }], duration: 220, easing: EASE.in }]).then(() => num.remove());
            }
        };
        run();
    }

    /** The duel's song, from the intro to the result (not during a pause). Its place follows the server clock. */
    playMusic() {
        if (!this.active || this.ended || this.paused) return;
        startDuelMusic(this.data.seed, () => (this.conn.serverNow() - this.introAt) / 1000);
    }

    // ------------------------------------------------------------------ messages
    onState(d) {
        this.lastStateAt = performance.now();
        if (!this.game) return;
        if (typeof d.cap === 'number') this.cap = d.cap;
        this.serverHud = d.hud || null;
        if (this.predict) {
            try { this.reconcile(d); } catch (e) { console.error('reconcile failed', e); }
        } else if (this.G.meta.kind === 'realtime') this.net.push(d.t, d.s);
        else {
            try { this.game.applySnapshot(d.s); } catch (e) { console.error('applySnapshot failed', e); }
        }
    }

    playing() {
        return !!this.game && !this.ended && !this.paused && !!this.startAt && this.conn.serverNow() >= this.startAt;
    }

    /** move: one of many positions of something that keeps moving, see Controls.send(). */
    input(input, move = false) {
        if (!this.playing()) return;
        if (!move) this.moves.flush();                  // a press or release never overtakes the last move
        if (this.predict) {
            // both simulations must get exactly the same inputs, so a skipped move is not applied here either
            if (move) this.moves.push(input.id, input); else this.predictInput(input);
            return;
        }
        // the own screen follows every frame; only the messages are limited
        const sent = this.applyInput(input);
        if (this.G.meta.kind === 'solo') return;
        if (move) this.moves.push(input.id, sent); else this.conn.send(messageType.duelInput, { input: sent });
    }

    /** A move whose turn it is. */
    sendMove(input) {
        if (!this.playing()) return;
        if (this.predict) this.predictInput(input); else this.conn.send(messageType.duelInput, { input });
    }

    /** Applies an input to the own game. Returns what goes to the server. */
    applyInput(input) {
        let sent = input;
        try {
            sent = this.game.prepareInput(input) || input;
            this.game.onInput(this.data.playerIndex, sent);
        } catch (e) { console.error('onInput failed', e); }
        return sent;
    }

    predictInput(input) {
        const sent = this.applyInput(input);
        // kept until the server says it applied it, so a correction can replay it
        const seq = ++this.seq;
        this.inputLog.push({ seq, at: this.simTime, input: sent });
        if (this.inputLog.length > 600) this.inputLog.shift();
        // at = the sim time it was applied here; the server applies it at the same game time
        this.conn.send(messageType.duelInput, { input: sent, seq, at: Math.round(this.simTime * 10) / 10 });
    }

    // ------------------------------------------------------------------ prediction (meta.predict)
    /** Steps the local simulation at the server's fixed 60 Hz up to game time target. */
    advanceSim(target) {
        const g = this.game, DT = consts.duelTickMs;
        let n = 0;
        while (this.simTime + DT <= target + 0.01 && n < 8) {
            this.simTime = Math.round(this.simTime / DT + 1) * DT;     // stay exactly on the tick grid
            g.elapsedMs = this.simTime;
            g.step(DT);
            g.snapToState();
            this.record(this.tl.pred, this.simTime, this.stepEvents());
            n++;
        }
        // far behind (the tab was in the background): jump; the next state from the server fixes the world
        if (target - this.simTime > DT * 8) this.simTime = target;
        const p = this.tl.pred;
        if (p.length > 60) p.splice(0, p.length - 60);
    }

    /** Adds the drawn objects of the simulation now (time t), and the sounds of that tick, to a timeline list. */
    record(list, t, ev = null) {
        const g = this.game;
        const v = g.visualState();
        if (v) list.push({ t, v, mk: g.resetMark(), ev, auth: list === this.tl.auth });
    }

    /** The sounds between two states one tick apart: [{ s, k, ... }] (Minigame.soundEvents). */
    diffEvents(a, b) {
        if (!a || !b) return null;
        try { const ev = this.game.soundEvents(a, b, this.data.playerIndex); return ev && ev.length ? ev : null; } catch (e) { return null; }
    }

    /** The sounds of the predicted tick that was just simulated. */
    stepEvents() {
        const s = this.game.getState(), ev = this.diffEvents(this.tl.evS, s);
        this.tl.evS = s;
        return ev;
    }

    /**
     * Predicted games: plays the sound of each tick when the object it belongs to is DRAWN at that tick.
     * The timeline is rebuilt on every state from the server, so the same sound comes by many times,
     * sometimes a few ticks earlier or later: one played within `gap` ms of it is the same one.
     */
    playEvents() {
        const tl = this.tl;
        if (tl.now === undefined) return;
        for (const list of [tl.auth, tl.pred]) {
            for (const e of list) {
                if (!e.ev) continue;
                for (const v of e.ev) {
                    if (v.sure && !e.auth) continue;            // results wait for the server
                    const drawn = tl.past + (tl.w[v.k] ?? 1) * (tl.now - tl.past);
                    if (e.t > drawn || e.t < drawn - (v.sure ? 900 : 350)) continue;
                    const id = v.s + '|' + v.k, gap = v.gap || 110;
                    if (tl.heard.some(h => h.id === id && Math.abs(h.t - e.t) < gap)) continue;
                    tl.heard.push({ id, t: e.t });
                    this.snd.play(v.s, v);
                }
            }
        }
        if (tl.heard.length > 60) tl.heard.splice(0, tl.heard.length - 40);
    }

    /**
     * A state from the server: rewind to it, replay own inputs it has not seen yet, and step back up
     * to where this client was. The visible jump is kept as an offset that fades out (smoothing).
     */
    reconcile(d) {
        const g = this.game, me = this.data.playerIndex, DT = consts.duelTickMs, tl = this.tl;
        const ack = Array.isArray(d.ack) ? Number(d.ack[me]) || 0 : 0;
        if (ack) this.inputLog = this.inputLog.filter(e => e.seq > ack);
        const before = this.display();
        // the state's time is rounded to 0.1 ms: snap it to the 60 Hz tick grid both sides step on
        const st = Math.round(d.t / DT) * DT;
        const target = Math.max(this.simTime, st);
        g.setState(d.s);
        // the server's state is exact history: keep it (about 1 s) for objects drawn in the past
        if (st <= tl.lastSt - 0.01) { tl.auth = []; tl.authS = null; tl.heard = []; }    // older than what we had (resume): start over
        if (st > tl.lastSt + 0.01 || !tl.auth.length) {
            // states come once per tick; after a gap (reconnect, background tab) there is nothing to compare
            this.record(tl.auth, st, st - tl.lastSt < DT * 6 ? this.diffEvents(tl.authS, d.s) : null);
            tl.authS = d.s;
            tl.lastSt = st;
            // how old the state is on arrival: the past is drawn just behind the late ones (jitter)
            tl.ages.push(this.elapsed() - st);
            if (tl.ages.length > 90) tl.ages.shift();
        }
        while (tl.auth.length > 2 && tl.auth[0].t < st - 1000) tl.auth.shift();
        tl.pred = [];
        tl.evS = d.s;
        let t = st;
        g.elapsedMs = t;
        const log = this.inputLog;
        let i = 0;
        const applyUpTo = (time) => { while (i < log.length && log[i].at <= time + 0.5) g.onInput(me, log[i++].input); };
        applyUpTo(t);
        let n = 0;
        while (t + DT <= target + 0.01 && n < 24) {
            t = Math.round(t / DT + 1) * DT;        // exactly n * DT, like the server
            g.elapsedMs = t;
            g.step(DT);
            g.snapToState();
            this.record(tl.pred, t, this.stepEvents());
            applyUpTo(t);
            n++;
        }
        while (i < log.length) g.onInput(me, log[i++].input);
        this.simTime = t;
        const after = this.display();
        if (!before || !after) return;
        g._disp = after.pos; g._hidden = after.hidden;
        // an object drawn on the other side of a reset (goal, new round) than before the correction
        // (predicted wrongly, or not predicted): snap it, don't slide it across the field
        for (const k of Object.keys(after.pos)) {
            const a = after.pos[k], b = before.pos[k];
            if (!b || !a || after.hidden[k] || before.hidden[k] || after.mk[k] !== before.mk[k]) { delete g._vis[k]; continue; }
            const o = g._vis[k] || [0, 0, 0];
            const dx = b[0] - a[0] + o[0], dy = b[1] - a[1] + o[1];
            let da = 0;
            if (a.length > 2 && b.length > 2) {
                da = b[2] - a[2] + (o[2] || 0);
                da = Math.atan2(Math.sin(da), Math.cos(da));
            }
            g._vis[k] = [dx, dy, da];
        }
    }

    /** How far this client's simulation runs ahead of the server clock (ms). */
    lead() {
        const r = Number(this.conn.rtt) || 80;
        return Math.max(20, Math.min(250, r / 2 + 30));
    }

    /** Fades the smoothing offsets: own objects in about 70 ms, everything else in about 150 ms. */
    decayVis(dt) {
        const g = this.game;
        const own = new Set(g.ownKeys(this.data.playerIndex));
        const fOwn = Math.exp(-dt / 70), fOther = Math.exp(-dt / 150);
        for (const k of Object.keys(g._vis)) {
            const o = g._vis[k], f = own.has(k) ? fOwn : fOther;
            o[0] *= f; o[1] *= f; o[2] = (o[2] || 0) * f;
            if (Math.abs(o[0]) + Math.abs(o[1]) + Math.abs(o[2]) < 0.05) delete g._vis[k];
        }
    }

    /**
     * Once per frame: moves the "past" time (just behind the newest server state) and each object's
     * weight between past (0) and predicted present (1), then sets what render() draws.
     */
    updateDraw(dt) {
        const g = this.game, tl = this.tl, me = this.data.playerIndex;
        const vs = g.visualState();
        if (!vs) { g._disp = null; return; }
        // past = elapsed - lag; lag = 90th percentile of how old states are on arrival, + 4 ms
        if (tl.ages.length) {
            const s = tl.ages.slice().sort((a, b) => a - b);
            const want = Math.max(0, s[Math.floor(s.length * 0.9)] + 4);
            if (tl.lag === null) tl.lag = want;
            else tl.lag += Math.max(-0.05 * dt, Math.min(0.05 * dt, want - tl.lag));   // drift slowly, no jumps
        }
        // present = between the last two predicted ticks, so motion is smooth at 90/120 Hz screens too
        tl.now = Math.max(this.simTime - consts.duelTickMs, Math.min(this.simTime, this.elapsed() + this.lead() - consts.duelTickMs));
        tl.past = Math.min(tl.now, this.elapsed() - (tl.lag ?? 0));
        const span = Math.max(0, tl.now - tl.past);
        let want = null;
        // weights are decided on what the player sees (last frame's drawn positions)
        try { want = g.timeWeights(Object.assign({}, vs, g._disp || {}), me); } catch (e) { want = null; }
        want = want || {};
        const own = new Set(g.ownKeys(me));
        // the drawn time of an object may run at most 2x and at least 0.5x real speed while its weight changes
        const up = span > 1 ? dt / span : 1, down = span > 1 ? 0.5 * dt / span : 1;
        const w = {};
        for (const k of Object.keys(vs)) {
            const target = own.has(k) ? 1 : Math.max(0, Math.min(1, Number(want[k] ?? 1)));
            const cur = tl.w[k];
            w[k] = cur === undefined ? target : cur + Math.max(-down, Math.min(up, target - cur));
        }
        tl.w = w;
        const d = this.display(vs);
        g._disp = d ? d.pos : null;
        g._hidden = d ? d.hidden : null;
        g._dispMark = d ? d.mk : null;           // per key: the reset mark of what is drawn (tests read it)
    }

    /** Where each object is drawn (before the smoothing offset): { pos: {key: [x, y(, a)]}, hidden }. */
    display(vs) {
        const g = this.game, tl = this.tl;
        vs = vs || g.visualState();
        if (!vs) return null;
        const pos = {}, hidden = {}, mk = {};
        const seq = tl.auth.concat(tl.pred);
        const now = tl.now ?? this.simTime;
        const cur = g.resetMark();
        for (const k of Object.keys(vs)) {
            const w = tl.w[k] ?? 1;
            if (!seq.length) { pos[k] = vs[k]; mk[k] = cur; continue; }
            const v = this.sample(seq, k, tl.past + w * (now - tl.past));
            mk[k] = this.sampledMark;
            if (v) pos[k] = v; else { pos[k] = vs[k]; hidden[k] = true; }
        }
        return { pos, hidden, mk };
    }

    /**
     * The position of key at time tau from the timeline (linear between ticks, no blend across a reset).
     * Leaves the reset mark of the entry used in this.sampledMark.
     */
    sample(seq, k, tau) {
        let i = seq.length - 1;
        while (i >= 0 && seq[i].t > tau) i--;
        if (i < 0) { this.sampledMark = seq[0].mk; return seq[0].v[k] || null; }
        if (i === seq.length - 1) { this.sampledMark = seq[i].mk; return seq[i].v[k] || null; }
        const a = seq[i], b = seq[i + 1];
        const va = a.v[k], vb = b.v[k];
        const f = b.t > a.t ? (tau - a.t) / (b.t - a.t) : 1;
        this.sampledMark = f >= 0.5 ? b.mk : a.mk;
        if (!va || !vb) return (f >= 0.5 ? vb : va) || null;
        if (a.mk !== b.mk) return f >= 0.5 ? vb : va;
        this.sampledMark = a.mk;
        const out = [va[0] + (vb[0] - va[0]) * f, va[1] + (vb[1] - va[1]) * f];
        if (va.length > 2 && vb.length > 2) {
            const da = Math.atan2(Math.sin(vb[2] - va[2]), Math.cos(vb[2] - va[2]));
            out.push(va[2] + da * f);
        }
        return out;
    }

    setPaused(on, { waitingFor = '', secondsLeft = 0 } = {}) {
        if (on) {
            if (!this.paused) {
                this.paused = true;
                this.pausedElapsed = this.elapsed();
                this.moves.clear();
                this.inputLog = [];             // the server drops what it has not applied yet
                if (this.controls) this.controls.setEnabled(false);
                try { this.game && this.game.onPause(); } catch (e) { /* ignore */ }
                if (this.snd) this.snd.setMuted(true);
                stopMusic();
            }
            this.showPause(waitingFor, secondsLeft);
        } else {
            if (!this.paused) return;
            this.paused = false;
            if (this.pauseEl) { this.pauseEl.remove(); this.pauseEl = null; }
            if (this.controls && this.startAt && this.conn.serverNow() >= this.startAt) this.controls.setEnabled(true);
            try { this.game && this.game.onResume(); } catch (e) { /* ignore */ }
            if (this.snd) this.snd.setMuted(false);
            this.playMusic();
        }
    }

    showPause(name, secondsLeft) {
        if (!name) return;
        if (!this.pauseEl) {
            this.pauseEl = el('div', 'duel-overlay dim');
            this.pauseText = el('div', 'duel-pause-text', '');
            this.pauseCount = el('div', 'duel-pause-count', '');
            this.pauseEl.append(this.pauseText, this.pauseCount);
            this.arena.appendChild(this.pauseEl);
        }
        this.pauseText.textContent = `Waiting for ${name} to reconnect…`;
        this.pauseCount.textContent = String(secondsLeft);
    }

    onPaused(d) { this.pauseEvent = { on: true, d }; this.setPaused(true, d); }

    onResumed(d) {
        this.pauseEvent = { on: false, d };
        if (typeof d.startAt === 'number' && d.startAt) {
            this.startAt = d.startAt;
            if (this.game) this.game.startAt = d.startAt;
        }
        this.setPaused(false);
        if (d.startAt && !this.ended) {
            // during the countdown: count down to the new time
            const counting = this.conn.serverNow() < d.startAt;
            if (counting || this.game) this.start(d.startAt, { skipCountdown: !counting });
        }
        if (this.net) this.net.clear();
    }

    // ------------------------------------------------------------------ result (11.4)
    /** Shows "[Name] wins!" for 2.2 s. Resolves when the screen should flow back to the table. */
    async showResult({ winnerName, winnerIndex, reason, loserName }) {
        this.ended = true;
        this.moves.clear();
        stopMusic();
        if (this.snd) this.snd.setMuted(true);
        play(winnerIndex === this.data.playerIndex ? 'duel-win' : 'duel-lose', { delay: 0.15 });
        if (this.controls) this.controls.setEnabled(false);
        if (this.pauseEl) { this.pauseEl.remove(); this.pauseEl = null; }
        const o = this.overlay;
        o.className = 'duel-overlay dim';
        const big = el('h2', 'duel-result', `${winnerName} wins!`);
        big.style.color = winnerIndex === 1 ? 'var(--p2)' : 'var(--p1)';
        const sub = el('p', 'duel-result-sub', `${winnerName} asks the question.`);
        const kicker = el('p', 'duel-kicker', reason === 'forfeit' ? `${loserName} did not come back` : reason === 'time' ? 'Time is up' : 'Duel over');
        o.replaceChildren(kicker, big, sub);
        await flow([
            { el: kicker, keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 240, easing: EASE.out },
            { el: big, keyframes: [{ opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'none' }], duration: 380, easing: EASE.out },
            { el: sub, keyframes: [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], duration: 300, easing: EASE.out }
        ]);
        // time to read, not an animation: wait() would skip it with reduced motion
        await new Promise(r => setTimeout(r, consts.duelResultHoldMs));
    }

    /** Flows the duel screen away (the table comes back underneath). */
    async leave() {
        await flow([{ el: this.root, keyframes: [{ opacity: 0, transform: 'scale(.96)' }], duration: 340, easing: EASE.in }]);
        this.close();
    }

    close() {
        this.active = false;
        clearInterval(this.readyTimer);
        this.readyEl = this.startBtn = null;
        this.token = null;
        this.destroyGame();
        this.root.hidden = true;
        this.root.style.opacity = '';
        this.root.style.transform = '';
        this.root.replaceChildren();
        document.body.classList.remove('in-duel');
        startMenuMusic();
    }

    destroyGame() {
        if (this.snd) { this.snd.setMuted(true); this.snd = null; }
        cancelAnimationFrame(this.raf);
        this.moves.clear();
        this.conn.keepSyncing(false);
        this.raf = 0;
        if (this.controls) { this.controls.destroy(); this.controls = null; }
        if (this.resizeObs) { this.resizeObs.disconnect(); this.resizeObs = null; }
        if (this.game) { try { this.game.destroy(); } catch (e) { console.error(e); } this.game = null; }
        this.pauseEl = null;
    }

    // ------------------------------------------------------------------ loop
    elapsed() {
        if (!this.startAt) return 0;
        if (this.paused) return this.pausedElapsed || 0;
        return Math.max(0, this.conn.serverNow() - this.startAt);
    }

    loop() {
        cancelAnimationFrame(this.raf);
        let last = performance.now();
        const frame = () => {
            this.raf = requestAnimationFrame(frame);
            const nowPerf = performance.now();
            const dt = Math.min(50, nowPerf - last);
            last = nowPerf;
            if (!this.game) return;
            this.tick(dt);
        };
        this.raf = requestAnimationFrame(frame);
    }

    tick(dt) {
        const g = this.game;
        const meta = this.G.meta;
        const started = !!this.startAt && this.conn.serverNow() >= this.startAt;
        const elapsed = this.elapsed();
        g.elapsedMs = elapsed;
        if (this.startAt) g.startAt = this.startAt;
        let alpha = 1;

        try {
            if (meta.kind === 'solo') {
                if (started && !this.paused && !this.ended) g.step(dt);
                this.report(started);
            } else if (this.predict) {
                // run ahead of the server by half a round trip (+ margin), so inputs reach it in time
                if (started && !this.paused && !this.ended) this.advanceSim(elapsed + this.lead());
                g.elapsedMs = started ? this.simTime : elapsed;
                this.decayVis(dt);
                if (started) this.updateDraw(dt); else g._disp = g._hidden = null;
            } else if (meta.kind === 'realtime') {
                const { snap, alpha: a } = this.net.sample(elapsed - consts.interpolationDelayMs);
                alpha = a;
                if (snap) g.applySnapshot(snap);
            }
            if (started && !this.paused && !this.ended) {
                if (this.predict) this.playEvents();
                g.soundFrame(this.data.playerIndex);
            }
        } catch (e) { console.error('duel frame failed', e); }
        this.snd.update();

        this.checkLag(started);

        // draw
        const ctx = this.ctx;
        ctx.setTransform(this.pxScale, 0, 0, this.pxScale, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = this.colors.bg;
        ctx.fillRect(0, 0, W, H);
        if (this.flipped) { ctx.translate(W, H); ctx.rotate(Math.PI); }
        const view = {
            width: W, height: H, alpha, now: elapsed, serverNow: this.conn.serverNow(),
            playerIndex: this.data.playerIndex, colors: this.colors, flipped: this.flipped, paused: this.paused,
            touch: this.touch
        };
        ctx.save();
        try { g.render(ctx, view); } catch (e) { if (!this.renderErr) { this.renderErr = true; console.error('render failed', e); } }
        ctx.restore();

        // top bar: scores, time left, hud
        for (const i of [0, 1]) {
            const s = String(Math.round(Number(g.scores[i]) || 0));
            if (this.scoreEls[i].textContent !== s) this.scoreEls[i].textContent = s;
        }
        const left = started ? Math.max(0, Math.ceil((this.cap - elapsed) / 1000)) : Math.ceil(this.cap / 1000);
        if (left !== this.lastLeft) {
            // the last five seconds of the game clock
            if (this.lastLeft !== null && left <= 5 && left >= 1 && started && !this.ended && !this.paused) play('time-tick');
            this.lastLeft = left;
        }
        const tl = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
        if (this.timeEl.textContent !== tl) this.timeEl.textContent = tl;
        let hud = null;
        try { hud = g.getHud(); } catch (e) { hud = null; }
        hud = hud || this.serverHud || '';
        if (elapsed > this.data.maxDurationMs && started) hud = hud || 'Overtime';
        if (this.hudEl.textContent !== hud) this.hudEl.textContent = hud;
    }

    /** Lag badge: no state from the server for a while during play. */
    checkLag(started) {
        if (!this.lagEl) return;
        const kind = this.G.meta.kind;
        const limit = kind === 'realtime' ? 450 : 2600;
        const quiet = started && !this.paused && !this.ended && this.lastStateAt && this.conn.serverNow() > this.startAt + 1000
            && performance.now() - this.lastStateAt > limit;
        if (this.lagEl.hidden === !quiet) return;
        this.lagEl.hidden = !quiet;
    }

    report(started) {
        if (!started || this.ended) return;
        const now = performance.now();
        let p = null;
        try { p = this.game.getProgress(); } catch (e) { p = null; }
        if (!p) return;
        const doneNow = !!p.done && !this.reportedDone;
        if (now - this.lastReportAt < 250 && !doneNow) return;
        this.lastReportAt = now;
        if (doneNow) this.reportedDone = true;
        if (!p.done) this.reportedDone = false;
        this.conn.send(messageType.duelReport, { report: p });
        const own = this.game.saveOwn();
        if (own) keepOwn(this.ownTag(this.data), own);
    }
}
