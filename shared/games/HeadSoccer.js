// Head soccer (realtime). Side view in the portrait arena: pitch in the lower part (ground at
// y = 760), a goal on each side (left goal = player 0 defends, right goal = player 1 defends).
// Big round heads with a small foot, one bouncy ball. First to 3 goals.
//
// Hand-written physics in px (no Rapier, which setState() cannot restore exactly): heads and ball
// are circles with velocity under gravity; ground, side walls, ceiling and crossbars are fixed.
// Heads (heavy, no spin) are steered from the held buttons; the ball (light, bouncy) is pushed by
// heads with an impulse by mass. 4 substeps per tick. Kick = a short foot swing that gives the ball
// a new velocity if it is near the foot. Predicted (meta.predict): the client runs this same
// simulation and is corrected by getState() from the server.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const W = 540, H = 960;
const GROUND = 760;
const HEAD_R = 40, BALL_R = 22, FOOT_R = 16;
const GOAL_W = 64, BAR_TOP = 606, BAR_BOTTOM = 618;     // goal mouth: x < GOAL_W, below the crossbar
const GOAL_LINE_X = 40;                                  // ball centre past this x = goal
const GRAVITY = 1500;                                    // px/s^2 (y down)
const HEAD_SPEED = 270, HEAD_ACCEL = 2250, HEAD_BRAKE = 1750, JUMP_V = 675, HEAD_MAX = 800;   // px/s
const BALL_MAX = 1200;
const HEAD_M = 6, BALL_M = 0.36;                         // masses (only their ratio matters)
const BALL_DAMP = 0.12;                                  // per second
const E_BALL = 0.85, E_HEAD = 0.5, E_HEADS = 0.25;       // restitution: ball / head against anything, head on head
const BOUNCE_MIN = 50;                                   // px/s: slower impacts do not bounce (rest on the ground)
const SUBSTEPS = 4;
const KICK_MS = 260, KICK_COOLDOWN_MS = 420;
const WINS_NEEDED = 3;
const COUNT_MS = 1000, GOAL_MS = 1600;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = (v) => Math.round(v * 10) / 10;

/** Keeps the circle b ({x, y, vx, vy}, radius r) on the side n . p >= c + r of a wall, bouncing with e. */
function wall(b, r, nx, ny, c, e) {
    const d = nx * b.x + ny * b.y - c;
    if (d >= r) return;
    b.x += nx * (r - d); b.y += ny * (r - d);
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) { const k = (vn > -BOUNCE_MIN ? 1 : 1 + e) * vn; b.vx -= k * nx; b.vy -= k * ny; }
}

/** Circle b against the box x0..x1, y0..y1 (a crossbar). */
function box(b, r, x0, y0, x1, y1, e) {
    const cx = clamp(b.x, x0, x1), cy = clamp(b.y, y0, y1);
    const dx = b.x - cx, dy = b.y - cy, d2 = dx * dx + dy * dy;
    if (d2 >= r * r) return;
    if (d2 < 1e-9) {                                     // centre inside the bar: out over the nearer face
        if (b.y < (y0 + y1) / 2) wall(b, r, 0, -1, -y0, e); else wall(b, r, 0, 1, y1, e);
        return;
    }
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
    wall(b, r, nx, ny, nx * cx + ny * cy, e);
}

/** Two moving circles a, b (radii ra, rb, masses ma, mb): separate them and exchange an impulse. */
function pair(a, ra, ma, b, rb, mb, e) {
    let nx = b.x - a.x, ny = b.y - a.y;
    const min = ra + rb, d2 = nx * nx + ny * ny;
    if (d2 >= min * min) return;
    let d = Math.sqrt(d2);
    if (d < 1e-6) { nx = 0; ny = -1; d = 0; } else { nx /= d; ny /= d; }
    const wa = 1 / ma, wb = 1 / mb, ws = wa + wb, pen = min - d;
    a.x -= nx * pen * wa / ws; a.y -= ny * pen * wa / ws;
    b.x += nx * pen * wb / ws; b.y += ny * pen * wb / ws;
    const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;  // < 0 when they close in
    if (vn < 0) {
        const j = -(vn > -BOUNCE_MIN ? 1 : 1 + e) * vn / ws;
        a.vx -= j * wa * nx; a.vy -= j * wa * ny;
        b.vx += j * wb * nx; b.vy += j * wb * ny;
    }
}

