// Air hockey (realtime). Portrait rink 540 x 960, goals in the middle of the top and bottom walls.
// Player 0 (blue) defends the bottom goal, player 1 (red) the top goal (twoEnded canonical view).
// Hand-written physics (no Rapier): the puck is a circle with velocity, the mallets are moved with a
// capped speed toward the pointer (so a teleporting pointer cannot smash the puck through a wall)
// and push the puck like bodies of infinite mass. Each tick runs 4 substeps, so nothing tunnels.
// Rapier was replaced because setState() cannot restore its contact data: a client restored to a
// server state drifted up to ~370 px from the server with the very same inputs.
// First to 5 goals. 2 min cap: higher score; tie -> sudden death (next goal wins); final tie: rng.
// Predicted (meta.predict): each client runs this same simulation and is corrected by getState().

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';
import { clamp } from './util/vec.js';

const W = 540, H = 960, MID = H / 2;
const GOAL_FROM = 170, GOAL_TO = 370;
const PUCK_R = 22, MALLET_R = 38;
const MALLET_SPEED = 1500;        // px/s the mallet may move toward the pointer
const PUCK_MAX = 1800;            // px/s
const BOUNCE = 0.91;              // restitution of walls and mallets
const DAMPING = 0.22;             // per second, as Rapier's linear damping: v /= 1 + dt * DAMPING
const BEVEL = 70;                 // corner bevels (legs of the corner triangles)
const SUBSTEPS = 4;
const POSTS = [[GOAL_FROM, 0], [GOAL_TO, 0], [GOAL_FROM, H], [GOAL_TO, H]];
// corner bevel lines: n . p >= c, with n the unit normal into the rink
const S2 = Math.SQRT1_2;
const BEVELS = [
    { nx: S2, ny: S2, c: BEVEL * S2 },                       // top left:     x + y >= B
    { nx: -S2, ny: S2, c: (BEVEL - W) * S2 },                // top right:   -x + y >= B - W
    { nx: S2, ny: -S2, c: (BEVEL - H) * S2 },                // bottom left:  x - y >= B - H
    { nx: -S2, ny: -S2, c: (BEVEL - W - H) * S2 }            // bottom right: -x - y >= B - W - H
];
const GOALS_TO_WIN = 5;
const GOAL_PAUSE_MS = 1100;
const OVERTIME_MS = 60000;
const r1 = (v) => Math.round(v * 10) / 10;
const q3 = (v) => Math.round(v * 1000) / 1000;

export class AirHockey extends Minigame {
    static meta = {
        id: 'airHockey',
        title: 'Air Hockey',
        goal: 'Slam the puck into the other goal. First to 5 goals.',
        kind: 'realtime',
        maxDurationMs: 120000,
        howTo: { touch: 'Drag your mallet around your half and hit the puck into the red or blue goal.', keys: 'Move the mouse to steer your mallet. It stays in your half.' },
        controls: [{ type: 'pointer', id: 'aim' }],
        twoEnded: true,
        assets: [],
        enabled: true,
        interpolate: ['puck', 'mallets'],
        predict: true
    };

    async init() {
        this.overtime = false;
        this.pauseUntil = 0;            // elapsed ms until which the puck is held after a goal
        this.lastScorer = -1;
        this.puckPos = [W / 2, MID];
        this.puck = { x: W / 2, y: MID, vx: 0, vy: 0 };   // simulation (server and predicting client)
        this.mallets = [{ x: W / 2, y: H - 110 }, { x: W / 2, y: 110 }];
        this.targets = [{ x: W / 2, y: H - 110 }, { x: W / 2, y: 110 }];
        if (!this.sim) return;
        this.placePuck(this.rng() < 0.5 ? 0 : 1, true);
    }

    /** Half-limits for a mallet centre. */
    static limits(p) {
        return p === 0
            ? { x0: MALLET_R, x1: W - MALLET_R, y0: MID + MALLET_R + 4, y1: H - MALLET_R }
            : { x0: MALLET_R, x1: W - MALLET_R, y0: MALLET_R, y1: MID - MALLET_R - 4 };
    }
    static clampToHalf(p, x, y) {
        const L = AirHockey.limits(p);
        return { x: clamp(x, L.x0, L.x1), y: clamp(y, L.y0, L.y1) };
    }

