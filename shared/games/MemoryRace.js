// Memory race (solo game). A 4 x 4 grid with 8 pairs of flat icons, the same layout for both
// players (built from the seed). Each player clears their own copy; the client runs the game
// and reports { score, pairs, flips, done, finishedAt }. The first finished report wins; at the
// 90 s cap more pairs win, then fewer flips, then the seeded rng.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const PAIRS = 8;
const CARDS = PAIRS * 2;
const COLS = 4;
const MISMATCH_MS = 700;        // a wrong pair stays visible this long, input blocked
const FLIP_ANIM_MS = 200;
const MIN_FINISH_MS = CARDS * 250;   // 16 flips at 250 ms each: nobody is faster than this
const MIN_MS_PER_FLIP = 100;

// layout (arena 540 x 960)
const CARD = 112, GAP = 12;
const PITCH = CARD + GAP;
const GRID_W = COLS * CARD + (COLS - 1) * GAP;
const GX = (540 - GRID_W) / 2;
const GY = 230;

// one distinct shape + colour per pair (index = pair id)
const SHAPES = ['circle', 'square', 'triangle', 'star', 'ring', 'diamond', 'plus', 'heart'];
const SHAPE_COLORS = ['#3267e2', '#f25c5c', '#2fa66a', '#e9952b', '#8a5bd6', '#14a3b8', '#d6489b', '#6b675f'];

