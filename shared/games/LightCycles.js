// Light cycles (realtime). Grid arena, both bikes leave a wall, 90 degree turns, speed rises over
// the round. Crash into any wall or trail and you lose the round; both crashing on the same grid
// tick is a draw and the round replays. Best of 3 (first to 2).
//
// The simulation runs on a grid tick (cells per second, rising) on the server and, predicted,
// on each client (meta.predict). getState() holds each trail as a short list of corner cells
// (flat cell indexes); setState() rebuilds the occupied grid from them, so the state stays small.
// Turn input is queued (max 2) and applied at the next grid cell. The drawn head slides along
// its heading by the progress to the next cell (acc), smoothed through vis().

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const COLS = 45, ROWS = 80, CELL = 12;               // 45 x 80 cells of 12 px = 540 x 960
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];        // 0 up, 1 right, 2 down, 3 left
const DIR_NAMES = ['up', 'right', 'down', 'left'];
const WINS_NEEDED = 2;
const COUNT_MS = 1500;                               // "Round N" banner before each round
const OVER_MS = 1400;                                // result banner after each round
const ROUND_CAP_MS = 60000;                          // a round this long is a draw and replays
const START_SPEED = 9, MAX_SPEED = 18, SPEED_GAIN = 0.2;   // cells per second, + per second played

export class LightCycles extends Minigame {
    static meta = {
        id: 'lightCycles',
        title: 'Light Cycles',
        goal: 'Leave a wall behind you and make your opponent crash. Best of 3 rounds.',
        kind: 'realtime',
        maxDurationMs: 150000,
        howTo: { touch: 'Swipe to turn. Do not hit a wall or any trail.', keys: 'Arrow keys or WASD to turn. Do not hit a wall or any trail.' },
        controls: [{ type: 'swipe', id: 'turn', keys: 'arrows' }],
        twoEnded: false,
        assets: [],
        sounds: ['cycle-crash'],
        enabled: true,
        interpolate: ['h0x', 'h0y', 'h1x', 'h1y'],
        predict: true
    };

    init() {
        this.round = 0;
        this.phase = 'count';           // count | play | over | done
        this.pe = 0;                    // elapsedMs when the current phase ends
        this.overtime = false;
        this.matchOver = false;
        this.last = null;               // { w } w = winner index or null for a draw
        this.dir = [0, 2];
        this.queue = [[], []];
        this.pos = [{ x: 29, y: 70 }, { x: 15, y: 9 }];
        this.trail = [[], []];
        this.crashed = [false, false];
        this.playMs = 0;
        this.acc = 0;
        this.occ = new Uint8Array(COLS * ROWS);
        if (this.sim) this.newRound(0);
    }

    newRound(at) {
        this.round += 1;
        this.phase = 'count';
        this.pe = at + COUNT_MS;
        this.playMs = 0;
        this.acc = 0;
        this.occ.fill(0);
        this.dir = [0, 2];
        this.queue = [[], []];
        this.pos = [{ x: 29, y: 70 }, { x: 15, y: 9 }];
        this.crashed = [false, false];
        this.trail = [[], []];
        for (const i of [0, 1]) {
            const p = this.pos[i];
            this.occ[p.y * COLS + p.x] = i + 1;
            this.trail[i].push(p.y * COLS + p.x);
        }
    }

    onInput(playerIndex, input) {
        if (!this.sim) return;
        if (playerIndex !== 0 && playerIndex !== 1) return;
        if (!input || input.id !== 'turn' || typeof input.dir !== 'string') return;
        const nd = DIR_NAMES.indexOf(input.dir);
        if (nd < 0) return;
        if (this.phase !== 'count' && this.phase !== 'play') return;
        const q = this.queue[playerIndex];
        if (q.length >= 2) return;
        const last = q.length ? q[q.length - 1] : this.dir[playerIndex];
        if (nd === last || nd === (last + 2) % 4) return;       // same way, or a reversal into your own trail
        q.push(nd);
    }

