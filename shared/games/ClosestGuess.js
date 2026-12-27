// Closest Guess (event game). Every answer is a number: both players see the same question, set a slider
// and lock in. The closer guess wins the round, the first player with 2 rounds wins the duel. An equally
// close round is replayed with a new question. The questions are in quiz/guesses.js.
//
// The server owns the round clock and both guesses. A guess is a slider step (0..steps), sent on every move,
// because the position counts when the time runs out. Snapshots go to both players, so they only say WHO has
// locked in; the guesses are in them from the reveal on. A player's own position is kept on their own
// device (util/keep.js) for a reconnect.
//
// Controls: its own (customControls), because the "drag" control has no keys. An arrow key repeats while held.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle, fitText, withUnit, easeOutExpo, GOOD } from './util/draw.js';
import { keepOwn, readOwn } from './util/keep.js';
import { GUESSES, checkGuesses } from './quiz/guesses.js';

const WIN_ROUNDS = 2;
const ROUND_MS = 20000;
const REVEAL_MS = 5500;
const ANSWER_AT_MS = 900;       // in the reveal: the guesses show first, then the real answer
const NET_SLACK_MS = 400;       // the last move of the round may arrive this much later
const UNCONFIRMED_MS = 2500;    // client: a lock-in the server has not seen by then was lost
const START_AWAY = 0.25;        // the slider starts at least this part of the range away from the answer

// layout (arena 540 x 960)
const PAD = 30, BOX_W = 540 - 2 * PAD;
const Q_Y = 118, Q_H = 246;
const X0 = 56, X1 = 484, LINE_Y = 610;      // the slider line
const SLIDE_TOP = 548, SLIDE_BOTTOM = 672;  // a touch in this band moves the slider
const B_Y = 700, B_H = 84, B_W = 150;       // minus and plus
const L_Y = 806, L_H = 88;                  // lock in

const inBox = (p, x, y, w, h) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;

export class ClosestGuess extends Minigame {
    static meta = {
        id: 'closestGuess',
        title: 'Closest Guess',
        goal: 'Guess the number. The closest guess wins the round, 2 rounds win the duel.',
        kind: 'event',
        maxDurationMs: 180000,
        howTo: { touch: 'Drag the slider, use − and + for small steps, then tap Lock in.', keys: 'Drag the slider, use ← and → for small steps, Enter locks in.' },
        controls: [{ type: 'drag', id: 'touch' }],      // what customControls sends
        twoEnded: false,
        assets: [],
        sounds: ['box-claim', 'draw-bell', 'whoosh', 'time-tick', 'round-win', 'round-lose'],
        enabled: true,
        interpolate: []
    };

    static async serverPrepare({ log }) {
        const problems = checkGuesses(GUESSES);
        if (problems.length) throw new Error('shared/games/quiz/guesses.js:\n  - ' + problems.join('\n  - '));
        log(`${GUESSES.length} questions`);
    }

