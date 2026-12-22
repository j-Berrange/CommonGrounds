// Sumo push (realtime). Two heavy pucks on a round platform that starts shrinking 10 s into each
// round. A puck whose CENTRE leaves the platform loses the round. Best of 3 rounds.
// Custom physics (mass + elastic collision): the pucks follow the joystick with a max speed and
// smooth acceleration; the dash button adds a velocity burst (1.5 s cooldown, enforced on the server).
// 45 s per round: the puck closer to the centre wins the round.

import { Minigame } from './Minigame.js';
import { text, circle } from './util/draw.js';
import { clamp } from './util/vec.js';

const W = 540, H = 960;
const CX = W / 2, CY = H / 2;
const R0 = 250, MIN_R = 95;
const SHRINK_AFTER_MS = 10000, SHRINK_RATE = 7;      // px/s
const PUCK_R = 34;
const MAX_V = 340, ACCEL = 4.5;                      // target speed and how fast the puck follows the stick (1/s)
const DASH_V = 620, DASH_CD_MS = 1500, SPEED_CAP = 900;
const RESTITUTION = 0.8;
const ROUND_MS = 45000, BANNER_MS = 1500, RESULT_MS = 1800;
const ROUNDS_TO_WIN = 2, MAX_ROUNDS = 3;
const START = [{ x: CX - 120, y: CY }, { x: CX + 120, y: CY }];
const r1 = (v) => Math.round(v * 10) / 10;

export class Sumo extends Minigame {
    static meta = {
        id: 'sumo',
        title: 'Sumo Push',
        goal: 'Push the other puck off the platform. Best of 3 rounds.',
        kind: 'realtime',
        maxDurationMs: MAX_ROUNDS * (BANNER_MS + ROUND_MS + RESULT_MS) + 4000,
        howTo: { touch: 'Steer with the stick and tap Dash to ram the other puck. The platform shrinks!', keys: 'WASD or arrows to move, Space to dash. The platform shrinks!' },
        controls: [
            { type: 'joystick', id: 'move', side: 'left' },
            { type: 'button', id: 'dash', label: 'Dash', keys: ['Space'] }
        ],
        twoEnded: false,
        assets: [],
        sounds: ['whoosh', 'sumo-hit', 'sumo-fall', 'sumo-rumble'],
        enabled: true,
        interpolate: ['pk', 'r'],
        predict: true
    };

    init() {
        this.round = 0;
        this.phase = 'banner';          // banner | play | result | done
        this.phaseEnd = 0;
        this.roundStart = 0;
        this.platR = R0;
        this.pos = [{ x: START[0].x, y: START[0].y }, { x: START[1].x, y: START[1].y }];
        this.vel = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
        this.stick = [{ x: 0, y: 0 }, { x: 0, y: 0 }];
        this.dashHeld = [false, false];
        this.dashReadyAt = [0, 0];
        this.last = null;               // { w, why } of the last finished round
        this.over = false;
        if (this.sim) this.startRound(0);
    }

    startRound(at) {
        this.round += 1;
        this.phase = 'banner';
        this.phaseEnd = at + BANNER_MS;
        this.platR = R0;
        for (let i = 0; i < 2; i++) {
            this.pos[i] = { x: START[i].x, y: START[i].y };
            this.vel[i] = { x: 0, y: 0 };
        }
        this.dashReadyAt = [0, 0];
    }

    // ---------------------------------------------------------------- input
    onInput(playerIndex, input) {
        if (!input || typeof input !== 'object') return;
        if (playerIndex !== 0 && playerIndex !== 1) return;
        if (input.id === 'move') {
            let x = Number(input.x), y = Number(input.y);
            if (!Number.isFinite(x) || !Number.isFinite(y)) return;
            x = clamp(x, -1, 1); y = clamp(y, -1, 1);
            const l = Math.hypot(x, y);
            if (l > 1) { x /= l; y /= l; }
            if (l < 0.12) { x = 0; y = 0; }
            if (this.sim) this.stick[playerIndex] = { x, y };
        } else if (input.id === 'dash') {
            if (!this.sim) return;
            const down = input.down === true;
            const was = this.dashHeld[playerIndex];
            this.dashHeld[playerIndex] = down;
            if (down && !was) this.tryDash(playerIndex);
        }
    }