/** Where the foot is for a given facing and swing amount (0..1). Shared by the sim and drawing. */
function footPos(hx, hy, facing, swing) {
    return { x: hx + facing * (HEAD_R * 0.8 + 8 + 20 * swing), y: hy + HEAD_R * 0.62 - 12 * swing };
}

export class HeadSoccer extends Minigame {
    static meta = {
        id: 'headSoccer',
        title: 'Head Soccer',
        goal: 'Knock the ball into the other goal. First to 3 goals wins.',
        kind: 'realtime',
        maxDurationMs: 90000,
        howTo: {
            touch: 'Use the left and right buttons to move, Jump to jump, Kick to kick the ball.',
            keys: 'A/D or arrows move, W or Up jumps, Space kicks.'
        },
        controls: [
            { type: 'button', id: 'left', label: '◀', keys: ['KeyA', 'ArrowLeft'] },
            { type: 'button', id: 'right', label: '▶', keys: ['KeyD', 'ArrowRight'] },
            { type: 'button', id: 'jump', label: 'Jump', keys: ['KeyW', 'ArrowUp'] },
            { type: 'button', id: 'kick', label: 'Kick', keys: ['Space'] }
        ],
        twoEnded: false,
        assets: [],
        sounds: ['ball-kick', 'ball-bounce', 'ball-post', 'jump', 'whistle', 'net', 'goal-cheer', 'crowd-groan'],
        enabled: true,
        interpolate: ['h0x', 'h0y', 'h1x', 'h1y', 'bx', 'by'],
        predict: true
    };

    async init() {
        this.phase = 'count';           // count | play | goal | done
        this.pe = 0;
        this.overtime = false;
        this.matchOver = false;
        this.lastScorer = null;
        this.held = [{ left: false, right: false, jump: false, kick: false }, { left: false, right: false, jump: false, kick: false }];
        this.facing = [1, -1];
        this.kickT = [0, 0];            // ms left of the swing, 0 = idle
        this.kickHit = [false, false];
        this.kickReady = [0, 0];        // elapsedMs when the next kick may start
        this.restMs = 0;
        this.s = null;                  // latest snapshot (kept for reference only)
        // heads and ball: { x, y, vx, vy } in px and px/s (the simulation, also drawn)
        this.pos = [{ x: 150, y: GROUND - HEAD_R, vx: 0, vy: 0 }, { x: 390, y: GROUND - HEAD_R, vx: 0, vy: 0 }];
        this.ball = { x: W / 2, y: 430, vx: 0, vy: 0 };
        if (!this.sim) return;
        this.resetPositions();
        this.pe = COUNT_MS;
    }

    resetPositions() {
        const starts = [150, 390];
        for (const i of [0, 1]) {
            this.pos[i] = { x: starts[i], y: GROUND - HEAD_R, vx: 0, vy: 0 };
            this.facing[i] = i === 0 ? 1 : -1;
            this.kickT[i] = 0;
        }
        this.ball = { x: W / 2, y: 430, vx: 0, vy: 0 };
        this.restMs = 0;
    }

    /** Ground, side walls, ceiling and crossbars for one circle. */
    static walls(b, r, e) {
        wall(b, r, 0, -1, -GROUND, e);
        wall(b, r, 1, 0, 0, e);
        wall(b, r, -1, 0, -W, e);
        wall(b, r, 0, 1, 0, e);
        box(b, r, 0, BAR_TOP, GOAL_W, BAR_BOTTOM, e);
        box(b, r, W - GOAL_W, BAR_TOP, W, BAR_BOTTOM, e);
    }

    onInput(playerIndex, input) {
        if (!this.sim) return;
        if (playerIndex !== 0 && playerIndex !== 1) return;
        if (!input || typeof input.id !== 'string' || typeof input.down !== 'boolean') return;
        const h = this.held[playerIndex];
        if (!(input.id in h)) return;
        const wasDown = h[input.id];
        h[input.id] = input.down;
        if (input.id === 'kick' && input.down && !wasDown) this.startKick(playerIndex);
    }

