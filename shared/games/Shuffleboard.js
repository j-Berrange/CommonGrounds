// Shuffleboard (turn game). Four pucks each, taking turns, sliding up a table with open edges. When
// all eight are played every puck still on the table scores the zone its centre is in: 1, 2 or 3.
// Pucks can knock others into a better zone or off the table. A puck that stops short of the line is
// taken away. Level: a clear table and one puck each; the higher zone wins, then the puck further up.
// Turns, aiming and playback are in util/DiscGame.js, the physics in util/discs.js.

import { DiscGame } from './util/DiscGame.js';
import { text, roundRect, circle } from './util/draw.js';

const X0 = 80, X1 = 460, TOP = 120, BOTTOM = 930;
const LINE = 700;
const ZONES = [                             // [top y, bottom y, points]
    [TOP, 205, 3],
    [205, 315, 2],
    [315, 450, 1]
];

export class Shuffleboard extends DiscGame {
    static meta = {
        id: 'shuffleboard',
        title: 'Shuffleboard',
        goal: 'Slide your pucks into the scoring zones and knock your opponent off. Most points wins.',
        kind: 'turn',
        maxDurationMs: 240000,
        howTo: { touch: 'Pull back and let go. A longer pull is a harder shot.', keys: 'Press, pull back and release. A longer pull is a harder shot.' },
        controls: [{ type: 'drag', id: 'shot' }],
        twoEnded: false,
        assets: [],
        sounds: ['disc-slide', 'disc-hit', 'disc-fall'],
        enabled: true,
        interpolate: []
    };

    static court = {
        r: 26, friction: 380, vmax: 950, spot: [270, 815], box: [X0, TOP, X1, BOTTOM], open: true, line: LINE, perPlayer: 4
    };

    setup() { this.base = [0, 0]; }         // points before a sudden-death round

    static points(d) {
        const z = ZONES.find(([a, b]) => d.y >= a && d.y < b);
        return z ? z[2] : 0;
    }

    updateScores() {
        this.scores = this.base.slice();
        for (const d of this.discs) this.scores[d.p] += Shuffleboard.points(d);
    }

    onSudden() { this.base = this.scores.slice(); }

    decide() {
        if (this.scores[0] !== this.scores[1]) return this.scores[0] > this.scores[1] ? 0 : 1;
        if (this.sudden === 0 || !this.discs.length) return null;
        // sudden death, same zone: the puck further up the table
        const best = this.discs.reduce((a, b) => (b.y < a.y ? b : a));
        return best.p;
    }

    overText() {
        return this.scores[0] === this.scores[1] ? 'Furthest puck wins' : `${this.scores[0]} : ${this.scores[1]}`;
    }

    /** A puck in a zone shows its points, so a puck on a border is never in doubt. */
    drawDisc(ctx, colors, d, r) {
        const pts = Shuffleboard.points(d);
        if (!pts || d.s < 1) { super.drawDisc(ctx, colors, d, r); return; }
        circle(ctx, d.x, d.y, r, d.p === 0 ? colors.p1 : colors.p2, colors.ink, 3);
        text(ctx, null, pts, d.x, d.y + 2, { size: 32, weight: 900, color: colors.card });
    }

    drawCourt(ctx, view) {
        const { colors } = view;
        roundRect(ctx, X0, TOP, X1 - X0, BOTTOM - TOP, 14, colors.card, colors.ink, 3);
        const w = X1 - X0;
        ZONES.forEach(([a, b, pts], i) => {
            ctx.save();
            ctx.globalAlpha = [0.5, 0.3, 0.14][i];
            ctx.fillStyle = colors.accent;
            ctx.beginPath();
            ctx.roundRect(X0 + 2, a + (i === 0 ? 2 : 0), w - 4, b - a - (i === 0 ? 2 : 0), i === 0 ? [12, 12, 0, 0] : 0);
            ctx.fill();
            ctx.restore();
            ctx.strokeStyle = colors.ink; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(X0, b); ctx.lineTo(X1, b); ctx.stroke();
            text(ctx, view, pts, 270, (a + b) / 2, { size: 60, weight: 900, color: colors.line });
        });
        ctx.save();
        ctx.setLineDash([12, 10]);
        ctx.strokeStyle = colors.muted; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(X0, LINE); ctx.lineTo(X1, LINE); ctx.stroke();
        ctx.restore();
        if (this.shotNo === 0 && this.phase === 'aim' && !this.play) {
            text(ctx, view, 'Pucks must pass this line', 270, LINE - 22, { size: 18, weight: 700, color: colors.muted });
        }
    }

    botTarget(rng) { return [rng.range(150, 390), rng.pick([170, 180, 250, 260, 360])]; }
}