    tryDash(p) {
        if (this.phase !== 'play') return;
        if (this.elapsedMs < this.dashReadyAt[p]) return;
        const s = this.stick[p], v = this.vel[p];
        let dx = s.x, dy = s.y;
        if (Math.hypot(dx, dy) < 0.2) {
            const sp = Math.hypot(v.x, v.y);
            if (sp > 20) { dx = v.x / sp; dy = v.y / sp; }
            else {
                const o = this.pos[1 - p], m = this.pos[p];
                const l = Math.hypot(o.x - m.x, o.y - m.y) || 1;
                dx = (o.x - m.x) / l; dy = (o.y - m.y) / l;
            }
        } else { const l = Math.hypot(dx, dy); dx /= l; dy /= l; }
        v.x += dx * DASH_V; v.y += dy * DASH_V;
        const sp = Math.hypot(v.x, v.y);
        if (sp > SPEED_CAP) { v.x *= SPEED_CAP / sp; v.y *= SPEED_CAP / sp; }
        this.dashReadyAt[p] = this.elapsedMs + DASH_CD_MS;
    }

    // ---------------------------------------------------------------- simulation (server and predicting client)
    step(dtMs) {
        if (!this.sim) return;
        const dt = dtMs / 1000, now = this.elapsedMs;
        if (this.phase === 'banner') {
            if (now >= this.phaseEnd) { this.phase = 'play'; this.roundStart = now; }
            return;
        }
        if (this.phase === 'done') return;
        if (this.phase === 'result') {
            this.movePucks(dt, false);
            if (now >= this.phaseEnd) {
                if (this.over) this.phase = 'done';
                else this.startRound(now);
            }
            return;
        }
        // play
        const t = now - this.roundStart;
        this.platR = t > SHRINK_AFTER_MS ? Math.max(MIN_R, R0 - (t - SHRINK_AFTER_MS) / 1000 * SHRINK_RATE) : R0;
        this.movePucks(dt, true);

        const d = this.pos.map(p => Math.hypot(p.x - CX, p.y - CY));
        const out0 = d[0] > this.platR, out1 = d[1] > this.platR;
        if (out0 || out1) {
            let w;
            // exact ties go to player 0 (no rng here: the client's rng state is not synced)
            if (out0 && out1) w = d[0] <= d[1] ? 0 : 1;
            else w = out0 ? 1 : 0;
            return this.endRound(w, 'out');
        }
        if (t >= ROUND_MS) {
            const w = d[0] <= d[1] ? 0 : 1;
            this.endRound(w, 'time');
        }
    }

    movePucks(dt, controlled) {
        for (let i = 0; i < 2; i++) {
            const v = this.vel[i], s = controlled ? this.stick[i] : { x: 0, y: 0 };
            const k = Math.min(1, ACCEL * dt);
            v.x += (s.x * MAX_V - v.x) * k;
            v.y += (s.y * MAX_V - v.y) * k;
            this.pos[i].x += v.x * dt;
            this.pos[i].y += v.y * dt;
        }
        // elastic collision, equal masses
        const a = this.pos[0], b = this.pos[1];
        let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        const min = PUCK_R * 2;
        if (d < min) {
            if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
            const nx = dx / d, ny = dy / d;
            const push = (min - d) / 2;
            a.x -= nx * push; a.y -= ny * push;
            b.x += nx * push; b.y += ny * push;
            const va = this.vel[0], vb = this.vel[1];
            const vn = (va.x - vb.x) * nx + (va.y - vb.y) * ny;      // > 0 when approaching
            if (vn > 0) {
                const j = (1 + RESTITUTION) * vn / 2;
                va.x -= j * nx; va.y -= j * ny;
                vb.x += j * nx; vb.y += j * ny;
            }
        }
    }

    endRound(w, why) {
        this.scores[w] += 1;
        this.last = { w, why };
        this.phase = 'result';
        this.phaseEnd = this.elapsedMs + RESULT_MS;
        this.over = this.scores[w] >= ROUNDS_TO_WIN || this.round >= MAX_ROUNDS;
    }