    startKick(i) {
        if (this.phase !== 'play') return;
        if (this.kickT[i] > 0 || this.elapsedMs < this.kickReady[i]) return;
        this.kickT[i] = KICK_MS;
        this.kickHit[i] = false;
        this.kickReady[i] = Math.round(this.elapsedMs + KICK_COOLDOWN_MS);
    }

    swing(i) {
        return this.kickT[i] > 0 ? Math.sin(Math.PI * (1 - this.kickT[i] / KICK_MS)) : 0;
    }

    step(dt) {
        if (!this.sim) return;
        const t = this.elapsedMs;
        if (this.phase === 'count') {
            if (t >= this.pe) this.phase = 'play';
            return;
        }
        if (this.phase === 'goal') {
            if (t >= this.pe) {
                if (this.matchOver) { this.phase = 'done'; return; }
                this.resetPositions();
                this.phase = 'count';
                this.pe = Math.round(t + COUNT_MS);
            }
            return;
        }
        if (this.phase !== 'play') return;
        const s = dt / 1000;

        // steer heads from the held buttons
        for (const i of [0, 1]) {
            const h = this.held[i], b = this.pos[i];
            const dir = (h.right ? 1 : 0) - (h.left ? 1 : 0);
            if (dir !== 0) this.facing[i] = dir;
            const target = dir * HEAD_SPEED;
            const acc = (dir !== 0 ? HEAD_ACCEL : HEAD_BRAKE) * s;
            b.vx += clamp(target - b.vx, -acc, acc);
            const onGround = b.y + HEAD_R >= GROUND - 4 && b.vy > -50;
            if (h.jump && onGround) b.vy = -JUMP_V;
            const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
            if (sp > HEAD_MAX) { b.vx *= HEAD_MAX / sp; b.vy *= HEAD_MAX / sp; }
        }

        // foot swings
        const ball = this.ball;
        for (const i of [0, 1]) {
            if (this.kickT[i] <= 0) continue;
            const prog = 1 - this.kickT[i] / KICK_MS;
            if (!this.kickHit[i] && prog >= 0.12 && prog <= 0.8) {
                const hp = this.pos[i];
                const foot = footPos(hp.x, hp.y, this.facing[i], this.swing(i));
                const fx = ball.x - foot.x, fy = ball.y - foot.y, reach = FOOT_R + BALL_R + 14;
                if (fx * fx + fy * fy <= reach * reach) {
                    ball.vx = ball.vx * 0.2 + this.facing[i] * 550 + hp.vx * 0.3;
                    ball.vy = Math.min(ball.vy * 0.2, 0) - 325;
                    this.kickHit[i] = true;
                }
            }
            this.kickT[i] = Math.max(0, this.kickT[i] - dt);
        }

        // move: gravity, damping, then contacts, in substeps so nothing tunnels
        const bodies = [this.pos[0], this.pos[1], ball];
        const damp = 1 / (1 + s * BALL_DAMP);
        ball.vx *= damp; ball.vy *= damp;
        const hs = s / SUBSTEPS;
        for (let k = 0; k < SUBSTEPS; k++) {
            for (const b of bodies) { b.vy += GRAVITY * hs; b.x += b.vx * hs; b.y += b.vy * hs; }
            pair(this.pos[0], HEAD_R, HEAD_M, this.pos[1], HEAD_R, HEAD_M, E_HEADS);
            pair(this.pos[0], HEAD_R, HEAD_M, ball, BALL_R, BALL_M, E_BALL);
            pair(this.pos[1], HEAD_R, HEAD_M, ball, BALL_R, BALL_M, E_BALL);
            HeadSoccer.walls(this.pos[0], HEAD_R, E_HEAD);
            HeadSoccer.walls(this.pos[1], HEAD_R, E_HEAD);
            HeadSoccer.walls(ball, BALL_R, E_BALL);
        }

        // cap the ball speed
        const bs = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
        if (bs > BALL_MAX) { ball.vx *= BALL_MAX / bs; ball.vy *= BALL_MAX / bs; }

        // ball resting somewhere awkward (on a crossbar, in a corner): give it a nudge to the middle
        if (bs < 20) this.restMs += dt; else this.restMs = 0;
        if (this.restMs > 2500) {
            ball.vx = ball.x < W / 2 ? 175 : -175;
            ball.vy = -450;
            this.restMs = 0;
        }

        // goals
        if (this.ball.y > BAR_BOTTOM) {
            if (this.ball.x < GOAL_LINE_X) this.goal(1);
            else if (this.ball.x > W - GOAL_LINE_X) this.goal(0);
        }
    }

