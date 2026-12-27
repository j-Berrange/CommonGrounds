// Hoops (solo game). 40 s of free throws each, at the same time. Flick the ball toward the hoop
// (side view: ball bottom left, hoop near the top right). Swish (nothing touched) = 3, any other
// basket = 2. The hoop starts moving side to side after 5 baskets.
//
// The client runs its own simple 2D physics (gravity, a rim made of two small circles, a
// backboard, side walls) and reports { score, done, round, shots, baskets }. The server never
// simulates; it validates reports and decides. Tie after 40 s: 10 s sudden-death rounds, repeated
// until the round scores differ (the server advances rounds from the reports and announces the
// round number in its snapshot). The overtime budget is 60 s; if still level, the rng decides.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const W = 540, H = 960;
const ROUND_MS = 40000;
const SUDDEN_MS = 10000;
const OVERTIME_BUDGET_MS = 60000;

// physics (px and ms)
const G = 0.0018;                // px / ms^2
const BALL_R = 22;
const BX = 95, BY = 830;         // ball start
const HOOP_Y = 300;
const HOOP_X0 = 330;             // rim centre when the hoop is still
const HOOP_AMP = 95;             // side to side range once it moves
const RIM_HALF = 52;             // rim circles at centre +/- this
const RIM_R = 5;
const REST_RIM = 0.6, REST_BOARD = 0.55, REST_WALL = 0.6;
const MIN_CYCLE_MS = 900;        // at least this long from one launch to the next ball
const MAX_FLIGHT_MS = 5500;
const MAX_SPEED = 3.2;           // px / ms
const MIN_SPEED = 0.7;
const SUB_MS = 4;
const MOVE_AFTER = 5;            // baskets in the round before the hoop moves

export class Hoops extends Minigame {
    static meta = {
        id: 'hoops',
        title: 'Hoops',
        goal: 'Flick the ball into the hoop. Swish = 3, basket = 2. Highest score wins.',
        kind: 'solo',
        maxDurationMs: 42000,
        howTo: { touch: 'Flick the ball upward toward the hoop.', keys: 'Press, drag up and release the mouse to shoot.' },
        controls: [{ type: 'drag', id: 'shot' }],
        twoEnded: false,
        assets: [],
        sounds: ['whoosh', 'hoop-rim', 'hoop-board', 'ball-bounce', 'net', 'perfect', 'buzzer'],
        enabled: true,
        interpolate: []
    };

    init() {
        // shared state
        this.round = 0;                 // 0 = the 40 s game, 1, 2, ... = sudden death rounds
        this.base = [0, 0];             // cumulative scores at the start of the current round
        this.roundStartServer = 0;      // server: elapsed ms when this round began
        // client state
        this.roundStart = 0;            // elapsed ms when this client's round began
        this.roundLen = ROUND_MS;
        this.total = 0;                 // my cumulative score
        this.shots = 0;
        this.baskets = 0;
        this.done = false;
        this.resetRound();
    }

    resetRound() {
        this.roundBaskets = 0;
        this.hoopPhase = 0;
        this.hoopX = HOOP_X0;
        this.ball = { x: BX, y: BY, vx: 0, vy: 0 };
        this.state = 'ready';           // ready | flying | wait
        this.launchAt = -1e9;
        this.resetAt = 0;
        this.touched = false;
        this.scored = false;
        this.drag = null;
        this.aimV = null;
        this.pop = null;                // { text, at, color }
        this.netAt = -1e9;
        this.hint = '';
        this.hintAt = -1e9;
        this.movingAt = -1e9;
    }

