// 8-ball pool (turn game, twoEnded). Top-down portrait table, 6 pockets, 15 balls + cue ball.
//
// The server simulates a whole shot to rest the moment it arrives (custom circle physics at
// 1/240 s: rolling friction, cushions, pockets, equal-mass collisions), then ships the result as
// sparse per-ball tracks (time-ordered key points, linearly interpolated by the client) plus the
// resting state. The client plays the tracks back from shot.s (game ms) using view.now.
//
// Ball ids: 0 = cue, 1-7 solids, 8 = eight, 9-15 stripes.
// Snapshot: b = [x0,y0,x1,y1,...] (-1,-1 = potted), turn, g = [groupOfP0, groupOfP1] (-1 open,
// 0 solids, 1 stripes), bih (ball in hand for `turn`), pu = playback end (game ms), dl = shot clock
// deadline (game ms), shot = { id, s, d, tr, pot, c }, note = [showFromMs, text], ot = overtime.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const R = 12;                                   // ball radius
const FX0 = 70, FX1 = 470, FY0 = 80, FY1 = 880; // playing field (ball centres stay R inside)
const CX = 270, CY = 480;
const POCKETS = [[FX0, FY0, 27], [FX1, FY0, 27], [FX0, CY, 25], [FX1, CY, 25], [FX0, FY1, 27], [FX1, FY1, 27]];
const SUB = 1 / 240;                            // physics step (s)
const SAMPLE_EVERY = 4;                         // dense sample every 4 steps (1/60 s)
const DECEL = 165;                              // rolling friction (px/s^2)
const STOP_V = 7;
const E_BALL = 0.96, E_WALL = 0.78;
const MAX_SIM_S = 16;
const MAX_DRAG = 220, MIN_DRAG = 14;
const V_MIN = 80, V_RANGE = 1620;
const SHOT_CLOCK_MS = 30000;
const TRACK_CHAR_LIMIT = 4200;
const NOTE_MS = 2600;
const COLORS = [null, '#f2c230', '#2a4fb8', '#d63a2f', '#6a3fa0', '#ee8a2b', '#1f8a4c', '#8a2230', '#1b1b1b'];

const groupOf = (id) => (id >= 1 && id <= 7 ? 0 : id >= 9 ? 1 : -1);
const groupName = (g) => (g === 0 ? 'Solids' : g === 1 ? 'Stripes' : 'Open');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r1 = (v) => Math.round(v * 10) / 10;

export class Pool8 extends Minigame {
    static meta = {
        id: 'pool8',
        title: '8-Ball Pool',
        goal: 'Pot your group (solids or stripes), then the 8-ball. Potting the 8 early loses.',
        kind: 'turn',
        maxDurationMs: 360000,
        howTo: {
            touch: 'On your turn press anywhere and drag BACK away from the cue ball, like a slingshot. Longer drag = more power. Release to shoot.',
            keys: 'On your turn press and drag the mouse BACK away from the cue ball. Longer drag = more power. Release to shoot.'
        },
        controls: [{ type: 'drag', id: 'shot' }],
        twoEnded: true,
        assets: [],
        enabled: true,
        interpolate: []
    };

    init() {
        this.bx = new Array(16).fill(0);
        this.by = new Array(16).fill(0);
        this.alive = new Array(16).fill(true);
        this.groups = [-1, -1];
        this.turn = 0;
        this.bih = false;
        this.playUntil = 0;
        this.deadline = SHOT_CLOCK_MS + 2500;
        this.shot = null;
        this.note = null;
        this.overtime = false;
        this.shotCount = 0;
        this.over = null;          // { winner }
        this.drag = null;          // server: current drag of the active player
        this.local = null;         // client: preview drag
        this._decoded = null;
        this.breaker = this.rng() < 0.5 ? 0 : 1;
        this.turn = this.breaker;
        this.rack();
    }

