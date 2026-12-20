// Ping pong, top-down (realtime). Portrait table, player 0 (blue) at the BOTTOM, player 1 (red) at the TOP.
// Custom physics: the ball has a simulated height z (gravity), so it can bounce on the table.
//   - After a hit the ball must land (z reaches 0) on the far half of the table, else it is a fault.
//   - After that first bounce the receiver must hit it before it lands again (second bounce / floor = point).
//   - The paddle's forward speed at contact decides how deep the ball lands (too hard = out),
//     its sideways speed adds a curve (spin) for that flight.
// Serve switches every 2 points. First to 7. 3 min cap: higher score; tie -> next point wins; final tie: rng.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';
import { clamp } from './util/vec.js';

const W = 540, H = 960;
const TX0 = 60, TX1 = 480, TY0 = 120, TY1 = 840, NET_Y = 480, HALF = 360;
const PADDLE_R = 36, BALL_R = 13;
const HIT_Z = 85;               // paddle reaches a ball up to this height
const G = 1800;                 // gravity, px/s^2
const NET_H = 14;
const PADDLE_MAX = 2000;        // px/s
const PADDLE_GAIN = 16;         // speed = dist * gain (smooth follow)
const POINTS_TO_WIN = 7;
const POINT_PAUSE_MS = 1400;
const SERVE_AUTO_MS = 3000;
const OVERTIME_MS = 90000;
const SPIN_ACC = 450;           // px/s^2 at full spin
const ZONES = [
    { x0: 24, x1: W - 24, y0: 565, y1: 930 },   // player 0 (bottom)
    { x0: 24, x1: W - 24, y0: 30, y1: 395 }     // player 1 (top)
];
const HOME = [{ x: W / 2, y: 800 }, { x: W / 2, y: 160 }];
const SERVE_SPOT = [{ x: W / 2, y: 690 }, { x: W / 2, y: 270 }];
const r1 = (v) => Math.round(v * 10) / 10;

/** Moves a ball one step (no rules). */
function advance(b, dt) {
    b.x += b.vx * dt + 0.5 * b.ax * dt * dt;
    b.vx += b.ax * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt - 0.5 * G * dt * dt;
    b.vz -= G * dt;
}
const onTable = (x, y) => x >= TX0 && x <= TX1 && y >= TY0 && y <= TY1;

export class PingPong extends Minigame {
    static meta = {
        id: 'pingPong',
        title: 'Ping Pong',
        goal: 'Return the ball so it bounces on the far side of the table. First to 7 points.',
        kind: 'realtime',
        maxDurationMs: 180000,
        howTo: { touch: 'Drag your paddle. Swing forward through the ball: harder swing = deeper shot, sideways swipe = curve.', keys: 'Move the mouse to steer your paddle. Swing through the ball; a harder swing sends it deeper, a sideways swing curves it.' },
        controls: [{ type: 'pointer', id: 'aim' }],
        twoEnded: true,
        assets: [],
        enabled: true,
        interpolate: ['ball', 'pads'],
        predict: true
    };

    init() {
        // same seed on both sides -> same first server; also restored by setState
        this.firstServer = this.rng() < 0.5 ? 0 : 1;
        this.server = this.firstServer;
        this.overtime = false;
        this.state = 'serve';            // serve | rally | point
        this.untilMs = 0;                // point: pause end; serve: auto-serve time
        this.msg = null;                 // { w, why } after a point
        this.ball = { x: 0, y: 0, z: 30, vx: 0, vy: 0, vz: 0, ax: 0, bounces: 0 };
        this.pads = [
            { x: HOME[0].x, y: HOME[0].y, vx: 0, vy: 0 },
            { x: HOME[1].x, y: HOME[1].y, vx: 0, vy: 0 }
        ];
        this.targets = [{ x: HOME[0].x, y: HOME[0].y }, { x: HOME[1].x, y: HOME[1].y }];
        this.lastHitter = -1;
        this.hitCount = 0;
        if (this.sim) this.setupServe(0);
        else this.setBallToServe();
    }

