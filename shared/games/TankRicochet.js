// Tank ricochet (realtime). A small maze built from the seed (6 x 9 cells, symmetric under a 180
// degree turn, always connected). Bullets bounce up to 5 times off walls, at most 3 own bullets at
// once, one hit wins the round (your own bullet can hit you). Best of 3 (first to 2).
//
// The maze is built in init() from this.rng on both sides, so the snapshot never carries it.
// Tanks are circles that slide along wall rectangles; bullets are small circles reflected off the
// same rectangles. Predicted (meta.predict): every client runs this same simulation and is
// corrected by getState() from the server.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const W = 540, H = 960;
const COLS = 6, ROWS = 9;
const CW = W / COLS, CH = H / ROWS;                 // 90 x 106.67 px cells
const WALL_HALF = 4;                                // walls are 8 px thick
const TANK_R = 14, TANK_SPEED = 135;                // px, px/s
const BULLET_R = 4, BULLET_SPEED = 330, BULLET_LIFE_MS = 7000, MAX_BOUNCES = 5, MAX_OWN_BULLETS = 3;
const SPAWN_D = TANK_R + BULLET_R + 3;              // bullet appears this far in front of the tank centre
const COOLDOWN_MS = 250;
const WINS_NEEDED = 2;
const COUNT_MS = 1500, OVER_MS = 1500, ROUND_CAP_MS = 60000;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

/** Push a circle out of every overlapping rect (up to a few passes so corners settle). */
function pushOut(p, r, rects) {
    for (let it = 0; it < 4; it++) {
        let moved = false;
        for (const q of rects) {
            const nx = clamp(p.x, q.x, q.x + q.w), ny = clamp(p.y, q.y, q.y + q.h);
            const dx = p.x - nx, dy = p.y - ny, d2 = dx * dx + dy * dy;
            if (d2 >= r * r) continue;
            moved = true;
            if (d2 > 1e-9) {
                const d = Math.sqrt(d2);
                p.x += dx / d * (r - d); p.y += dy / d * (r - d);
            } else {                                  // centre is inside the rect: leave by the nearest side
                const l = p.x - q.x, rt = q.x + q.w - p.x, t = p.y - q.y, b = q.y + q.h - p.y;
                const m = Math.min(l, rt, t, b);
                if (m === l) p.x = q.x - r; else if (m === rt) p.x = q.x + q.w + r;
                else if (m === t) p.y = q.y - r; else p.y = q.y + q.h + r;
            }
        }
        if (!moved) break;
    }
}

/** Does segment a-b touch rect q (inflated by pad)? Slab method. */
function segHitsRect(ax, ay, bx, by, q, pad) {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    const test = (p0, d, lo, hi) => {
        if (Math.abs(d) < 1e-9) return p0 >= lo && p0 <= hi;
        let a = (lo - p0) / d, b = (hi - p0) / d;
        if (a > b) { const t = a; a = b; b = t; }
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        return t0 <= t1;
    };
    return test(ax, dx, q.x - pad, q.x + q.w + pad) && test(ay, dy, q.y - pad, q.y + q.h + pad);
}

export class TankRicochet extends Minigame {
    static meta = {
        id: 'tankRicochet',
        title: 'Tank Ricochet',
        goal: 'Hit the other tank with a bullet. Shots bounce off walls, even into you. Best of 3 rounds.',
        kind: 'realtime',
        maxDurationMs: 150000,
        howTo: {
            touch: 'Left stick moves, right stick aims: release it to fire. Bullets bounce up to 5 times.',
            keys: 'WASD or arrows move, the mouse aims, click or Space fires. Bullets bounce up to 5 times.'
        },
        controls: [
            { type: 'joystick', id: 'move', side: 'left' },
            { type: 'joystick', id: 'aim', side: 'right', devices: 'touch' },
            { type: 'pointer', id: 'aimMouse', devices: 'desktop' },
            { type: 'button', id: 'fire', label: 'Fire', keys: ['Mouse0', 'Space'], devices: 'desktop' }
        ],
        twoEnded: false,
        assets: [],
        sounds: ['tank-shot', 'tank-ricochet', 'tank-explode'],
        enabled: true,
        interpolate: ['x0', 'y0', 'x1', 'y1'],
        predict: true
    };