    // ---------------------------------------------------------------- input
    onInput(playerIndex, input) {
        if (!input || input.id !== 'aim') return;
        if (playerIndex !== 0 && playerIndex !== 1) return;
        const x = Number(input.x), y = Number(input.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        const c = AirHockey.clampToHalf(playerIndex, clamp(x, 0, W), clamp(y, 0, H));
        if (this.sim) this.targets[playerIndex] = { x: q3(c.x), y: q3(c.y) };
    }

    // ---------------------------------------------------------------- server simulation
    /** Puts the puck in the conceding player's half, away from that player's mallet. */
    placePuck(side, first = false) {
        const y = side === 0 ? H - 260 : 260;
        const cands = first ? [{ x: W / 2, y: MID + (side === 0 ? 120 : -120) }] : [{ x: W / 2, y }, { x: 150, y }, { x: 390, y }];
        const m = this.mallets[side];
        let best = cands[0], bd = -1;
        for (const c of cands) {
            const d = (c.x - m.x) * (c.x - m.x) + (c.y - m.y) * (c.y - m.y);
            if (d > bd) { bd = d; best = c; }
        }
        this.puck = { x: best.x, y: best.y, vx: 0, vy: 0 };
        this.puckPos = [best.x, best.y];
    }

    step(dtMs) {
        if (!this.sim) return;
        const dt = dtMs / 1000;
        const from = this.mallets.map(m => ({ x: m.x, y: m.y }));
        for (let p = 0; p < 2; p++) {
            const m = this.mallets[p], t = this.targets[p];
            const dx = t.x - m.x, dy = t.y - m.y, d = Math.sqrt(dx * dx + dy * dy), maxStep = MALLET_SPEED * dt;
            if (d <= maxStep) { m.x = t.x; m.y = t.y; } else { m.x = q3(m.x + dx / d * maxStep); m.y = q3(m.y + dy / d * maxStep); }
        }
        const pk = this.puck;
        if (this.elapsedMs < this.pauseUntil) {
            // held after a goal: the mallets pass over it
            pk.vx = 0; pk.vy = 0;
            this.puckPos = [pk.x, pk.y];
            return;
        }
        // damping first, like Rapier's integrator
        const damp = 1 / (1 + dt * DAMPING);
        pk.vx *= damp; pk.vy *= damp;
        const h = dt / SUBSTEPS;
        for (let s = 1; s <= SUBSTEPS; s++) {
            pk.x += pk.vx * h; pk.y += pk.vy * h;
            for (let p = 0; p < 2; p++) {
                const a = from[p], b = this.mallets[p], f = s / SUBSTEPS;
                this.hitMallet(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, (b.x - a.x) / dt, (b.y - a.y) / dt, p);
            }
            this.hitWalls();
        }
        // speed cap
        const sp = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
        if (sp > PUCK_MAX) { pk.vx = pk.vx / sp * PUCK_MAX; pk.vy = pk.vy / sp * PUCK_MAX; }
        else if (!Number.isFinite(sp)) { pk.vx = 0; pk.vy = 0; }
        // goal?
        if (pk.y < -PUCK_R * 0.4 && pk.x > GOAL_FROM && pk.x < GOAL_TO) return this.goal(0);
        if (pk.y > H + PUCK_R * 0.4 && pk.x > GOAL_FROM && pk.x < GOAL_TO) return this.goal(1);
        // safety: never let the puck leave the rink anywhere else
        if (!Number.isFinite(pk.x) || !Number.isFinite(pk.y) || pk.y < -PUCK_R * 3 || pk.y > H + PUCK_R * 3) {
            pk.x = W / 2; pk.y = MID; pk.vx = 0; pk.vy = 0;
        }
        // the state is sent rounded to 0.001: keep the simulation on that grid, so a client restored
        // from it continues exactly like the server (air hockey bounces magnify any tiny difference)
        pk.x = q3(pk.x); pk.y = q3(pk.y); pk.vx = q3(pk.vx); pk.vy = q3(pk.vy);
        this.puckPos = [pk.x, pk.y];
    }

    /** Mallet p at (mx, my) moving with (mvx, mvy) px/s: push the puck out and bounce it off. */
    hitMallet(mx, my, mvx, mvy, p) {
        const pk = this.puck, min = PUCK_R + MALLET_R;
        let nx = pk.x - mx, ny = pk.y - my;
        const d = Math.sqrt(nx * nx + ny * ny);
        if (d >= min) return;
        if (d < 1e-6) { nx = 0; ny = p === 0 ? -1 : 1; } else { nx /= d; ny /= d; }
        pk.x = mx + nx * min; pk.y = my + ny * min;
        const vn = (pk.vx - mvx) * nx + (pk.vy - mvy) * ny;      // < 0 when they close in
        if (vn < 0) { pk.vx -= (1 + BOUNCE) * vn * nx; pk.vy -= (1 + BOUNCE) * vn * ny; }
    }

    /** Side walls, end walls beside the goal mouths, goal posts and corner bevels. */
    hitWalls() {
        const pk = this.puck, R = PUCK_R;
        const plane = (nx, ny, c) => {            // keep n . p >= c + R
            const dist = nx * pk.x + ny * pk.y - c;
            if (dist >= R) return;
            pk.x += nx * (R - dist); pk.y += ny * (R - dist);
            const vn = pk.vx * nx + pk.vy * ny;
            if (vn < 0) { pk.vx -= (1 + BOUNCE) * vn * nx; pk.vy -= (1 + BOUNCE) * vn * ny; }
        };
        plane(1, 0, 0);
        plane(-1, 0, -W);
        const inMouth = pk.x > GOAL_FROM && pk.x < GOAL_TO;
        if (!inMouth) { plane(0, 1, 0); plane(0, -1, -H); }
        else if (pk.y < 0 || pk.y > H) {
            // inside a goal: its side walls
            plane(1, 0, GOAL_FROM);
            plane(-1, 0, -GOAL_TO);
        }
        for (const [px, py] of POSTS) {
            let nx = pk.x - px, ny = pk.y - py;
            const d = Math.sqrt(nx * nx + ny * ny);
            if (d >= R || d < 1e-6) continue;
            nx /= d; ny /= d;
            plane(nx, ny, nx * px + ny * py);
        }
        for (const b of BEVELS) plane(b.nx, b.ny, b.c);
    }

    goal(scorer) {
        this.scores[scorer] += 1;
        this.lastScorer = scorer;
        this.pauseUntil = this.elapsedMs + GOAL_PAUSE_MS;
        this.placePuck(scorer === 0 ? 1 : 0);
    }

    isFinished() {
        const [a, b] = this.scores;
        if (a >= GOALS_TO_WIN || b >= GOALS_TO_WIN || (this.overtime && a !== b)) {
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
        const m = this.mallets;
        return {
            puck: [r1(this.puckPos[0]), r1(this.puckPos[1])],
            mallets: [r1(m[0].x), r1(m[0].y), r1(m[1].x), r1(m[1].y)],
            sc: this.scores.slice(),
            gp: Math.round(this.pauseUntil),
            gs: this.lastScorer,
            ot: this.overtime ? 1 : 0
        };
    }

    // ---------------------------------------------------------------- prediction
    getState() {
        const p = this.puck;
        const r3 = (x) => Math.round(x * 1000) / 1000;
        return {
            pk: [r3(p.x), r3(p.y), r3(p.vx), r3(p.vy)],
            m: this.mallets.map(m => [r3(m.x), r3(m.y)]),
            tg: this.targets.map(t => [r3(t.x), r3(t.y)]),
            sc: this.scores.slice(),
            gp: r3(this.pauseUntil),        // not whole ms: ticks are 16.67 ms apart, so rounding moves the release tick
            gs: this.lastScorer,
            ot: this.overtime ? 1 : 0
        };
    }

    setState(s) {
        if (!s || !this.sim) return;
        this.puck = { x: s.pk[0], y: s.pk[1], vx: s.pk[2], vy: s.pk[3] };
        this.puckPos = [s.pk[0], s.pk[1]];
        for (let p = 0; p < 2; p++) {
            this.mallets[p] = { x: s.m[p][0], y: s.m[p][1] };
            this.targets[p] = { x: s.tg[p][0], y: s.tg[p][1] };
        }
        this.scores = s.sc.slice();
        this.pauseUntil = s.gp;
        this.lastScorer = s.gs;
        this.overtime = !!s.ot;
    }

    visualState() {
        return { puck: this.puckPos.slice(), m0: [this.mallets[0].x, this.mallets[0].y], m1: [this.mallets[1].x, this.mallets[1].y] };
    }
    ownKeys(me) { return ['m' + me]; }
    /** The opponent's mallet in the server's past; the puck in the past near it and predicted near you. */
    timeWeights(vs, me) {
        const o = 1 - me, P = vs.puck, a = vs['m' + me], b = vs['m' + o];
        const dMe = Math.hypot(P[0] - a[0], P[1] - a[1]), dOpp = Math.hypot(P[0] - b[0], P[1] - b[1]);
        return { ['m' + o]: 0, puck: Minigame.sideW(dMe, dOpp, 500) };
    }

    // ---------------------------------------------------------------- client
    applySnapshot(s) {
        if (!s) return;
        if (Array.isArray(s.puck)) this.puckPos = s.puck;
        if (Array.isArray(s.mallets) && s.mallets.length >= 4) {
            this.mallets = [{ x: s.mallets[0], y: s.mallets[1] }, { x: s.mallets[2], y: s.mallets[3] }];
        }
        if (Array.isArray(s.sc)) this.scores = s.sc;
        this.pauseUntil = s.gp || 0;
        this.lastScorer = s.gs ?? -1;
        this.overtime = !!s.ot;
    }

    getHud() { return this.overtime ? 'Sudden death' : null; }

    botInput(p, rng) {
        if (!this.sim) return null;
        if (!this._skill) this._skill = [rng.range(0.55, 1), rng.range(0.55, 1)];
        const skill = this._skill[p];
        const [px, py] = this.puckPos;
        const vx = this.puck.vx, vy = this.puck.vy;
        const m = this.mallets[p];
        const dir = p === 0 ? -1 : 1;                     // toward the enemy goal
        const goalY = p === 0 ? 0 : H;
        const home = p === 0 ? H - 90 : 90;
        const inMine = p === 0 ? py > MID : py < MID;
        let tx, ty;
        if (inMine && Math.abs(vy) < 900) {
            const aimX = W / 2 + rng.range(-60, 60) * (1.2 - skill);
            let ax = aimX - px, ay = goalY - py;
            const l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l;
            const bx = px - ax * 62, by = py - ay * 62;   // spot right behind the puck
            const near = Math.hypot(m.x - bx, m.y - by) < 34 || (p === 0 ? m.y > py : m.y < py) && Math.abs(m.x - px) < 30;
            if (near) { tx = px + ax * 80; ty = py + ay * 80; }   // strike through the puck
            else { tx = bx; ty = by; }
        } else {
            // defend: stay between the puck and the goal
            if (!this._err || this._errUntil < this.elapsedMs) {
                this._err = rng.range(-110, 110) * (1.3 - skill);
                this._errUntil = this.elapsedMs + 700;
            }
            tx = clamp(px + vx * 0.1 + this._err, 120, W - 120);
            ty = home + (p === 0 ? -30 : 30) * (1 - skill);
            if (inMine) { tx = px; ty = py - dir * 70; }
        }
        const c = AirHockey.clampToHalf(p, tx, ty);
        return { id: 'aim', x: c.x, y: c.y, down: true };
    }

    render(ctx, view) {
        const { colors } = view;
        const me = view.playerIndex ?? 0;
        const now = this.elapsedMs;

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);
        // rink
        roundRect(ctx, 5, 5, W - 10, H - 10, 56, colors.card, colors.ink, 6);
        ctx.strokeStyle = colors.line; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(14, MID); ctx.lineTo(W - 14, MID); ctx.stroke();
        circle(ctx, W / 2, MID, 74, null, colors.line, 4);
        circle(ctx, W / 2, MID, 8, colors.line);
        // goals (bottom = blue, top = red)
        ctx.lineCap = 'round';
        ctx.lineWidth = 12;
        ctx.strokeStyle = colors.p1;
        ctx.beginPath(); ctx.moveTo(GOAL_FROM, H - 5); ctx.lineTo(GOAL_TO, H - 5); ctx.stroke();
        ctx.strokeStyle = colors.p2;
        ctx.beginPath(); ctx.moveTo(GOAL_FROM, 5); ctx.lineTo(GOAL_TO, 5); ctx.stroke();
        ctx.lineCap = 'butt';

        // mallets
        const other = me === 0 ? 1 : 0;
        const drawMallet = (p, col) => {
            const [x, y] = this.vis('m' + p, this.mallets[p].x, this.mallets[p].y);
            circle(ctx, x, y, MALLET_R, col, colors.ink, 4);
            circle(ctx, x, y, MALLET_R * 0.45, null, colors.ink, 3);
        };
        drawMallet(other, other === 0 ? colors.p1 : colors.p2);
        drawMallet(me, me === 0 ? colors.p1 : colors.p2);
        // puck
        const [px, py] = this.vis('puck', this.puckPos[0], this.puckPos[1]);
        circle(ctx, px, py, PUCK_R, colors.ink);
        circle(ctx, px, py, PUCK_R * 0.5, null, colors.muted, 2);

        // banners
        if (now < this.pauseUntil && this.lastScorer >= 0) {
            const who = this.lastScorer === me ? 'Goal!' : 'Goal for ' + (this.playerNames[this.lastScorer] || 'them');
            text(ctx, view, who, W / 2, MID, { size: 64, color: this.lastScorer === 0 ? colors.p1 : colors.p2 });
        } else if (this.overtime) {
            text(ctx, view, 'Next goal wins', W / 2, MID + 130, { size: 28, color: colors.muted });
        }
    }

    destroy() { }
}
