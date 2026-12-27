// Tower Stack (solo game). A block slides from side to side above the tower; tap to drop it. What
// hangs over the edge is cut off, so the next block is narrower. A drop within PERFECT px loses
// nothing, and from the third perfect in a row the block grows back a little. Missing the tower
// ends the run. Each player builds their own tower, at the same time, for up to 60 s.
//
// Highest tower wins. Level: more perfect drops, then the wider top block, then the seeded rng.
// The duel ends early once one player is out and the other tower is higher.
//
// The client runs the game and reports { score, done, perfects, width }; the server validates.

import { Minigame } from './Minigame.js';
import { text, roundRect } from './util/draw.js';

const W = 540, H = 960;
const ROUND_MS = 60000;
const BASE_W = 260;
const BLOCK_H = 46;
const SWING = 205;                  // block centre moves this far to each side of the middle
const PERFECT = 7;
const GROW = 16;
const MIN_DROP_MS = 180;            // shortest time between two drops
const ACTIVE_Y = 400;               // the sliding block is drawn here once the tower is tall enough
const GROUND_Y = 880;

const speed = (level) => Math.min(760, 270 + level * 15);       // px/s

export class TowerStack extends Minigame {
    static meta = {
        id: 'towerStack',
        title: 'Tower Stack',
        goal: 'Drop the sliding blocks on top of each other. The tallest tower wins.',
        kind: 'solo',
        maxDurationMs: ROUND_MS + 1000,             // the last reports need a moment to arrive
        howTo: { touch: 'Tap to drop the block. What hangs over is cut off.', keys: 'Click or press Space to drop the block. What hangs over is cut off.' },
        controls: [{ type: 'tap', id: 'drop', keys: ['Space'] }],
        twoEnded: false,
        assets: [],
        sounds: ['block-land', 'block-cut', 'block-miss', 'perfect', 'buzzer'],
        enabled: true,
        interpolate: []
    };

    init() {
        this.blocks = [{ x: W / 2, w: BASE_W }];    // [0] is the base; x = centre
        this.count = 0;                             // blocks dropped on the base
        this.perfects = 0;
        this.streak = 0;
        this.done = false;
        this.missed = false;
        this.spawnAt = 0;
        this.fromLeft = true;
        this.falling = [];                          // cut-off pieces: { x, w, level, dir, at }
        this.pop = null;                            // { text, at, big }
        this.cam = 0;                               // how far the tower has moved down (px)
        this.camAt = 0;
    }

    top() { return this.blocks[this.blocks.length - 1]; }