    isFinished() {
        if (this.phase !== 'done') return null;
        return { winner: this.scores[1] > this.scores[0] ? 1 : 0, reason: 'win' };
    }

    onTimeUp(final) {
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[1] > this.scores[0] ? 1 : 0 };
        // cannot normally happen (3 rounds always decide): fall back to who is closer to the centre
        const d0 = Math.hypot(this.pos[0].x - CX, this.pos[0].y - CY), d1 = Math.hypot(this.pos[1].x - CX, this.pos[1].y - CY);
        if (d0 !== d1) return { winner: d0 < d1 ? 0 : 1 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getSnapshot() {
        const p = this.pos, v = this.vel, now = this.elapsedMs;
        return {
            pk: [r1(p[0].x), r1(p[0].y), r1(p[1].x), r1(p[1].y)],
            v: [Math.round(v[0].x), Math.round(v[0].y), Math.round(v[1].x), Math.round(v[1].y)],
            r: r1(this.platR),
            ph: this.phase === 'banner' ? 0 : this.phase === 'play' ? 1 : this.phase === 'result' ? 2 : 3,
            until: Math.round(this.phaseEnd),
            rs: Math.round(this.roundStart),
            rd: this.round,
            sc: this.scores.slice(),
            cd: [Math.max(0, Math.round(this.dashReadyAt[0] - now)), Math.max(0, Math.round(this.dashReadyAt[1] - now))],
            lr: this.phase === 'result' || this.phase === 'done' ? this.last : null
        };
    }

    // ---------------------------------------------------------------- prediction
    getState() {
        const r3 = (v) => Math.round(v * 1000) / 1000;
        return {
            pos: this.pos.map(p => [r3(p.x), r3(p.y)]),
            vel: this.vel.map(v => [r3(v.x), r3(v.y)]),
            st: this.stick.map(s => [r3(s.x), r3(s.y)]),
            dh: this.dashHeld.map(d => !!d),
            dr: this.dashReadyAt.map(r3),
            r: r3(this.platR),
            ph: this.phase,
            pe: r3(this.phaseEnd),
            rs: r3(this.roundStart),
            rd: this.round,
            sc: this.scores.slice(),
            lr: this.last ? { w: this.last.w, why: this.last.why } : null,
            ov: this.over ? 1 : 0
        };
    }

    setState(s) {
        if (!s) return;
        this.pos = s.pos.map(p => ({ x: p[0], y: p[1] }));
        this.vel = s.vel.map(v => ({ x: v[0], y: v[1] }));
        this.stick = s.st.map(v => ({ x: v[0], y: v[1] }));
        this.dashHeld = s.dh.slice();
        this.dashReadyAt = s.dr.slice();
        this.platR = s.r;
        this.phase = s.ph;
        this.phaseEnd = s.pe;
        this.roundStart = s.rs;
        this.round = s.rd;
        this.scores = s.sc.slice();
        this.last = s.lr ? { w: s.lr.w, why: s.lr.why } : null;
        this.over = !!s.ov;
    }

    visualState() {
        return { p0: [this.pos[0].x, this.pos[0].y], p1: [this.pos[1].x, this.pos[1].y] };
    }
    soundEvents(a, b, me) {
        const ev = [];
        if (a.ph === 'banner' && b.ph === 'play' && b.rd > 1) ev.push({ s: 'count-go', k: 'p' + me, vol: 0.7 });
        if (a.ph === 'play' && b.ph === 'result' && b.lr) {
            if (b.lr.why === 'out') ev.push({ s: 'sumo-fall', k: 'p' + (1 - b.lr.w), sure: true });
            if (!b.ov) ev.push({ s: b.lr.w === me ? 'round-win' : 'round-lose', k: 'p' + me, sure: true, delay: 0.7 });
        }
        if (a.ph !== 'play') return ev;
        for (const i of [0, 1]) if (b.dr[i] > a.dr[i]) ev.push({ s: 'whoosh', k: 'p' + i, vol: i === me ? 1 : 0.6, gap: 400 });
        const dv = [0, 1].map(i => Math.hypot(b.vel[i][0] - a.vel[i][0], b.vel[i][1] - a.vel[i][1]));
        const d = Math.hypot(b.pos[0][0] - b.pos[1][0], b.pos[0][1] - b.pos[1][1]);
        if (d < 2 * PUCK_R + 6 && Math.min(dv[0], dv[1]) > 90) {
            ev.push({ s: 'sumo-hit', k: 'p' + (1 - me), vol: Math.min(1, 0.2 + Math.min(dv[0], dv[1]) / 500), jitter: 0.05, gap: 200 });
        }
        return ev;
    }
    /** A low rumble while the platform shrinks. */
    soundFrame() {
        if (this.phase === 'play' && this.platR < R0 && this.platR > MIN_R) this.sfxLoop('sumo-rumble');
    }
    ownKeys(me) { return ['p' + me]; }
    /** The opponent in the server's past while apart, predicted when close (so pushes line up). */
    timeWeights(vs, me) {
        const o = 1 - me, a = vs['p' + me], b = vs['p' + o];
        return { ['p' + o]: Minigame.nearW(Math.hypot(a[0] - b[0], a[1] - b[1]), 2 * PUCK_R + 20, 2 * PUCK_R + 160) };
    }

    // ---------------------------------------------------------------- client
    applySnapshot(s) {
        if (!s) return;
        if (Array.isArray(s.pk) && s.pk.length >= 4) {
            this.pos[0].x = s.pk[0]; this.pos[0].y = s.pk[1];
            this.pos[1].x = s.pk[2]; this.pos[1].y = s.pk[3];
        }
        if (Array.isArray(s.v) && s.v.length >= 4) {
            this.vel[0].x = s.v[0]; this.vel[0].y = s.v[1];
            this.vel[1].x = s.v[2]; this.vel[1].y = s.v[3];
        }
        if (typeof s.r === 'number') this.platR = s.r;
        this.phase = ['banner', 'play', 'result', 'done'][s.ph] || 'banner';
        this.phaseEnd = s.until || 0;
        this.roundStart = s.rs || 0;
        this.round = s.rd || this.round;
        if (Array.isArray(s.sc)) this.scores = s.sc;
        if (Array.isArray(s.cd)) {
            for (let i = 0; i < 2; i++) this.dashReadyAt[i] = this.elapsedMs + s.cd[i];
        }
        this.last = s.lr || this.last;
    }

    getHud() { return `Round ${Math.max(1, this.round)} of ${MAX_ROUNDS}`; }

    // ---------------------------------------------------------------- bot
    botInput(p, rng) {
        if (!this._bot) this._bot = [{ rel: false, ang: 0, until: -1 }, { rel: false, ang: 0, until: -1 }];
        const st = this._bot[p];
        if (st.rel) { st.rel = false; return { id: 'dash', down: false }; }
        if (this.phase !== 'play') return { id: 'move', x: 0, y: 0 };
        const me = this.pos[p], op = this.pos[1 - p];
        if (st.until < this.elapsedMs) { st.ang = rng.range(-0.45, 0.45); st.until = this.elapsedMs + 450; }
        const ox = op.x - CX, oy = op.y - CY, ol = Math.hypot(ox, oy) || 1;
        // stand on the centre side of the opponent so a push sends it outward
        const px = op.x - ox / ol * 60, py = op.y - oy / ol * 60;
        const toOp = Math.hypot(op.x - me.x, op.y - me.y);
        let tx = toOp < 130 ? op.x : px, ty = toOp < 130 ? op.y : py;
        let dx = tx - me.x, dy = ty - me.y;
        // stay away from the edge
        const mx = me.x - CX, my = me.y - CY, mr = Math.hypot(mx, my);
        if (mr > this.platR - 55) { dx = -mx; dy = -my; }
        const l = Math.hypot(dx, dy) || 1;
        dx /= l; dy /= l;
        const c = Math.cos(st.ang), s = Math.sin(st.ang);
        const sx = dx * c - dy * s, sy = dx * s + dy * c;
        const outward = (op.x - me.x) * mx + (op.y - me.y) * my > 0 && mr > this.platR - 90;
        if (this.elapsedMs >= this.dashReadyAt[p] && toOp < 125 && !outward && rng.chance(0.3)) {
            st.rel = true;
            return { id: 'dash', down: true };
        }
        return { id: 'move', x: sx, y: sy };
    }

    // ---------------------------------------------------------------- render
    render(ctx, view) {
        const { colors } = view;
        const me = view.playerIndex ?? 0, other = 1 - me;
        const now = this.elapsedMs;           // simulation time
        const [mx, my] = this.vis('p' + me, this.pos[me].x, this.pos[me].y);
        const [ox, oy] = this.vis('p' + other, this.pos[other].x, this.pos[other].y);
        const myPos = { x: mx, y: my };

        // background and platform
        ctx.fillStyle = colors.panel;
        ctx.fillRect(0, 0, W, H);
        circle(ctx, CX, CY, R0 + 14, null, colors.line, 3);                 // where the platform started
        const shrinking = this.platR < R0 - 0.5;
        circle(ctx, CX, CY, this.platR, colors.card, shrinking ? colors.accent : colors.ink, 7);
        circle(ctx, CX, CY, Math.max(10, this.platR * 0.35), null, colors.line, 3);
        circle(ctx, CX, CY, 6, colors.line);

        // pucks (a puck beyond the edge shrinks away)
        const drawPuck = (pos, col, isMe) => {
            const dist = Math.hypot(pos.x - CX, pos.y - CY);
            const sc = dist > this.platR ? clamp(1 - (dist - this.platR) / 70, 0.15, 1) : 1;
            const rr = PUCK_R * sc;
            circle(ctx, pos.x, pos.y, rr, col, colors.ink, 5);
            circle(ctx, pos.x, pos.y, rr * 0.5, null, colors.ink, 3);
            if (isMe && sc === 1) {
                // dash cooldown ring
                const rem = Math.max(this.dashReadyAt[me] - this.elapsedMs, 0);
                const frac = clamp(1 - rem / DASH_CD_MS, 0, 1);
                ctx.save();
                ctx.lineWidth = 6;
                ctx.lineCap = 'round';
                ctx.strokeStyle = colors.line;
                ctx.beginPath(); ctx.arc(pos.x, pos.y, PUCK_R + 11, 0, Math.PI * 2); ctx.stroke();
                ctx.strokeStyle = frac >= 1 ? colors.accent : colors.muted;
                ctx.beginPath(); ctx.arc(pos.x, pos.y, PUCK_R + 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
                ctx.restore();
            }
        };
        drawPuck({ x: ox, y: oy },other === 0 ? colors.p1 : colors.p2, false);
        drawPuck(myPos, me === 0 ? colors.p1 : colors.p2, true);
        text(ctx, view, 'YOU', myPos.x, myPos.y + PUCK_R + 28, { size: 18, color: colors.muted });

        // round timer
        if (this.phase === 'play') {
            const left = Math.max(0, Math.ceil((ROUND_MS - (now - this.roundStart)) / 1000));
            text(ctx, view, String(left), CX, 56, { size: 34, color: left <= 10 ? colors.p2 : colors.muted });
            if (!shrinking && now - this.roundStart > SHRINK_AFTER_MS - 3000) {
                text(ctx, view, 'Platform shrinking!', CX, 96, { size: 24, color: colors.accent });
            }
        }
        // banners
        if (this.phase === 'banner') {
            text(ctx, view, `Round ${this.round}`, CX, CY - 160, { size: 72, color: colors.ink });
            text(ctx, view, 'Push them off!', CX, CY - 100, { size: 26, color: colors.muted });
        } else if ((this.phase === 'result' || this.phase === 'done') && this.last) {
            const w = this.last.w;
            const who = w === me ? 'You win the round' : (this.playerNames[w] || 'They') + ' wins the round';
            text(ctx, view, who, CX, CY - 160, { size: 40, color: w === 0 ? colors.p1 : colors.p2 });
            text(ctx, view, this.last.why === 'time' ? 'Closer to the centre' : 'Pushed off', CX, CY - 116, { size: 24, color: colors.muted });
        }
    }
}