    // ---------------------------------------------------------------- input (client)
    onInput(playerIndex, input) {
        if (!input || input.id !== 'shot') return;
        const x = Number(input.x), y = Number(input.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        if (x < -50 || x > W + 50 || y < -50 || y > H + 50) return;
        if (this.isServer) return;                       // solo: the server never plays
        if (this.done || this.elapsedMs <= 0) return;
        const t = this.now();
        const phase = input.phase;
        if (phase === 'start') {
            if (this.state !== 'ready' || y < 330) { this.drag = null; return; }
            this.drag = { samples: [{ x, y, t }] };
            this.aimV = null;
        } else if (phase === 'move') {
            if (!this.drag) return;
            this.drag.samples.push({ x, y, t });
            if (this.drag.samples.length > 16) this.drag.samples.shift();
            this.aimV = this.releaseVelocity(this.drag.samples, { x, y, t }, false);
        } else if (phase === 'end') {
            const d = this.drag;
            this.drag = null; this.aimV = null;
            if (!d || this.state !== 'ready') return;
            const v = this.releaseVelocity(d.samples, { x, y, t }, true);
            if (!v || v.vy > -0.45 || Math.hypot(v.vx, v.vy) < MIN_SPEED) {
                this.hint = 'Flick up, faster!'; this.hintAt = this.elapsedMs;
                return;
            }
            this.launch(v);
        }
    }

    /** Velocity (px/ms) of the gesture from the samples in the last ~110 ms. */
    releaseVelocity(samples, end, forLaunch) {
        if (!samples.length) return null;
        let ref = null;
        for (const s of samples) { if (end.t - s.t <= 110) { ref = s; break; } }
        if (!ref) ref = samples[samples.length - 1];
        let dt = end.t - ref.t;
        if (dt < 6) {                                   // end sample arrived with the last move: use the one before
            const i = samples.indexOf(ref);
            if (i > 0) { ref = samples[i - 1]; dt = end.t - ref.t; }
        }
        if (dt < 6) return null;
        let vx = (end.x - ref.x) / dt, vy = (end.y - ref.y) / dt;
        const sp = Math.hypot(vx, vy);
        if (sp > MAX_SPEED) { vx *= MAX_SPEED / sp; vy *= MAX_SPEED / sp; }
        return { vx, vy };
    }

    launch(v) {
        this.ball = { x: BX, y: BY, vx: v.vx, vy: v.vy };
        this.state = 'flying';
        this.launchAt = this.elapsedMs;
        this.touched = false;
        this.scored = false;
        this.shots += 1;
        this.sfx('whoosh', { vol: 0.7, jitter: 0.06 });
    }

    /** A hit sound, louder for a faster ball (v in px/ms). */
    knock(name, v) { if (v > 0.12) this.sfx(name, { vol: Math.min(1, 0.25 + v * 0.6), jitter: 0.05 }); }

    // ---------------------------------------------------------------- simulation (client)
    step(dtMs) {
        if (this.isServer) return;
        if (this.elapsedMs <= 0) return;
        const t = this.elapsedMs;

        // round clock
        if (!this.done && t - this.roundStart >= this.roundLen) {
            this.done = true;
            this.sfx('buzzer');
            this.state = 'wait';
            this.drag = null; this.aimV = null;
        }
        if (this.done) return;

        let dt = Math.max(0, Math.min(dtMs || 16, 50));
        // moving hoop
        if (this.roundBaskets >= MOVE_AFTER) {
            const spd = 0.0016 + 0.00007 * Math.min(10, this.roundBaskets - MOVE_AFTER);
            this.hoopPhase += spd * dt;
            this.hoopX = HOOP_X0 + HOOP_AMP * Math.sin(this.hoopPhase);
        }

        if (this.state === 'flying' || (this.state === 'wait' && this.ballVisible())) {
            let left = dt;
            while (left > 0) {
                const h = Math.min(SUB_MS, left);
                left -= h;
                this.stepBall(h);
            }
            if (this.state === 'flying') {
                const b = this.ball;
                const lost = b.y > H + 70 || t - this.launchAt > MAX_FLIGHT_MS;
                if (lost) this.beginWait(t);
            }
        }
        if (this.state === 'wait' && t >= this.resetAt) {
            this.ball = { x: BX, y: BY, vx: 0, vy: 0 };
            this.state = 'ready';
        }
    }

    ballVisible() { return this.ball.y < H + 90; }

    beginWait(t) {
        this.state = 'wait';
        this.resetAt = Math.max(t + 250, this.launchAt + MIN_CYCLE_MS);
    }

    stepBall(h) {
        const b = this.ball;
        const prevY = b.y;
        b.vy += G * h;
        b.x += b.vx * h;
        b.y += b.vy * h;

        // side walls
        if (b.x < BALL_R || b.x > W - BALL_R) this.knock('ball-bounce', Math.abs(b.vx));
        if (b.x < BALL_R) { b.x = BALL_R; b.vx = Math.abs(b.vx) * REST_WALL; }
        else if (b.x > W - BALL_R) { b.x = W - BALL_R; b.vx = -Math.abs(b.vx) * REST_WALL; }

        // rim (two small circles) and backboard
        const rx0 = this.hoopX - RIM_HALF, rx1 = this.hoopX + RIM_HALF;
        this.hitCircle(b, rx0, HOOP_Y, RIM_R, REST_RIM);
        this.hitCircle(b, rx1, HOOP_Y, RIM_R, REST_RIM);
        this.hitBoard(b, rx1 + 6, HOOP_Y - 135, rx1 + 18, HOOP_Y + 12);

        // a basket: the ball centre crosses the rim line going down, between the two rim circles
        if (!this.scored && this.state === 'flying' && prevY < HOOP_Y && b.y >= HOOP_Y && b.vy > 0 && b.x > rx0 && b.x < rx1) {
            this.scored = true;
            const pts = this.touched ? 2 : 3;
            this.total += pts;
            this.baskets += 1;
            this.roundBaskets += 1;
            if (this.playerIndex === 0 || this.playerIndex === 1) this.scores[this.playerIndex] = this.total;
            this.netAt = this.elapsedMs;
            this.sfx('net');
            if (pts === 3) this.sfx('perfect', { delay: 0.12 });
            this.pop = { text: pts === 3 ? 'SWISH +3' : '+2', at: this.elapsedMs, big: pts === 3 };
            if (this.roundBaskets === MOVE_AFTER) this.movingAt = this.elapsedMs;
            // the ball keeps falling through the net; the next ball comes after the minimum cycle
            this.beginWait(this.elapsedMs);
            this.state = 'wait';
        }
    }

    hitCircle(b, px, py, r, rest) {
        const dx = b.x - px, dy = b.y - py;
        const d = Math.hypot(dx, dy), minD = BALL_R + r;
        if (d >= minD || d < 1e-6) return;
        const nx = dx / d, ny = dy / d;
        b.x = px + nx * minD; b.y = py + ny * minD;
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
            this.knock('hoop-rim', -vn);
            b.vx -= (1 + rest) * vn * nx;
            b.vy -= (1 + rest) * vn * ny;
            b.vx *= 0.985; b.vy *= 0.985;
        }
        this.touched = true;
    }

