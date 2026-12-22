// Tug of war (event game). Both players tap as fast as they can. The server counts the taps
// (at most 15 per second per player) and moves the rope toward the faster tapper. The player
// who pulls the flag over their line wins. After 20 s the side the rope is on wins; exactly
// centred gives 5 s overtime, then a coin flip from the seeded rng.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const LINE = 40;                // net counted taps that pull the flag over a line
const MAX_TAPS_PER_SEC = 15;    // counted taps per player in any sliding 1 s window
const WINDOW_MS = 1000;
const OVERTIME_MS = 5000;

export class TugOfWar extends Minigame {
    static meta = {
        id: 'tugOfWar',
        title: 'Tug of War',
        goal: 'Tap faster than your opponent and pull the flag over your line.',
        kind: 'event',
        maxDurationMs: 20000,
        howTo: { touch: 'Tap anywhere as fast as you can.', keys: 'Press Space or click as fast as you can.' },
        controls: [{ type: 'tap', id: 'tap', keys: ['Space'] }],
        twoEnded: false,
        assets: [],
        sounds: ['rope-pull'],
        enabled: true,
        interpolate: []
    };

    init() {
        this.net = 0;                       // counted taps of player 0 minus counted taps of player 1
        this.counted = [0, 0];
        this.stamps = [[], []];             // server: arrival times of counted taps (sliding window)
        this.overtime = false;
        this.over = false;
        this.rates = [0, 0];                // taps per second in the last window (snapshot)
        // client only
        this.dispNet = 0;                   // displayed rope position (eased)
        this.nudge = 0;                     // predicted local pull, decays
        this.flashAt = -1e9;
        this.rateShown = [0, 0];
        this.lastRenderAt = null;
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'tap') return;
        if (!this.isServer) {                           // client prediction: a small pull flash at once
            if (this.over) return;
            this.flashAt = this.elapsedMs;
            this.sfx('rope-pull', { jitter: 0.12 });
            const dir = this.playerIndex === 0 ? 1 : -1;
            this.nudge = Math.max(-0.6, Math.min(0.6, this.nudge + dir * 0.4));
            return;
        }
        if (playerIndex !== 0 && playerIndex !== 1) return;
        if (this.over || this.elapsedMs <= 0) return;
        const now = this.now();
        const list = this.stamps[playerIndex];
        while (list.length && now - list[0] >= WINDOW_MS) list.shift();
        if (list.length >= MAX_TAPS_PER_SEC) return;    // too fast: this tap is not counted
        list.push(now);
        this.counted[playerIndex] += 1;
        this.net += playerIndex === 0 ? 1 : -1;
        this.scores = this.counted.slice();
    }

    step() {
        if (!this.isServer) return;
        const now = this.now();
        for (const i of [0, 1]) {
            const list = this.stamps[i];
            while (list.length && now - list[0] >= WINDOW_MS) list.shift();
            this.rates[i] = list.length;
        }
    }

    getSnapshot() {
        return { n: this.net, r: this.rates.slice(), c: this.counted.slice(), ot: this.overtime ? 1 : 0 };
    }

    applySnapshot(s) {
        if (!s) return;
        this.net = s.n; this.rates = s.r; this.counted = s.c; this.overtime = !!s.ot;
        this.scores = s.c.slice();
        this.nudge *= 0.5;      // the server position now includes the tap
    }

    isFinished() {
        if (this.net >= LINE) { this.over = true; return { winner: 0, reason: 'win' }; }
        if (this.net <= -LINE) { this.over = true; return { winner: 1, reason: 'win' }; }
        return null;
    }

    onTimeUp(final) {
        if (this.net !== 0) { this.over = true; return { winner: this.net > 0 ? 0 : 1 }; }
        if (!final) { this.overtime = true; return { overtimeMs: OVERTIME_MS }; }
        this.over = true;
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    botInput(playerIndex, rng) {
        if (!this._skill) this._skill = [rng.range(0.35, 0.95), rng.range(0.35, 0.95)];
        if (!rng.chance(this._skill[playerIndex])) return false;
        return { id: 'tap', t: this.now() };
    }

    getHud() {
        return this.overtime ? 'Overtime' : null;
    }

    render(ctx, view) {
        const { width: W, height: H, colors, now } = view;
        const me = view.playerIndex ?? 0, other = me === 0 ? 1 : 0;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        const sign = me === 0 ? 1 : -1;            // net > 0 pulls toward player 0

        // ease the displayed rope toward the server position (+ predicted nudge)
        const dtMs = this.lastRenderAt === null ? 16 : Math.max(0, Math.min(100, now - this.lastRenderAt));
        this.lastRenderAt = now;
        const k = 1 - Math.pow(0.001, dtMs / 1000);
        const targetNet = this.net + this.nudge * 1;
        this.dispNet += (targetNet - this.dispNet) * Math.min(1, k * 1.5);
        this.nudge *= Math.pow(0.02, dtMs / 1000);
        for (const i of [0, 1]) this.rateShown[i] += ((this.rates[i] || 0) - this.rateShown[i]) * Math.min(1, k);

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        const midY = H / 2, span = 360;
        const myLineY = midY + span, oppLineY = midY - span;
        const frac = Math.max(-1, Math.min(1, this.dispNet / LINE));
        const flagY = midY + sign * frac * span;       // toward my line (bottom) when I am winning

        // zones behind each line
        roundRect(ctx, 20, myLineY, W - 40, 80, 20, colors.panel);
        roundRect(ctx, 20, oppLineY - 80, W - 40, 80, 20, colors.panel);

        // lines
        ctx.lineWidth = 6;
        ctx.setLineDash([16, 12]);
        ctx.strokeStyle = pc(me);
        ctx.beginPath(); ctx.moveTo(40, myLineY); ctx.lineTo(W - 40, myLineY); ctx.stroke();
        ctx.strokeStyle = pc(other);
        ctx.beginPath(); ctx.moveTo(40, oppLineY); ctx.lineTo(W - 40, oppLineY); ctx.stroke();
        ctx.setLineDash([]);

        // centre mark
        ctx.lineWidth = 3;
        ctx.strokeStyle = colors.line;
        ctx.beginPath(); ctx.moveTo(60, midY); ctx.lineTo(W - 60, midY); ctx.stroke();

        // the rope, with knots that slide with the flag
        ctx.lineWidth = 14;
        ctx.strokeStyle = colors.ink;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(W / 2, oppLineY - 40); ctx.lineTo(W / 2, myLineY + 40); ctx.stroke();
        ctx.lineCap = 'butt';
        ctx.lineWidth = 3;
        ctx.strokeStyle = colors.bg;
        const shift = (flagY * 0.9) % 30;
        ctx.beginPath();
        for (let y = oppLineY - 40 + ((shift % 30) + 30) % 30; y < myLineY + 40; y += 30) {
            ctx.moveTo(W / 2 - 7, y); ctx.lineTo(W / 2 + 7, y + 8);
        }
        ctx.stroke();

        // flag
        const pull = Math.max(0, 1 - (view.now - this.flashAt) / 180);
        const lead = frac === 0 ? null : ((frac > 0) === (me === 0) ? me : other);
        const flagColor = lead === null ? colors.accent : pc(lead);
        roundRect(ctx, W / 2 - 3, flagY - 44, 6, 88, 3, colors.ink);
        ctx.beginPath();
        ctx.moveTo(W / 2 + 3, flagY - 44);
        ctx.lineTo(W / 2 + 70 + pull * 8, flagY - 24);
        ctx.lineTo(W / 2 + 3, flagY - 4);
        ctx.closePath();
        ctx.fillStyle = flagColor;
        ctx.fill();
        circle(ctx, W / 2, flagY, 12 + pull * 6, colors.card, colors.ink, 3);

        // players at both ends
        circle(ctx, W / 2, oppLineY - 40, 30, pc(other));
        circle(ctx, W / 2, myLineY + 40 + pull * 0, 30 + pull * 5, pc(me));
        text(ctx, view, this.playerNames[other] || 'Opponent', W / 2, oppLineY - 100, { size: 24, color: colors.ink });
        text(ctx, view, 'You', W / 2, myLineY + 100, { size: 24, color: colors.ink });

        // tap-rate meters
        const meter = (i, y) => {
            const w = 400, x = (W - w) / 2;
            roundRect(ctx, x, y, w, 22, 11, colors.panel, colors.line, 2);
            const f = Math.max(0, Math.min(1, this.rateShown[i] / MAX_TAPS_PER_SEC));
            if (f > 0.02) roundRect(ctx, x, y, Math.max(22, w * f), 22, 11, pc(i));
            text(ctx, view, `${Math.round(this.rateShown[i])}/s`, x + w + 36, y + 11, { size: 18, color: colors.muted, weight: 700 });
        };
        meter(other, 30);
        meter(me, H - 52);

        // banners
        if (this.overtime) {
            text(ctx, view, 'OVERTIME', W / 2, midY - 70, { size: 44, weight: 900, color: colors.accent });
        } else if (view.now < 2500) {
            text(ctx, view, 'TAP! TAP! TAP!', W / 2, midY - 90, { size: 44, weight: 900, color: colors.ink });
        }
    }
}
