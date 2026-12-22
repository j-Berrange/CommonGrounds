// Dots and Boxes (turn game). 3 x 5 boxes. Players take turns drawing one line between two dots.
// Closing a box claims it and gives another turn. 15 boxes is odd, so there is never a draw: the
// first player with 8 boxes wins. 10 s per line; on a timeout the server draws one, a harmless one
// if there is any. The server owns the board; the client shows its own line before it is confirmed.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const COLS = 3, ROWS = 5;                       // boxes
const CELL = 142;
const X0 = (540 - COLS * CELL) / 2, Y0 = 205;   // first dot
const TURN_MS = 10000;
const GRACE_MS = 400;                           // the server waits this much longer for a late tap
const OVER_MS = 2300;
const REACH = 52;                               // a tap picks a line at most this far away
const PENDING_MS = 2500;

// lines: first the horizontal ones (ROWS + 1 rows of COLS), then the vertical ones (ROWS rows of COLS + 1)
const N_H = (ROWS + 1) * COLS;
const N_LINES = N_H + ROWS * (COLS + 1);
const N_BOXES = COLS * ROWS;
const NEED = Math.floor(N_BOXES / 2) + 1;

/** Ends of line i: [x0, y0, x1, y1] in arena px. */
function ends(i) {
    if (i < N_H) {
        const r = Math.floor(i / COLS), c = i % COLS;
        return [X0 + c * CELL, Y0 + r * CELL, X0 + (c + 1) * CELL, Y0 + r * CELL];
    }
    const k = i - N_H, r = Math.floor(k / (COLS + 1)), c = k % (COLS + 1);
    return [X0 + c * CELL, Y0 + r * CELL, X0 + c * CELL, Y0 + (r + 1) * CELL];
}

/** The four lines around box b. */
function sides(b) {
    const r = Math.floor(b / COLS), c = b % COLS;
    return [r * COLS + c, (r + 1) * COLS + c, N_H + r * (COLS + 1) + c, N_H + r * (COLS + 1) + c + 1];
}
const SIDES = Array.from({ length: N_BOXES }, (_, b) => sides(b));
/** The one or two boxes next to each line. */
const BOXES_OF = Array.from({ length: N_LINES }, (_, i) => SIDES.flatMap((s, b) => (s.includes(i) ? [b] : [])));

export class DotsAndBoxes extends Minigame {
    static meta = {
        id: 'dotsAndBoxes',
        title: 'Dots and Boxes',
        goal: 'Draw lines between dots. Close a box to claim it and go again. Most boxes wins.',
        kind: 'turn',
        maxDurationMs: 300000,
        howTo: { touch: 'Tap between two dots to draw a line.', keys: 'Click between two dots to draw a line.' },
        controls: [{ type: 'grid', id: 'line' }],
        twoEnded: false,
        assets: [],
        sounds: ['line-draw', 'box-claim'],
        enabled: true,
        interpolate: []
    };

    init() {
        this.lines = new Array(N_LINES).fill(-1);       // -1 or the player who drew it
        this.boxes = new Array(N_BOXES).fill(-1);       // -1 or the owner
        this.turn = this.rng() < 0.5 ? 0 : 1;
        this.phase = 'play';                            // play | over
        this.tEnd = TURN_MS;
        this.last = -1;
        this.winner = null;
        this.resolveAt = 0;
        // client only
        this.pending = null;                            // { i, at } own line, not confirmed yet
        this.boxAt = new Array(N_BOXES).fill(-1e9);     // when each box was seen closed (animation)
    }