    speed() {
        return Math.min(MAX_SPEED, START_SPEED + SPEED_GAIN * this.playMs / 1000);
    }

    step(dt) {
        if (!this.sim) return;
        const t = this.elapsedMs;
        if (this.phase === 'count') {
            if (t >= this.pe) this.phase = 'play';
        } else if (this.phase === 'play') {
            this.playMs += dt;
            this.acc += dt / 1000 * this.speed();
            while (this.acc >= 1 && this.phase === 'play') { this.acc -= 1; this.advance(); }
            if (this.phase === 'play' && this.playMs >= ROUND_CAP_MS) this.endRound(null);
        } else if (this.phase === 'over') {
            if (t >= this.pe) {
                if (this.matchOver) this.phase = 'done';
                else this.newRound(t);
            }
        }
    }

    /** One grid tick: both bikes move one cell at the same moment. */
    advance() {
        const next = [null, null];
        const bad = [false, false];
        for (const i of [0, 1]) {
            const q = this.queue[i];
            if (q.length) {
                const nd = q.shift();
                if (nd !== (this.dir[i] + 2) % 4 && nd !== this.dir[i]) {
                    const p = this.pos[i];
                    this.trail[i].push(p.y * COLS + p.x);       // a corner of the trail
                    this.dir[i] = nd;
                }
            }
            const d = this.dir[i];
            const nx = this.pos[i].x + DX[d], ny = this.pos[i].y + DY[d];
            next[i] = { x: nx, y: ny };
            bad[i] = nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS || this.occ[ny * COLS + nx] !== 0;
        }
        if (next[0].x === next[1].x && next[0].y === next[1].y) { bad[0] = true; bad[1] = true; }
        for (const i of [0, 1]) {
            if (bad[i]) { this.crashed[i] = true; continue; }
            this.pos[i] = next[i];
            this.occ[next[i].y * COLS + next[i].x] = i + 1;
        }
        if (bad[0] && bad[1]) this.endRound(null);
        else if (bad[0]) this.endRound(1);
        else if (bad[1]) this.endRound(0);
    }

    endRound(winner) {
        this.phase = 'over';
        this.pe = this.elapsedMs + OVER_MS;
        this.last = { w: winner };
        if (winner !== null) {
            this.scores[winner] += 1;
            if (this.scores[winner] >= WINS_NEEDED || (this.overtime && this.scores[0] !== this.scores[1])) this.matchOver = true;
        }
    }

    getSnapshot() {
        const r1 = (v) => Math.round(v * 10) / 10;
        const head = (p) => ({ x: r1((p.x + 0.5) * CELL), y: r1((p.y + 0.5) * CELL) });
        const a = head(this.pos[0]), b = head(this.pos[1]);
        return {
            ph: this.phase, r: this.round, pe: Math.round(this.pe), sc: this.scores.slice(),
            h0x: a.x, h0y: a.y, h1x: b.x, h1y: b.y,
            d: this.dir.slice(),
            tr: this.trail.map(x => x.slice()),
            cr: this.crashed.map(Number),
            w: this.last ? this.last.w : null,
            ot: this.overtime ? 1 : 0
        };
    }

    applySnapshot(s) {
        // the simulation owns all state now; states arrive through setState()
        if (!s || this.sim) return;
        if (Array.isArray(s.sc)) this.scores = s.sc.slice();
        this.round = s.r;
        this.overtime = !!s.ot;
    }

    // ---- prediction ----
    getState() {
        const r3 = (v) => Math.round(v * 1000) / 1000;
        return {
            ph: this.phase, r: this.round, pe: Math.round(this.pe), sc: this.scores.slice(),
            ot: this.overtime ? 1 : 0, mo: this.matchOver ? 1 : 0,
            lw: this.last ? (this.last.w === null ? -1 : this.last.w) : -2,
            d: this.dir.slice(),
            q: this.queue.map(x => x.slice()),
            p: [this.pos[0].x, this.pos[0].y, this.pos[1].x, this.pos[1].y],
            tr: this.trail.map(x => x.slice()),
            cr: this.crashed.map(Number),
            pm: r3(this.playMs), ac: r3(this.acc)
        };
    }

