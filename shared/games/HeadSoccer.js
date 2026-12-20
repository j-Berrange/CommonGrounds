// Head soccer (realtime). Side view in the portrait arena: pitch in the lower part (ground at
// y = 760), a goal on each side (left goal = player 0 defends, right goal = player 1 defends).
// Big round heads with a small foot, one bouncy ball. First to 3 goals.
//
// Server: Rapier world in metres (heads = dynamic balls with locked rotation and capped speed,
// ball = dynamic ball with high restitution, ground / walls / crossbars = fixed). Head velocity
// is steered from the held buttons. Kick = a short foot swing that gives the ball an impulse if it
// is near the foot. Predicted (meta.predict): the client runs this same world and is corrected by
// getState() from the server.

import { Minigame } from './Minigame.js';
import { loadRapier, PPM } from './util/physics.js';
import { text, roundRect, circle } from './util/draw.js';

const W = 540, H = 960;
const GROUND = 760;
const HEAD_R = 40, BALL_R = 22, FOOT_R = 16;
const GOAL_W = 64, BAR_TOP = 606, BAR_BOTTOM = 618;     // goal mouth: x < GOAL_W, below the crossbar
const GOAL_LINE_X = 40;                                  // ball centre past this x = goal
const GRAVITY = 30;                                      // m/s^2 (y down)
const HEAD_SPEED = 5.4, HEAD_ACCEL = 45, HEAD_BRAKE = 35, JUMP_V = 13.5, HEAD_MAX = 16;   // m/s
const BALL_MAX = 24;
const KICK_MS = 260, KICK_COOLDOWN_MS = 420;
const WINS_NEEDED = 3;
const COUNT_MS = 1000, GOAL_MS = 1600;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = (v) => Math.round(v * 10) / 10;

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
        this.pos = [{ x: 150, y: GROUND - HEAD_R }, { x: 390, y: GROUND - HEAD_R }];   // client draw state / server mirror
        this.ball = { x: W / 2, y: 430 };
        if (!this.sim) return;

        const RAPIER = await loadRapier();
        this.RAPIER = RAPIER;
        const world = new RAPIER.World({ x: 0, y: GRAVITY });
        this.world = world;
        const m = (px) => px / PPM;
        const fixed = (cx, cy, hw, hh, rest) => {
            const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(m(cx), m(cy)));
            world.createCollider(RAPIER.ColliderDesc.cuboid(m(hw), m(hh)).setRestitution(rest).setFriction(0.3), body);
        };
        fixed(W / 2, GROUND + 30, 400, 30, 0.8);             // ground (top face at y = 760)
        fixed(-30, 400, 30, 800, 0.8);                       // left wall
        fixed(W + 30, 400, 30, 800, 0.8);                    // right wall
        fixed(W / 2, -30, 400, 30, 0.8);                     // ceiling
        const barH = (BAR_BOTTOM - BAR_TOP) / 2, barY = (BAR_TOP + BAR_BOTTOM) / 2;
        fixed(GOAL_W / 2, barY, GOAL_W / 2, barH, 0.7);      // crossbars
        fixed(W - GOAL_W / 2, barY, GOAL_W / 2, barH, 0.7);

        this.heads = [0, 1].map((i) => {
            const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
                .setTranslation(m(this.pos[i].x), m(this.pos[i].y)).lockRotations().setCcdEnabled(true));
            world.createCollider(RAPIER.ColliderDesc.ball(m(HEAD_R)).setDensity(3).setRestitution(0.25).setFriction(0), body);
            return body;
        });
        this.ballBody = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
            .setTranslation(m(this.ball.x), m(this.ball.y)).setLinearDamping(0.12).setAngularDamping(1).setCcdEnabled(true));
        world.createCollider(RAPIER.ColliderDesc.ball(m(BALL_R)).setDensity(0.6).setRestitution(0.85).setFriction(0.2)
            .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max), this.ballBody);
        this.resetPositions();
        this.pe = COUNT_MS;
    }

    resetPositions() {
        const m = (px) => px / PPM;
        const starts = [{ x: 150, y: GROUND - HEAD_R }, { x: 390, y: GROUND - HEAD_R }];
        for (const i of [0, 1]) {
            this.heads[i].setTranslation({ x: m(starts[i].x), y: m(starts[i].y) }, true);
            this.heads[i].setLinvel({ x: 0, y: 0 }, true);
            this.facing[i] = i === 0 ? 1 : -1;
            this.kickT[i] = 0;
        }
        this.ballBody.setTranslation({ x: m(W / 2), y: m(430) }, true);
        this.ballBody.setLinvel({ x: 0, y: 0 }, true);
        this.ballBody.setAngvel(0, true);
        this.restMs = 0;
        this.syncPositions();
    }

    syncPositions() {
        for (const i of [0, 1]) {
            const t = this.heads[i].translation();
            this.pos[i] = { x: t.x * PPM, y: t.y * PPM };
        }
        const b = this.ballBody.translation();
        this.ball = { x: b.x * PPM, y: b.y * PPM };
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
        if (!this.sim || !this.world) return;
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
            const h = this.held[i], body = this.heads[i];
            const v = body.linvel(), p = body.translation();
            const dir = (h.right ? 1 : 0) - (h.left ? 1 : 0);
            if (dir !== 0) this.facing[i] = dir;
            const target = dir * HEAD_SPEED;
            const acc = (dir !== 0 ? HEAD_ACCEL : HEAD_BRAKE) * s;
            let vx = v.x + clamp(target - v.x, -acc, acc), vy = v.y;
            const onGround = p.y * PPM + HEAD_R >= GROUND - 4 && v.y > -1;
            if (h.jump && onGround) vy = -JUMP_V;
            const sp = Math.hypot(vx, vy);
            if (sp > HEAD_MAX) { vx *= HEAD_MAX / sp; vy *= HEAD_MAX / sp; }
            body.setLinvel({ x: vx, y: vy }, true);
        }

        // foot swings
        for (const i of [0, 1]) {
            if (this.kickT[i] <= 0) continue;
            const prog = 1 - this.kickT[i] / KICK_MS;
            if (!this.kickHit[i] && prog >= 0.12 && prog <= 0.8) {
                const hp = this.heads[i].translation();
                const foot = footPos(hp.x * PPM, hp.y * PPM, this.facing[i], this.swing(i));
                const bp = this.ballBody.translation();
                if (Math.hypot(bp.x * PPM - foot.x, bp.y * PPM - foot.y) <= FOOT_R + BALL_R + 14) {
                    const bv = this.ballBody.linvel(), hv = this.heads[i].linvel();
                    this.ballBody.setLinvel({ x: bv.x * 0.2 + this.facing[i] * 11 + hv.x * 0.3, y: Math.min(bv.y * 0.2, 0) - 6.5 }, true);
                    this.kickHit[i] = true;
                }
            }
            this.kickT[i] = Math.max(0, this.kickT[i] - dt);
        }

        this.world.step();

        // cap the ball speed
        const bv = this.ballBody.linvel(), bs = Math.hypot(bv.x, bv.y);
        if (bs > BALL_MAX) this.ballBody.setLinvel({ x: bv.x * BALL_MAX / bs, y: bv.y * BALL_MAX / bs }, true);
        this.syncPositions();

        // ball resting somewhere awkward (on a crossbar, in a corner): give it a nudge to the middle
        if (bs < 0.4) this.restMs += dt; else this.restMs = 0;
        if (this.restMs > 2500) {
            this.ballBody.setLinvel({ x: this.ball.x < W / 2 ? 3.5 : -3.5, y: -9 }, true);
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
        const body = (b) => {
            const t = b.translation(), v = b.linvel();
            return [r3(t.x), r3(t.y), r3(v.x), r3(v.y), r3(b.angvel())];
        };
        return {
            ph: this.phase, pe: Math.round(this.pe), sc: this.scores.slice(),
            hd: [body(this.heads[0]), body(this.heads[1])],
            bl: body(this.ballBody),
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
        if (!s || !this.world) return;
        const put = (b, a) => {
            b.setTranslation({ x: a[0], y: a[1] }, true);
            b.setLinvel({ x: a[2], y: a[3] }, true);
            b.setAngvel(a[4], true);
        };
        put(this.heads[0], s.hd[0]);
        put(this.heads[1], s.hd[1]);
        put(this.ballBody, s.bl);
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
        this.syncPositions();
    }

    visualState() {
        return {
            h0: [this.pos[0].x, this.pos[0].y], h1: [this.pos[1].x, this.pos[1].y],
            ball: [this.ball.x, this.ball.y]
        };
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

    destroy() {
        try { if (this.world) this.world.free(); } catch (e) { /* already freed */ }
        this.world = null;
    }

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

        if (!this.world) return;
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