    /** Like the "drag" control, plus the keys. */
    static customControls({ surface, toArena, send, listen }) {
        let active = null;
        const point = (e, phase) => ({ id: 'touch', phase, ...toArena(e.clientX, e.clientY) });
        listen(surface, 'pointerdown', (e) => {
            if (active !== null || e.button !== 0) return;
            active = e.pointerId;
            try { surface.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            send(point(e, 'start'));
        });
        listen(surface, 'pointermove', (e) => {
            if (e.pointerId === active) send(point(e, 'move'), true);
        });
        const end = (e) => {
            if (e.pointerId !== active) return;
            active = null;
            send({ id: 'touch', phase: 'end' });
        };
        listen(surface, 'pointerup', end);
        listen(surface, 'pointercancel', end);
        const keys = { ArrowLeft: -1, KeyA: -1, ArrowDown: -1, ArrowRight: 1, KeyD: 1, ArrowUp: 1 };
        listen(window, 'keydown', (e) => {
            if (keys[e.code]) { e.preventDefault(); send({ id: 'nudge', by: keys[e.code] }); }       // held down: repeats
            else if (e.code === 'Enter' && !e.repeat) { e.preventDefault(); send({ id: 'enter' }); }
        });
    }

    init() {
        // same questions and slider starts for both players: the first thing drawn from the seeded rng
        const rng = this.rng;
        this.deck = rng.shuffle(GUESSES).map(([q, answer, min, max, step, unit]) => {
            const steps = Math.round((max - min) / step);
            const decimals = (String(step).split('.')[1] || '').length;
            const at = (answer - min) / (max - min);
            let start;
            do { start = rng.int(0, steps); } while (Math.abs(start / steps - at) < START_AWAY);
            return { q, answer, min, max, step, unit, steps, decimals, start };
        });
        this.coin = rng.chance(0.5) ? 0 : 1;
        this.round = 0;                         // index of the question, counts replays too
        this.phase = 'guess';                   // 'guess' | 'reveal'
        this.phaseAt = 0;                       // elapsed ms at which the phase began
        this.pos = [this.deck[0].start, this.deck[0].start];     // client: only its own is known before the reveal
        this.locked = [false, false];
        this.miss = [0, 0];                     // total error, each round as a part of its range
        this.result = null;                     // of the round on show: 0 | 1 = winner, -1 = equally close
        // client only
        this.fresh = true;                      // no snapshot seen yet
        this.dragging = false;
        this.lockedAt = 0;
        this.fits = new Map();
        this.bot = [null, null];
    }

    get cur() { return this.deck[this.round % this.deck.length]; }
    value(c, i) { return Number((c.min + i * c.step).toFixed(c.decimals)); }
    show(c, v) { return withUnit(v, c.unit, Math.max(c.decimals, (String(v).split('.')[1] || '').length)); }
    tag() { return `closestGuess|${this.seed}|${this.playerIndex}|${this.round}`; }

    /** Is the round open for this player's moves? */
    open(i) {
        const t = this.elapsedMs - this.phaseAt;
        return this.phase === 'guess' && !this.locked[i] && t >= 0 && t < ROUND_MS + (this.isServer ? NET_SLACK_MS : 0);
    }

    /** Client: turns touches and keys into a slider position or a lock-in. */
    prepareInput(input) {
        const me = this.playerIndex;
        if (!input || input.id === 'set' || input.id === 'lock') return input;
        if (input.phase === 'end' || !this.open(me)) { this.dragging = false; return input; }
        const c = this.cur, set = (i) => ({ id: 'set', k: this.round, i: Math.max(0, Math.min(c.steps, i)) });
        if (input.id === 'nudge') return set(this.pos[me] + input.by);
        if (input.id === 'enter') return { id: 'lock', k: this.round, i: this.pos[me] };
        if (input.id !== 'touch') return input;
        if (input.phase === 'start') {
            this.dragging = input.y >= SLIDE_TOP && input.y <= SLIDE_BOTTOM;
            if (inBox(input, PAD, B_Y, B_W, B_H)) return set(this.pos[me] - 1);
            if (inBox(input, PAD + BOX_W - B_W, B_Y, B_W, B_H)) return set(this.pos[me] + 1);
            if (inBox(input, PAD, L_Y, BOX_W, L_H)) return { id: 'lock', k: this.round, i: this.pos[me] };
        }
        return this.dragging ? set(Math.round((input.x - X0) / (X1 - X0) * c.steps)) : input;
    }

    onInput(playerIndex, input) {
        if (!input || (input.id !== 'set' && input.id !== 'lock')) return;
        if (input.k !== this.round || !this.open(playerIndex)) return;
        if (!Number.isInteger(input.i) || input.i < 0 || input.i > this.cur.steps) return;
        this.pos[playerIndex] = input.i;
        if (input.id === 'lock') this.locked[playerIndex] = true;
        if (this.isServer) return;
        keepOwn(this.tag(), input.i);
        if (input.id === 'lock') { this.lockedAt = this.elapsedMs; this.dragging = false; this.sfx('box-claim'); }
    }

    // ---- server: rounds ----
    step() {
        const t = this.elapsedMs - this.phaseAt;
        if (this.phase === 'guess') {
            if ((this.locked[0] && this.locked[1]) || t >= ROUND_MS + NET_SLACK_MS) this.reveal();
        } else if (t >= REVEAL_MS && Math.max(...this.scores) < WIN_ROUNDS) {
            this.beginRound(this.round + 1, this.elapsedMs);
        }
    }

    reveal() {
        const c = this.cur, span = c.max - c.min;
        const off = this.pos.map(i => Math.abs(this.value(c, i) - c.answer));
        this.result = Math.abs(off[0] - off[1]) < span * 1e-9 ? -1 : off[0] < off[1] ? 0 : 1;
        off.forEach((d, i) => { this.miss[i] += d / span; });
        if (this.result >= 0) this.scores[this.result] += 1;
        this.phase = 'reveal';
        this.phaseAt = this.elapsedMs;
    }

    beginRound(k, at) {
        this.round = k;
        this.phase = 'guess';
        this.phaseAt = at;
        this.pos = [this.cur.start, this.cur.start];
        this.locked = [false, false];
        this.result = null;
        this.dragging = false;
    }

    getSnapshot() {
        const s = { k: this.round, ph: this.phase, at: Math.round(this.phaseAt), s: this.scores.slice(), l: this.locked.slice() };
        if (this.phase === 'reveal') { s.g = this.pos.slice(); s.r = this.result; }       // never before the reveal
        return s;
    }

    applySnapshot(snap) {
        if (!snap || !Array.isArray(snap.l)) return;
        const me = this.playerIndex, other = 1 - me;
        const fresh = this.fresh, newRound = snap.k !== this.round, newPhase = snap.ph !== this.phase;
        this.fresh = false;
        if (newRound) this.beginRound(snap.k, snap.at);
        this.phase = snap.ph;
        this.phaseAt = snap.at;
        this.scores = snap.s.slice();
        this.locked[other] = snap.l[other];
        if (snap.ph === 'reveal') {
            this.pos = snap.g.slice();
            this.result = snap.r;
            this.locked[me] = snap.l[me];
            this.dragging = false;
            if (newPhase && !fresh) {
                const sound = snap.r < 0 ? 'draw-bell' : snap.r === me ? 'round-win' : 'round-lose';
                this.sfx(sound, { delay: ANSWER_AT_MS / 1000 + 0.2 });
            }
            return;
        }
        if (fresh) {                                    // the first one, or after a reconnect
            const own = readOwn(this.tag());
            if (Number.isInteger(own) && own >= 0 && own <= this.cur.steps) this.pos[me] = own;
            this.locked[me] = snap.l[me];
        } else if (newRound) this.sfx('whoosh');
        else if (snap.l[me]) this.locked[me] = true;
        else if (this.locked[me] && this.elapsedMs - this.lockedAt > UNCONFIRMED_MS) this.locked[me] = false;       // it never arrived
    }

    soundFrame(me) {
        if (this.phase !== 'guess' || this.locked[me]) { this.lastLeft = null; return; }
        const left = Math.ceil((ROUND_MS - (this.elapsedMs - this.phaseAt)) / 1000);
        if (left !== this.lastLeft && left >= 1 && left <= 5 && this.lastLeft) this.sfx('time-tick');
        this.lastLeft = left;
    }

    // ---- ending ----
    isFinished() {
        if (this.phase !== 'reveal' || this.elapsedMs - this.phaseAt < REVEAL_MS) return null;
        const w = this.scores.findIndex(s => s >= WIN_ROUNDS);
        return w < 0 ? null : { winner: w, reason: 'win' };
    }

    onTimeUp() {
        const [a, b] = this.scores;
        if (a !== b) return { winner: a > b ? 0 : 1 };
        if (Math.abs(this.miss[0] - this.miss[1]) > 1e-9) return { winner: this.miss[0] < this.miss[1] ? 0 : 1 };
        return { winner: this.coin };
    }

    // ---- debug bot: thinks a few seconds, then locks in somewhere around the answer ----
    botInput(playerIndex, rng) {
        if (!this.open(playerIndex)) return false;
        const c = this.cur, t = this.elapsedMs;
        const b = this.bot[playerIndex];
        if (!b || b.k !== this.round) {
            const at = (c.answer - c.min) / (c.max - c.min) + rng.range(-0.25, 0.25);
            this.bot[playerIndex] = { k: this.round, at: t + rng.range(4000, 15000), i: Math.round(Math.max(0, Math.min(1, at)) * c.steps) };
            return false;
        }
        if (t < b.at) return rng.chance(0.2) ? { id: 'set', k: this.round, i: rng.int(0, c.steps) } : false;
        return { id: 'lock', k: this.round, i: b.i };
    }

    // ---- drawing ----
    block(ctx, view, str, x, y, color, ...how) {
        const key = `${how.join()}|${str}`;
        let f = this.fits.get(key);
        if (!f) { f = fitText(ctx, str, ...how); this.fits.set(key, f); }
        f.lines.forEach((l, i) => text(ctx, view, l, x, y + (i - (f.lines.length - 1) / 2) * f.size * 1.2, { size: f.size, weight: how[4], color }));
    }

    /** One line of text centred on x, moved inwards where it would leave the arena. */
    label(ctx, view, str, x, y, size, color) {
        const f = fitText(ctx, str, BOX_W, 1, size, 16, 900);      // leaves the font set to this size
        const half = Math.min(BOX_W / 2, ctx.measureText(str).width / 2);
        text(ctx, view, str, Math.max(PAD + half, Math.min(PAD + BOX_W - half, x)), y, { size: f.size, weight: 900, color });
    }

    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const me = view.playerIndex ?? 0, c = this.cur;
        const t = this.elapsedMs - this.phaseAt;
        const pc = [colors.p1, colors.p2];
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // round and clock
        const reveal = this.phase === 'reveal';
        const played = this.scores[0] + this.scores[1] + (reveal && this.result >= 0 ? 0 : 1);
        text(ctx, view, `Round ${played}`, PAD, 46, { size: 26, weight: 900, color: colors.ink, align: 'left' });
        const left = Math.max(0, Math.min(1, 1 - t / ROUND_MS));
        if (!reveal) {
            const secs = Math.ceil(left * ROUND_MS / 1000), hurry = secs <= 5;
            text(ctx, view, secs, W - PAD, 46, { size: 34, weight: 900, color: hurry ? colors.p2 : colors.ink, align: 'right' });
            roundRect(ctx, PAD, 80, BOX_W, 16, 8, colors.panel, colors.line, 2);
            if (left > 0) roundRect(ctx, PAD, 80, Math.max(16, BOX_W * left), 16, 8, hurry ? colors.p2 : colors.ink);
        }

        // the question
        roundRect(ctx, PAD, Q_Y, BOX_W, Q_H, 24, colors.card, colors.ink, 3);
        if (this.elapsedMs <= 0) {
            text(ctx, view, 'Get ready', W / 2, Q_Y + Q_H / 2, { size: 42, weight: 900, color: pc[me] });
            return;
        }
        this.block(ctx, view, c.q, W / 2, Q_Y + Q_H / 2, colors.ink, BOX_W - 48, 4, 40, 24, 800);

        // the line
        const px = (v) => X0 + (v - c.min) / (c.max - c.min) * (X1 - X0);
        ctx.lineCap = 'round';
        const line = (from, to, color, w) => { ctx.beginPath(); ctx.moveTo(from, LINE_Y); ctx.lineTo(to, LINE_Y); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.stroke(); };
        line(X0, X1, colors.line, 14);
        if (reveal) this.drawReveal(ctx, view, me, c, px, line, t, pc);
        else this.drawSlider(ctx, view, me, c, px, line, pc);
    }