    setState(s) {
        if (!s) return;
        this.phase = s.ph;
        this.round = s.r;
        this.pe = s.pe;
        this.scores = s.sc.slice();
        this.overtime = !!s.ot;
        this.matchOver = !!s.mo;
        this.last = s.lw === -2 ? null : { w: s.lw === -1 ? null : s.lw };
        this.dir = s.d.slice();
        this.queue = s.q.map(x => x.slice());
        this.pos = [{ x: s.p[0], y: s.p[1] }, { x: s.p[2], y: s.p[3] }];
        this.trail = s.tr.map(x => x.slice());
        this.crashed = s.cr.map(Boolean);
        this.playMs = s.pm;
        this.acc = s.ac;
        // rebuild the occupied grid from the trail corners and the heads
        this.occ.fill(0);
        for (const i of [0, 1]) {
            const pts = this.trail[i].map(c => ({ x: c % COLS, y: Math.floor(c / COLS) }));
            pts.push(this.pos[i]);
            this.occ[pts[0].y * COLS + pts[0].x] = i + 1;
            for (let k = 1; k < pts.length; k++) {
                const a = pts[k - 1], b = pts[k];
                const sx = Math.sign(b.x - a.x), sy = Math.sign(b.y - a.y);
                let x = a.x, y = a.y;
                while (x !== b.x || y !== b.y) {
                    x += sx; y += sy;
                    this.occ[y * COLS + x] = i + 1;
                }
            }
        }
    }

    /** Bike head in pixels, slid along its heading by the progress to the next grid cell. */
    headPx(i) {
        const p = this.pos[i];
        let f = 0;
        if (this.phase === 'play' && !this.crashed[i]) f = Math.min(1, this.acc);
        const d = this.dir[i];
        return [(p.x + 0.5 + DX[d] * f) * CELL, (p.y + 0.5 + DY[d] * f) * CELL];
    }

    soundEvents(a, b, me) {
        const ev = [];
        if (a.ph === 'count' && b.ph === 'play' && b.r > 1) ev.push({ s: 'count-go', k: 'h' + me, vol: 0.7 });
        if (a.ph === 'play' && b.ph === 'over') {
            const i = b.cr[me] ? me : 1 - me;
            if (b.cr[0] || b.cr[1]) ev.push({ s: 'cycle-crash', k: 'h' + i, sure: true });
            if (b.lw >= 0 && !b.mo) ev.push({ s: b.lw === me ? 'round-win' : 'round-lose', k: 'h' + me, sure: true, delay: 0.6 });
        }
        return ev;
    }

    visualState() {
        return { h0: this.headPx(0), h1: this.headPx(1) };
    }
    // both heads stay predicted: the trails are drawn from the predicted state, so a head drawn in the
    // past would sit behind its own trail; corrections of the opponent's head fade out (~150 ms)
    ownKeys(me) { return ['h' + me]; }

    isFinished() {
        if (this.phase !== 'done') return null;
        return { winner: this.scores[1] > this.scores[0] ? 1 : 0, reason: 'win' };
    }

    onTimeUp(final) {
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[1] > this.scores[0] ? 1 : 0 };
        if (!final) { this.overtime = true; return { overtimeMs: 60000 }; }
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getHud() {
        return this.overtime ? 'Sudden death' : `Round ${Math.max(1, this.round)} · first to 2`;
    }

    // ---- debug bot ----
    freeAhead(p, d, max) {
        let n = 0, x = p.x, y = p.y;
        while (n < max) {
            x += DX[d]; y += DY[d];
            if (x < 0 || x >= COLS || y < 0 || y >= ROWS || this.occ[y * COLS + x] !== 0) break;
            n++;
        }
        return n;
    }

