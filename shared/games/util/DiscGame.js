// Base for turn games where players take turns sliding discs from one spot: Shuffleboard and
// Closest to the Dot. Not a game itself (not in registry.js). A subclass gives static court (see
// discs.js, plus vmax and perPlayer) and setup(), updateScores(), decide(), drawCourt().
//
// Aiming: pull back anywhere on the arena and let go; the disc goes the opposite way, a longer pull
// is a faster shot. prepareInput() turns the drag into a launch velocity, so the server gets exactly
// the shot the player saw.
//
// A shot: the server works out the whole roll at once and stays in phase "roll" while it plays.
// Snapshots carry the discs from before the shot plus the launch velocity, and every client plays the
// same roll back (the shooter from the moment of release, the other when the snapshot arrives).

import { Minigame } from '../Minigame.js';
import { simulateShot } from './discs.js';
import { text, roundRect, circle } from './draw.js';

const TURN_MS = 12000;
const GRACE_MS = 500;           // the server waits this much longer, for a shot released at 0
const SETTLE_MS = 450;          // still moment after a roll, also covers the other client's delay
const OVER_MS = 2600;
const PULL_MIN = 24, PULL_MAX = 260;
const FRAME_MS = 1000 / 60;
const PENDING_MS = 2500;        // a local shot the server never confirmed is dropped after this
const MAX_SUDDEN = 3;

export class DiscGame extends Minigame {
    init() {
        this.starter = this.rng() < 0.5 ? 0 : 1;
        this.turn = this.starter;
        this.phase = 'aim';                 // aim | roll | over
        this.tEnd = TURN_MS;
        this.discs = [];                    // [{ p, x, y }] at rest
        this.left = [this.court.perPlayer, this.court.perPlayer];
        this.shotNo = 0;
        this.shot = null;                   // { p, vx, vy, at } while rolling
        this.aim = null;                    // [vx, vy] the current player is aiming (shown to the other one)
        this.sudden = 0;                    // sudden-death round, 0 = the normal game
        this.winner = null;
        this.resolveAt = 0;
        this.result = null;                 // server: simulateShot() of the current shot
        // client only
        this.pull = null;                   // { x, y } where the drag started
        this.myAim = null;
        this.play = null;                   // { n, p, vx, vy, start, sim, pending }
        this.played = 0;                    // highest shot number played back
        this.hintAt = -1e9;
        this.aimShown = null;
        this.setup();
    }

    get court() { return this.constructor.court; }

    // ---- subclass hooks ----
    setup() { }
    /** Server: set this.scores from this.discs. */
    updateScores() { }
    /** Server, after the last disc of a round: 0, 1, or null for a tie. */
    decide() { return null; }
    drawCourt(ctx, view, discs) { }
    /** Short text under the winner line. */
    overText() { return ''; }

    // ---- input ----
    /** Drag -> launch velocity, or null when the pull is too short or not backwards. */
    velocity(x, y) {
        if (!this.pull || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        const dx = this.pull.x - x, dy = this.pull.y - y;
        const d = Math.hypot(dx, dy);
        if (d < PULL_MIN || dy > -0.2 * d) return null;
        const v = this.court.vmax * Math.min(1, d / PULL_MAX);
        return [Math.round(dx / d * v * 10) / 10, Math.round(dy / d * v * 10) / 10];
    }

    prepareInput(input) {
        if (!input || input.id !== 'shot' || input.vx !== undefined) return input;
        if (input.phase === 'start') {
            this.pull = this.canShoot() ? { x: input.x, y: input.y } : null;
            return { id: 'shot', phase: 'start' };
        }
        const had = !!this.pull;
        const v = this.velocity(input.x, input.y);
        if (input.phase === 'end') {
            this.pull = null;
            if (had && !v) this.hintAt = this.elapsedMs;
        }
        const out = { id: 'shot', phase: input.phase };
        if (v) { out.vx = v[0]; out.vy = v[1]; }
        return out;
    }

    validShot(input) {
        const { vx, vy } = input;
        if (typeof vx !== 'number' || typeof vy !== 'number' || !Number.isFinite(vx) || !Number.isFinite(vy)) return false;
        const v = Math.hypot(vx, vy);
        return v >= this.court.vmax * 0.05 && v <= this.court.vmax + 1 && vy < 0;
    }

    canShoot() {
        return this.phase === 'aim' && this.turn === this.playerIndex && !this.animating() && this.elapsedMs < this.tEnd;
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'shot') return;
        const ok = this.validShot(input);
        if (!this.isServer) {
            this.myAim = input.phase === 'move' && ok && this.pull ? [input.vx, input.vy] : null;
            if (input.phase === 'end' && ok && this.canShoot()) {
                this.startPlay(this.shotNo + 1, playerIndex, input.vx, input.vy, this.elapsedMs, true);
            }
            return;
        }
        if (this.phase !== 'aim' || this.turn !== playerIndex) return;
        if (input.phase === 'move') this.aim = ok ? [input.vx, input.vy] : null;
        else if (input.phase === 'end') {
            this.aim = null;
            if (ok) this.launch(playerIndex, input.vx, input.vy);
        }
    }

