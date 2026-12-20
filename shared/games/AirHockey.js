// Air hockey (realtime). Portrait rink 540 x 960, goals in the middle of the top and bottom walls.
// Player 0 (blue) defends the bottom goal, player 1 (red) the top goal (twoEnded canonical view).
// Rapier: puck = dynamic ball, mallets = kinematic position-based bodies moved with a capped
// speed toward the pointer (so a teleporting pointer cannot smash the puck through a wall).
// First to 5 goals. 2 min cap: higher score; tie -> sudden death (next goal wins); final tie: rng.
// Predicted (meta.predict): each client runs this same Rapier world and is corrected by getState().

import { Minigame } from './Minigame.js';
import { loadRapier, addBoxWalls, toM, toPx } from './util/physics.js';
import { text, roundRect, circle } from './util/draw.js';
import { clamp } from './util/vec.js';

const W = 540, H = 960, MID = H / 2;
const GOAL_FROM = 170, GOAL_TO = 370;
const PUCK_R = 22, MALLET_R = 38;
const MALLET_SPEED = 1500;        // px/s the mallet may move toward the pointer
const PUCK_MAX = 1800;            // px/s
const GOALS_TO_WIN = 5;
const GOAL_PAUSE_MS = 1100;
const OVERTIME_MS = 60000;
const r1 = (v) => Math.round(v * 10) / 10;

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
        this.mallets = [{ x: W / 2, y: H - 110 }, { x: W / 2, y: 110 }];
        this.targets = [{ x: W / 2, y: H - 110 }, { x: W / 2, y: 110 }];
        if (!this.sim) return;

        const RAPIER = await loadRapier();
        this.RAPIER = RAPIER;
        this.world = new RAPIER.World({ x: 0, y: 0 });
        addBoxWalls(RAPIER, this.world, {
            x: 0, y: 0, w: W, h: H, thickness: 60, restitution: 0.9,
            gaps: [{ side: 'top', from: GOAL_FROM, to: GOAL_TO }, { side: 'bottom', from: GOAL_FROM, to: GOAL_TO }]
        });
        // corner bevels so the puck never wedges into a corner
        const B = 70;
        const tri = (cx, cy, pts) => {
            const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(toM(cx), toM(cy)));
            this.world.createCollider(RAPIER.ColliderDesc.triangle(
                { x: toM(pts[0]), y: toM(pts[1]) }, { x: toM(pts[2]), y: toM(pts[3]) }, { x: toM(pts[4]), y: toM(pts[5]) }
            ).setRestitution(0.9).setFriction(0), body);
        };
        tri(0, 0, [0, 0, B, 0, 0, B]);
        tri(W, 0, [0, 0, -B, 0, 0, B]);
        tri(0, H, [0, 0, B, 0, 0, -B]);
        tri(W, H, [0, 0, -B, 0, 0, -B]);

        this.puckBody = this.world.createRigidBody(
            RAPIER.RigidBodyDesc.dynamic().setTranslation(toM(W / 2), toM(MID)).setLinearDamping(0.22).setCcdEnabled(true));
        this.world.createCollider(
            RAPIER.ColliderDesc.ball(toM(PUCK_R)).setRestitution(0.92).setFriction(0).setDensity(1), this.puckBody);

        this.malletBodies = this.mallets.map((m) => {
            const b = this.world.createRigidBody(
                RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(toM(m.x), toM(m.y)));
            this.world.createCollider(RAPIER.ColliderDesc.ball(toM(MALLET_R)).setRestitution(0.9).setFriction(0), b);
            return b;
        });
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
        if (this.sim) this.targets[playerIndex] = c;
    }

    // ---------------------------------------------------------------- server simulation
    /** Puts the puck in the conceding player's half, away from that player's mallet. */
    placePuck(side, first = false) {
        const y = side === 0 ? H - 260 : 260;
        const cands = first ? [{ x: W / 2, y: MID + (side === 0 ? 120 : -120) }] : [{ x: W / 2, y }, { x: 150, y }, { x: 390, y }];
        const m = this.mallets[side];
        let best = cands[0], bd = -1;
        for (const c of cands) {
            const d = Math.hypot(c.x - m.x, c.y - m.y);
            if (d > bd) { bd = d; best = c; }
        }
        this.puckBody.setTranslation({ x: toM(best.x), y: toM(best.y) }, true);
        this.puckBody.setLinvel({ x: 0, y: 0 }, true);
        this.puckBody.setAngvel(0, true);
        this.puckPos = [best.x, best.y];
    }

    step(dtMs) {
        if (!this.world) return;
        const dt = dtMs / 1000;
        for (let p = 0; p < 2; p++) {
            const m = this.mallets[p], t = this.targets[p];
            const dx = t.x - m.x, dy = t.y - m.y, d = Math.hypot(dx, dy), maxStep = MALLET_SPEED * dt;
            if (d <= maxStep) { m.x = t.x; m.y = t.y; } else { m.x += dx / d * maxStep; m.y += dy / d * maxStep; }
            this.malletBodies[p].setNextKinematicTranslation({ x: toM(m.x), y: toM(m.y) });
        }
        const held = this.elapsedMs < this.pauseUntil;
        if (held) {
            this.puckBody.setLinvel({ x: 0, y: 0 }, true);
            this.puckBody.setTranslation({ x: toM(this.puckPos[0]), y: toM(this.puckPos[1]) }, true);
        }
        this.world.step();

        const tr = this.puckBody.translation();
        let x = toPx(tr.x), y = toPx(tr.y);
        if (!held) {
            // goal?
            if (y < -PUCK_R * 0.4 && x > GOAL_FROM && x < GOAL_TO) return this.goal(0);
            if (y > H + PUCK_R * 0.4 && x > GOAL_FROM && x < GOAL_TO) return this.goal(1);
            // safety: never let the puck leave the rink anywhere else
            const inGapX = x > GOAL_FROM + 6 && x < GOAL_TO - 6;
            let fix = false;
            if (x < PUCK_R || x > W - PUCK_R) { x = clamp(x, PUCK_R, W - PUCK_R); fix = true; }
            if (!inGapX && (y < PUCK_R || y > H - PUCK_R)) { y = clamp(y, PUCK_R, H - PUCK_R); fix = true; }
            if (y < -PUCK_R * 3 || y > H + PUCK_R * 3) { x = W / 2; y = MID; fix = true; }
            if (fix) this.puckBody.setTranslation({ x: toM(x), y: toM(y) }, true);
            // speed cap
            const v = this.puckBody.linvel();
            const sp = Math.hypot(v.x, v.y), max = PUCK_MAX / 50;
            if (sp > max) this.puckBody.setLinvel({ x: v.x / sp * max, y: v.y / sp * max }, true);
            else if (!Number.isFinite(sp)) this.puckBody.setLinvel({ x: 0, y: 0 }, true);
        }
        this.puckPos = [x, y];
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
        const p = this.puckBody.translation(), v = this.puckBody.linvel();
        const r3 = (x) => Math.round(x * 1000) / 1000;
        return {
            pb: [r3(p.x), r3(p.y), r3(v.x), r3(v.y)],
            pp: [r1(this.puckPos[0]), r1(this.puckPos[1])],
            m: this.mallets.map(m => [r1(m.x), r1(m.y)]),
            tg: this.targets.map(t => [r1(t.x), r1(t.y)]),
            sc: this.scores.slice(),
            gp: Math.round(this.pauseUntil),
            gs: this.lastScorer,
            ot: this.overtime ? 1 : 0
        };
    }

    setState(s) {
        if (!s || !this.world) return;
        this.puckBody.setTranslation({ x: s.pb[0], y: s.pb[1] }, true);
        this.puckBody.setLinvel({ x: s.pb[2], y: s.pb[3] }, true);
        this.puckBody.setAngvel(0, true);
        this.puckPos = s.pp.slice();
        for (let p = 0; p < 2; p++) {
            this.mallets[p] = { x: s.m[p][0], y: s.m[p][1] };
            this.targets[p] = { x: s.tg[p][0], y: s.tg[p][1] };
            const t = { x: toM(s.m[p][0]), y: toM(s.m[p][1]) };
            this.malletBodies[p].setTranslation(t, true);
            this.malletBodies[p].setNextKinematicTranslation(t);
        }
        this.scores = s.sc.slice();
        this.pauseUntil = s.gp;
        this.lastScorer = s.gs;
        this.overtime = !!s.ot;
    }

    visualState() {
        return { puck: this.puckPos.slice(), m0: [this.mallets[0].x, this.mallets[0].y], m1: [this.mallets[1].x, this.mallets[1].y] };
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
        if (!this.world) return null;
        if (!this._skill) this._skill = [rng.range(0.55, 1), rng.range(0.55, 1)];
        const skill = this._skill[p];
        const [px, py] = this.puckPos;
        const body = this.puckBody.linvel();
        const vx = body.x * 50, vy = body.y * 50;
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

    destroy() {
        try { this.world && this.world.free(); } catch (e) { /* ignore */ }
        this.world = null;
    }
}