    // ---------------------------------------------------------------- setup
    rack() {
        const mirror = this.breaker === 1;
        const my = (y) => (mirror ? 960 - y : y);
        const dx = 2 * R + 0.4, dy = dx * Math.sqrt(3) / 2;
        const apexY = 290;
        const slots = [];
        for (let row = 0; row < 5; row++) {
            for (let k = 0; k <= row; k++) slots.push([CX + (k - row / 2) * dx, my(apexY - row * dy)]);
        }
        this.apex = { x: slots[0][0], y: slots[0][1] };
        const solids = this.rng.shuffle([1, 2, 3, 4, 5, 6, 7]);
        const stripes = this.rng.shuffle([9, 10, 11, 12, 13, 14, 15]);
        const corner = this.rng() < 0.5 ? [solids.pop(), stripes.pop()] : [stripes.pop(), solids.pop()];
        const rest = this.rng.shuffle([...solids, ...stripes]);
        const order = new Array(15);
        order[4] = 8;
        order[10] = corner[0];
        order[14] = corner[1];
        for (let i = 0; i < 15; i++) if (order[i] === undefined) order[i] = rest.pop();
        for (let i = 0; i < 15; i++) {
            this.bx[order[i]] = slots[i][0];
            this.by[order[i]] = slots[i][1];
            this.alive[order[i]] = true;
        }
        this.bx[0] = CX;
        this.by[0] = mirror ? 270 : 690;
        this.alive[0] = true;
    }

    // ---------------------------------------------------------------- helpers
    isFree(x, y, ignore = 0) {
        for (let i = 0; i < 16; i++) {
            if (i === ignore || !this.alive[i]) continue;
            if (Math.hypot(this.bx[i] - x, this.by[i] - y) < 2 * R + 0.5) return false;
        }
        for (const [px, py] of POCKETS) if (Math.hypot(px - x, py - y) < 36) return false;
        return true;
    }

    findFree(x, y) {
        x = clamp(x, FX0 + R, FX1 - R); y = clamp(y, FY0 + R, FY1 - R);
        if (this.isFree(x, y)) return [x, y];
        for (let r = 6; r < 500; r += 6) {
            const n = Math.max(8, Math.round(r / 4));
            for (let k = 0; k < n; k++) {
                const a = (k / n) * Math.PI * 2;
                const nx = clamp(x + Math.cos(a) * r, FX0 + R, FX1 - R), ny = clamp(y + Math.sin(a) * r, FY0 + R, FY1 - R);
                if (this.isFree(nx, ny)) return [nx, ny];
            }
        }
        return [CX, CY];
    }

    groupCleared(g) {
        if (g < 0) return false;
        for (let i = 1; i < 16; i++) if (i !== 8 && groupOf(i) === g && this.alive[i]) return false;
        return true;
    }

    updateScores() {
        for (const p of [0, 1]) {
            const g = this.groups[p];
            let n = 0;
            if (g >= 0) for (let i = 1; i < 16; i++) if (i !== 8 && groupOf(i) === g && !this.alive[i]) n++;
            this.scores[p] = n;
        }
    }

    // ---------------------------------------------------------------- server input
    onInput(playerIndex, input) {
        if (!input || input.id !== 'shot') return;
        const ph = input.phase;
        if (ph !== 'start' && ph !== 'move' && ph !== 'end') return;
        const x = Number(input.x), y = Number(input.y);
        if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 3000 || Math.abs(y) > 3000) return;
        if (!this.isServer) { this.clientInput(playerIndex, ph, x, y); return; }
        if (this.over || playerIndex !== this.turn) return;
        if (this.elapsedMs < this.playUntil) { this.drag = null; return; }