    goal(scorer) {
        this.scores[scorer] += 1;
        this.lastScorer = scorer;
        this.phase = 'goal';
        this.pe = Math.round(this.elapsedMs + GOAL_MS);
        if (this.scores[scorer] >= WINS_NEEDED || (this.overtime && this.scores[0] !== this.scores[1])) this.matchOver = true;
    }

    getSnapshot() {
        return {
            ph: this.phase, pe: Math.round(this.pe), sc: this.scores.slice(),
            h0x: r1(this.pos[0].x), h0y: r1(this.pos[0].y), h1x: r1(this.pos[1].x), h1y: r1(this.pos[1].y),
            bx: r1(this.ball.x), by: r1(this.ball.y),
            f: this.facing.slice(),
            k: [Math.round(this.swing(0) * 100) / 100, Math.round(this.swing(1) * 100) / 100],
            w: this.lastScorer,
            ot: this.overtime ? 1 : 0
        };
    }

    // ---- prediction ----
    getState() {
        const r3 = (v) => Math.round(v * 1000) / 1000;
        const body = (b) => [r3(b.x), r3(b.y), r3(b.vx), r3(b.vy)];
        return {
            ph: this.phase, pe: Math.round(this.pe), sc: this.scores.slice(),
            hd: [body(this.pos[0]), body(this.pos[1])],
            bl: body(this.ball),
            hl: this.held.map(h => [h.left ? 1 : 0, h.right ? 1 : 0, h.jump ? 1 : 0, h.kick ? 1 : 0]),
            f: this.facing.slice(),
            kt: this.kickT.map(v => Math.round(v * 100) / 100),
            kh: this.kickHit.map(v => (v ? 1 : 0)),
            kr: this.kickReady.map(v => Math.round(v)),
            rm: Math.round(this.restMs * 100) / 100,
            mo: this.matchOver ? 1 : 0,
            w: this.lastScorer,
            ot: this.overtime ? 1 : 0
        };
    }

    setState(s) {
        if (!s || !this.sim) return;
        const put = (a) => ({ x: a[0], y: a[1], vx: a[2], vy: a[3] });
        this.pos = [put(s.hd[0]), put(s.hd[1])];
        this.ball = put(s.bl);
        this.phase = s.ph;
        this.pe = s.pe;
        this.scores = s.sc.slice();
        for (const i of [0, 1]) {
            const h = s.hl[i];
            this.held[i] = { left: !!h[0], right: !!h[1], jump: !!h[2], kick: !!h[3] };
            this.kickHit[i] = !!s.kh[i];
        }
        this.facing = s.f.slice();
        this.kickT = s.kt.slice();
        this.kickReady = s.kr.slice();
        this.restMs = s.rm;
        this.matchOver = !!s.mo;
        this.lastScorer = s.w;
        this.overtime = !!s.ot;
    }