    drawSlider(ctx, view, me, c, px, line, pc) {
        const { width: W, colors } = view;
        const other = 1 - me, v = this.value(c, this.pos[me]), locked = this.locked[me];
        this.block(ctx, view, this.show(c, v), W / 2, 456, pc[me], BOX_W, 1, 72, 24, 900);
        text(ctx, view, withUnit(c.min, c.unit === 'year' ? 'year' : ''), X0 - 14, 536, { size: 22, color: colors.muted, align: 'left' });
        text(ctx, view, withUnit(c.max, c.unit === 'year' ? 'year' : ''), X1 + 14, 536, { size: 22, color: colors.muted, align: 'right' });
        line(X0, px(v), pc[me], 14);
        circle(ctx, px(v), LINE_Y, locked ? 24 : 32, pc[me], colors.card, 6);

        const usable = !locked && this.open(me);
        [['−', PAD], ['+', PAD + BOX_W - B_W]].forEach(([s, x]) => {
            roundRect(ctx, x, B_Y, B_W, B_H, 20, usable ? colors.card : colors.panel, usable ? colors.ink : colors.line, 3);
            text(ctx, view, s, x + B_W / 2, B_Y + B_H / 2, { size: 52, weight: 900, color: usable ? colors.ink : colors.muted });
        });
        roundRect(ctx, PAD, L_Y, BOX_W, L_H, 20, usable ? colors.ink : colors.panel, usable ? colors.ink : colors.line, 3);
        text(ctx, view, locked ? '✓ Locked in' : usable ? 'Lock in' : 'Time is up', W / 2, L_Y + L_H / 2, { size: 36, weight: 900, color: usable ? colors.card : locked ? GOOD : colors.muted });
        const name = this.playerNames[other];
        this.block(ctx, view, this.locked[other] ? `✓ ${name} has locked in` : `${name} is thinking…`, W / 2, 926, this.locked[other] ? pc[other] : colors.muted, BOX_W, 1, 26, 18, 800);
    }