        if (this.bih) {
            if (ph === 'start') {
                this.drag = { placing: true };
                this.setCue(x, y);
            } else if (this.drag && this.drag.placing) {
                this.setCue(x, y);
                if (ph === 'end') { this.bih = false; this.drag = null; }
            }
            return;
        }
        if (ph === 'start') { this.drag = { x, y }; return; }
        if (ph === 'move' || !this.drag || this.drag.placing) return;
        const d = this.drag;
        this.drag = null;
        const dx = d.x - x, dy = d.y - y;
        this.shoot(playerIndex, dx, dy);
    }

    setCue(x, y) {
        const [nx, ny] = this.findFree(x, y);
        this.bx[0] = nx; this.by[0] = ny; this.alive[0] = true;
    }

    shoot(pi, dx, dy) {
        const len = Math.hypot(dx, dy);
        if (len < MIN_DRAG || !this.alive[0]) return;
        const p = Math.min(1, len / MAX_DRAG);
        const speed = V_MIN + V_RANGE * p;
        const res = this.simulate(dx / len * speed, dy / len * speed);
        this.shotCount++;
        const startMs = Math.round(this.elapsedMs);
        const dur = res.dur;
        this.playUntil = startMs + dur;
        this.deadline = this.playUntil + SHOT_CLOCK_MS;
        this.shot = { id: this.shotCount, s: startMs, d: dur, tr: res.tracks, pot: res.potted.slice(), c: res.first };
        this.resolveShot(pi, res);
        this.updateScores();
    }

    // ---------------------------------------------------------------- physics
    simulate(cvx, cvy) {
        const N = 16;
        const vx = new Array(N).fill(0), vy = new Array(N).fill(0);
        vx[0] = cvx; vy[0] = cvy;
        const samples = Array.from({ length: N }, () => []);
        const moved = new Array(N).fill(false);
        const potted = [];
        let first = -1;
        const bx = this.bx, by = this.by, alive = this.alive;
        const rec = (id, t) => samples[id].push(t, bx[id], by[id]);
        for (let i = 0; i < N; i++) if (alive[i]) rec(i, 0);
        const maxSteps = Math.round(MAX_SIM_S / SUB);
        let step = 0, endMs = 0;
        for (; step < maxSteps; step++) {
            let anyMoving = false;
            for (let i = 0; i < N; i++) {
                if (!alive[i]) continue;
                let sp = Math.hypot(vx[i], vy[i]);
                if (sp > 0) {
                    moved[i] = true;
                    bx[i] += vx[i] * SUB; by[i] += vy[i] * SUB;
                    const ns = sp - DECEL * SUB;
                    if (ns < STOP_V) { vx[i] = 0; vy[i] = 0; } else { vx[i] *= ns / sp; vy[i] *= ns / sp; anyMoving = true; }
                }
            }
            const tMs = (step + 1) * SUB * 1000;
            // pockets
            for (let i = 0; i < N; i++) {
                if (!alive[i]) continue;
                for (const [px, py, pr] of POCKETS) {
                    if (Math.hypot(bx[i] - px, by[i] - py) < pr) {
                        alive[i] = false; vx[i] = 0; vy[i] = 0;
                        samples[i].push(Math.round(tMs), px, py);
                        potted.push(i);
                        break;
                    }
                }
            }
            // cushions
            for (let i = 0; i < N; i++) {
                if (!alive[i]) continue;
                if (bx[i] < FX0 + R) { bx[i] = FX0 + R; if (vx[i] < 0) vx[i] = -vx[i] * E_WALL; }
                else if (bx[i] > FX1 - R) { bx[i] = FX1 - R; if (vx[i] > 0) vx[i] = -vx[i] * E_WALL; }
                if (by[i] < FY0 + R) { by[i] = FY0 + R; if (vy[i] < 0) vy[i] = -vy[i] * E_WALL; }
                else if (by[i] > FY1 - R) { by[i] = FY1 - R; if (vy[i] > 0) vy[i] = -vy[i] * E_WALL; }
            }
            // ball-ball
            for (let i = 0; i < N; i++) {
                if (!alive[i]) continue;
                for (let j = i + 1; j < N; j++) {
                    if (!alive[j]) continue;
                    const dx = bx[j] - bx[i], dy = by[j] - by[i];
                    const d2 = dx * dx + dy * dy;
                    if (d2 >= 4 * R * R || d2 === 0) continue;
                    const d = Math.sqrt(d2);
                    const nx = dx / d, ny = dy / d;
                    const push = (2 * R - d) / 2;
                    bx[i] -= nx * push; by[i] -= ny * push;
                    bx[j] += nx * push; by[j] += ny * push;
                    const rel = (vx[i] - vx[j]) * nx + (vy[i] - vy[j]) * ny;
                    if (rel > 0) {
                        const imp = rel * (1 + E_BALL) / 2;
                        vx[i] -= imp * nx; vy[i] -= imp * ny;
                        vx[j] += imp * nx; vy[j] += imp * ny;
                        moved[i] = moved[j] = true;
                        anyMoving = true;
                        if (first < 0) { if (i === 0) first = j; else if (j === 0) first = i; }
                    }
                }
            }
            if ((step + 1) % SAMPLE_EVERY === 0) {
                for (let i = 0; i < N; i++) if (alive[i]) rec(i, Math.round(tMs));
            }
            if (!anyMoving) { endMs = Math.round(tMs); step++; break; }
            endMs = Math.round(tMs);
        }
        for (let i = 0; i < N; i++) { vx[i] = 0; vy[i] = 0; }
        for (let i = 0; i < N; i++) if (alive[i]) { bx[i] = r1(bx[i]); by[i] = r1(by[i]); rec(i, endMs); }

        // sparse tracks
        let tracks = [], lastT = 0;
        for (let tol = 1.2; tol <= 12; tol *= 1.6) {
            tracks = [];
            for (let i = 0; i < N; i++) {
                if (!moved[i]) continue;
                const pts = simplify(samples[i], tol);
                const row = [i, Math.round(pts[0][1]), Math.round(pts[0][2])];
                for (let k = 1; k < pts.length; k++) row.push(pts[k][0], Math.round(pts[k][1]), Math.round(pts[k][2]));
                tracks.push(row);
                lastT = Math.max(lastT, pts[pts.length - 1][0]);
            }
            if (JSON.stringify(tracks).length <= TRACK_CHAR_LIMIT) break;
        }
        return { tracks, potted, first, dur: Math.max(lastT, endMs) + 150 };
    }

    // ---------------------------------------------------------------- rules
    resolveShot(pi, res) {
        const opp = 1 - pi;
        const wasBreak = this.shotCount === 1;
        const potted = res.potted;
        const cuePotted = potted.includes(0);
        const others = potted.filter(id => id !== 0);
        const myGroup = this.groups[pi];
        const ownClearedBefore = myGroup >= 0 && (() => {
            // group cleared before this shot = cleared now minus balls potted in this shot
            for (let i = 1; i < 16; i++) if (i !== 8 && groupOf(i) === myGroup && (this.alive[i] || potted.includes(i))) return false;
            return true;
        })();

        let foul = null;
        if (res.first < 0) foul = 'No ball hit';
        else if (!wasBreak) {
            if (myGroup >= 0) {
                const legal = ownClearedBefore ? res.first === 8 : groupOf(res.first) === myGroup;
                if (!legal) foul = 'Wrong ball first';
            } else if (res.first === 8) foul = 'Wrong ball first';
        }
        if (cuePotted) foul = 'Scratch';

        const finish = (winner, msg) => { this.over = { winner }; this.setNote(msg); };

        if (others.includes(8)) {
            if (wasBreak) {
                const [nx, ny] = this.findFree(this.apex.x, this.apex.y);
                this.bx[8] = nx; this.by[8] = ny; this.alive[8] = true;
            } else if (ownClearedBefore && !foul) {
                finish(pi, '8-ball potted: win!');
                return;
            } else {
                finish(opp, ownClearedBefore ? '8-ball with a foul: loss' : '8-ball potted early: loss');
                return;
            }
        }
        const countable = others.filter(id => id !== 8);
let assigned = false;
        // assign groups after the break
        if (!wasBreak && this.groups[0] < 0 && countable.length && !cuePotted) {
            const g = groupOf(countable[0]);
            this.groups[pi] = g; this.groups[opp] = 1 - g; assigned = true;
        }
        // overtime: next ball potted wins
        if (this.overtime && countable.length && !cuePotted) {
            finish(pi, 'Overtime: ball potted!');
            return;
        }
        const mine = this.groups[pi] >= 0
            ? countable.some(id => groupOf(id) === this.groups[pi])
            : countable.length > 0;
        if (foul) {
            this.turn = opp; this.bih = true;
            this.setNote(foul + ' · ball in hand');
        } else if (mine) {
            this.bih = false;
            this.setNote(assigned ? `${this.playerNames[pi]}: ${groupName(this.groups[pi])}` : null);
        } else {
            this.turn = opp; this.bih = false;
            this.setNote(null);
        }
    }

    setNote(msg) {
        this.note = msg ? [this.playUntil, msg] : null;
    }

    // ---------------------------------------------------------------- step / end
    step() {
        if (!this.isServer || this.over) return;
        if (this.elapsedMs >= this.playUntil && this.elapsedMs >= this.deadline) {
            this.drag = null;
            this.turn = 1 - this.turn;
            this.bih = true;
            this.deadline = this.elapsedMs + SHOT_CLOCK_MS;
            this.note = [Math.round(this.elapsedMs), 'Out of time · ball in hand'];
            this.noteSeq = (this.noteSeq || 0) + 1;
        }
    }

    getSnapshot() {
        const b = [];
        for (let i = 0; i < 16; i++) b.push(this.alive[i] ? r1(this.bx[i]) : -1, this.alive[i] ? r1(this.by[i]) : -1);
        return {
            b, turn: this.turn, g: this.groups.slice(), bih: this.bih ? 1 : 0,
            pu: this.playUntil, dl: Math.round(this.deadline), shot: this.shot, note: this.note,
            ot: this.overtime ? 1 : 0, sc: this.scores.slice(), w: this.over ? this.over.winner : -1
        };
    }

    applySnapshot(s) {
        if (!s || !Array.isArray(s.b)) return;
        for (let i = 0; i < 16; i++) {
            const x = s.b[i * 2], y = s.b[i * 2 + 1];
            this.alive[i] = x >= 0;
            this.bx[i] = x; this.by[i] = y;
        }
        this.turn = s.turn; this.groups = s.g; this.bih = !!s.bih;
        this.playUntil = s.pu; this.deadline = s.dl; this.note = s.note; this.overtime = !!s.ot;
        if (Array.isArray(s.sc)) this.scores = s.sc;
        if (s.shot && (!this.shot || this.shot.id !== s.shot.id)) this._decoded = decodeTracks(s.shot.tr);
        this.shot = s.shot;
        this.over = s.w >= 0 ? { winner: s.w } : null;
    }

    isFinished() {
        if (!this.over || this.elapsedMs < this.playUntil + 500) return null;
        return { winner: this.over.winner, reason: 'win' };
    }

    onTimeUp(final) {
        if (this.over) return { winner: this.over.winner };
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[1] > this.scores[0] ? 1 : 0 };
        if (!final) { this.overtime = true; return { overtimeMs: 60000 }; }
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getHud() {
        if (this.overtime) return 'Overtime: next ball wins';
        if (this.groups[0] < 0) return 'Open table';
        return `${groupName(this.groups[0])} ${this.scores[0]}/7 · ${groupName(this.groups[1])} ${this.scores[1]}/7`;
    }

    // ---------------------------------------------------------------- bot
    botInput(pi, rng) {
        if (this.over || this.turn !== pi || this.elapsedMs < this.playUntil + 150) { if (this._bots) this._bots[pi] = null; return false; }
        this._bots = this._bots || [null, null];
        const key = this.shotCount + 1000 * (this.noteSeq || 0);
        if (!this._bots[pi] || this._bots[pi].shot !== key) {
            this._bots[pi] = { shot: key, stage: this.bih ? 'place' : 'plan' };
        }
        const b = this._bots[pi];
        if (b.stage === 'place') {
            const [x, y] = this.botPlacement(pi, rng);
            b.stage = 'placeEnd'; b.px = x; b.py = y;
            return { id: 'shot', phase: 'start', x, y };
        }
        if (b.stage === 'placeEnd') {
            b.stage = 'plan';
            return { id: 'shot', phase: 'end', x: b.px, y: b.py };
        }
        if (b.stage === 'plan') {
            b.plan = this.planShot(pi, rng);
            b.stage = 'aim';
            return { id: 'shot', phase: 'start', x: CX, y: CY };
        }
        if (b.stage === 'aim') {
            b.stage = 'done';
            const { dx, dy, p } = b.plan;
            const len = Math.max(MIN_DRAG + 2, p * MAX_DRAG);
            return { id: 'shot', phase: 'end', x: CX - dx * len, y: CY - dy * len };
        }
        return false;
    }

    botPlacement(pi, rng) {
        // behind the middle on the bot's side, nudged toward a target ball
        const y = pi === 0 ? 700 : 260;
        return this.findFree(CX + rng.range(-120, 120), y + rng.range(-40, 40));
    }

    targetIds(pi) {
        const g = this.groups[pi];
        const ids = [];
        if (this.shotCount === 0 || g < 0) { for (let i = 1; i < 16; i++) if (i !== 8 && this.alive[i]) ids.push(i); }
        else if (this.groupCleared(g)) ids.push(8);
        else for (let i = 1; i < 16; i++) if (i !== 8 && groupOf(i) === g && this.alive[i]) ids.push(i);
        return ids;
    }

    segDist(px, py, ax, ay, bx2, by2) {
        const abx = bx2 - ax, aby = by2 - ay, l2 = abx * abx + aby * aby;
        const t = l2 > 0 ? clamp(((px - ax) * abx + (py - ay) * aby) / l2, 0, 1) : 0;
        return Math.hypot(px - (ax + abx * t), py - (ay + aby * t));
    }

    pathClear(ax, ay, bx2, by2, ignoreA, ignoreB) {
        for (let i = 0; i < 16; i++) {
            if (!this.alive[i] || i === ignoreA || i === ignoreB) continue;
            if (this.segDist(this.bx[i], this.by[i], ax, ay, bx2, by2) < 2 * R - 1) return false;
        }
        return true;
    }

    planShot(pi, rng) {
        const cx = this.bx[0], cy = this.by[0];
        const targets = this.targetIds(pi);
        let best = null;
        for (const t of targets) {
            const tx = this.bx[t], ty = this.by[t];
            for (const [px, py] of POCKETS) {
                const tdx = px - tx, tdy = py - ty, tl = Math.hypot(tdx, tdy);
                if (tl < 1) continue;
                const ux = tdx / tl, uy = tdy / tl;
                const gx = tx - ux * 2 * R, gy = ty - uy * 2 * R;
                if (gx < FX0 + R || gx > FX1 - R || gy < FY0 + R || gy > FY1 - R) continue;
                const cdx = gx - cx, cdy = gy - cy, cl = Math.hypot(cdx, cdy);
                if (cl < 4) continue;
                const cos = (cdx / cl) * ux + (cdy / cl) * uy;
                if (cos < 0.4) continue;
                if (!this.pathClear(cx, cy, gx, gy, 0, t)) continue;
                if (!this.pathClear(tx, ty, px, py, t, 0)) continue;
                const score = cl + tl * 1.3 + (1 - cos) * 400;
                if (!best || score < best.score) best = { score, gx, gy, cl, tl };
            }
        }
        let ax, ay, p;
        if (best) {
            ax = best.gx - cx; ay = best.gy - cy;
            p = clamp(0.3 + (best.cl + best.tl) / 1000, 0.34, 0.85);
        } else {
            let bt = null, bd = 1e9;
            for (const t of targets) {
                const d = Math.hypot(this.bx[t] - cx, this.by[t] - cy);
                if (d < bd) { bd = d; bt = t; }
            }
            if (bt === null) { ax = CX - cx; ay = CY - cy; } else { ax = this.bx[bt] - cx; ay = this.by[bt] - cy; }
            p = this.shotCount === 0 ? 1 : 0.55;
        }
        const ang = Math.atan2(ay, ax) + rng.range(-1, 1) * 0.022;
        return { dx: Math.cos(ang), dy: Math.sin(ang), p: p * (0.93 + rng() * 0.1) };
    }

    // ---------------------------------------------------------------- client input (preview)
    clientInput(pi, ph, x, y) {
        if (pi !== this.playerIndex) return;
        const canPlay = this.turn === pi && !this.over && this.elapsedMs >= this.playUntil;
        if (ph === 'start') {
            this.local = canPlay ? { x0: x, y0: y, x, y, placing: this.bih } : null;
        } else if (this.local) {
            this.local.x = x; this.local.y = y;
            if (ph === 'end') this.local = null;
        }
    }

    // ---------------------------------------------------------------- drawing
    ballPos(id, t) {
        // position during/after playback, or null when hidden
        const sh = this.shot;
        if (sh && this._decoded && t < sh.d) {
            const tr = this._decoded[id];
            if (tr) { if (!this.alive[id] && t >= tr[tr.length - 1][0]) return null; return trackAt(tr, t); }
        }
        if (!this.alive[id]) return null;
        return [this.bx[id], this.by[id]];
    }

    drawBall(ctx, view, id, x, y) {
        const C = view.colors;
        if (id === 0) { circle(ctx, x, y, R, '#fffdf8', C.ink, 1.5); return; }
        const col = COLORS[id > 8 ? id - 8 : id];
        if (id > 8) {
            circle(ctx, x, y, R, '#fffdf8', C.ink, 1.5);
            ctx.save();
            ctx.beginPath(); ctx.arc(x, y, R - 0.5, 0, Math.PI * 2); ctx.clip();
            ctx.fillStyle = col; ctx.fillRect(x - R, y - 7, R * 2, 14);
            ctx.restore();
        } else {
            circle(ctx, x, y, R, col, C.ink, 1.5);
        }
        circle(ctx, x, y, 6.5, '#fffdf8');
        text(ctx, view, id, x, y + 0.5, { size: 10, weight: 900, color: '#141414' });
    }

    aimRay(cx, cy, dx, dy) {
        let t = 1e9, hit = -1;
        // walls (centre limits)
        if (dx > 1e-9) t = Math.min(t, (FX1 - R - cx) / dx); else if (dx < -1e-9) t = Math.min(t, (FX0 + R - cx) / dx);
        if (dy > 1e-9) t = Math.min(t, (FY1 - R - cy) / dy); else if (dy < -1e-9) t = Math.min(t, (FY0 + R - cy) / dy);
        for (let i = 1; i < 16; i++) {
            if (!this.alive[i]) continue;
            const mx = this.bx[i] - cx, my = this.by[i] - cy;
            const proj = mx * dx + my * dy;
            if (proj <= 0) continue;
            const d2 = mx * mx + my * my - proj * proj;
            if (d2 >= 4 * R * R) continue;
            const th = proj - Math.sqrt(4 * R * R - d2);
            if (th > 0 && th < t) { t = th; hit = i; }
        }
        return { t: Math.max(0, t), hit };
    }

    render(ctx, view) {
        const { width: W, height: H, colors: C, now } = view;
        const me = view.playerIndex ?? 0;
        const sh = this.shot;
        const playing = !!(sh && now < sh.s + sh.d);
        const pt = sh ? now - sh.s : 0;

        ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
        // table
        roundRect(ctx, 46, 56, 448, 848, 24, C.ink);
        roundRect(ctx, FX0 - 16, FY0 - 16, FX1 - FX0 + 32, FY1 - FY0 + 32, 12, '#1d5c46');
        ctx.fillStyle = '#2f7d62'; ctx.fillRect(FX0, FY0, FX1 - FX0, FY1 - FY0);
        for (const [px, py, pr] of POCKETS) circle(ctx, px, py, pr - 3, C.ink);
        // head string
        ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(FX0, 690); ctx.lineTo(FX1, 690); ctx.moveTo(FX0, 270); ctx.lineTo(FX1, 270); ctx.stroke();

        // balls
        const myTurnNow = this.turn === me && !this.over && !playing && now >= this.playUntil;
        const L = this.local && myTurnNow ? this.local : null;
        for (let id = 15; id >= 0; id--) {
            if (id === 0 && L && L.placing) continue;
            const p = this.ballPos(id, playing ? pt : 1e9);
            if (!p) continue;
            this.drawBall(ctx, view, id, p[0], p[1]);
        }

        // local aim / placement preview
        if (L && L.placing) {
            const [gx, gy] = this.findFree(clamp(L.x, FX0 + R, FX1 - R), clamp(L.y, FY0 + R, FY1 - R));
            ctx.globalAlpha = 0.75; this.drawBall(ctx, view, 0, gx, gy); ctx.globalAlpha = 1;
        } else if (L && this.alive[0]) {
            const cx = this.bx[0], cy = this.by[0];
            const vx = L.x0 - L.x, vy = L.y0 - L.y, len = Math.hypot(vx, vy);
            if (len > 3) {
                const dx = vx / len, dy = vy / len;
                const power = Math.min(1, len / MAX_DRAG);
                const ok = len >= MIN_DRAG;
                const ray = this.aimRay(cx, cy, dx, dy);
                ctx.strokeStyle = ok ? '#ffffff' : 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2; ctx.setLineDash([8, 7]);
                ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + dx * ray.t, cy + dy * ray.t); ctx.stroke();
                ctx.setLineDash([]);
                circle(ctx, cx + dx * ray.t, cy + dy * ray.t, R, null, '#ffffff', 2);
                // cue stick pulled back with power
                const back = R + 6 + power * 60;
                ctx.strokeStyle = C.accent; ctx.lineWidth = 7; ctx.lineCap = 'round';
                ctx.beginPath(); ctx.moveTo(cx - dx * back, cy - dy * back); ctx.lineTo(cx - dx * (back + 230), cy - dy * (back + 230)); ctx.stroke();
                ctx.lineCap = 'butt';
                // power bar
                roundRect(ctx, 16, 300, 16, 360, 8, C.card, C.ink, 2);
                const h = 356 * power;
                roundRect(ctx, 18, 658 - h, 12, Math.max(0, h), 6, power > 0.8 ? C.p2 : power > 0.5 ? C.accent : C.p1);
            }
        }

        // banners
        let banner = null;
        if (this.note && now >= this.note[0] && now < this.note[0] + NOTE_MS) banner = this.note[1];
        else if (!this.over && !playing && now >= this.playUntil) {
            if (this.turn === me) banner = this.bih ? 'Ball in hand: press where to place the cue ball' : (this.shotCount === 0 ? 'You break: drag back and release' : null);
            else if (this.bih) banner = `${this.playerNames[this.turn]} places the cue ball`;
        }
        if (banner) {
            const w = Math.min(W - 40, 40 + banner.length * 12);
            roundRect(ctx, W / 2 - w / 2, CY - 24, w, 48, 24, 'rgba(20,20,20,0.82)');
            text(ctx, view, banner, W / 2, CY, { size: 20, weight: 800, color: '#ffffff' });
        }
        if (this.over && now >= this.playUntil) {
            const win = this.over.winner;
            text(ctx, view, win === me ? 'You win!' : `${this.playerNames[win]} wins`, W / 2, CY - 70, { size: 44, weight: 900, color: '#ffffff' });
        }

        // side strips: bottom = player 0, top = player 1
        for (const i of [0, 1]) {
            const yc = i === 0 ? 932 : 28;
            const pc = i === 0 ? C.p1 : C.p2;
            const active = this.turn === i && !this.over;
            circle(ctx, 66, yc, 9, active ? pc : null, pc, 3);
            const g = this.groups[i];
            const label = `${i === me ? 'You' : this.playerNames[i]}${g >= 0 ? ' · ' + groupName(g) : ''}`;
            text(ctx, view, label, 86, yc, { size: 20, weight: 800, color: C.ink, align: 'left' });
            // potted balls of this player's group (hold back those potted in the shot being replayed)
            if (g >= 0) {
                let n = 0;
                for (let id = 1; id < 16; id++) {
                    if (id === 8 || groupOf(id) !== g || this.alive[id]) continue;
                    if (playing && sh && sh.pot.includes(id)) continue;
                    this.drawMini(ctx, view, id, 478 - n * 22, yc);
                    n++;
                }
            }
            if (active && !playing && now >= this.playUntil) {
                const frac = clamp((this.deadline - now) / SHOT_CLOCK_MS, 0, 1);
                const by = i === 0 ? 908 : 46;
                roundRect(ctx, 50, by, 440 * frac, 6, 3, frac < 0.25 ? C.p2 : pc);
            }
        }
    }

    drawMini(ctx, view, id, x, y) {
        const C = view.colors;
        const col = COLORS[id > 8 ? id - 8 : id];
        circle(ctx, x, y, 9, id > 8 ? '#fffdf8' : col, C.ink, 1.5);
        if (id > 8) {
            ctx.save(); ctx.beginPath(); ctx.arc(x, y, 8.5, 0, Math.PI * 2); ctx.clip();
            ctx.fillStyle = col; ctx.fillRect(x - 9, y - 4, 18, 8); ctx.restore();
        }
    }
}

