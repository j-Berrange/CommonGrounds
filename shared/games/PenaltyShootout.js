// Penalty Shootout (turn game). The players take penalties in turn, five each. For every penalty the
// shooter picks a spot in the goal and the keeper picks a spot to dive to, both in secret; then both
// are shown. The keeper saves when the ball is inside their reach circle. The shootout stops as soon
// as it is decided; level after five each: pairs of penalties until one scores and the other doesn't.
//
// Secret: snapshots only say WHO has picked. The picks themselves are sent once both are in.
// A player who doesn't pick in time gets a random spot from the server.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const EACH = 5;
const PICK_MS = 8000;
const GRACE_MS = 500;
const GOAL = { x0: 40, y0: 250, x1: 500, y1: 500 };
const REACH = 104;                          // the keeper covers this far around the picked spot
const BALL_R = 17;
const SPOT = [270, 800];
const RUN_MS = 450, FLY_MS = 420;           // run-up, then the ball's flight
const SHOW_MS = RUN_MS + FLY_MS + 1500;     // whole reveal
const OVER_MS = 2300;
const PENDING_MS = 2500;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class PenaltyShootout extends Minigame {
    static meta = {
        id: 'penaltyShootout',
        title: 'Penalty Shootout',
        goal: 'Shoot where the keeper does not dive, and guess where your opponent shoots. Five penalties each.',
        kind: 'turn',
        maxDurationMs: 240000,
        howTo: { touch: 'Touch the goal, slide to aim, let go to pick.', keys: 'Press on the goal, move to aim, release to pick.' },
        controls: [{ type: 'drag', id: 'pick' }],
        twoEnded: false,
        assets: [],
        sounds: ['whistle', 'ball-kick', 'whoosh', 'net', 'keeper-save', 'goal-cheer', 'crowd-groan'],
        enabled: true,
        interpolate: []
    };

    init() {
        this.first = this.rng() < 0.5 ? 0 : 1;
        this.n = 0;                         // penalties taken
        this.shooter = this.first;
        this.phase = 'pick';                // pick | show | over
        this.tEnd = PICK_MS;
        this.picks = [null, null];          // server: [x, y] per player
        this.picked = [false, false];
        this.show = null;                   // { s: [x, y], k: [x, y], goal } during the reveal
        this.hist = [[], []];               // 1 = goal, 0 = saved, per shooter
        this.counted = true;                // server: the shown penalty is in the score
        this.showAt = 0;
        this.winner = null;
        this.resolveAt = 0;
        // client only
        this.aim = null;                    // [x, y] while the finger is down
        this.mine = null;                   // { n, at, xy } my own pick
        this.playN = -1;                    // reveal being played
        this.playAt = 0;
    }

    /** The nearest allowed spot, or null for a point well outside the goal. */
    static spot(x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
        const m = 70;
        if (x < GOAL.x0 - m || x > GOAL.x1 + m || y < GOAL.y0 - m || y > GOAL.y1 + m) return null;
        const r = BALL_R + 6;
        return [Math.round(clamp(x, GOAL.x0 + r, GOAL.x1 - r)), Math.round(clamp(y, GOAL.y0 + r, GOAL.y1 - r))];
    }

    // ---- input ----
    onInput(playerIndex, input) {
        if (!input || input.id !== 'pick') return;
        const xy = PenaltyShootout.spot(input.x, input.y);
        if (!this.isServer) {
            if (this.phase !== 'pick' || this.hasPicked() || this.elapsedMs >= this.tEnd) { this.aim = null; return; }
            if (input.phase === 'start' || input.phase === 'move') this.aim = xy;
            else if (input.phase === 'end') {
                this.aim = null;
                if (xy) this.mine = { n: this.n, at: this.elapsedMs, xy };
            }
            return;
        }
        // nothing is stored before the finger is lifted, so nothing can leak
        if (input.phase !== 'end' || !xy || this.phase !== 'pick' || this.picked[playerIndex]) return;
        this.setPick(playerIndex, xy);
    }

    hasPicked() {
        const me = this.playerIndex;
        if (this.picked[me]) return true;
        return !!(this.mine && this.mine.n === this.n && this.elapsedMs - this.mine.at < PENDING_MS);
    }

    // ---- server ----
    setPick(p, xy) {
        this.picks[p] = xy;
        this.picked[p] = true;
        if (this.picked[0] && this.picked[1]) this.reveal();
    }

    reveal() {
        const s = this.picks[this.shooter], k = this.picks[1 - this.shooter];
        this.show = { s, k, goal: Math.hypot(s[0] - k[0], s[1] - k[1]) > REACH };
        this.phase = 'show';
        this.showAt = this.elapsedMs;
        this.counted = false;
    }

    /** 0 or 1 once the shootout is decided, else null. */
    decided() {
        const [a, b] = this.hist, [sa, sb] = this.scores;
        if (a.length <= EACH && b.length <= EACH && !(a.length === EACH && b.length === EACH)) {
            if (sa > sb + EACH - b.length) return 0;
            if (sb > sa + EACH - a.length) return 1;
            return null;
        }
        return a.length === b.length && sa !== sb ? (sa > sb ? 0 : 1) : null;
    }

    step() {
        if (!this.isServer) return;
        const t = this.elapsedMs;
        if (this.phase === 'pick' && t >= this.tEnd + GRACE_MS) {
            for (const p of [0, 1]) {
                if (this.picked[p] || this.phase !== 'pick') continue;
                this.setPick(p, PenaltyShootout.spot(this.rng.range(GOAL.x0, GOAL.x1), this.rng.range(GOAL.y0, GOAL.y1)));
            }
        } else if (this.phase === 'show') {
            if (!this.counted && t >= this.showAt + RUN_MS + FLY_MS) {     // the score changes when the ball arrives
                this.counted = true;
                this.hist[this.shooter].push(this.show.goal ? 1 : 0);
                if (this.show.goal) this.scores[this.shooter] += 1;
            }
            if (t >= this.showAt + SHOW_MS) this.next();
        }
    }

    next() {
        const w = this.decided();
        if (w !== null) {
            this.phase = 'over';
            this.winner = w;
            this.resolveAt = this.elapsedMs + OVER_MS;
            return;
        }
        this.n += 1;
        this.shooter = this.n % 2 === 0 ? this.first : 1 - this.first;
        this.phase = 'pick';
        this.show = null;
        this.picks = [null, null];
        this.picked = [false, false];
        this.tEnd = this.elapsedMs + PICK_MS;
    }

    isFinished() {
        if (this.phase === 'over' && this.elapsedMs >= this.resolveAt) return { winner: this.winner, reason: 'win' };
        return null;
    }

    onTimeUp() {
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[1] > this.scores[0] ? 1 : 0 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getSnapshot() {
        return {
            n: this.n, sh: this.shooter, ph: this.phase, tE: Math.round(this.tEnd), pk: this.picked.slice(),
            show: this.phase === 'pick' ? null : this.show, at: Math.round(this.showAt),
            h: this.hist.map(h => h.join('')), w: this.winner, sc: this.scores.slice()
        };
    }

    applySnapshot(s) {
        if (!s || !Array.isArray(s.h)) return;
        if (s.show && this.playN !== s.n) {
            this.playN = s.n;
            // just decided: play the whole reveal; joined late (reconnect): jump into it
            this.playAt = this.elapsedMs - s.at < 1000 ? this.elapsedMs : s.at;
        }
        this.n = s.n; this.shooter = s.sh; this.phase = s.ph; this.tEnd = s.tE; this.picked = s.pk.slice();
        this.show = s.show; this.winner = s.w; this.scores = s.sc.slice();
        this.hist = s.h.map(h => [...h].map(Number));
        if (this.phase !== 'pick') this.aim = null;
    }

    soundFrame(me) {
        // both players pick at the same time: one chime per penalty
        if (this.phase === 'pick' && this._chimeN !== this.n) {
            this.sfx('your-turn', { delay: this._chimeN === undefined ? 0.7 : 0 });
            this._chimeN = this.n;
        }
        if (this.phase !== 'show' || !this.show || this.playN !== this.n) return;
        if (!this._cue || this._cue.n !== this.n) this._cue = { n: this.n, i: 0 };
        const goal = this.show.goal, good = goal === (this.shooter === me), IN = RUN_MS + FLY_MS;
        const cues = [
            [0, 'whistle', 1], [RUN_MS, 'ball-kick', 1], [RUN_MS + 60, 'whoosh', 0.5],
            [IN, goal ? 'net' : 'keeper-save', 1], [IN + 60, good ? 'goal-cheer' : 'crowd-groan', 1]
        ];
        const t = this.elapsedMs - this.playAt;
        while (this._cue.i < cues.length && t >= cues[this._cue.i][0]) {
            const [at, name, vol] = cues[this._cue.i++];
            if (t - at < 400) this.sfx(name, { vol });          // not after joining late
        }
    }

    getHud() {
        if (this.phase === 'over') return null;
        const k = Math.floor(this.n / 2) + 1;
        return k > EACH ? 'Sudden death' : `Penalty ${k} of ${EACH}`;
    }

    // ---- debug bot ----
    botInput(playerIndex, rng) {
        if (this.phase !== 'pick' || this.picked[playerIndex] || !rng.chance(0.12)) return false;
        return { id: 'pick', phase: 'end', x: rng.range(GOAL.x0, GOAL.x1), y: rng.range(GOAL.y0, GOAL.y1) };
    }

    // ---- drawing ----
    drawKeeper(ctx, colors, x, y, lean, color) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(lean);
        ctx.lineCap = 'round';
        for (const [c, w] of [[colors.ink, 22], [color, 16]]) {     // outline, then colour
            ctx.strokeStyle = c; ctx.lineWidth = w;
            ctx.beginPath();
            ctx.moveTo(-12, 0); ctx.lineTo(-34, -46);               // arms up
            ctx.moveTo(12, 0); ctx.lineTo(34, -46);
            ctx.moveTo(-10, 48); ctx.lineTo(-14, 86);               // legs
            ctx.moveTo(10, 48); ctx.lineTo(14, 86);
            ctx.stroke();
        }
        ctx.lineCap = 'butt';
        roundRect(ctx, -22, -12, 44, 66, 14, color, colors.ink, 3);
        circle(ctx, 0, -30, 17, colors.card, colors.ink, 3);
        circle(ctx, -36, -50, 11, colors.accent, colors.ink, 3);    // gloves
        circle(ctx, 36, -50, 11, colors.accent, colors.ink, 3);
        ctx.restore();
    }

    drawBall(ctx, colors, x, y, r) {
        circle(ctx, x, y, r, colors.card, colors.ink, 3);
        circle(ctx, x, y, r * 0.36, colors.ink);
    }

    drawTarget(ctx, colors, xy, shooting, color) {
        const [x, y] = xy;
        if (!shooting) {
            ctx.save();
            ctx.globalAlpha = 0.22;
            circle(ctx, x, y, REACH, color);
            ctx.restore();
            circle(ctx, x, y, REACH, null, color, 4);
            return;
        }
        // lines to the frame, so the spot stays visible beside the finger
        ctx.save();
        ctx.setLineDash([8, 8]);
        ctx.strokeStyle = color; ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(GOAL.x0, y); ctx.lineTo(GOAL.x1, y);
        ctx.moveTo(x, GOAL.y0); ctx.lineTo(x, GOAL.y1);
        ctx.stroke();
        ctx.restore();
        circle(ctx, x, y, BALL_R + 8, null, color, 5);
        circle(ctx, x, y, 5, color);
    }

    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const t = this.elapsedMs;
        const me = view.playerIndex ?? 0, other = 1 - me;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        const name = (i) => this.playerNames[i] || 'Opponent';
        const shooting = this.shooter === me;
        const playing = this.show && this.playN === this.n;
        const st = playing ? t - this.playAt : -1;                  // time into the reveal
        const arrived = st >= RUN_MS + FLY_MS;

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // both players' last five penalties: filled = goal, cross = saved
        const from = Math.max(0, Math.max(this.hist[0].length, this.hist[1].length) - EACH);
        for (const [row, i] of [[0, me], [1, other]]) {
            const y = 34 + row * 40;
            text(ctx, view, i === me ? 'You' : (name(i).length > 11 ? name(i).slice(0, 10) + '…' : name(i)), 30, y, { size: 24, weight: 800, color: pc(i), align: 'left' });
            const h = this.hist[i];
            for (let k = 0; k < EACH; k++) {
                const x = 270 + k * 50, v = h[from + k];
                circle(ctx, x, y, 14, v === 1 ? pc(i) : colors.panel, v === undefined ? colors.line : colors.ink, 3);
                if (v === 0) {
                    ctx.strokeStyle = colors.ink; ctx.lineWidth = 4;
                    ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
                }
            }
        }

        // banner and timer
        let line = '', color = colors.ink;
        if (this.phase === 'over') { line = this.winner === me ? 'You win!' : `${name(this.winner)} wins`; color = pc(this.winner); }
        else if (this.phase === 'pick') { line = shooting ? 'You shoot' : 'You are the keeper'; color = pc(me); }
        else if (arrived) { line = this.show.goal ? 'GOAL!' : 'SAVED!'; color = this.show.goal ? pc(this.shooter) : pc(1 - this.shooter); }
        if (line) text(ctx, view, line, W / 2, 140, { size: line.length > 20 ? 30 : 44, weight: 900, color });
        if (this.phase === 'pick') {
            const left = clamp(this.tEnd - t, 0, PICK_MS);
            roundRect(ctx, 95, 178, 350, 16, 8, colors.panel, colors.line, 2);
            if (left > 0) roundRect(ctx, 95, 178, Math.max(16, 350 * left / PICK_MS), 16, 8, left < 3000 ? colors.accent : pc(me));
        }

        // pitch and goal
        ctx.fillStyle = colors.panel;
        ctx.fillRect(0, GOAL.y1, W, H - GOAL.y1);
        ctx.strokeStyle = colors.ink; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0, GOAL.y1); ctx.lineTo(W, GOAL.y1); ctx.stroke();
        ctx.fillStyle = colors.card;
        ctx.fillRect(GOAL.x0, GOAL.y0, GOAL.x1 - GOAL.x0, GOAL.y1 - GOAL.y0);
        ctx.strokeStyle = colors.line; ctx.lineWidth = 2;
        ctx.beginPath();
        for (let x = GOAL.x0 + 23; x < GOAL.x1; x += 23) { ctx.moveTo(x, GOAL.y0); ctx.lineTo(x, GOAL.y1); }
        for (let y = GOAL.y0 + 25; y < GOAL.y1; y += 25) { ctx.moveTo(GOAL.x0, y); ctx.lineTo(GOAL.x1, y); }
        ctx.stroke();
        ctx.strokeStyle = colors.ink; ctx.lineWidth = 12; ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(GOAL.x0, GOAL.y1); ctx.lineTo(GOAL.x0, GOAL.y0); ctx.lineTo(GOAL.x1, GOAL.y0); ctx.lineTo(GOAL.x1, GOAL.y1);
        ctx.stroke();
        ctx.lineJoin = 'miter';

        // keeper: the gloves (50 px above the body's middle) reach the picked spot
        const keeper = pc(1 - this.shooter);
        const home = [270, GOAL.y1 - 88];
        let kx = home[0], ky = home[1], lean = 0;
        const fly = clamp((st - RUN_MS) / FLY_MS, 0, 1);
        if (st >= 0) {
            const dive = clamp((st - RUN_MS + 60) / (FLY_MS - 40), 0, 1), e = 1 - (1 - dive) * (1 - dive);
            const [tx, ty] = this.show.k;
            lean = clamp((tx - home[0]) / 200, -1, 1) * 1.15 * e;
            // put the gloves on the spot at the end of the dive
            const gx = tx - Math.sin(lean) * 50, gy = ty + Math.cos(lean) * 50;
            kx = home[0] + (gx - home[0]) * e; ky = home[1] + (gy - home[1]) * e;
            if (arrived) this.drawTarget(ctx, colors, this.show.k, false, keeper);
        } else if (this.phase === 'pick') kx += Math.sin(t / 420) * 14;
        this.drawKeeper(ctx, colors, kx, ky, lean, keeper);

        // my target while aiming and after picking
        if (this.phase === 'pick') {
            const xy = this.aim || (this.mine && this.mine.n === this.n && this.hasPicked() ? this.mine.xy : null);
            if (xy) this.drawTarget(ctx, colors, xy, shooting, pc(me));
        }

        // ball
        if (st >= 0) {
            const [sx, sy] = this.show.s;
            const x = SPOT[0] + (sx - SPOT[0]) * fly, y = SPOT[1] + (sy - SPOT[1]) * fly;
            this.drawBall(ctx, colors, x, y, 30 + (BALL_R - 30) * fly);
        } else this.drawBall(ctx, colors, SPOT[0], SPOT[1], 30);

        // what to do
        let help = '';
        if (this.phase === 'pick') {
            if (this.hasPicked()) help = this.picked[other] ? '' : `Waiting for ${name(other)}…`;
            else help = shooting ? 'Touch the goal to aim, let go to shoot' : 'Touch the goal to pick your dive';
            if (!this.hasPicked() && this.picked[other]) text(ctx, view, `${name(other)} has picked`, W / 2, 620, { size: 22, weight: 700, color: colors.muted });
        }
        if (help) text(ctx, view, help, W / 2, 580, { size: 25, weight: 800, color: colors.ink });
    }
}