    // ---- server ----
    launch(p, vx, vy) {
        this.shotNo += 1;
        this.left[p] -= 1;
        this.aim = null;
        this.shot = { p, vx, vy, at: Math.round(this.elapsedMs) };
        this.result = simulateShot(this.discs, this.shot, this.court);
        this.phase = 'roll';
        this.resolveAt = this.elapsedMs + (this.result.frames.length - 1) * FRAME_MS + SETTLE_MS;
    }

    step() {
        if (!this.isServer) return;
        const t = this.elapsedMs;
        if (this.phase === 'aim' && t >= this.tEnd + GRACE_MS) {
            // out of time: the shot being aimed goes, else a careless one
            const v = this.court.vmax * this.rng.range(0.4, 0.65);
            const a = this.aim || [Math.round(v * this.rng.range(-0.15, 0.15)), -Math.round(v)];
            this.launch(this.turn, a[0], a[1]);
        } else if (this.phase === 'roll' && t >= this.resolveAt) {
            this.discs = this.result.final;
            this.result = null;
            this.shot = null;
            this.updateScores();
            this.next();
        }
    }

    next() {
        if (this.left[0] > 0 || this.left[1] > 0) {
            const other = this.turn === 0 ? 1 : 0;
            this.beginTurn(this.left[other] > 0 ? other : this.turn);
            return;
        }
        let w = this.decide();
        if (w === null && this.sudden >= MAX_SUDDEN) w = this.rng() < 0.5 ? 0 : 1;
        if (w !== null) {
            this.winner = w;
            this.phase = 'over';
            this.resolveAt = this.elapsedMs + OVER_MS;
            return;
        }
        // level: a clear court and one disc each, the other player starts
        this.sudden += 1;
        this.discs = [];
        this.left = [1, 1];
        this.starter = this.starter === 0 ? 1 : 0;
        this.onSudden();
        this.beginTurn(this.starter);
    }

    onSudden() { }

    beginTurn(p) {
        this.turn = p;
        this.phase = 'aim';
        this.aim = null;
        this.tEnd = this.elapsedMs + TURN_MS;
    }

    isFinished() {
        if (this.phase === 'over' && this.elapsedMs >= this.resolveAt) return { winner: this.winner, reason: 'win' };
        return null;
    }