// ------------------------------------------------------------------ track helpers
/** samples = flat [t,x,y,...] -> list of [t,x,y] key points (Douglas-Peucker style on time). */
function simplify(flat, tol) {
    const n = flat.length / 3;
    const P = (k) => [flat[k * 3], flat[k * 3 + 1], flat[k * 3 + 2]];
    if (n === 1) return [P(0)];
    const out = [P(0)];
    let a = 0;
    while (a < n - 1) {
        let best = a + 1;
        for (let j = a + 2; j < n; j++) {
            const ta = flat[a * 3], tj = flat[j * 3];
            let ok = true;
            for (let k = a + 1; k < j; k++) {
                const f = tj > ta ? (flat[k * 3] - ta) / (tj - ta) : 0;
                const ex = flat[a * 3 + 1] + (flat[j * 3 + 1] - flat[a * 3 + 1]) * f - flat[k * 3 + 1];
                const ey = flat[a * 3 + 2] + (flat[j * 3 + 2] - flat[a * 3 + 2]) * f - flat[k * 3 + 2];
                if (ex * ex + ey * ey > tol * tol) { ok = false; break; }
            }
            if (!ok) break;
            best = j;
        }
        out.push(P(best));
        a = best;
    }
    return out;
}

/** tr rows [id,x0,y0,t1,x1,y1,...] -> { [id]: [[t,x,y],...] } */
function decodeTracks(tr) {
    const m = {};
    if (!Array.isArray(tr)) return m;
    for (const row of tr) {
        const pts = [[0, row[1], row[2]]];
        for (let k = 3; k + 2 < row.length; k += 3) pts.push([row[k], row[k + 1], row[k + 2]]);
        m[row[0]] = pts;
    }
    return m;
}

function trackAt(pts, t) {
    if (t <= pts[0][0]) return [pts[0][1], pts[0][2]];
    const last = pts[pts.length - 1];
    if (t >= last[0]) return [last[1], last[2]];
    for (let k = 1; k < pts.length; k++) {
        if (t <= pts[k][0]) {
            const a = pts[k - 1], b = pts[k];
            const f = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 1;
            return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
        }
    }
    return [last[1], last[2]];
}