    /** The free line nearest to a point, or -1. */
    lineAt(x, y) {
        let best = -1, bd = REACH;
        for (let i = 0; i < N_LINES; i++) {
            const [ax, ay, bx, by] = ends(i);
            const px = Math.max(ax, Math.min(bx, x)), py = Math.max(ay, Math.min(by, y));
            // distance to the middle breaks the tie right at a dot, where several lines meet
            const d = Math.hypot(x - px, y - py) + 0.12 * Math.hypot(x - (ax + bx) / 2, y - (ay + by) / 2);
            if (d < bd) { bd = d; best = i; }
        }
        return best >= 0 && this.lines[best] === -1 ? best : -1;
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'line' || !Number.isFinite(input.x) || !Number.isFinite(input.y)) return;
        if (this.phase !== 'play' || this.turn !== playerIndex) return;
        const i = this.lineAt(input.x, input.y);
        if (i < 0) return;
        if (this.isServer) this.draw(i);
        else if (!this.pending && this.elapsedMs < this.tEnd) {
            this.pending = { i, at: this.elapsedMs };
            this.sfx('line-draw', { jitter: 0.06 });
        }
    }

    // ---- server ----
    /** Boxes that line i would close now. */
    closes(i) { return BOXES_OF[i].filter(b => SIDES[b].every(s => s === i || this.lines[s] !== -1)); }

    /** True if line i gives a box its third side, which hands that box to the opponent. */
    givesAway(i) { return BOXES_OF[i].some(b => SIDES[b].filter(s => s !== i && this.lines[s] !== -1).length === 2); }

    draw(i) {
        const p = this.turn;
        const closed = this.closes(i);
        this.lines[i] = p;
        this.last = i;
        for (const b of closed) this.boxes[b] = p;
        this.scores[p] += closed.length;
        if (this.scores[p] >= NEED) {
            this.phase = 'over';
            this.winner = p;
            this.resolveAt = this.elapsedMs + OVER_MS;
            return;
        }
        if (!closed.length) this.turn = p === 0 ? 1 : 0;
        this.tEnd = this.elapsedMs + TURN_MS;
    }

    freeLines() {
        const out = [];
        for (let i = 0; i < N_LINES; i++) if (this.lines[i] === -1) out.push(i);
        return out;
    }

    step() {
        if (!this.isServer || this.phase !== 'play' || this.elapsedMs < this.tEnd + GRACE_MS) return;
        const free = this.freeLines();
        const safe = free.filter(i => !this.givesAway(i) && !this.closes(i).length);
        this.draw(this.rng.pick(safe.length ? safe : free));
    }

    getSnapshot() {
        const str = (a) => a.map(v => (v === -1 ? '.' : v)).join('');
        return {
            l: str(this.lines), b: str(this.boxes), turn: this.turn, ph: this.phase, tE: Math.round(this.tEnd),
            last: this.last, w: this.winner, sc: this.scores.slice()
        };
    }

    applySnapshot(s) {
        if (!s || typeof s.l !== 'string') return;
        if (this.snd) this.snapSounds(s);
        const num = (ch) => (ch === '.' ? -1 : Number(ch));
        for (let i = 0; i < N_LINES; i++) this.lines[i] = num(s.l[i]);
        for (let b = 0; b < N_BOXES; b++) {
            const v = num(s.b[b]);
            if (v !== -1 && this.boxes[b] === -1) this.boxAt[b] = this.elapsedMs;
            this.boxes[b] = v;
        }
        this.turn = s.turn; this.phase = s.ph; this.tEnd = s.tE; this.last = s.last; this.winner = s.w;
        this.scores = s.sc.slice();
        if (this.pending && (this.lines[this.pending.i] !== -1 || this.turn !== this.playerIndex || this.phase !== 'play')) this.pending = null;
    }

    /** Client: what changed from the last snapshot to s. */
    snapSounds(s) {
        const me = this.playerIndex, first = !this._heard;
        this._heard = true;
        if (!first && s.last !== this.last && s.last >= 0) {
            const mine = !!(this.pending && this.pending.i === s.last);     // already heard when it was tapped
            if (!mine) this.sfx('line-draw', { vol: 0.8, rate: 0.92, jitter: 0.06 });
            let k = 0;
            for (let b = 0; b < N_BOXES; b++) {
                if (s.b[b] === '.' || this.boxes[b] !== -1) continue;
                this.sfx('box-claim', { rate: Number(s.b[b]) === me ? 1 : 0.8, delay: (mine ? 0 : 0.12) + 0.14 * k++ });
            }
        }
        this.turnChime(s.ph === 'play' && s.turn === me, first ? 0.7 : 0.25);
    }

    isFinished() {
        if (this.phase === 'over' && this.elapsedMs >= this.resolveAt) return { winner: this.winner, reason: 'win' };
        return null;
    }

    onTimeUp() {
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[1] > this.scores[0] ? 1 : 0 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    // ---- debug bot: close a box if possible, else a harmless line, else anything ----
    botInput(playerIndex, rng) {
        if (this.phase !== 'play' || this.turn !== playerIndex || !rng.chance(0.25)) return false;
        const free = this.freeLines();
        const close = free.filter(i => this.closes(i).length), safe = free.filter(i => !this.givesAway(i));
        const i = rng.pick(close.length && rng.chance(0.9) ? close : safe.length ? safe : free);
        const [ax, ay, bx, by] = ends(i);
        return { id: 'line', x: (ax + bx) / 2, y: (ay + by) / 2 };
    }

    // ---- drawing ----
    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const t = this.elapsedMs;
        const me = view.playerIndex ?? 0;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        const oppOf = (i) => this.playerNames[i] || 'Opponent';
        if (this.pending && t - this.pending.at > PENDING_MS) this.pending = null;
        const mine = this.phase === 'play' && this.turn === me && !this.pending;

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // banner and timer
        let line, color;
        if (this.phase === 'over') {
            line = this.winner === me ? 'You win!' : `${oppOf(this.winner)} wins`;
            color = pc(this.winner);
        } else {
            line = this.turn === me ? 'Your turn' : `${oppOf(this.turn)}'s turn`;
            color = pc(this.turn);
        }
        text(ctx, view, line, W / 2, 48, { size: line.length > 20 ? 30 : 44, weight: 900, color });
        if (this.phase === 'play') {
            const left = Math.max(0, Math.min(TURN_MS, this.tEnd - t));
            roundRect(ctx, 95, 88, 350, 16, 8, colors.panel, colors.line, 2);
            if (left > 0) roundRect(ctx, 95, 88, Math.max(16, 350 * left / TURN_MS), 16, 8, left < 3000 ? colors.accent : pc(this.turn));
        }
        text(ctx, view, `First to ${NEED} boxes`, W / 2, 138, { size: 22, weight: 700, color: colors.muted });

        // boxes
        for (let b = 0; b < N_BOXES; b++) {
            const p = this.boxes[b];
            if (p === -1) continue;
            const f = Math.max(0, Math.min(1, (t - this.boxAt[b]) / 260));
            const s = (CELL - 16) * (1 - (1 - f) * (1 - f));
            const cx = X0 + (b % COLS + 0.5) * CELL, cy = Y0 + (Math.floor(b / COLS) + 0.5) * CELL;
            ctx.save();
            ctx.globalAlpha = 0.85;
            roundRect(ctx, cx - s / 2, cy - s / 2, s, s, 12, pc(p));
            ctx.restore();
            if (f === 1) text(ctx, view, (oppOf(p)[0] || '?').toUpperCase(), cx, cy, { size: 52, weight: 900, color: colors.card });
        }

        // lines
        ctx.lineCap = 'round';
        for (let i = 0; i < N_LINES; i++) {
            const [ax, ay, bx, by] = ends(i);
            const own = this.pending && this.pending.i === i;
            const p = own ? me : this.lines[i];
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
            if (p === -1) {
                ctx.strokeStyle = colors.line; ctx.lineWidth = mine ? 9 : 5; ctx.stroke();
                continue;
            }
            if (i === this.last && !own) { ctx.strokeStyle = colors.ink; ctx.lineWidth = 17; ctx.stroke(); }   // the newest line
            ctx.strokeStyle = pc(p); ctx.lineWidth = 11; ctx.stroke();
        }
        ctx.lineCap = 'butt';

        for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) circle(ctx, X0 + c * CELL, Y0 + r * CELL, 12, colors.ink);
    }
}
