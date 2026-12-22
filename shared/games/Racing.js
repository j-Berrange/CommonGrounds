// Top-down racing (realtime). Server simulates both cars at 60 Hz with a simple arcade model
// (forward speed + lateral slip that decays, steering scaled by speed, drag, strong off-track
// drag, circle-vs-circle bumping). Gates (shared/games/racing/tracks.js) must be crossed in order;
// gate 0 is the line. 3 laps; first across the line after lap 3 wins.
//
// Snapshot (flat, ~170 B): x0,y0,v0, x1,y1,v1 (interpolated), h0,h1 (heading, NOT interpolated:
// the client eases it with a shortest-angle blend), l = [lap0, lap1], p = [progress0, progress1]
// (laps * gates + gates passed + fraction toward the next gate).

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';
import { buildTrack, TRACKS } from './racing/tracks.js';

const LAPS = 3;
const CAR_R = 17;
const ACC = 540, BRAKE = 820, REV_MAX = 120, DRAG = 1.3, DRAG_OFF = 4.6;
const TURN = 2.5;                  // rad/s at full steering
const GRIP_ON = 7, GRIP_OFF = 3;   // lateral velocity decay (1/s)
const MAX_V = ACC / DRAG;
const TAU = Math.PI * 2;

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const wrap = (a) => { a %= TAU; if (a > Math.PI) a -= TAU; else if (a < -Math.PI) a += TAU; return a; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function segCross(ax, ay, bx, by, cx, cy, dx, dy) {
    const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
    if (Math.abs(d) < 1e-9) return false;
    const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d;
    const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

export class Racing extends Minigame {
    static meta = {
        id: 'racing',
        title: 'Racing',
        goal: 'Race 3 laps and pass every checkpoint in order. First across the line wins.',
        kind: 'realtime',
        maxDurationMs: 240000,
        howTo: {
            touch: 'Hold Gas, steer with the arrows and Brake for corners. Stay on the track and pass the gates in order.',
            keys: 'W / Up = gas, S / Down = brake, A D / Left Right = steer. Stay on the track.'
        },
        controls: [
            { type: 'button', id: 'left', label: '◀', keys: ['ArrowLeft', 'KeyA'] },
            { type: 'button', id: 'right', label: '▶', keys: ['ArrowRight', 'KeyD'] },
            { type: 'button', id: 'gas', label: 'Gas', keys: ['ArrowUp', 'KeyW'] },
            { type: 'button', id: 'brake', label: 'Brake', keys: ['ArrowDown', 'KeyS'] }
        ],
        twoEnded: false,
        assets: [],
        sounds: ['car-engine', 'car-bump', 'lap'],
        enabled: true,
        interpolate: ['x0', 'y0', 'v0', 'x1', 'y1', 'v1'],
        predict: true
    };

    static pickExtra(rng) {
        return { trackId: rng.int(0, TRACKS.length - 1) };
    }

    init() {
        const id = Number.isInteger(this.extra.trackId) ? this.extra.trackId : 0;
        this.track = buildTrack(id);
        const T = this.track;
        this.cars = [0, 1].map(i => ({ x: T.grid[i].x, y: T.grid[i].y, h: T.heading, vx: 0, vy: 0 }));
        this.inp = [{ left: false, right: false, gas: false, brake: false }, { left: false, right: false, gas: false, brake: false }];
        this.lap = [0, 0];
        this.next = [1, 1];
        this.passed = [0, 0];
        this.prog = [0, 0];
        this.near = [0, 0];
        this.winner = null;
        this.sp = [0, 0];                       // forward speeds (for snapshot)
        for (let i = 0; i < 2; i++) this.updateNear(i);
    }

    // ---------------------------------------------------------------- shared geometry
    /** nearest centre-line index (windowed around the hint, global when far), and distance */
    nearest(x, y, hint) {
        const { pts, n } = this.track;
        let best = -1, bd = 1e18;
        const scan = (from, to) => {
            for (let k = from; k <= to; k++) {
                const i = ((k % n) + n) % n;
                const d = (pts[i].x - x) ** 2 + (pts[i].y - y) ** 2;
                if (d < bd) { bd = d; best = i; }
            }
        };
        scan(hint - 25, hint + 25);
        if (bd > (this.track.width * 0.6) ** 2) scan(0, n - 1);
        return { i: best, d: Math.sqrt(bd) };
    }

    updateNear(i) {
        const c = this.cars[i];
        const r = this.nearest(c.x, c.y, this.near[i]);
        this.near[i] = r.i;
        return r.d;
    }

    // ---------------------------------------------------------------- car model (both sides)
    stepCar(c, inp, dt, onTrack) {
        let hx = Math.cos(c.h), hy = Math.sin(c.h);
        let s = c.vx * hx + c.vy * hy;
        let lx = c.vx - s * hx, ly = c.vy - s * hy;
        const steer = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const lowSpeed = clamp(Math.abs(s) / 130, 0, 1);
        c.h = wrap(c.h + steer * TURN * lowSpeed * (1 - 0.3 * Math.min(1, Math.abs(s) / MAX_V)) * (s >= -5 ? 1 : -1) * dt);
        const drag = onTrack ? DRAG : DRAG_OFF;
        let a = -drag * s;
        if (inp.gas) a += ACC;
        if (inp.brake) a -= s > 8 ? BRAKE : 260;
        s += a * dt;
        if (s < -REV_MAX) s = -REV_MAX;
        const decay = Math.exp(-(onTrack ? GRIP_ON : GRIP_OFF) * dt);
        lx *= decay; ly *= decay;
        hx = Math.cos(c.h); hy = Math.sin(c.h);
        c.vx = hx * s + lx; c.vy = hy * s + ly;
        c.x += c.vx * dt; c.y += c.vy * dt;
        return s;
    }

    // ---------------------------------------------------------------- server
    onInput(playerIndex, input) {
        if (!input || typeof input.id !== 'string') return;
        const id = input.id;
        if (id !== 'left' && id !== 'right' && id !== 'gas' && id !== 'brake') return;
        const down = input.down === true;
        if (!this.sim) return;
        if (playerIndex !== 0 && playerIndex !== 1) return;
        this.inp[playerIndex][id] = down;
    }

    step(dtMs) {
        if (!this.sim || this.winner !== null) return;
        const dt = Math.min(0.05, dtMs / 1000);
        const T = this.track;
        const prev = this.cars.map(c => ({ x: c.x, y: c.y }));
        for (let i = 0; i < 2; i++) {
            const c = this.cars[i];
            const onTrack = this.updateNear(i) <= T.width / 2;
            this.sp[i] = this.stepCar(c, this.inp[i], dt, onTrack);
        }
        // car-car collision
        const a = this.cars[0], b = this.cars[1];
        let dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < CAR_R * 2) {
            if (d < 1e-6) { dx = 1; dy = 0; } else { dx /= d; dy /= d; }
            const push = (CAR_R * 2 - d) / 2;
            a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
            const rel = (a.vx - b.vx) * dx + (a.vy - b.vy) * dy;
            if (rel > 0) {
                const imp = rel * 0.7;
                a.vx -= imp * dx; a.vy -= imp * dy; b.vx += imp * dx; b.vy += imp * dy;
            }
        }
        // gates
        for (let i = 0; i < 2; i++) {
            const c = this.cars[i];
            const g = T.gates[this.next[i]];
            if (this.winner !== null) break;
            if (!segCross(prev[i].x, prev[i].y, c.x, c.y, g.ax, g.ay, g.bx, g.by)) continue;
            if ((c.x - prev[i].x) * Math.cos(g.h) + (c.y - prev[i].y) * Math.sin(g.h) <= 0) continue;
            if (this.next[i] === 0) {
                this.lap[i] += 1;
                this.passed[i] = 0;
                this.next[i] = 1;
                if (this.lap[i] >= LAPS) { this.winner = i; }
            } else {
                this.passed[i] += 1;
                this.next[i] = (this.next[i] + 1) % T.gates.length;
            }
        }
        for (let i = 0; i < 2; i++) this.prog[i] = this.progressOf(i);
        this.scores = [this.lap[0], this.lap[1]];
    }

    progressOf(i) {
        const T = this.track, N = T.gates.length;
        const c = this.cars[i];
        const g = T.gates[this.next[i]];
        const pg = T.gates[(this.next[i] + N - 1) % N];
        const D = Math.hypot(g.x - pg.x, g.y - pg.y) || 1;
        const frac = clamp(1 - Math.hypot(g.x - c.x, g.y - c.y) / D, 0, 0.99);
        return this.lap[i] * N + this.passed[i] + frac;
    }

    getSnapshot() {
        const [a, b] = this.cars;
        return {
            x0: r1(a.x), y0: r1(a.y), v0: Math.round(this.sp[0]), h0: r2(a.h),
            x1: r1(b.x), y1: r1(b.y), v1: Math.round(this.sp[1]), h1: r2(b.h),
            l: this.lap.slice(), p: [r2(this.prog[0]), r2(this.prog[1])], w: this.winner === null ? -1 : this.winner
        };
    }

    isFinished() {
        return this.winner === null ? null : { winner: this.winner, reason: 'win' };
    }

    onTimeUp(final) {
        const p0 = this.progressOf(0), p1 = this.progressOf(1);
        if (Math.abs(p0 - p1) > 1e-6) return { winner: p1 > p0 ? 1 : 0 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getHud() {
        const l = this.lap, p = this.prog;
        const N = this.track ? this.track.gates.length : 1;
        const me = this.playerIndex;
        if (me === 0 || me === 1) {
            const lap = Math.min(LAPS, l[me] + 1);
            const pos = (p[me] >= p[1 - me]) ? 1 : 2;
            return `Lap ${lap}/${LAPS} · P${pos}`;
        }
        const lead = p[1] > p[0] ? 1 : 0;
        return `Lap ${Math.min(LAPS, l[lead] + 1)}/${LAPS}`;
    }

    // ---------------------------------------------------------------- client
    getState() {
        const r3 = (v) => Math.round(v * 1000) / 1000;
        const bits = (q) => (q.left ? 1 : 0) | (q.right ? 2 : 0) | (q.gas ? 4 : 0) | (q.brake ? 8 : 0);
        return {
            c: this.cars.map(c => [r2(c.x), r2(c.y), r3(c.h), r2(c.vx), r2(c.vy)]),
            sp: this.sp.map(v => r2(v)),
            i: this.inp.map(bits),
            l: this.lap.slice(), n: this.next.slice(), pa: this.passed.slice(), nr: this.near.slice(),
            w: this.winner === null ? -1 : this.winner
        };
    }

    setState(s) {
        if (!s || !Array.isArray(s.c) || !this.track) return;
        for (let i = 0; i < 2; i++) {
            const c = this.cars[i], q = s.c[i];
            c.x = q[0]; c.y = q[1]; c.h = q[2]; c.vx = q[3]; c.vy = q[4];
            this.sp[i] = s.sp[i];
            const b = s.i[i];
            this.inp[i] = { left: !!(b & 1), right: !!(b & 2), gas: !!(b & 4), brake: !!(b & 8) };
            this.lap[i] = s.l[i]; this.next[i] = s.n[i]; this.passed[i] = s.pa[i]; this.near[i] = s.nr[i];
        }
        this.winner = s.w >= 0 ? s.w : null;
        for (let i = 0; i < 2; i++) this.prog[i] = this.progressOf(i);
        this.scores = [this.lap[0], this.lap[1]];
    }

    visualState() {
        return { c0: [this.cars[0].x, this.cars[0].y, this.cars[0].h], c1: [this.cars[1].x, this.cars[1].y, this.cars[1].h] };
    }
    soundEvents(a, b, me) {
        const ev = [];
        if (b.l[me] > a.l[me] && b.l[me] < LAPS) ev.push({ s: 'lap', k: 'c' + me, gap: 1000 });
        const p = b.c[0], q = b.c[1];
        if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 2 * CAR_R + 6) {
            const dv = [0, 1].map(i => Math.hypot(b.c[i][3] - a.c[i][3], b.c[i][4] - a.c[i][4]));
            if (Math.min(dv[0], dv[1]) > 25) ev.push({ s: 'car-bump', k: 'c' + (1 - me), vol: Math.min(1, 0.3 + Math.min(dv[0], dv[1]) / 250), jitter: 0.06, gap: 250 });
        }
        return ev;
    }
    /** Your own engine: higher and a little louder with speed. */
    soundFrame(me) {
        if (this.winner !== null) return;
        const f = Math.min(1, Math.abs(this.sp[me]) / MAX_V);
        this.sfxLoop('car-engine', { vol: 0.35 + 0.4 * f, rate: 0.7 + 0.7 * f });
    }
    ownKeys(me) { return ['c' + me]; }
    /** The other car in the server's past unless it is close to yours (so bumps line up). */
    timeWeights(vs, me) {
        const o = 1 - me, a = vs['c' + me], b = vs['c' + o];
        return { ['c' + o]: Minigame.nearW(Math.hypot(a[0] - b[0], a[1] - b[1]), 2 * CAR_R + 20, 2 * CAR_R + 140) };
    }

    applySnapshot(s) {
        if (this.sim) return;
        if (!s || typeof s.x0 !== 'number') return;
        this.cars[0].x = s.x0; this.cars[0].y = s.y0; this.cars[1].x = s.x1; this.cars[1].y = s.y1;
        this.cars[0].h = s.h0; this.cars[1].h = s.h1;
        this.sp[0] = s.v0; this.sp[1] = s.v1;
        this.lap = s.l.slice(); this.prog = s.p.slice();
        this.winner = s.w >= 0 ? s.w : null;
        this.scores = [this.lap[0], this.lap[1]];
    }

    render(ctx, view) {
        const { width: W, height: H, colors: C } = view;
        const me = view.playerIndex ?? 0, other = 1 - me;
        const T = this.track;
        if (!T) {
            ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
            text(ctx, view, 'Get ready…', W / 2, H / 2, { size: 40, color: C.muted });
            return;
        }
        const mv = this.vis('c' + me, this.cars[me].x, this.cars[me].y, this.cars[me].h);
        const ov = this.vis('c' + other, this.cars[other].x, this.cars[other].y, this.cars[other].h);
        const myC = { x: mv[0], y: mv[1], h: mv[2] };
        const oth = { x: ov[0], y: ov[1], h: ov[2] };
        const P = { x: myC.x, y: myC.y, vx: this.cars[me].vx, vy: this.cars[me].vy };

        ctx.fillStyle = C.panel; ctx.fillRect(0, 0, W, H);

        // ---- world (camera eases after own car, heading up): position ~90 ms behind, turn ~150 ms
        const t = Number(view.serverNow) || 0;
        let cam = this._cam;
        if (!cam || t - cam.t > 500 || t < cam.t || Math.hypot(myC.x - cam.x, myC.y - cam.y) > 200) {
            cam = this._cam = { x: myC.x, y: myC.y, h: myC.h, t };
        } else if (t > cam.t) {
            const dt = t - cam.t;
            const kp = 1 - Math.exp(-dt / 90), kh = 1 - Math.exp(-dt / 150);
            cam.x += (myC.x - cam.x) * kp;
            cam.y += (myC.y - cam.y) * kp;
            cam.h += Math.atan2(Math.sin(myC.h - cam.h), Math.cos(myC.h - cam.h)) * kh;
            cam.t = t;
        }
        ctx.save();
        ctx.translate(W / 2, H * 0.68);
        ctx.rotate(-cam.h - Math.PI / 2);
        ctx.translate(-cam.x, -cam.y);

        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        const path = () => {
            ctx.beginPath();
            ctx.moveTo(T.pts[0].x, T.pts[0].y);
            for (let i = 1; i < T.n; i++) ctx.lineTo(T.pts[i].x, T.pts[i].y);
            ctx.closePath();
        };
        path(); ctx.strokeStyle = C.card; ctx.lineWidth = T.width + 14; ctx.stroke();
        path(); ctx.strokeStyle = C.ink; ctx.lineWidth = T.width; ctx.stroke();
        ctx.lineCap = 'butt';
        // dashed centre line
        path(); ctx.strokeStyle = C.muted; ctx.lineWidth = 3; ctx.setLineDash([22, 30]); ctx.stroke(); ctx.setLineDash([]);
        // start / finish line (checker)
        const g0 = T.gates[0];
        const fx = Math.cos(g0.h), fy = Math.sin(g0.h), nx = -fy, ny = fx;
        const cells = 10, half = T.width / 2;
        for (let k = 0; k < cells; k++) for (let r = 0; r < 2; r++) {
            const u = -half + (k + 0.5) * (T.width / cells), v = (r - 0.5) * 12;
            ctx.fillStyle = (k + r) % 2 ? C.ink : C.card;
            ctx.save(); ctx.translate(g0.x + nx * u + fx * v, g0.y + ny * u + fy * v); ctx.rotate(g0.h);
            ctx.fillRect(-6, -(T.width / cells) / 2, 12, T.width / cells); ctx.restore();
        }
        // next gate hint
        const nextIdx = this.nextGateFor(me);
        if (nextIdx > 0) {
            const g = T.gates[nextIdx];
            ctx.strokeStyle = C.accent; ctx.lineWidth = 6; ctx.globalAlpha = 0.9;
            ctx.beginPath(); ctx.moveTo(g.ax * 0.5 + g.x * 0.5, g.ay * 0.5 + g.y * 0.5); ctx.lineTo(g.bx * 0.5 + g.x * 0.5, g.by * 0.5 + g.y * 0.5); ctx.stroke();
            ctx.globalAlpha = 1;
        }
        // cars
        this.drawCar(ctx, oth.x, oth.y, oth.h, other === 0 ? C.p1 : C.p2, C);
        this.drawCar(ctx, myC.x, myC.y, myC.h, me === 0 ? C.p1 : C.p2, C);
        ctx.restore();

        // ---- HUD
        const lapNow = Math.min(LAPS, this.lap[me] + 1);
        const pos = this.prog[me] >= this.prog[other] ? 1 : 2;
        roundRect(ctx, 12, 12, 150, 92, 18, C.card, C.ink, 2);
        text(ctx, view, `Lap ${lapNow}/${LAPS}`, 87, 40, { size: 26, color: C.ink });
        text(ctx, view, `P${pos}`, 87, 78, { size: 38, weight: 900, color: pos === 1 ? C.p1 : C.muted });
        this.drawMinimap(ctx, view, P, me, other, oth);
        const spd = Math.round(Math.hypot(P.vx, P.vy) / 4);
        text(ctx, view, `${spd} km/h`, W / 2, H - 20, { size: 22, weight: 800, color: C.muted });
        if (this.winner !== null) {
            text(ctx, view, this.winner === me ? 'You win!' : `${this.playerNames[this.winner]} wins`, W / 2, 200, { size: 48, weight: 900, color: C.ink });
        } else if (this.elapsedMs <= 0) {
            text(ctx, view, 'Get ready…', W / 2, 200, { size: 40, weight: 900, color: C.ink });
        }
    }

    nextGateFor(i) {
        // client estimate from progress: passed gates this lap + 1
        const N = this.track.gates.length;
        const passed = Math.floor(this.prog[i] - this.lap[i] * N + 1e-6);
        return (passed + 1) % N;
    }

    drawCar(ctx, x, y, h, color, C) {
        ctx.save(); ctx.translate(x, y); ctx.rotate(h);
        roundRect(ctx, -22, -12, 44, 24, 8, color, C.ink, 3);
        roundRect(ctx, -2, -8, 12, 16, 4, C.card);     // windscreen
        ctx.restore();
    }

    drawMinimap(ctx, view, P, me, other, o) {
        const { width: W, colors: C } = view;
        const T = this.track, B = T.bounds;
        const box = 150, pad = 12, bx = W - box - 12, by = 12;
        roundRect(ctx, bx, by, box, box, 18, C.card, C.ink, 2);
        const sc = Math.min((box - pad * 2) / (B.maxX - B.minX), (box - pad * 2) / (B.maxY - B.minY));
        const ox = bx + box / 2 - ((B.minX + B.maxX) / 2) * sc, oy = by + box / 2 - ((B.minY + B.maxY) / 2) * sc;
        ctx.beginPath();
        for (let i = 0; i < T.n; i++) { const X = ox + T.pts[i].x * sc, Y = oy + T.pts[i].y * sc; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }
        ctx.closePath();
        ctx.strokeStyle = C.muted; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.stroke();
        const g0 = T.gates[0];
        circle(ctx, ox + g0.x * sc, oy + g0.y * sc, 3, C.ink);
        circle(ctx, ox + o.x * sc, oy + o.y * sc, 5, other === 0 ? C.p1 : C.p2, C.ink, 1.5);
        circle(ctx, ox + P.x * sc, oy + P.y * sc, 6.5, me === 0 ? C.p1 : C.p2, C.ink, 2);
    }

    // ---------------------------------------------------------------- bot
    botInput(pi, rng) {
        const T = this.track;
        const c = this.cars[pi];
        const s = this.sp[pi];
        const idx = this.near[pi];
        const ahead = Math.round((60 + Math.max(0, s) * 0.5) / T.step);
        const tp = T.pts[(idx + ahead) % T.n];
        const diff = wrap(Math.atan2(tp.y - c.y, tp.x - c.x) - c.h);
        if (!this._botBias) this._botBias = [rng.range(-0.03, 0.03), rng.range(-0.03, 0.03)];
        const d = diff + this._botBias[pi];
        const want = {
            left: d < -0.05,
            right: d > 0.05,
            gas: Math.abs(d) < 1.0 || s < 140,
            brake: Math.abs(d) > 0.75 && s > 240
        };
        const have = this.inp[pi];
        for (const k of ['gas', 'left', 'right', 'brake']) {
            if (want[k] !== have[k]) return { id: k, down: want[k] };
        }
        return false;
    }
}