    init() {
        this.round = 0;
        this.phase = 'count';           // count | play | over | done
        this.pe = 0;
        this.overtime = false;
        this.matchOver = false;
        this.last = null;               // { w, loser }
        this.buildMaze();
        this.spawns = [this.cellCentre(2, ROWS - 1), this.cellCentre(COLS - 3, 0)];
        this.tanks = [{ ...this.spawns[0] }, { ...this.spawns[1] }];
        this.aimA = [-Math.PI / 2, Math.PI / 2];
        this.aimMode = ['stick', 'stick'];
        this.ptr = [{ x: W / 2, y: H / 2 }, { x: W / 2, y: H / 2 }];
        this.armed = [false, false];
        this.stick = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
        this.nextFire = [0, 0];
        this.bullets = [];
        this.playMs = 0;
        this.bid = 0;                   // next bullet id
        this.s = null;                  // latest snapshot (unused when predicting)
        if (this.sim) this.newRound(0);
    }

    cellCentre(c, r) { return { x: (c + 0.5) * CW, y: (r + 0.5) * CH }; }

    // ---- maze ----
    buildMaze() {
        const rng = this.rng;
        // wall present = true. vW[r][c]: between (c,r) and (c+1,r). hW[r][c]: between (c,r) and (c,r+1).
        const vW = Array.from({ length: ROWS }, () => Array(COLS - 1).fill(true));
        const hW = Array.from({ length: ROWS - 1 }, () => Array(COLS).fill(true));
        const mirV = (r, c) => [ROWS - 1 - r, COLS - 2 - c];
        const mirH = (r, c) => [ROWS - 2 - r, COLS - 1 - c];
        const done = new Set();
        const setPair = (kind, r, c, wall) => {
            const [mr, mc] = kind === 'v' ? mirV(r, c) : mirH(r, c);
            const arr = kind === 'v' ? vW : hW;
            arr[r][c] = wall; arr[mr][mc] = wall;
        };
        for (const kind of ['v', 'h']) {
            const rows = kind === 'v' ? ROWS : ROWS - 1, cols = kind === 'v' ? COLS - 1 : COLS;
            for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
                const key = `${kind}${r},${c}`;
                if (done.has(key)) continue;
                const [mr, mc] = kind === 'v' ? mirV(r, c) : mirH(r, c);
                done.add(key); done.add(`${kind}${mr},${mc}`);
                setPair(kind, r, c, rng() < 0.45);
            }
        }
        // make it connected: open walls (with their mirror) between different regions
        const comp = () => {
            const id = new Array(COLS * ROWS).fill(-1);
            let n = 0;
            for (let s = 0; s < id.length; s++) {
                if (id[s] >= 0) continue;
                const st = [s]; id[s] = n;
                while (st.length) {
                    const cur = st.pop(), c = cur % COLS, r = Math.floor(cur / COLS);
                    const nb = [];
                    if (c > 0 && !vW[r][c - 1]) nb.push(cur - 1);
                    if (c < COLS - 1 && !vW[r][c]) nb.push(cur + 1);
                    if (r > 0 && !hW[r - 1][c]) nb.push(cur - COLS);
                    if (r < ROWS - 1 && !hW[r][c]) nb.push(cur + COLS);
                    for (const x of nb) if (id[x] < 0) { id[x] = n; st.push(x); }
                }
                n++;
            }
            return { id, n };
        };
        for (let guard = 0; guard < 200; guard++) {
            const { id, n } = comp();
            if (n <= 1) break;
            const cand = [];
            for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS - 1; c++)
                if (vW[r][c] && id[r * COLS + c] !== id[r * COLS + c + 1]) cand.push(['v', r, c]);
            for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS; c++)
                if (hW[r][c] && id[r * COLS + c] !== id[(r + 1) * COLS + c]) cand.push(['h', r, c]);
            const [k, r, c] = rng.pick(cand);
            setPair(k, r, c, false);
        }
        this.vW = vW; this.hW = hW;
        // wall rectangles: the border plus every inner wall
        const rects = [
            { x: -20, y: -20, w: W + 40, h: 20 + WALL_HALF },
            { x: -20, y: H - WALL_HALF, w: W + 40, h: 20 + WALL_HALF },
            { x: -20, y: -20, w: 20 + WALL_HALF, h: H + 40 },
            { x: W - WALL_HALF, y: -20, w: 20 + WALL_HALF, h: H + 40 }
        ];
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS - 1; c++)
            if (vW[r][c]) rects.push({ x: (c + 1) * CW - WALL_HALF, y: r * CH - WALL_HALF, w: 2 * WALL_HALF, h: CH + 2 * WALL_HALF });
        for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS; c++)
            if (hW[r][c]) rects.push({ x: c * CW - WALL_HALF, y: (r + 1) * CH - WALL_HALF, w: CW + 2 * WALL_HALF, h: 2 * WALL_HALF });
        this.rects = rects;
    }

    cellOf(p) {
        return clamp(Math.floor(p.x / CW), 0, COLS - 1) + clamp(Math.floor(p.y / CH), 0, ROWS - 1) * COLS;
    }

    neighbours(cur) {
        const c = cur % COLS, r = Math.floor(cur / COLS), nb = [];
        if (c > 0 && !this.vW[r][c - 1]) nb.push(cur - 1);
        if (c < COLS - 1 && !this.vW[r][c]) nb.push(cur + 1);
        if (r > 0 && !this.hW[r - 1][c]) nb.push(cur - COLS);
        if (r < ROWS - 1 && !this.hW[r][c]) nb.push(cur + COLS);
        return nb;
    }

    // ---- rounds ----
    newRound(at) {
        this.round += 1;
        this.phase = 'count';
        this.pe = at + COUNT_MS;
        this.playMs = 0;
        this.tanks = [{ ...this.spawns[0] }, { ...this.spawns[1] }];
        this.aimA = [-Math.PI / 2, Math.PI / 2];
        // this.stick stays: a stick that is still held sends nothing new
        this.armed = [false, false];
        this.bullets = [];
        this.nextFire = [0, 0];
    }

    endRound(winner) {
        this.phase = 'over';
        this.pe = this.elapsedMs + OVER_MS;
        this.last = { w: winner, loser: winner === null ? null : 1 - winner };
        if (winner !== null) {
            this.scores[winner] += 1;
            if (this.scores[winner] >= WINS_NEEDED || (this.overtime && this.scores[0] !== this.scores[1])) this.matchOver = true;
        }
    }

    // ---- input ----
    onInput(playerIndex, input) {
        if (playerIndex !== 0 && playerIndex !== 1) return;
        if (!input || typeof input !== 'object') return;
        const fin = (v) => typeof v === 'number' && Number.isFinite(v);
        switch (input.id) {
            case 'move': {
                if (!fin(input.x) || !fin(input.y)) return;
                let x = clamp(input.x, -1, 1), y = clamp(input.y, -1, 1);
                const m = Math.hypot(x, y);
                if (m > 1) { x /= m; y /= m; }
                this.stick[playerIndex] = { x, y };
                return;
            }
            case 'aim': {
                if (input.cancel) { this.armed[playerIndex] = false; return; }      // connection lost: not a shot
                if (!fin(input.x) || !fin(input.y)) return;
                const x = clamp(input.x, -1, 1), y = clamp(input.y, -1, 1), m = Math.hypot(x, y);
                if (m > 0.2) { this.aimA[playerIndex] = Math.atan2(y, x); this.aimMode[playerIndex] = 'stick'; }
                if (m > 0.5) this.armed[playerIndex] = true;
                else if (m < 0.08 && this.armed[playerIndex]) { this.armed[playerIndex] = false; this.fire(playerIndex); }
                return;
            }
            case 'aimMouse': {
                if (!fin(input.x) || !fin(input.y)) return;
                this.ptr[playerIndex] = { x: clamp(input.x, 0, W), y: clamp(input.y, 0, H) };
                this.aimMode[playerIndex] = 'ptr';
                return;
            }
            case 'fire':
                if (input.down === true) this.fire(playerIndex);
                return;
        }
    }

    overlapsWall(x, y, r) {
        for (const q of this.rects) {
            const nx = clamp(x, q.x, q.x + q.w), ny = clamp(y, q.y, q.y + q.h);
            if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return true;
        }
        return false;
    }

    fire(i) {
        if (this.phase !== 'play') return;
        const t = this.elapsedMs;
        if (t < this.nextFire[i]) return;
        let own = 0;
        for (const b of this.bullets) if (b.o === i) own++;
        if (own >= MAX_OWN_BULLETS) return;
        const tk = this.tanks[i], a = this.aimA[i];
        const ca = Math.cos(a), sa = Math.sin(a);
        const sx = tk.x + ca * SPAWN_D, sy = tk.y + sa * SPAWN_D;
        if (this.overlapsWall(sx, sy, BULLET_R) || this.overlapsWall(tk.x + ca * TANK_R, tk.y + sa * TANK_R, BULLET_R)) return;   // muzzle is in a wall
        this.bullets.push({ id: this.bid++, x: sx, y: sy, vx: ca * BULLET_SPEED, vy: sa * BULLET_SPEED, o: i, n: 0, life: BULLET_LIFE_MS });
        this.nextFire[i] = t + COOLDOWN_MS;
    }

    // ---- simulation ----
    step(dt) {
        if (!this.sim) return;
        const t = this.elapsedMs;
        if (this.phase === 'count') {
            if (t >= this.pe) this.phase = 'play';
            return;
        }
        if (this.phase === 'over') {
            if (t >= this.pe) { if (this.matchOver) this.phase = 'done'; else this.newRound(t); }
            return;
        }
        if (this.phase !== 'play') return;
        const s = dt / 1000;
        this.playMs += dt;

        for (const i of [0, 1]) {
            const tk = this.tanks[i], st = this.stick[i];
            tk.x += st.x * TANK_SPEED * s;
            tk.y += st.y * TANK_SPEED * s;
            pushOut(tk, TANK_R, this.rects);
            if (this.aimMode[i] === 'ptr') {
                const p = this.ptr[i];
                if (Math.hypot(p.x - tk.x, p.y - tk.y) > 6) this.aimA[i] = Math.atan2(p.y - tk.y, p.x - tk.x);
            }
        }
        const a = this.tanks[0], b = this.tanks[1];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d < TANK_R * 2 && d > 1e-6) {
            const push = (TANK_R * 2 - d) / 2;
            a.x -= dx / d * push; a.y -= dy / d * push; b.x += dx / d * push; b.y += dy / d * push;
            pushOut(a, TANK_R, this.rects); pushOut(b, TANK_R, this.rects);
        }

        const hit = [false, false];
        const keep = [];
        for (const bl of this.bullets) {
            bl.x += bl.vx * s; bl.y += bl.vy * s;
            bl.life -= dt;
            let bounced = false;
            for (const q of this.rects) {
                const nx = clamp(bl.x, q.x, q.x + q.w), ny = clamp(bl.y, q.y, q.y + q.h);
                const ex = bl.x - nx, ey = bl.y - ny, d2 = ex * ex + ey * ey;
                if (d2 >= BULLET_R * BULLET_R) continue;
                let nxn, nyn, pen;
                if (d2 > 1e-9) { const dd = Math.sqrt(d2); nxn = ex / dd; nyn = ey / dd; pen = BULLET_R - dd; }
                else {
                    const l = bl.x - q.x, rt = q.x + q.w - bl.x, tp = bl.y - q.y, bt = q.y + q.h - bl.y, m = Math.min(l, rt, tp, bt);
                    if (m === l) { nxn = -1; nyn = 0; pen = l + BULLET_R; } else if (m === rt) { nxn = 1; nyn = 0; pen = rt + BULLET_R; }
                    else if (m === tp) { nxn = 0; nyn = -1; pen = tp + BULLET_R; } else { nxn = 0; nyn = 1; pen = bt + BULLET_R; }
                }
                bl.x += nxn * (pen + 0.01); bl.y += nyn * (pen + 0.01);
                const vn = bl.vx * nxn + bl.vy * nyn;
                if (vn < 0) { bl.vx -= 2 * vn * nxn; bl.vy -= 2 * vn * nyn; }
                bounced = true;
            }
            if (bounced) bl.n += 1;
            if (bl.n > MAX_BOUNCES || bl.life <= 0) continue;
            let dead = false;
            for (const i of [0, 1]) {
                const tk = this.tanks[i];
                if (Math.hypot(bl.x - tk.x, bl.y - tk.y) < TANK_R + BULLET_R) { hit[i] = true; dead = true; }
            }
            if (!dead) keep.push(bl);
        }
        this.bullets = keep;

        if (hit[0] && hit[1]) this.endRound(null);
        else if (hit[0]) this.endRound(1);
        else if (hit[1]) this.endRound(0);
        else if (this.playMs >= ROUND_CAP_MS) this.endRound(null);
    }

    // ---- prediction ----
    getState() {
        return {
            ph: this.phase, r: this.round, pe: r3(this.pe), pm: r3(this.playMs),
            sc: this.scores.slice(), ot: this.overtime ? 1 : 0, mo: this.matchOver ? 1 : 0,
            ls: this.last ? [this.last.w] : null, bid: this.bid,
            tk: this.tanks.map(t => [r3(t.x), r3(t.y)]),
            aa: this.aimA.map(r3), am: this.aimMode.slice(),
            pt: this.ptr.map(p => [r3(p.x), r3(p.y)]),
            ar: this.armed.map(v => (v ? 1 : 0)),
            st: this.stick.map(v => [r3(v.x), r3(v.y)]),
            nf: this.nextFire.map(r3),
            b: this.bullets.map(b => [b.id, r3(b.x), r3(b.y), r3(b.vx), r3(b.vy), b.o, b.n, r3(b.life)])
        };
    }

    setState(s) {
        if (!s) return;
        this.phase = s.ph; this.round = s.r; this.pe = s.pe; this.playMs = s.pm;
        this.scores = s.sc.slice(); this.overtime = !!s.ot; this.matchOver = !!s.mo;
        this.last = s.ls ? { w: s.ls[0], loser: s.ls[0] === null ? null : 1 - s.ls[0] } : null;
        this.bid = s.bid;
        this.tanks = s.tk.map(t => ({ x: t[0], y: t[1] }));
        this.aimA = s.aa.slice(); this.aimMode = s.am.slice();
        this.ptr = s.pt.map(p => ({ x: p[0], y: p[1] }));
        this.armed = s.ar.map(v => !!v);
        this.stick = s.st.map(v => ({ x: v[0], y: v[1] }));
        this.nextFire = s.nf.slice();
        this.bullets = s.b.map(b => ({ id: b[0], x: b[1], y: b[2], vx: b[3], vy: b[4], o: b[5], n: b[6], life: b[7] }));
    }

    visualState() {
        const v = { t0: [this.tanks[0].x, this.tanks[0].y], t1: [this.tanks[1].x, this.tanks[1].y] };
        for (const b of this.bullets) v['b' + b.id] = [b.x, b.y];
        return v;
    }
    soundEvents(a, b, me) {
        const ev = [];
        if (a.ph === 'count' && b.ph === 'play' && b.r > 1) ev.push({ s: 'count-go', k: 't' + me, vol: 0.7 });
        if (a.ph === 'play' && b.ph === 'over') {
            const w = b.ls[0];
            if (w !== null || b.pm < ROUND_CAP_MS) ev.push({ s: 'tank-explode', k: 't' + (w === null ? 1 - me : 1 - w), sure: true });
            if (w !== null && !b.mo) ev.push({ s: w === me ? 'round-win' : 'round-lose', k: 't' + me, sure: true, delay: 0.6 });
        }
        if (a.ph !== 'play' || b.ph !== 'play') return ev;
        const old = new Map(a.b.map(q => [q[0], q]));
        for (const q of b.b) {
            const p = old.get(q[0]);
            if (!p) ev.push({ s: 'tank-shot', k: 't' + q[5], vol: q[5] === me ? 1 : 0.7, jitter: 0.05 });
            else if (q[6] > p[6]) ev.push({ s: 'tank-ricochet', k: 'b' + q[0], jitter: 0.1 });
        }
        return ev;
    }
    ownKeys(me) { return ['t' + me]; }
    /** The opponent's tank in the server's past unless it is near yours; each bullet by whose tank it is nearer. */
    timeWeights(vs, me) {
        const o = 1 - me, a = vs['t' + me], b = vs['t' + o];
        const w = { ['t' + o]: Minigame.nearW(Math.hypot(a[0] - b[0], a[1] - b[1]), 2 * TANK_R + 30, 2 * TANK_R + 150) };
        for (const k of Object.keys(vs)) {
            if (k[0] !== 'b') continue;
            const p = vs[k];
            w[k] = Minigame.sideW(Math.hypot(p[0] - a[0], p[1] - a[1]), Math.hypot(p[0] - b[0], p[1] - b[1]), 260);
        }
        return w;
    }

    // ---- sync ----
    getSnapshot() {
        return {
            ph: this.phase, r: this.round, pe: Math.round(this.pe), sc: this.scores.slice(),
            x0: r1(this.tanks[0].x), y0: r1(this.tanks[0].y), x1: r1(this.tanks[1].x), y1: r1(this.tanks[1].y),
            a0: Math.round(this.aimA[0] * 100) / 100, a1: Math.round(this.aimA[1] * 100) / 100,
            b: this.bullets.map(b => [Math.round(b.x), Math.round(b.y), b.o]),
            w: this.last ? this.last.w : null,
            ot: this.overtime ? 1 : 0
        };
    }

    applySnapshot(s) {
        if (!s) return;
        this.s = s;
        if (Array.isArray(s.sc)) this.scores = s.sc.slice();
        this.round = s.r;
        this.overtime = !!s.ot;
    }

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
    clearLine(a, b) {
        for (const q of this.rects) if (segHitsRect(a.x, a.y, b.x, b.y, q, TANK_R * 0.4)) return false;
        return true;
    }

    nextStep(from, to) {                      // first cell on the shortest path
        if (from === to) return to;
        const prev = new Map([[from, -1]]), queue = [from];
        for (let k = 0; k < queue.length; k++) {
            const cur = queue[k];
            if (cur === to) break;
            for (const n of this.neighbours(cur)) if (!prev.has(n)) { prev.set(n, cur); queue.push(n); }
        }
        let c = to;
        if (!prev.has(c)) return from;
        while (prev.get(c) !== from && prev.get(c) !== -1) c = prev.get(c);
        return c;
    }

    botInput(i, rng) {
        if (!this.isServer || this.phase !== 'play') return false;
        if (!this._bot) this._bot = [{ k: 0, strafe: 1, until: 0 }, { k: 0, strafe: 1, until: 0 }];
        const bs = this._bot[i];
        bs.k++;
        const me = this.tanks[i], op = this.tanks[1 - i];
        const los = this.clearLine(me, op);
        const mode = bs.k % 3;
        if (mode === 0) {
            const j = los ? 6 : 40;
            return { id: 'aimMouse', x: clamp(op.x + rng.range(-j, j), 0, W), y: clamp(op.y + rng.range(-j, j), 0, H), down: true };
        }
        if (mode === 2) {
            let own = 0;
            for (const b of this.bullets) if (b.o === i) own++;
            const ready = this.elapsedMs >= this.nextFire[i] && own < MAX_OWN_BULLETS;
            if (ready && (los || rng.chance(0.1))) return { id: 'fire', down: true };
        }
        const dist = Math.hypot(op.x - me.x, op.y - me.y);
        let vx, vy;
        if (los && dist < 320) {
            if (this.elapsedMs > bs.until) { bs.strafe = rng.chance(0.5) ? 1 : -1; bs.until = this.elapsedMs + rng.range(500, 1200); }
            vx = -(op.y - me.y) / dist * bs.strafe; vy = (op.x - me.x) / dist * bs.strafe;
        } else {
            const c = this.nextStep(this.cellOf(me), this.cellOf(op));
            const target = c === this.cellOf(op) && this.cellOf(me) === c ? op : this.cellCentre(c % COLS, Math.floor(c / COLS));
            const dx = target.x - me.x, dy = target.y - me.y, d = Math.hypot(dx, dy) || 1;
            vx = dx / d; vy = dy / d;
        }
        return { id: 'move', x: vx * 0.9, y: vy * 0.9 };
    }

    // ---- drawing ----
    render(ctx, view) {
        const { colors } = view;
        const me = view.playerIndex ?? 0;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        ctx.fillStyle = colors.panel;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = colors.ink;
        for (let k = 4; k < this.rects.length; k++) {
            const q = this.rects[k];
            ctx.beginPath(); ctx.roundRect(q.x, q.y, q.w, q.h, 3); ctx.fill();
        }
        ctx.strokeStyle = colors.ink; ctx.lineWidth = 8;
        ctx.strokeRect(0, 0, W, H);

        const ph = this.phase;
        const pos = [this.vis('t0', this.tanks[0].x, this.tanks[0].y), this.vis('t1', this.tanks[1].x, this.tanks[1].y)];
        const lw = this.last ? this.last.w : null;

        for (const i of [0, 1]) {
            const p = pos[i];
            const lost = (ph === 'over' || ph === 'done') && lw !== null && lw !== i;
            const a = this.aimA[i] || 0;
            ctx.strokeStyle = colors.ink; ctx.lineWidth = 7; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[0] + Math.cos(a) * 25, p[1] + Math.sin(a) * 25); ctx.stroke();
            circle(ctx, p[0], p[1], TANK_R, lost ? colors.accent : pc(i), colors.ink, 3);
            circle(ctx, p[0], p[1], 4.5, colors.card);
        }
        for (const b of this.bullets) {
            if (!this.shown('b' + b.id)) continue;           // drawn in the past, before it was fired
            const [bx, by] = this.vis('b' + b.id, b.x, b.y);
            circle(ctx, bx, by, BULLET_R + 0.5, pc(b.o), colors.ink, 2);
        }
        ctx.lineCap = 'butt';

        let big = '', small = '', col = colors.ink;
        if (ph === 'count') {
            big = `Round ${this.round}`; small = 'Bullets bounce, even into you';
            for (const i of [0, 1]) text(ctx, view, i === me ? 'YOU' : (this.playerNames[i] || ''), pos[i][0], pos[i][1] + (i === 0 ? 34 : -34), { size: 20, color: pc(i) });
        } else if (ph === 'over' || ph === 'done') {
            if (lw === null) { big = 'Draw'; small = 'Replay the round'; col = colors.muted; }
            else { big = lw === me ? 'You win the round' : `${this.playerNames[lw]} wins the round`; col = pc(lw); }
        }
        if (big) {
            roundRect(ctx, 40, H / 2 - 70, W - 80, small ? 140 : 100, 22, colors.card, colors.ink, 3);
            text(ctx, view, big, W / 2, H / 2 - (small ? 18 : 0), { size: big.length > 16 ? 38 : 54, weight: 900, color: col });
            if (small) text(ctx, view, small, W / 2, H / 2 + 38, { size: 22, weight: 700, color: colors.muted });
        }
    }
}