    visualState() {
        return {
            h0: [this.pos[0].x, this.pos[0].y], h1: [this.pos[1].x, this.pos[1].y],
            ball: [this.ball.x, this.ball.y]
        };
    }
    soundEvents(a, b, me) {
        const ev = [];
        if (a.ph === 'count' && b.ph === 'play') ev.push({ s: 'whistle', k: 'ball' });
        if (a.ph === 'play' && b.ph === 'goal') {
            ev.push({ s: 'net', k: 'ball', sure: true });
            ev.push({ s: b.w === me ? 'goal-cheer' : 'crowd-groan', k: 'ball', sure: true, delay: 0.05 });
        }
        if (a.ph !== 'play' || b.ph !== 'play') return ev;
        for (const i of [0, 1]) {
            if (a.hd[i][3] > -300 && b.hd[i][3] < -JUMP_V * 0.9) ev.push({ s: 'jump', k: 'h' + i, vol: i === me ? 1 : 0.5, gap: 250 });
        }
        // the ball changed its velocity by more than gravity does: something hit it
        const [x, y, vx, vy] = b.bl;
        const dv = Math.hypot(vx - a.bl[2], vy - a.bl[3] - GRAVITY / 60);
        if ((b.kh[0] && !a.kh[0]) || (b.kh[1] && !a.kh[1])) ev.push({ s: 'ball-kick', k: 'ball', jitter: 0.04 });
        else if (dv > 130) {
            const post = (x < GOAL_W + BALL_R + 6 || x > W - GOAL_W - BALL_R - 6) && y > BAR_TOP - BALL_R - 8 && y < BAR_BOTTOM + BALL_R + 8;
            ev.push({ s: post ? 'ball-post' : 'ball-bounce', k: 'ball', vol: Math.min(1, 0.15 + dv / 1300), jitter: 0.06 });
        }
        return ev;
    }
    ownKeys(me) { return ['h' + me]; }
    /** Heads and ball jump back to the start when the goal pause ends, not when the score changes. */
    resetMark() { return (this.scores[0] + this.scores[1]) * 2 + (this.phase === 'goal' ? 1 : 0); }
    /** Opponent head in the server's past unless it is close to yours (they bump); ball by whose it is. */
    timeWeights(vs, me) {
        const o = 1 - me, a = vs['h' + me], b = vs['h' + o], B = vs.ball;
        const dMe = Math.hypot(B[0] - a[0], B[1] - a[1]), dOpp = Math.hypot(B[0] - b[0], B[1] - b[1]);
        return { ['h' + o]: Minigame.nearW(Math.hypot(a[0] - b[0], a[1] - b[1]), 2 * HEAD_R + 30, 2 * HEAD_R + 170), ball: Minigame.sideW(dMe, dOpp, 300) };
    }

    applySnapshot(s) {
        if (!s) return;
        this.s = s;
        if (Array.isArray(s.sc)) this.scores = s.sc.slice();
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
        return this.overtime ? 'Next goal wins' : 'First to 3';
    }

    destroy() { }

    // ---- debug bot ----
    botInput(i, rng) {
        if (!this.isServer || this.phase !== 'play') return false;
        if (!this._bot) this._bot = [{ left: false, right: false, jump: false, kick: false }, { left: false, right: false, jump: false, kick: false }];
        const st = this._bot[i];
        if (rng.chance(0.2)) return false;                 // human-like reaction lag
        if (this.elapsedMs > (st.until || 0)) { st.off = rng.range(-18, 18); st.until = this.elapsedMs + rng.range(400, 1200); }
        const me = this.pos[i], b = this.ball;
        const atk = i === 0 ? 1 : -1;
        const behind = atk * (b.x - me.x) < 0;            // the ball is on my own-goal side of me
        const tx = b.x - atk * (HEAD_R + BALL_R - 2) + st.off;
        const dx = tx - me.x;
        const want = { left: false, right: false, jump: false, kick: false };
        if (dx > 10) want.right = true; else if (dx < -10) want.left = true;
        const near = Math.abs(b.x - me.x) < 92 && Math.abs(b.y - me.y) < 80;
        if (near && !behind && this.facing[i] === atk) want.kick = true;
        if (near && !behind && this.facing[i] !== atk) { want.left = atk < 0; want.right = atk > 0; }
        if (b.y < me.y - 50 && Math.abs(b.x - me.x) < 75) want.jump = true;
        if (behind && Math.abs(b.x - me.x) < 100) want.jump = true;
        if (st.kick) want.kick = false;                    // release so the next press is a fresh kick
        for (const key of ['left', 'right', 'jump', 'kick']) {
            if (want[key] !== st[key]) { st[key] = want[key]; return { id: key, down: want[key] }; }
        }
        return false;
    }