function drawShape(ctx, kind, cx, cy, s, color) {
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.beginPath();
    switch (kind) {
        case 'circle':
            ctx.arc(cx, cy, s, 0, Math.PI * 2); ctx.fill(); break;
        case 'ring':
            ctx.lineWidth = s * 0.38;
            ctx.arc(cx, cy, s * 0.8, 0, Math.PI * 2); ctx.stroke(); break;
        case 'square':
            ctx.roundRect(cx - s * 0.9, cy - s * 0.9, s * 1.8, s * 1.8, s * 0.22); ctx.fill(); break;
        case 'triangle':
            ctx.moveTo(cx, cy - s * 1.05); ctx.lineTo(cx + s * 1.05, cy + s * 0.8); ctx.lineTo(cx - s * 1.05, cy + s * 0.8);
            ctx.closePath(); ctx.fill(); break;
        case 'diamond':
            ctx.moveTo(cx, cy - s * 1.15); ctx.lineTo(cx + s * 0.85, cy); ctx.lineTo(cx, cy + s * 1.15); ctx.lineTo(cx - s * 0.85, cy);
            ctx.closePath(); ctx.fill(); break;
        case 'plus': {
            const t = s * 0.38;
            ctx.rect(cx - t, cy - s, t * 2, s * 2);
            ctx.rect(cx - s, cy - t, s * 2, t * 2);
            ctx.fill(); break;
        }
        case 'star':
            for (let i = 0; i < 10; i++) {
                const a = -Math.PI / 2 + i * Math.PI / 5;
                const r = i % 2 === 0 ? s * 1.15 : s * 0.5;
                const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.closePath(); ctx.fill(); break;
        case 'heart': {
            const k = s / 10;
            ctx.moveTo(cx, cy + 9 * k);
            ctx.bezierCurveTo(cx - 14 * k, cy - 1 * k, cx - 10 * k, cy - 11 * k, cx - 5 * k, cy - 9 * k);
            ctx.bezierCurveTo(cx - 2 * k, cy - 8 * k, cx, cy - 5 * k, cx, cy - 3 * k);
            ctx.bezierCurveTo(cx, cy - 5 * k, cx + 2 * k, cy - 8 * k, cx + 5 * k, cy - 9 * k);
            ctx.bezierCurveTo(cx + 10 * k, cy - 11 * k, cx + 14 * k, cy - 1 * k, cx, cy + 9 * k);
            ctx.closePath(); ctx.fill(); break;
        }
        default:
            ctx.arc(cx, cy, s, 0, Math.PI * 2); ctx.fill();
    }
}

export class MemoryRace extends Minigame {
    static meta = {
        id: 'memoryRace',
        title: 'Memory Race',
        goal: 'Find all 8 pairs before your opponent does.',
        kind: 'solo',
        maxDurationMs: 90000,
        howTo: { touch: 'Tap two cards to flip them. Match all 8 pairs.', keys: 'Click two cards to flip them. Match all 8 pairs.' },
        controls: [{ type: 'grid', id: 'cell' }],
        twoEnded: false,
        assets: [],
        sounds: ['card-flip', 'card-match', 'wrong'],
        enabled: true,
        interpolate: []
    };

    init() {
        // same layout for both players: the very first thing drawn from the seeded rng
        const ids = [];
        for (let i = 0; i < PAIRS; i++) ids.push(i, i);
        this.deck = this.rng.shuffle(ids);
        this.matched = new Array(CARDS).fill(false);
        this.up = [];                   // indexes currently face up and not matched (0 to 2)
        this.flipBackAt = null;         // elapsed ms when a mismatch turns back
        this.pairs = 0;
        this.flips = 0;
        this.done = false;
        this.finishedAt = null;
        // visuals (client)
        this.changedAt = new Array(CARDS).fill(-1e9);   // elapsed ms of the last face change
        this.matchedAt = new Array(CARDS).fill(-1e9);
        this.msg = '';
        this.msgAt = -1e9;
    }

    cellAt(x, y) {
        const cx = Math.floor((x - GX + GAP / 2) / PITCH);
        const cy = Math.floor((y - GY + GAP / 2) / PITCH);
        if (cx < 0 || cx >= COLS || cy < 0 || cy >= COLS) return -1;
        return cy * COLS + cx;
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'cell') return;
        const x = Number(input.x), y = Number(input.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        if (this.done || this.elapsedMs <= 0) return;
        if (this.flipBackAt !== null) return;           // blocked while a mismatch is showing
        const i = this.cellAt(x, y);
        if (i < 0 || this.matched[i] || this.up.includes(i)) return;

        const t = this.elapsedMs;
        this.up.push(i);
        this.flips += 1;
        this.changedAt[i] = t;
        this.sfx('card-flip', { jitter: 0.05 });
        if (this.up.length < 2) return;

        const [a, b] = this.up;
        if (this.deck[a] === this.deck[b]) {
            this.matched[a] = this.matched[b] = true;
            this.matchedAt[a] = this.matchedAt[b] = t;
            this.up = [];
            this.pairs += 1;
            this.msg = 'Match!'; this.msgAt = t;
            this.sfx('card-match', { delay: 0.14 });
            if (this.playerIndex === 0 || this.playerIndex === 1) this.scores[this.playerIndex] = this.pairs;
            if (this.pairs === PAIRS) {
                this.done = true;
                this.finishedAt = Math.round(t);
                this.msg = 'Cleared!'; this.msgAt = t;
            }
        } else {
            this.flipBackAt = t + MISMATCH_MS;
            this.sfx('wrong', { vol: 0.6, delay: 0.14 });
        }
    }

    step() {
        if (this.flipBackAt !== null && this.elapsedMs >= this.flipBackAt) {
            for (const i of this.up) this.changedAt[i] = this.flipBackAt;
            this.up = [];
            this.flipBackAt = null;
            this.sfx('card-flip', { vol: 0.6, rate: 0.9 });
        }
    }

    getProgress() {
        return { score: this.pairs, pairs: this.pairs, flips: this.flips, done: this.done, finishedAt: this.finishedAt };
    }

    saveOwn() {
        const { matched, up, flipBackAt, pairs, flips, done, finishedAt } = this;
        return { matched, up, flipBackAt, pairs, flips, done, finishedAt };
    }

    loadOwn(saved) {
        Object.assign(this, saved);
        this.scores[this.playerIndex] = this.pairs;
    }

    // ---- server ----
    validateReport(playerIndex, r) {
        const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
        if (!isInt(r.pairs) || r.pairs < 0 || r.pairs > PAIRS) return false;
        if (r.score !== r.pairs) return false;
        if (!isInt(r.flips) || r.flips < 2 * r.pairs || r.flips > 600) return false;
        if (typeof r.done !== 'boolean') return false;
        if (r.elapsedClaim !== undefined) return false;
        if (r.flips * MIN_MS_PER_FLIP > this.elapsedMs + 1500) return false;     // more flips than the time allows
        const prev = this.reports[playerIndex];
        if (prev && (r.pairs < prev.pairs || r.flips < prev.flips)) return false;
        if (r.done) {
            if (r.pairs !== PAIRS) return false;
            if (typeof r.finishedAt !== 'number' || !Number.isFinite(r.finishedAt)) return false;
            if (r.finishedAt < MIN_FINISH_MS || r.finishedAt < r.flips * MIN_MS_PER_FLIP) return false;
            if (r.finishedAt > this.elapsedMs + 1500) return false;                // cannot finish in the future
        } else if (r.pairs === PAIRS) {
            return false;
        }
        return true;
    }

    isFinished() {
        const a = this.reports[0], b = this.reports[1];
        const da = !!(a && a.done), db = !!(b && b.done);
        if (!da && !db) return null;
        if (da && !db) return { winner: 0, reason: 'win' };
        if (db && !da) return { winner: 1, reason: 'win' };
        if (a.finishedAt !== b.finishedAt) return { winner: a.finishedAt < b.finishedAt ? 0 : 1, reason: 'win' };
        if (a.flips !== b.flips) return { winner: a.flips < b.flips ? 0 : 1, reason: 'win' };
        return { winner: this.rng() < 0.5 ? 0 : 1, reason: 'win' };
    }

    onTimeUp(final) {
        const pairs = [0, 1].map(i => (this.reports[i] ? this.reports[i].pairs : 0));
        const flips = [0, 1].map(i => (this.reports[i] ? this.reports[i].flips : 0));
        if (pairs[0] !== pairs[1]) return { winner: pairs[0] > pairs[1] ? 0 : 1 };
        if (flips[0] !== flips[1]) return { winner: flips[0] < flips[1] ? 0 : 1 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getHud() {
        return `${this.pairs} / ${PAIRS} pairs`;
    }

    // ---- debug bot: remembers what it has seen, with a little forgetfulness ----
    botInput(playerIndex, rng) {
        if (this.done || this.flipBackAt !== null) return false;
        if (!this._mem) { this._mem = new Map(); this._skill = rng.range(0.25, 0.7); }
        if (!rng.chance(this._skill)) return false;
        for (const i of this.up) this._mem.set(i, this.deck[i]);
        const free = [];
        for (let i = 0; i < CARDS; i++) if (!this.matched[i] && !this.up.includes(i)) free.push(i);
        if (!free.length) return false;
        let pick = null;
        if (this.up.length === 1) {
            const want = this.deck[this.up[0]];
            for (const [i, v] of this._mem) if (v === want && free.includes(i)) pick = i;
        } else {
            const seen = new Map();
            for (const [i, v] of this._mem) {
                if (this.matched[i]) continue;
                if (seen.has(v)) { pick = seen.get(v); break; }
                seen.set(v, i);
            }
        }
        if (pick === null || rng.chance(0.12)) {
            const unseen = free.filter(i => !this._mem.has(i));
            pick = rng.pick(unseen.length ? unseen : free);
        }
        const c = pick % COLS, r = Math.floor(pick / COLS);
        return { id: 'cell', x: GX + c * PITCH + CARD / 2, y: GY + r * PITCH + CARD / 2 };
    }

    // ---- drawing ----
    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const t = this.elapsedMs;
        const me = view.playerIndex ?? 0, other = me === 0 ? 1 : 0;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // progress lines: pairs found by you and by the opponent
        const progress = (i, y, label, found) => {
            text(ctx, view, label, 40, y, { size: 24, color: colors.ink, align: 'left' });
            for (let k = 0; k < PAIRS; k++) {
                const x = 190 + k * 40;
                if (k < found) circle(ctx, x, y, 13, pc(i), colors.ink, 2);
                else circle(ctx, x, y, 13, colors.panel, colors.line, 2);
            }
        };
        progress(me, 95, 'You', this.pairs);
        const oppFound = this.opponentDone ? PAIRS : (this.scores[other] || 0);
        progress(other, 150, (this.playerNames[other] || 'Opponent').slice(0, 8), oppFound);
        if (this.opponentDone && !this.done) {
            text(ctx, view, `${this.playerNames[other] || 'Opponent'} finished!`, W / 2, 195, { size: 26, weight: 900, color: colors.p2 === pc(other) ? colors.p2 : colors.accent });
        }

        // cards
        for (let i = 0; i < CARDS; i++) {
            const c = i % COLS, r = Math.floor(i / COLS);
            const x = GX + c * PITCH, y = GY + r * PITCH;
            const isUp = this.up.includes(i) || this.matched[i];
            const q = Math.max(0, Math.min(1, (t - this.changedAt[i]) / FLIP_ANIM_MS));
            const front = isUp ? q >= 0.5 : q < 0.5 && q < 1 && this.changedAt[i] > -1e8;
            const sx = q < 1 ? Math.abs(1 - 2 * q) : 1;
            const pop = this.matched[i] ? Math.max(0, 1 - (t - this.matchedAt[i]) / 250) : 0;

            ctx.save();
            ctx.translate(x + CARD / 2, y + CARD / 2);
            ctx.scale(Math.max(0.02, sx) * (1 + pop * 0.08), 1 + pop * 0.08);
            if (front) {
                const id = this.deck[i];
                roundRect(ctx, -CARD / 2, -CARD / 2, CARD, CARD, 18, this.matched[i] ? colors.panel : colors.card, this.matched[i] ? SHAPE_COLORS[id] : colors.ink, this.matched[i] ? 4 : 3);
                drawShape(ctx, SHAPES[id], 0, 0, CARD * 0.28, SHAPE_COLORS[id]);
            } else {
                roundRect(ctx, -CARD / 2, -CARD / 2, CARD, CARD, 18, colors.ink);
                roundRect(ctx, -CARD / 2 + 12, -CARD / 2 + 12, CARD - 24, CARD - 24, 10, null, colors.muted, 3);
                circle(ctx, 0, 0, 9, colors.muted);
            }
            ctx.restore();
        }

        // status under the grid
        const sy = GY + COLS * PITCH + 30;
        text(ctx, view, `Pairs ${this.pairs} / ${PAIRS}   ·   Flips ${this.flips}`, W / 2, sy, { size: 28, weight: 800, color: colors.ink });
        if (this.done) {
            text(ctx, view, `Cleared in ${(this.finishedAt / 1000).toFixed(1)} s`, W / 2, sy + 60, { size: 34, weight: 900, color: pc(me) });
            text(ctx, view, this.opponentDone ? 'Comparing times…' : 'Waiting for the result…', W / 2, sy + 105, { size: 22, weight: 700, color: colors.muted });
        } else if (this.flipBackAt !== null) {
            text(ctx, view, 'No match', W / 2, sy + 60, { size: 34, weight: 900, color: colors.muted });
        } else if (t - this.msgAt < 900 && this.msg) {
            text(ctx, view, this.msg, W / 2, sy + 60, { size: 34, weight: 900, color: colors.accent });
        }
    }
}