    /** Centre of the sliding block. */
    activeX() {
        const t = Math.max(0, this.elapsedMs - this.spawnAt) / 1000;
        const span = 2 * SWING;
        const s = (t * speed(this.count)) % (2 * span);
        const off = s < span ? s : 2 * span - s;
        return this.fromLeft ? W / 2 - SWING + off : W / 2 + SWING - off;
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'drop' || this.isServer) return;
        if (this.done || this.elapsedMs <= 0 || this.elapsedMs - this.spawnAt < MIN_DROP_MS) return;
        this.drop();
    }

    drop() {
        const t = this.elapsedMs, top = this.top(), w = top.w;
        const x = this.activeX(), d = x - top.x, level = this.blocks.length;
        if (Math.abs(d) >= w) {                     // missed the tower
            this.falling.push({ x, w, level, dir: Math.sign(d), at: t });
            this.missed = true;
            this.done = true;
            this.pop = { text: 'Missed!', at: t, big: true };
            this.sfx('block-miss');
            return;
        }
        this.sfx('block-land', { jitter: 0.04 });
        if (Math.abs(d) <= PERFECT) {
            this.perfects += 1;
            this.streak += 1;
            this.sfx('perfect', { rate: 1 + 0.06 * Math.min(8, this.streak - 1) });      // higher with every one in a row
            const nw = this.streak >= 3 ? Math.min(BASE_W, w + GROW) : w;
            this.blocks.push({ x: top.x, w: nw });
            this.pop = { text: this.streak >= 2 ? `Perfect x${this.streak}` : 'Perfect', at: t, big: true };
        } else {
            this.streak = 0;
            const nw = w - Math.abs(d);
            this.blocks.push({ x: top.x + d / 2, w: nw });
            // the piece that hangs over
            this.falling.push({ x: top.x + d / 2 + Math.sign(d) * (nw + Math.abs(d)) / 2, w: Math.abs(d), level, dir: Math.sign(d), at: t });
            this.pop = null;
            this.sfx('block-cut', { delay: 0.05 });
        }
        this.count += 1;
        if (this.playerIndex === 0 || this.playerIndex === 1) this.scores[this.playerIndex] = this.count;
        this.spawnAt = t;
        this.fromLeft = !this.fromLeft;
    }

    step() {
        if (this.isServer || this.done) return;
        if (this.elapsedMs >= ROUND_MS) { this.done = true; this.sfx('buzzer'); }
    }

    // ---- reporting ----
    getProgress() {
        return { score: this.count, done: this.done, perfects: this.perfects, width: Math.round(this.top().w * 100) / 100 };
    }

    saveOwn() {
        const { blocks, count, perfects, streak, done, missed, spawnAt, fromLeft } = this;
        return { blocks, count, perfects, streak, done, missed, spawnAt, fromLeft };
    }

    loadOwn(saved) {
        Object.assign(this, saved);
        this.scores[this.playerIndex] = this.count;
    }

    validateReport(playerIndex, r) {
        const isInt = (v) => Number.isInteger(v) && v >= 0;
        if (!isInt(r.score) || !isInt(r.perfects) || typeof r.done !== 'boolean') return false;
        if (typeof r.width !== 'number' || !(r.width > 0) || r.width > BASE_W) return false;
        if (r.perfects > r.score || r.score > (this.elapsedMs + 1500) / MIN_DROP_MS) return false;
        const prev = this.reports[playerIndex];
        return !(prev && (r.score < prev.score || r.perfects < prev.perfects));
    }

    compare() {
        const [a, b] = this.reports.map(r => r || { score: 0, perfects: 0, width: 0 });
        for (const k of ['score', 'perfects', 'width']) if (a[k] !== b[k]) return a[k] > b[k] ? 0 : 1;
        return null;
    }

    isFinished() {
        if (!this.isServer) return null;
        const done = this.reports.map(r => !!(r && r.done));
        // one player is out: the other wins as soon as their tower is higher
        for (const i of [0, 1]) if (done[i] && this.scores[1 - i] > this.scores[i]) return { winner: 1 - i, reason: 'win' };
        if (!done[0] || !done[1]) return null;
        return { winner: this.compare() ?? (this.rng() < 0.5 ? 0 : 1), reason: 'win' };
    }

    onTimeUp() { return { winner: this.compare() ?? (this.rng() < 0.5 ? 0 : 1) }; }

    // ---- debug bot ----
    botInput(playerIndex, rng) {
        if (this.done || this.elapsedMs - this.spawnAt < 350) return false;
        const d = Math.abs(this.activeX() - this.top().x);
        return d < this.top().w * 0.35 && rng.chance(0.6) ? { id: 'drop', t: this.now() } : false;
    }

    // ---- drawing ----
    render(ctx, view) {
        const { colors } = view;
        const t = this.elapsedMs;
        const me = view.playerIndex ?? 0, other = me === 0 ? 1 : 0;
        const mine = me === 0 ? colors.p1 : colors.p2, theirs = me === 0 ? colors.p2 : colors.p1;
        const oppName = this.playerNames[other] || 'Opponent';

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // camera: the tower moves down so the sliding block never goes above ACTIVE_Y
        const want = Math.max(0, ACTIVE_Y - (GROUND_Y - (this.blocks.length + 1) * BLOCK_H));
        const dt = Math.max(0, Math.min(100, t - this.camAt));
        this.camAt = t;
        this.cam += (want - this.cam) * (1 - Math.exp(-dt / 110));
        const yOf = (level) => GROUND_Y - (level + 1) * BLOCK_H + this.cam;      // top edge of a block

        // ground
        const gy = GROUND_Y + this.cam;
        if (gy < H) {
            ctx.fillStyle = colors.panel; ctx.fillRect(0, gy, W, H - gy);
            ctx.strokeStyle = colors.ink; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
        }

        const block = (x, w, y, level, alpha = 1) => {
            ctx.save();
            ctx.globalAlpha = alpha;
            const r = Math.min(7, w / 2);
            roundRect(ctx, x - w / 2, y, w, BLOCK_H, r, level === 0 ? colors.ink : mine);
            if (level > 0) {                                    // every block a slightly different shade
                ctx.globalAlpha = alpha * (0.12 + 0.3 * (0.5 + 0.5 * Math.sin(level * 0.7)));
                roundRect(ctx, x - w / 2, y, w, BLOCK_H, r, colors.card);
                ctx.globalAlpha = alpha;
            }
            roundRect(ctx, x - w / 2, y, w, BLOCK_H, r, null, colors.ink, 3);
            ctx.restore();
        };

        for (let i = 0; i < this.blocks.length; i++) {
            const y = yOf(i);
            if (y > H + 10) continue;
            block(this.blocks[i].x, this.blocks[i].w, y, i);
        }

        // the other player's height, as a line across your tower
        const oh = this.scores[other];
        if (oh > 0) {
            const y = yOf(oh);
            if (y > 175 && y < H - 20) {
                ctx.save();
                ctx.setLineDash([14, 10]);
                ctx.strokeStyle = theirs; ctx.lineWidth = 4;
                ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
                ctx.restore();
                text(ctx, view, oppName, 14, y - 16, { size: 20, weight: 800, color: theirs, align: 'left' });
            }
        }

        // cut-off pieces fall
        this.falling = this.falling.filter(f => t - f.at < 900);
        for (const f of this.falling) {
            const s = (t - f.at) / 1000;
            block(f.x + f.dir * 90 * s, f.w, yOf(f.level) + 1500 * s * s, f.level, Math.max(0, 1 - s));
        }

        // sliding block
        if (!this.done) block(t > 0 ? this.activeX() : W / 2 - SWING, this.top().w, yOf(this.blocks.length), this.blocks.length);

        // header
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, 160);
        text(ctx, view, this.count, W / 2, 72, { size: 92, weight: 900, color: mine });
        if (this.opponentDone && !this.done) {
            text(ctx, view, `${oppName} is out. Beat ${oh}!`, W / 2, 140, { size: 24, weight: 800, color: theirs });
        }

        if (this.pop && t - this.pop.at < 800 && !this.done) {
            const f = (t - this.pop.at) / 800;
            text(ctx, view, this.pop.text, W / 2, 190 - f * 20, { size: 38, weight: 900, color: colors.accent });
        }
        if (this.count === 0 && !this.done) text(ctx, view, 'Tap to drop', W / 2, 520, { size: 32, weight: 900, color: colors.muted });

        if (this.done) {
            roundRect(ctx, 60, 400, W - 120, 160, 24, colors.card, colors.ink, 3);
            text(ctx, view, this.missed ? 'Missed the tower!' : "Time's up!", W / 2, 455, { size: 40, weight: 900 });
            let sub = 'Comparing towers…';
            if (!this.opponentDone) sub = oh > this.count ? `${oppName} is higher` : `${oppName} needs ${this.count + 1} to beat you`;
            text(ctx, view, sub, W / 2, 512, { size: 23, weight: 700, color: colors.muted });
        }
    }
}