    botInput(i, rng) {
        if (!this.isServer || this.phase !== 'play') return false;
        if (this.queue[i].length) return false;
        const d = this.dir[i], p = this.pos[i];
        const ahead = this.freeAhead(p, d, 7);
        const wander = ahead >= 7 && rng.chance(0.05);
        if (ahead >= 7 && !wander) return false;
        const opts = [(d + 1) % 4, (d + 3) % 4];
        const room = opts.map(o => this.freeAhead(p, o, 25));
        let pick;
        if (room[0] === room[1]) pick = rng.chance(0.5) ? 0 : 1;
        else pick = room[0] > room[1] ? 0 : 1;
        if (wander) { pick = rng.chance(0.5) ? 0 : 1; if (room[pick] < 8) pick = 1 - pick; if (room[pick] < 8) return false; }
        else if (room[pick] === 0 && ahead > 0) return false;      // nowhere better: keep straight
        return { id: 'turn', dir: DIR_NAMES[opts[pick]] };
    }

    // ---- drawing ----
    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const me = view.playerIndex ?? 0;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // faint grid
        ctx.strokeStyle = colors.line;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        for (let x = 0; x <= W; x += CELL) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
        for (let y = 0; y <= H; y += CELL) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
        ctx.stroke();
        ctx.globalAlpha = 1;

        const hp = [this.headPx(0), this.headPx(1)];
        const heads = [0, 1].map(i => { const [x, y] = this.vis('h' + i, hp[i][0], hp[i][1]); return { x, y }; });
        ctx.lineWidth = 8;
        ctx.lineJoin = 'miter';
        ctx.lineCap = 'butt';
        for (const i of [0, 1]) {
            const tr = this.trail[i];
            if (!tr || !tr.length) continue;
            ctx.strokeStyle = pc(i);
            ctx.beginPath();
            for (let k = 0; k < tr.length; k++) {
                const px = (tr[k] % COLS) * CELL + CELL / 2, py = Math.floor(tr[k] / COLS) * CELL + CELL / 2;
                if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            }
            ctx.lineTo(heads[i].x, heads[i].y);
            ctx.stroke();
        }
        ctx.lineWidth = 2;

        for (const i of [0, 1]) {
            const h = heads[i];
            if (this.crashed[i]) {
                circle(ctx, h.x, h.y, 17, colors.accent, colors.ink, 3);
                circle(ctx, h.x, h.y, 8, colors.card);
            } else {
                circle(ctx, h.x, h.y, 9, pc(i), colors.ink, 3);
            }
        }
        const ph = this.phase;
        if (ph === 'count') {
            for (const i of [0, 1]) {
                const h = heads[i];
                text(ctx, view, i === me ? 'YOU' : (this.playerNames[i] || ''), h.x, h.y + (i === 0 ? 34 : -34), { size: 20, color: pc(i) });
            }
        }

        // banners
        let big = '', small = '', col = colors.ink;
        const w = this.last ? this.last.w : null;
        if (ph === 'count') { big = `Round ${this.round}`; small = 'Swipe or arrow keys to turn'; }
        else if (ph === 'over' || ph === 'done') {
            if (w === null) { big = 'Draw'; small = 'Replay the round'; col = colors.muted; }
            else {
                big = w === me ? 'You win the round' : `${this.playerNames[w]} wins the round`;
                col = pc(w);
            }
        }
        if (big) {
            roundRect(ctx, 40, H / 2 - 70, W - 80, small ? 140 : 100, 22, colors.card, colors.ink, 3);
            text(ctx, view, big, W / 2, H / 2 - (small ? 18 : 0), { size: big.length > 16 ? 38 : 54, weight: 900, color: col });
            if (small) text(ctx, view, small, W / 2, H / 2 + 38, { size: 22, weight: 700, color: colors.muted });
        }
    }
}
