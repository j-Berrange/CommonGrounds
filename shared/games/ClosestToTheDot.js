// Closest to the Dot (turn game). Two discs each, taking turns, all four on the same walled court.
// The disc whose centre ends up closest to the dot wins. Discs bounce off the walls and can knock
// others closer or away. A disc that ends behind the line is taken away. If no disc is left (or an
// exact tie), one more disc each on a clear court. The dot's place is random in every duel.
// Turns, aiming and playback are in util/DiscGame.js, the physics in util/discs.js.

import { DiscGame } from './util/DiscGame.js';
import { text, roundRect, circle } from './util/draw.js';

const BOX = [30, 110, 510, 930];
const LINE = 730;

export class ClosestToTheDot extends DiscGame {
    static meta = {
        id: 'closestToTheDot',
        title: 'Closest to the Dot',
        goal: 'Slide your two discs toward the dot. The closest disc wins.',
        kind: 'turn',
        maxDurationMs: 180000,
        howTo: { touch: 'Pull back and let go. A longer pull is a harder shot.', keys: 'Press, pull back and release. A longer pull is a harder shot.' },
        controls: [{ type: 'drag', id: 'shot' }],
        twoEnded: false,
        assets: [],
        sounds: ['disc-slide', 'disc-hit', 'disc-wall'],
        enabled: true,
        interpolate: []
    };

    static court = {
        r: 25, friction: 380, vmax: 950, spot: [270, 835], box: BOX, open: false, bounce: 0.7, line: LINE, perPlayer: 2
    };

    setup() {
        // the same on the server and both clients: init() has used the seeded rng equally often
        this.dot = [Math.round(this.rng.range(110, 430)), Math.round(this.rng.range(200, 470))];
    }

    distance(d) { return Math.hypot(d.x - this.dot[0], d.y - this.dot[1]); }

    /** The closest disc on the court, or null when there is none or two players are exactly level. */
    closest(discs) {
        let best = null, tie = false;
        for (const d of discs) {
            const dist = this.distance(d);
            if (!best || dist < best.dist) { tie = false; best = { d, dist }; }
            else if (dist === best.dist && d.p !== best.d.p) tie = true;
        }
        return tie ? null : best;
    }

    /** The top bar shows 1 for whoever is closest right now. */
    updateScores() {
        const c = this.closest(this.discs);
        this.scores = [c && c.d.p === 0 ? 1 : 0, c && c.d.p === 1 ? 1 : 0];
    }

    decide() {
        const c = this.closest(this.discs);
        return c ? c.d.p : null;
    }

    overText() { return 'Closest to the dot'; }

    drawCourt(ctx, view, discs, rolling) {
        const { colors } = view;
        const [x0, y0, x1, y1] = BOX, [dx, dy] = this.dot;
        roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 18, colors.card, colors.ink, 4);
        for (const r of [150, 100, 50]) {
            ctx.save();
            ctx.beginPath(); ctx.roundRect(x0 + 2, y0 + 2, x1 - x0 - 4, y1 - y0 - 4, 16); ctx.clip();
            circle(ctx, dx, dy, r, null, colors.line, 3);
            ctx.restore();
        }
        ctx.save();
        ctx.setLineDash([12, 10]);
        ctx.strokeStyle = colors.muted; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(x0, LINE); ctx.lineTo(x1, LINE); ctx.stroke();
        ctx.restore();
        if (this.shotNo === 0 && this.phase === 'aim' && !rolling) {
            text(ctx, view, 'Discs must stop past this line', 270, LINE - 22, { size: 18, weight: 700, color: colors.muted });
        }

        // line from the dot to the closest disc
        const c = rolling ? null : this.closest(discs);
        if (c) {
            ctx.strokeStyle = c.d.p === 0 ? colors.p1 : colors.p2; ctx.lineWidth = 5;
            ctx.beginPath(); ctx.moveTo(dx, dy); ctx.lineTo(c.d.x, c.d.y); ctx.stroke();
            const pulse = 4 + 3 * Math.sin(this.elapsedMs / 160);
            circle(ctx, c.d.x, c.d.y, this.court.r + pulse + 4, null, c.d.p === 0 ? colors.p1 : colors.p2, 4);
        }
        circle(ctx, dx, dy, 11, colors.ink);
    }

    botTarget() { return this.dot; }
}