    onTimeUp(final) {
        if (this.winner !== null) return { winner: this.winner };
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[1] > this.scores[0] ? 1 : 0 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getSnapshot() {
        const s = this.shot;
        return {
            d: this.discs.map(d => [d.p, d.x, d.y]), n: this.shotNo, turn: this.turn, ph: this.phase, tE: Math.round(this.tEnd),
            sh: s ? [s.p, s.vx, s.vy, s.at] : null, aim: this.aim, lf: this.left.slice(), sd: this.sudden,
            st: this.starter, w: this.winner, sc: this.scores.slice()
        };
    }

    // ---- client ----
    applySnapshot(s) {
        if (!s || !Array.isArray(s.d)) return;
        this.discs = s.d.map(d => ({ p: d[0], x: d[1], y: d[2] }));
        this.shotNo = s.n; this.turn = s.turn; this.phase = s.ph; this.tEnd = s.tE;
        this.aim = s.aim; this.left = s.lf.slice(); this.sudden = s.sd; this.starter = s.st;
        this.winner = s.w; this.scores = s.sc.slice();
        if (this.phase !== 'aim' || this.turn !== this.playerIndex) { this.pull = null; this.myAim = null; }
        if (!s.sh) return;
        const [p, vx, vy, at] = s.sh;
        const cur = this.play;
        if (cur && cur.n === s.n && cur.vx === vx && cur.vy === vy) { cur.pending = false; return; }
        if (s.n < this.played || (s.n === this.played && !(cur && cur.pending))) return;
        // just fired: play it from the start; joined late (reconnect): jump into the roll
        this.startPlay(s.n, p, vx, vy, this.elapsedMs - at < 1000 ? this.elapsedMs : at, false);
    }

    startPlay(n, p, vx, vy, start, pending) {
        this.play = { n, p, vx, vy, start, pending, sim: simulateShot(this.discs, { p, vx, vy }, this.court) };
        this.played = n;
        this.play.hit = 0;                      // next entry of sim.hits to hear
        if (this.elapsedMs - start < 300) this.sfx('disc-slide', { vol: 0.4 + 0.6 * Math.hypot(vx, vy) / this.court.vmax, jitter: 0.05 });
        this.pull = null; this.myAim = null;
    }

    /** True while a roll is on screen. */
    animating() {
        const p = this.play;
        if (!p) return false;
        const t = this.elapsedMs - p.start;
        if (p.pending) {
            if (t < PENDING_MS) return true;
            this.played = p.n - 1;              // the server never took this shot
            this.play = null;
            return false;
        }
        if (t < (p.sim.frames.length - 1) * FRAME_MS) return true;
        if (this.phase === 'roll' && this.shotNo === p.n) return true;      // hold the last frame
        this.play = null;
        return false;
    }

    /** What to draw: [{ p, x, y, s }]. */
    shownDiscs() {
        if (!this.animating()) return this.discs.map(d => ({ ...d, s: 1 }));
        const { sim, start } = this.play;
        const f = Math.max(0, Math.min(sim.frames.length - 1, (this.elapsedMs - start) / FRAME_MS));
        const i = Math.floor(f), a = sim.frames[i], b = sim.frames[Math.min(i + 1, sim.frames.length - 1)], k = f - i;
        return a.map((d, j) => ({
            p: sim.ps[j], x: d[0] + (b[j][0] - d[0]) * k, y: d[1] + (b[j][1] - d[1]) * k, s: d[2] + (b[j][2] - d[2]) * k
        }));
    }

    /** Client: the hits of the roll on screen, and the chime when it is your shot. */
    soundFrame() {
        if (this.animating() && this.play) {
            const p = this.play, f = (this.elapsedMs - p.start) / FRAME_MS;
            while (p.hit < p.sim.hits.length && f >= p.sim.hits[p.hit].f) {
                const h = p.sim.hits[p.hit++];
                if (f - h.f > 20) continue;                     // joined late
                if (h.type === 'fall') this.sfx('disc-fall');
                else if (h.v > 15) this.sfx(h.type === 'wall' ? 'disc-wall' : 'disc-hit', { vol: Math.min(1, 0.2 + h.v / 450), jitter: 0.05 });
            }
        }
        this.turnChime(this.canShoot(), this._chimed === undefined ? 0.7 : 0);
    }

    getHud() { return this.sudden > 0 ? 'Sudden death' : null; }

    // ---- drawing ----
    drawDisc(ctx, colors, d, r) {
        if (d.s <= 0.02) return;
        circle(ctx, d.x, d.y, r * d.s, d.p === 0 ? colors.p1 : colors.p2, colors.ink, 3);
        circle(ctx, d.x, d.y, r * d.s * 0.5, null, colors.card, 3);
    }

    drawArrow(ctx, colors, v, color) {
        const [sx, sy] = this.court.spot, r = this.court.r;
        const sp = Math.hypot(v[0], v[1]), p = sp / this.court.vmax;
        const ux = v[0] / sp, uy = v[1] / sp;
        const x0 = sx + ux * (r + 8), y0 = sy + uy * (r + 8);
        const len = 30 + 170 * p, x1 = x0 + ux * len, y1 = y0 + uy * len;
        ctx.lineCap = 'round';
        ctx.strokeStyle = color; ctx.lineWidth = 10;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        ctx.lineCap = 'butt';
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x1 + ux * 24, y1 + uy * 24);
        ctx.lineTo(x1 - uy * 17, y1 + ux * 17);
        ctx.lineTo(x1 + uy * 17, y1 - ux * 17);
        ctx.closePath(); ctx.fill();
    }

    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const me = view.playerIndex ?? 0;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        const court = this.court;
        const rolling = this.animating();
        const discs = this.shownDiscs();
        const name = (i) => (i === me ? 'You' : (this.playerNames[i] || 'Opponent'));

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);
        this.drawCourt(ctx, view, discs, rolling);

        // discs still to play, bottom left (blue) and bottom right (red); the one on the spot is drawn there
        const waiting = this.phase === 'aim' && !rolling;
        const shooter = rolling && this.play.pending ? this.play.p : -1;       // not taken off "left" by the server yet
        for (const i of [0, 1]) {
            const n = this.left[i] - (i === shooter ? 1 : 0) - (waiting && this.turn === i ? 1 : 0);
            for (let k = 0; k < n; k++) circle(ctx, i === 0 ? 40 : W - 40, H - 40 - k * 40, 15, pc(i), colors.ink, 2);
        }

        if (waiting) {
            const mine = this.turn === me;
            const v = mine ? this.myAim : this.aim;
            if (v) {
                // the other player's aim arrives 15 times a second: ease towards it
                if (mine || !this.aimShown) this.aimShown = v.slice();
                else { this.aimShown[0] += (v[0] - this.aimShown[0]) * 0.25; this.aimShown[1] += (v[1] - this.aimShown[1]) * 0.25; }
                this.drawArrow(ctx, colors, this.aimShown, pc(this.turn));
            } else this.aimShown = null;
            const pulse = mine && !this.pull ? 4 + 4 * Math.sin(this.elapsedMs / 180) : 0;
            if (pulse) circle(ctx, court.spot[0], court.spot[1], court.r + 6 + pulse, null, pc(me), 3);
            this.drawDisc(ctx, colors, { p: this.turn, x: court.spot[0], y: court.spot[1], s: 1 }, court.r);
        } else this.aimShown = null;
        for (const d of discs) this.drawDisc(ctx, colors, d, court.r);

        // banner
        let line = '', color = colors.ink;
        if (rolling) line = '';
        else if (this.phase === 'over') {
            line = this.winner === me ? 'You win!' : `${name(this.winner)} wins`;
            color = pc(this.winner);
        } else if (this.phase === 'aim') {
            line = this.turn === me ? 'Your shot' : `${name(this.turn)}'s shot`;
            color = pc(this.turn);
        }
        if (line) text(ctx, view, line, W / 2, 40, { size: line.length > 20 ? 28 : 40, weight: 900, color });
        if (waiting) {
            const left = Math.max(0, Math.min(TURN_MS, this.tEnd - this.elapsedMs));
            roundRect(ctx, 120, 72, 300, 14, 7, colors.panel, colors.line, 2);
            if (left > 0) roundRect(ctx, 120, 72, Math.max(14, 300 * left / TURN_MS), 14, 7, left < 3000 ? colors.accent : pc(this.turn));
        } else if (this.phase === 'over' && !rolling) {
            text(ctx, view, this.overText(), W / 2, 82, { size: 22, weight: 700, color: colors.muted });
        }

        // help under the disc
        if (waiting && this.turn === me && !this.myAim) {
            const warn = this.elapsedMs - this.hintAt < 1500;
            text(ctx, view, warn ? 'Pull DOWN, then let go' : 'Pull back and let go', W / 2, court.spot[1] + court.r + 28,
                { size: 21, weight: 800, color: warn ? colors.p2 : colors.muted });
        }
    }

    // ---- debug bot ----
    /** Launch velocity that would stop at (x, y) on an empty court. */
    shotTo(x, y) {
        const dx = x - this.court.spot[0], dy = y - this.court.spot[1], d = Math.hypot(dx, dy);
        const v = Math.min(this.court.vmax, Math.sqrt(2 * this.court.friction * d));
        return [dx / d * v, dy / d * v];
    }

    botTarget(rng) { return [270, 300]; }

    botInput(playerIndex, rng) {
        if (this.phase !== 'aim' || this.turn !== playerIndex || !rng.chance(0.12)) return false;
        const [x, y] = this.botTarget(rng);
        const v = this.shotTo(x + rng.range(-35, 35), y);
        const k = Math.min(rng.range(0.93, 1.06), this.court.vmax / Math.hypot(v[0], v[1]));
        return { id: 'shot', phase: 'end', vx: Math.round(v[0] * k * 10) / 10, vy: Math.round(v[1] * k * 10) / 10 };
    }
}