    // ---- drawing ----
    render(ctx, view) {
        const { colors } = view;
        const me = view.playerIndex ?? 0;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = colors.panel;
        ctx.fillRect(0, GROUND, W, H - GROUND);

        // centre line
        ctx.strokeStyle = colors.line; ctx.lineWidth = 3; ctx.setLineDash([14, 12]);
        ctx.beginPath(); ctx.moveTo(W / 2, 120); ctx.lineTo(W / 2, GROUND); ctx.stroke();
        ctx.setLineDash([]);

        // goals: net, crossbar, front post
        for (const side of [0, 1]) {
            const x0 = side === 0 ? 0 : W - GOAL_W;
            ctx.fillStyle = colors.card;
            ctx.fillRect(x0, BAR_BOTTOM, GOAL_W, GROUND - BAR_BOTTOM);
            ctx.strokeStyle = colors.line; ctx.lineWidth = 2;
            ctx.beginPath();
            for (let x = x0 + 16; x < x0 + GOAL_W; x += 16) { ctx.moveTo(x, BAR_BOTTOM); ctx.lineTo(x, GROUND); }
            for (let y = BAR_BOTTOM + 16; y < GROUND; y += 16) { ctx.moveTo(x0, y); ctx.lineTo(x0 + GOAL_W, y); }
            ctx.stroke();
            ctx.fillStyle = pc(side);
            ctx.fillRect(x0, BAR_TOP, GOAL_W, BAR_BOTTOM - BAR_TOP);
            ctx.fillStyle = colors.ink;
            ctx.fillRect(side === 0 ? GOAL_W - 5 : W - GOAL_W, BAR_TOP, 5, GROUND - BAR_TOP);
        }
        ctx.strokeStyle = colors.ink; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(0, GROUND); ctx.lineTo(W, GROUND); ctx.stroke();

        if (!this.sim) return;
        const ph = this.phase;
        const heads = [0, 1].map((i) => {
            const [x, y] = this.vis('h' + i, this.pos[i].x, this.pos[i].y);
            return { x, y };
        });

        for (const i of [0, 1]) {
            const h = heads[i], f = this.facing[i], sw = this.swing(i);
            const foot = footPos(h.x, h.y, f, sw);
            circle(ctx, foot.x, foot.y, FOOT_R, colors.ink);
            circle(ctx, h.x, h.y, HEAD_R, pc(i), colors.ink, 4);
            // eye looks the way the head faces
            circle(ctx, h.x + f * 14, h.y - 8, 12, colors.card, colors.ink, 2);
            circle(ctx, h.x + f * 18, h.y - 8, 5, colors.ink);
            if (i === me && ph === 'count') text(ctx, view, 'YOU', h.x, h.y - HEAD_R - 22, { size: 20, color: pc(i) });
        }

        // ball: rolls a little as it moves
        const [bx, by] = this.vis('ball', this.ball.x, this.ball.y);
        const rot = (bx + by * 0.6) / BALL_R;
        circle(ctx, bx, by, BALL_R, colors.card, colors.ink, 3);
        for (let k = 0; k < 3; k++) {
            const a = rot + k * (Math.PI * 2 / 3);
            circle(ctx, bx + Math.cos(a) * 11, by + Math.sin(a) * 11, 4.5, colors.ink);
        }

        let big = '', small = '', col = colors.ink;
        const w = this.lastScorer;
        if (ph === 'goal' || (ph === 'done' && w !== null && w !== undefined)) {
            big = 'Goal!';
            if (w !== null && w !== undefined) { small = w === me ? 'You score' : `${this.playerNames[w]} scores`; col = pc(w); }
        } else if (ph === 'count') {
            big = (this.scores[0] + this.scores[1] === 0 && !this.overtime) ? 'Kick off' : 'Ready';
            small = this.overtime ? 'Next goal wins' : '';
        }
        if (big) {
            roundRect(ctx, 60, 250, W - 120, small ? 130 : 96, 22, colors.card, colors.ink, 3);
            text(ctx, view, big, W / 2, small ? 296 : 298, { size: 56, weight: 900, color: col });
            if (small) text(ctx, view, small, W / 2, 352, { size: 24, weight: 700, color: colors.muted });
        }
    }
}