    /** Deterministic 0..1 value from the game state (the rng would drift between client and server). */
    pseudo() {
        const v = Math.sin(this.hitCount * 12.9898 + this.scores[0] * 78.233 + this.scores[1] * 37.719 + (Number(this.seed) || 0) * 0.001) * 43758.5453;
        return v - Math.floor(v);
    }

    setBallToServe() {
        const s = SERVE_SPOT[this.server];
        Object.assign(this.ball, { x: s.x, y: s.y, z: 30, vx: 0, vy: 0, vz: 0, ax: 0, bounces: 0 });
    }

    setupServe(at) {
        this.server = (Math.floor((this.scores[0] + this.scores[1]) / 2) % 2 === 0) ? this.firstServer : 1 - this.firstServer;
        this.state = 'serve';
        this.untilMs = at + SERVE_AUTO_MS;
        this.lastHitter = -1;
        this.setBallToServe();
    }

    // ---------------------------------------------------------------- input
    onInput(playerIndex, input) {
        if (!input || input.id !== 'aim') return;
        if (playerIndex !== 0 && playerIndex !== 1) return;
        const x = Number(input.x), y = Number(input.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const z = ZONES[playerIndex];
        const c = { x: clamp(x, z.x0, z.x1), y: clamp(y, z.y0, z.y1) };
        if (this.sim) this.targets[playerIndex] = c;
    }

    // ---------------------------------------------------------------- simulation (server and predicting client)
    step(dtMs) {
        if (!this.sim) return;
        const dt = dtMs / 1000;
        // paddles follow their targets (smooth, speed capped), velocity measured from real movement
        for (let p = 0; p < 2; p++) {
            const pad = this.pads[p], t = this.targets[p];
            const dx = t.x - pad.x, dy = t.y - pad.y, d = Math.hypot(dx, dy);
            const sp = Math.min(PADDLE_MAX, d * PADDLE_GAIN);
            const move = Math.min(d, sp * dt);
            const nx = d > 1e-6 ? pad.x + dx / d * move : pad.x;
            const ny = d > 1e-6 ? pad.y + dy / d * move : pad.y;
            pad.vx = pad.vx * 0.4 + ((nx - pad.x) / dt) * 0.6;
            pad.vy = pad.vy * 0.4 + ((ny - pad.y) / dt) * 0.6;
            pad.x = nx; pad.y = ny;
        }

        if (this.state === 'point') {
            if (this.elapsedMs >= this.untilMs) this.setupServe(this.elapsedMs);
            return;
        }
        const b = this.ball;
        if (this.state === 'serve') {
            if (this.tryHit(this.server)) return;
            if (this.elapsedMs >= this.untilMs) this.hit(this.server, null);   // auto serve
            return;
        }

        // rally
        const prevY = b.y;
        advance(b, dt);
        // net
        if (b.bounces === 0 && ((prevY - NET_Y) * (b.y - NET_Y) < 0) && b.z < NET_H) {
            return this.point(1 - this.lastHitter, 'Net');
        }
        if (b.z <= 0 && b.vz < 0) { b.z = 0; this.land(); if (this.state !== 'rally') return; }
        // receiver's return
        const rec = 1 - this.lastHitter;
        if (b.bounces >= 1) this.tryHit(rec);
        if (Math.abs(b.x) > 3000 || Math.abs(b.y) > 3000) this.point(this.lastHitter, 'Missed');
    }

    tryHit(p) {
        const b = this.ball, pad = this.pads[p];
        if (b.z > HIT_Z) return false;
        if (Math.hypot(b.x - pad.x, b.y - pad.y) > PADDLE_R + BALL_R + 4) return false;
        this.hit(p, pad);
        return true;
    }

    /** pad = null -> automatic serve. */
    hit(p, pad) {
        const b = this.ball;
        const dirY = p === 0 ? -1 : 1;
        let fwd, vx, spin;
        if (pad) {
            fwd = Math.max(0, pad.vy * dirY);
            vx = clamp((b.x - pad.x) * 4 + pad.vx * 0.12, -300, 300);
            spin = clamp(pad.vx / 900, -1.2, 1.2);
        } else {
            fwd = 350; vx = (this.pseudo() * 2 - 1) * 120; spin = 0;
        }
        const d = clamp(0.25 + fwd / 2400, 0.2, 1.3);
        const yLand = NET_Y + dirY * d * HALF;
        const vyAbs = 380 + 420 * Math.min(d, 1.1);
        const dist = Math.max(40, Math.abs(yLand - b.y));
        const T = Math.max(0.25, dist / vyAbs);
        b.vy = dirY * dist / T;
        b.vx = vx;
        b.vz = (G * T * T / 2 - b.z) / T;
        b.ax = spin * SPIN_ACC;
        b.bounces = 0;
        this.lastHitter = p;
        this.hitCount += 1;
        this.state = 'rally';
    }

    land() {
        const b = this.ball, p = this.lastHitter;
        if (b.bounces >= 1) return this.point(p, 'Missed');          // second bounce: receiver failed
        if (!onTable(b.x, b.y)) return this.point(1 - p, 'Out');
        const side = b.y > NET_Y ? 0 : 1;
        if (side === p) return this.point(1 - p, 'Own side');
        b.bounces = 1;
        b.vz = -b.vz * 0.75;
        b.vy *= 0.8;
        b.vx *= 0.9;
    }

    point(winner, why) {
        this.scores[winner] += 1;
        this.state = 'point';
        this.msg = { w: winner, why };
        this.untilMs = this.elapsedMs + POINT_PAUSE_MS;
        this.ball.vx = this.ball.vy = this.ball.vz = this.ball.ax = 0;
    }

    isFinished() {
        const [a, b] = this.scores;
        if (a >= POINTS_TO_WIN || b >= POINTS_TO_WIN || (this.overtime && a !== b)) {
            return { winner: b > a ? 1 : 0, reason: 'win' };
        }
        return null;
    }

    onTimeUp(final) {
        const [a, b] = this.scores;
        if (a !== b) return { winner: b > a ? 1 : 0 };
        if (!final) { this.overtime = true; return { overtimeMs: OVERTIME_MS }; }
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getSnapshot() {
        const b = this.ball, p = this.pads;
        return {
            ball: [r1(b.x), r1(b.y), r1(Math.max(0, b.z))],
            pads: [r1(p[0].x), r1(p[0].y), r1(p[1].x), r1(p[1].y)],
            sc: this.scores.slice(),
            srv: this.server,
            st: this.state === 'serve' ? 0 : this.state === 'rally' ? 1 : 2,
            until: Math.round(this.untilMs),
            spin: Math.round(b.ax),
            msg: this.state === 'point' ? this.msg : null,
            ot: this.overtime ? 1 : 0
        };
    }

    // ---------------------------------------------------------------- prediction
    getState() {
        const b = this.ball;
        return {
            b: [r1(b.x), r1(b.y), r1(b.z), r1(b.vx), r1(b.vy), r1(b.vz), r1(b.ax), b.bounces],
            p: this.pads.map(p => [r1(p.x), r1(p.y), r1(p.vx), r1(p.vy)]),
            tg: this.targets.map(t => [r1(t.x), r1(t.y)]),
            sc: this.scores.slice(),
            fs: this.firstServer,
            srv: this.server,
            st: this.state,
            until: Math.round(this.untilMs),
            msg: this.msg ? { w: this.msg.w, why: this.msg.why } : null,
            lh: this.lastHitter,
            hc: this.hitCount,
            ot: this.overtime ? 1 : 0
        };
    }

    setState(s) {
        if (!s || !Array.isArray(s.b)) return;
        const b = this.ball;
        [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.ax, b.bounces] = s.b;
        for (let p = 0; p < 2; p++) {
            const a = s.p[p];
            this.pads[p] = { x: a[0], y: a[1], vx: a[2], vy: a[3] };
            this.targets[p] = { x: s.tg[p][0], y: s.tg[p][1] };
        }
        this.scores = s.sc.slice();
        this.firstServer = s.fs;
        this.server = s.srv;
        this.state = s.st;
        this.untilMs = s.until;
        this.msg = s.msg ? { w: s.msg.w, why: s.msg.why } : null;
        this.lastHitter = s.lh;
        this.hitCount = s.hc;
        this.overtime = !!s.ot;
    }

    visualState() {
        const b = this.ball, p = this.pads;
        return { ball: [b.x, b.y], p0: [p[0].x, p[0].y], p1: [p[1].x, p[1].y] };
    }
    ownKeys(me) { return ['p' + me]; }
    /** The ball jumps to the serve spot when the point pause ends, not when the score changes. */
    resetMark() { return (this.scores[0] + this.scores[1]) * 2 + (this.state === 'point' ? 1 : 0); }
    /** The opponent's paddle in the server's past; the ball in the past near it and predicted near you. */
    timeWeights(vs, me) {
        const o = 1 - me, B = vs.ball, a = vs['p' + me], b = vs['p' + o];
        const dMe = Math.hypot(B[0] - a[0], B[1] - a[1]), dOpp = Math.hypot(B[0] - b[0], B[1] - b[1]);
        return { ['p' + o]: 0, ball: Minigame.sideW(dMe, dOpp, 500) };
    }

    // ---------------------------------------------------------------- client
    applySnapshot(s) {
        if (!s) return;
        if (Array.isArray(s.ball)) { this.ball.x = s.ball[0]; this.ball.y = s.ball[1]; this.ball.z = s.ball[2]; }
        this.ball.ax = s.spin || 0;
        if (Array.isArray(s.pads) && s.pads.length >= 4) {
            this.pads[0].x = s.pads[0]; this.pads[0].y = s.pads[1];
            this.pads[1].x = s.pads[2]; this.pads[1].y = s.pads[3];
        }
        if (Array.isArray(s.sc)) this.scores = s.sc;
        this.server = s.srv ?? 0;
        this.state = s.st === 0 ? 'serve' : s.st === 1 ? 'rally' : 'point';
        this.untilMs = s.until || 0;
        this.msg = s.msg || null;
        this.overtime = !!s.ot;
    }

    getHud() {
        return this.overtime ? 'Next point wins' : null;
    }

    // ---------------------------------------------------------------- bot
    /** Where and when (seconds) the ball can be hit by player p, simulated ahead. */
    predict(p) {
        const b = { ...this.ball };
        const dt = 1 / 60;
        let t = 0;
        for (let i = 0; i < 150; i++) {
            advance(b, dt); t += dt;
            if (b.z <= 0 && b.vz < 0) {
                b.z = 0;
                if (b.bounces >= 1) break;
                b.bounces = 1; b.vz = -b.vz * 0.75; b.vy *= 0.8; b.vx *= 0.9;
            }
            if (b.bounces >= 1 && b.z <= 60 && b.vz <= 0) {
                const z = ZONES[p];
                if (b.y >= z.y0 && b.y <= z.y1) return { x: b.x, y: b.y, t };
            }
        }
        return { x: b.x, y: b.y, t };
    }

    botInput(p, rng) {
        if (!this._bot) this._bot = [{ swing: 0, until: -1, aim: 0 }, { swing: 0, until: -1, aim: 0 }];
        const st = this._bot[p];
        const dirY = p === 0 ? -1 : 1;
        const z = ZONES[p];
        const pad = this.pads[p];
        let tx, ty;
        const mineToHit = (this.state === 'serve' && this.server === p) ||
            (this.state === 'rally' && this.lastHitter === 1 - p);
        if (this.state === 'serve' && this.server === p) {
            const s = SERVE_SPOT[p];
            const behind = (pad.y - s.y) * -dirY > 20 && Math.abs(pad.x - s.x) < 40;
            if (behind) { tx = s.x; ty = s.y + dirY * 20; } else { tx = s.x; ty = s.y - dirY * 70; }
            if (behind && this.elapsedMs > st.until) { st.swing = rng.range(8, 40); st.until = this.elapsedMs + 2000; }
        } else if (mineToHit) {
            if (st.hc !== this.hitCount) { st.hc = this.hitCount; st.miss = rng.chance(0.16); st.aim = rng.range(-60, 60); st.swing = rng.range(-5, 55); st.until = this.elapsedMs + 700; }
            if (st.miss) return { id: 'aim', x: clamp(this.ball.x, z.x0, z.x1) + 140, y: HOME[p].y, down: true };
            const c = this.predict(p);
            if (c.t > 0.28) { tx = c.x + st.aim; ty = c.y - dirY * 55; }
            else { tx = c.x + st.aim; ty = c.y + dirY * st.swing; }
        } else {
            tx = clamp(this.ball.x, 120, W - 120) * 0.5 + W / 4;
            ty = HOME[p].y;
        }
        return { id: 'aim', x: clamp(tx, z.x0, z.x1), y: clamp(ty, z.y0, z.y1), down: true };
    }

    // ---------------------------------------------------------------- render
    render(ctx, view) {
        const { colors } = view;
        const me = view.playerIndex ?? 0, other = 1 - me;
        const up = view.flipped ? 1 : -1;     // screen-up in canonical coordinates

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);
        // paddle zones (own zone slightly tinted)
        const zone = (p, tint) => {
            const z = ZONES[p];
            ctx.save();
            ctx.globalAlpha = tint;
            roundRect(ctx, z.x0 - 8, z.y0 - PADDLE_R, z.x1 - z.x0 + 16, z.y1 - z.y0 + PADDLE_R * 2, 28, p === 0 ? colors.p1 : colors.p2);
            ctx.restore();
        };
        zone(me, 0.09);
        zone(other, 0.05);
        // table
        roundRect(ctx, TX0, TY0, TX1 - TX0, TY1 - TY0, 14, colors.card, colors.ink, 5);
        ctx.strokeStyle = colors.line; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(W / 2, TY0 + 8); ctx.lineTo(W / 2, TY1 - 8); ctx.stroke();
        ctx.strokeRect(TX0 + 10, TY0 + 10, TX1 - TX0 - 20, TY1 - TY0 - 20);
        // net
        ctx.fillStyle = colors.ink;
        ctx.fillRect(TX0 - 22, NET_Y - 3, TX1 - TX0 + 44, 6);
        circle(ctx, TX0 - 22, NET_Y, 7, colors.ink);
        circle(ctx, TX1 + 22, NET_Y, 7, colors.ink);

        // paddles
        const drawPad = (p, col) => {
            const [x, y] = this.vis('p' + p, this.pads[p].x, this.pads[p].y);
            circle(ctx, x, y, PADDLE_R, col, colors.ink, 4);
            circle(ctx, x, y, PADDLE_R * 0.4, null, colors.ink, 3);
        };
        drawPad(other, other === 0 ? colors.p1 : colors.p2);
        drawPad(me, me === 0 ? colors.p1 : colors.p2);

        // ball: shadow on the table, ball lifted by its height
        const b = this.ball;
        const [bx, by] = this.vis('ball', b.x, b.y);
        const z = Math.max(0, b.z);
        ctx.save();
        ctx.globalAlpha = 0.25;
        circle(ctx, bx, by, BALL_R * 0.95, colors.ink);
        ctx.restore();
        const rr = BALL_R * (1 + z / 260);
        circle(ctx, bx, by + up * z * 0.55, rr, colors.accent, colors.ink, 3);

        // banners
        let big = '', small = '', col = colors.ink;
        if (this.state === 'point' && this.msg) {
            big = this.msg.w === me ? 'Point!' : 'Point for ' + (this.playerNames[this.msg.w] || 'them');
            small = this.msg.why;
            col = this.msg.w === 0 ? colors.p1 : colors.p2;
        } else if (this.state === 'serve') {
            big = this.server === me ? 'Your serve' : (this.playerNames[this.server] || 'Opponent') + ' serves';
            small = this.server === me ? 'Hit the ball' : '';
            col = this.server === 0 ? colors.p1 : colors.p2;
        }
        if (big) {
            text(ctx, view, big, W / 2, NET_Y - up * 0 + (this.state === 'serve' ? 0 : 0) + 50, { size: 44, color: col });
            if (small) text(ctx, view, small, W / 2, NET_Y + 92, { size: 24, color: colors.muted });
        }
    }
}