    drawReveal(ctx, view, me, c, px, line, t, pc) {
        const { width: W, colors } = view;
        const vals = this.pos.map(i => this.value(c, i));
        const shown = t >= ANSWER_AT_MS;
        const grow = shown ? easeOutExpo(Math.min(1, (t - ANSWER_AT_MS) / 600)) : 0;
        const xa = px(c.answer);
        // the distance from each guess to the answer, then the answer, then the guesses on top.
        // Your label is above the line and the opponent's under it, so close guesses never overlap.
        if (shown && this.result >= 0) line(px(vals[this.result]), px(vals[this.result]) + (xa - px(vals[this.result])) * grow, pc[this.result], 14);
        if (shown) {
            ctx.beginPath(); ctx.moveTo(xa, LINE_Y - 62 * grow); ctx.lineTo(xa, LINE_Y + 62 * grow);
            ctx.strokeStyle = GOOD; ctx.lineWidth = 8; ctx.stroke();
        }
        for (const i of [1 - me, me]) {
            const x = px(vals[i]), up = i === me ? -1 : 1;
            circle(ctx, x, LINE_Y + up * 14, 15, pc[i], colors.card, 4);
            this.label(ctx, view, `${i === me ? 'You' : this.playerNames[i]}: ${this.show(c, vals[i])}`, x, LINE_Y + up * 88, 28, pc[i]);
        }
        text(ctx, view, 'The answer', W / 2, 402, { size: 24, color: colors.muted });
        this.block(ctx, view, shown ? this.show(c, c.answer) : '?', W / 2, 454, shown ? GOOD : colors.muted, BOX_W, 1, 60, 24, 900);

        if (!shown) return;
        roundRect(ctx, PAD, 746, BOX_W, 176, 24, colors.card, colors.line, 3);
        const w = this.result;
        const head = w < 0 ? 'Equally close!' : w === me ? 'You were closer!' : `${this.playerNames[w]} was closer!`;
        this.block(ctx, view, head, W / 2, 790, w < 0 ? colors.ink : pc[w], BOX_W - 40, 1, 38, 20, 900);
        if (w < 0) {
            text(ctx, view, 'This round is played again.', W / 2, 858, { size: 26, color: colors.muted });
            return;
        }
        const places = (n) => (String(n).split('.')[1] || '').length;
        const digits = Math.max(places(c.answer), c.decimals);
        [me, 1 - me].forEach((i, k) => {
            const off = Number(Math.abs(vals[i] - c.answer).toFixed(digits));
            const d = c.unit === 'year' ? `${off} ${off === 1 ? 'year' : 'years'}` : withUnit(off, c.unit, places(off));
            this.block(ctx, view, `${i === me ? 'You' : this.playerNames[i]}: ${off === 0 ? 'exactly right!' : `off by ${d}`}`, W / 2, 842 + k * 40, pc[i], BOX_W - 32, 1, 26, 16, 800);
        });
    }
}