    hitBoard(b, x0, y0, x1, y1) {
        const cx = Math.max(x0, Math.min(x1, b.x)), cy = Math.max(y0, Math.min(y1, b.y));
        let dx = b.x - cx, dy = b.y - cy;
        let d = Math.hypot(dx, dy);
        if (d >= BALL_R) return;
        if (d < 1e-6) { dx = -1; dy = 0; d = 1; }
        const nx = dx / d, ny = dy / d;
        b.x = cx + nx * BALL_R; b.y = cy + ny * BALL_R;
        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
            this.knock('hoop-board', -vn);
            b.vx -= (1 + REST_BOARD) * vn * nx;
            b.vy -= (1 + REST_BOARD) * vn * ny;
        }
        this.touched = true;
    }

    // ---------------------------------------------------------------- reporting
    getProgress() {
        return { score: this.total, done: this.done, round: this.round, shots: this.shots, baskets: this.baskets };
    }

    saveOwn() {
        const { round, base, roundStart, roundLen, total, shots, baskets, done, roundBaskets, hoopPhase } = this;
        return { round, base, roundStart, roundLen, total, shots, baskets, done, roundBaskets, hoopPhase };
    }

    /** A ball that was in the air is not saved: it is back at the start, and its shot counts. */
    loadOwn(saved) {
        Object.assign(this, saved);
        this.scores[this.playerIndex] = this.total;
    }

    getHud() {
        return this.round > 0 ? `Sudden death ${this.round}` : null;
    }

    // ---------------------------------------------------------------- server: reports and ending
    validateReport(playerIndex, r) {
        const isInt = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
        if (!isInt(r.score) || !isInt(r.shots) || !isInt(r.baskets) || !isInt(r.round)) return false;
        if (typeof r.done !== 'boolean') return false;
        if (r.round !== this.round) return false;                       // a report from another round
        if (r.baskets > r.shots || r.shots > 400) return false;
        if (r.score < 2 * r.baskets || r.score > 3 * r.baskets) return false;
        const played = this.elapsedMs + 1500;                           // generous: clients may be slightly ahead
        if (r.baskets > Math.floor(played / MIN_CYCLE_MS) + 1) return false;
        if (r.shots > Math.floor(played / MIN_CYCLE_MS) + 2) return false;
        const inRound = r.score - this.base[playerIndex];
        if (inRound < 0) return false;
        if (inRound > 3 * (Math.floor((this.elapsedMs - this.roundStartServer + 1500) / MIN_CYCLE_MS) + 1)) return false;
        const prev = this.reports[playerIndex];
        if (prev && (r.score < prev.score || r.baskets < prev.baskets || r.shots < prev.shots)) return false;
        if (r.done) {
            const len = this.round === 0 ? ROUND_MS : SUDDEN_MS;
            if (this.elapsedMs - this.roundStartServer < len - 2500) return false;   // cannot be done this early
        }
        return true;
    }

    onReport(playerIndex, report) {
        if (!report || typeof report !== 'object') return;
        if (!this.validateReport(playerIndex, report)) return;
        const prev = this.reports[playerIndex];
        if (prev && prev.round === report.round && prev.done) return;   // a finished round cannot change
        this.reports[playerIndex] = report;
        this.scores[playerIndex] = report.score;
    }

    roundDiff() {
        return [this.scores[0] - this.base[0], this.scores[1] - this.base[1]];
    }

    doneNow(i) {
        const r = this.reports[i];
        return !!(r && r.done && r.round === this.round);
    }

    isFinished() {
        if (!this.isServer) return null;
        if (!(this.doneNow(0) && this.doneNow(1))) return null;
        const d = this.roundDiff();
        if (d[0] !== d[1]) return { winner: d[0] > d[1] ? 0 : 1, reason: 'win' };
        if (this.round >= 1) this.nextRound();                          // sudden death tied again: another round
        return null;                                                    // round 0 tied: onTimeUp starts sudden death
    }

    nextRound() {
        this.round += 1;
        this.base = this.scores.slice();
        this.roundStartServer = this.elapsedMs;
    }

    onTimeUp(final) {
        const d = this.roundDiff();
        if (d[0] !== d[1]) return { winner: d[0] > d[1] ? 0 : 1 };
        if (!final) {
            if (this.round === 0) this.nextRound();                     // level after 40 s: first sudden-death round
            return { overtimeMs: OVERTIME_BUDGET_MS };
        }
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[0] > this.scores[1] ? 0 : 1 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getSnapshot() {
        return {
            scores: this.scores.slice(),
            done: [this.doneNow(0), this.doneNow(1)],
            rd: this.round,
            bs: this.base.slice()
        };
    }

    applySnapshot(s) {
        if (!s) return;
        super.applySnapshot(s);
        if (Number.isInteger(s.rd) && s.rd > this.round) {
            this.round = s.rd;
            this.base = Array.isArray(s.bs) ? s.bs.slice() : this.base;
            this.roundStart = this.elapsedMs;           // both clients start the round when the snapshot arrives
            this.roundLen = SUDDEN_MS;
            this.done = false;
            this.opponentDone = false;
            this.resetRound();
            this.sfx('count-go');                       // sudden death
        }
    }

    // ---------------------------------------------------------------- debug bot
    hoopXAt(ahead) {
        if (this.roundBaskets < MOVE_AFTER) return this.hoopX;
        const spd = 0.0016 + 0.00007 * Math.min(10, this.roundBaskets - MOVE_AFTER);
        return HOOP_X0 + HOOP_AMP * Math.sin(this.hoopPhase + spd * ahead);
    }

    botInput(playerIndex, rng) {
        if (this.done) return false;
        const bot = this._bot || (this._bot = { stage: 0, plan: null, skill: rng.range(0.008, 0.032), pace: rng.range(0.35, 0.8) });
        if (bot.stage === 0) {
            if (this.state !== 'ready' || !rng.chance(bot.pace)) return false;
            const T = rng.range(1100, 1350);
            const tx = this.hoopXAt(T) + rng.range(-6, 6), ty = HOOP_Y - 25;
            let vx = (tx - BX) / T, vy = (ty - BY - 0.5 * G * T * T) / T;
            vx += rng.range(-1, 1) * bot.skill;
            vy += rng.range(-1, 1) * bot.skill * 0.8;
            bot.plan = { vx, vy };
            bot.stage = 1;
            return { id: 'shot', phase: 'start', x: BX, y: BY };
        }
        if (this.state !== 'ready') { bot.stage = 0; return { id: 'shot', phase: 'end', x: BX, y: BY }; }
        if (bot.stage === 1) {
            bot.stage = 2;
            bot.lastMoveAt = this.now();
            return { id: 'shot', phase: 'move', x: BX, y: BY };
        }
        // release: the previous move point plus velocity x elapsed time
        bot.stage = 0;
        const dt = Math.max(8, this.now() - bot.lastMoveAt);
        const sp = Math.hypot(bot.plan.vx, bot.plan.vy);
        const k = sp > MAX_SPEED ? MAX_SPEED / sp : 1;
        return { id: 'shot', phase: 'end', x: BX + bot.plan.vx * k * dt, y: BY + bot.plan.vy * k * dt };
    }

    // ---------------------------------------------------------------- drawing
    render(ctx, view) {
        const { colors } = view;
        const t = this.elapsedMs;
        const hx = this.hoopX;
        const rx0 = hx - RIM_HALF, rx1 = hx + RIM_HALF;

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // floor
        roundRect(ctx, -20, 890, W + 40, 100, 0, colors.panel);
        ctx.strokeStyle = colors.ink; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0, 890); ctx.lineTo(W, 890); ctx.stroke();

        // timer and round banner
        const left = Math.max(0, this.roundLen - (t - this.roundStart));
        const secs = Math.ceil(left / 1000);
        text(ctx, view, this.round > 0 ? `SUDDEN DEATH ${this.round}` : 'Time', 40, 50, { size: 22, weight: 800, color: this.round > 0 ? colors.accent : colors.muted, align: 'left' });
        text(ctx, view, `${secs}`, 40, 100, { size: 56, weight: 900, color: secs <= 5 ? colors.p2 : colors.ink, align: 'left' });
        const other = (view.playerIndex ?? 0) === 0 ? 1 : 0;
        const rd = [this.scores[0] - this.base[0], this.scores[1] - this.base[1]];
        const me = view.playerIndex ?? 0;
        if (this.round > 0) {
            text(ctx, view, `This round: you ${rd[me]} · ${this.playerNames[other] || 'opponent'} ${rd[other]}`, W - 40, 60, { size: 22, weight: 800, color: colors.ink, align: 'right' });
        } else {
            text(ctx, view, `${this.playerNames[other] || 'Opponent'}: ${this.scores[other]}`, W - 40, 60, { size: 24, weight: 800, color: other === 0 ? colors.p1 : colors.p2, align: 'right' });
            text(ctx, view, `You: ${this.total}`, W - 40, 98, { size: 24, weight: 800, color: me === 0 ? colors.p1 : colors.p2, align: 'right' });
        }

        // backboard (behind the rim) and support
        roundRect(ctx, rx1 + 6, HOOP_Y - 135, 12, 147, 4, colors.card, colors.ink, 3);
        ctx.strokeStyle = colors.ink; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(rx1 + 18, HOOP_Y - 60); ctx.lineTo(W + 10, HOOP_Y - 60); ctx.stroke();

        // net (swings after a basket)
        const sw = Math.max(0, 1 - (t - this.netAt) / 500);
        const sway = Math.sin((t - this.netAt) / 40) * 8 * sw;
        ctx.strokeStyle = colors.muted; ctx.lineWidth = 2;
        ctx.beginPath();
        const nBot = HOOP_Y + 62 + sw * 6;
        for (let i = 0; i <= 4; i++) {
            const f = i / 4;
            ctx.moveTo(rx0 + (rx1 - rx0) * f, HOOP_Y);
            ctx.lineTo(hx + (f - 0.5) * 56 + sway, nBot);
        }
        ctx.moveTo(rx0 + 12, HOOP_Y + 22); ctx.lineTo(rx1 - 12, HOOP_Y + 22);
        ctx.moveTo(hx - 34 + sway * 0.6, HOOP_Y + 44); ctx.lineTo(hx + 34 + sway * 0.6, HOOP_Y + 44);
        ctx.stroke();

        // rim
        ctx.strokeStyle = colors.accent; ctx.lineWidth = 8; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(rx0, HOOP_Y); ctx.lineTo(rx1, HOOP_Y); ctx.stroke();
        ctx.lineCap = 'butt';
        circle(ctx, rx0, HOOP_Y, RIM_R + 1, colors.accent, colors.ink, 2);
        circle(ctx, rx1, HOOP_Y, RIM_R + 1, colors.accent, colors.ink, 2);

        // aim preview
        if (this.aimV && this.state === 'ready') {
            const v = this.aimV;
            for (let k = 1; k <= 22; k++) {
                const tt = k * 55;
                const x = BX + v.vx * tt, y = BY + v.vy * tt + 0.5 * G * tt * tt;
                if (y > H || x < 0 || x > W) break;
                circle(ctx, x, y, Math.max(2, 7 - k * 0.22), colors.ink);
            }
        }

        // ball
        if (this.state !== 'wait' || this.ballVisible()) {
            const b = this.ball;
            if (!(this.state === 'wait' && b.y >= H + 40)) {
                circle(ctx, b.x, b.y, BALL_R, colors.accent, colors.ink, 3);
                ctx.strokeStyle = colors.ink; ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(b.x - BALL_R, b.y); ctx.lineTo(b.x + BALL_R, b.y);
                ctx.moveTo(b.x, b.y - BALL_R); ctx.lineTo(b.x, b.y + BALL_R);
                ctx.stroke();
            }
        }
        if (this.state === 'ready' && this.shots === 0 && !this.aimV) {
            text(ctx, view, 'Flick up!', BX + 40, BY - 70, { size: 30, weight: 900, color: colors.ink, align: 'left' });
        }

        // popups and hints
        if (this.pop && t - this.pop.at < 900) {
            const f = (t - this.pop.at) / 900;
            text(ctx, view, this.pop.text, this.hoopX, HOOP_Y - 170 - f * 40, { size: this.pop.big ? 54 : 44, weight: 900, color: this.pop.big ? colors.accent : colors.ink });
        }
        if (this.hint && t - this.hintAt < 1200) text(ctx, view, this.hint, W / 2, 700, { size: 30, weight: 900, color: colors.muted });
        if (t - this.movingAt < 1500) text(ctx, view, 'The hoop is moving!', W / 2, 190, { size: 30, weight: 900, color: colors.p2 });

        if (this.done) {
            roundRect(ctx, 60, 520, W - 120, 150, 24, colors.card, colors.ink, 3);
            text(ctx, view, this.round > 0 ? 'Round over' : "Time's up!", W / 2, 575, { size: 44, weight: 900, color: colors.ink });
            text(ctx, view, this.opponentDone ? 'Comparing scores…' : 'Waiting for the other player…', W / 2, 630, { size: 22, weight: 700, color: colors.muted });
        }
    }
}
