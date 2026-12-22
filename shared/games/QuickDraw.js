// Quick draw (event game). The server picks a random moment to show DRAW!; each client measures
// its own reaction from the moment it actually drew DRAW! (synced clock) and sends it with the tap.
// Faster tap wins the round, tapping before DRAW! loses it. First to 3 (best of 5).

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const WINS_NEEDED = 3;
const PREP_MS = 1200;           // "get ready" time before the random delay starts
const TIMEOUT_MS = 2500;        // after DRAW!, how long to wait for taps
const RESULT_MS = 1900;         // how long a round result stays up
const MAX_SHOWN_LAG_MS = 300;   // a client may say it drew DRAW! at most this late

export class QuickDraw extends Minigame {
    static meta = {
        id: 'quickDraw',
        title: 'Quick Draw',
        goal: 'Wait for DRAW!, then tap faster than your opponent. First to 3 rounds.',
        kind: 'event',
        maxDurationMs: 75000,
        howTo: { touch: 'Tap anywhere when you see DRAW!', keys: 'Press Space or click when you see DRAW!' },
        controls: [{ type: 'tap', id: 'tap', keys: ['Space'] }],
        twoEnded: false,
        assets: [],
        sounds: ['draw-bell', 'draw-shot', 'wrong'],
        enabled: true,
        interpolate: []
    };

    init() {
        this.phase = 'wait';            // wait | draw | result | done
        this.round = 0;
        this.overtime = false;
        this.taps = [null, null];       // { reaction } | { falseStart: true }
        this.last = null;               // { winner, reactions, falseStart, replay }
        this.drawAt = 0;
        this.resultUntil = 0;
        // client-only
        this.shownAt = null;            // server time this client first drew DRAW! this round
        this.shownRound = -1;
        this.localTapRound = -1;
        if (this.isServer) this.newRound(0);
    }

    newRound(at) {
        this.round += 1;
        this.phase = 'wait';
        this.taps = [null, null];
        this.drawAt = at + PREP_MS + Math.round(this.rng.range(1500, 5000));
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'tap') return;
        if (!this.isServer) {                       // client prediction: show own tap at once
            if (this.localTapRound !== this.round && this.round >= 1 && (this.phase === 'wait' || this.phase === 'draw')) {
                this.sfx(this.elapsedMs >= this.drawAt ? 'draw-shot' : 'wrong');
            }
            this.localTapRound = this.round;
            return;
        }
        if (playerIndex !== 0 && playerIndex !== 1) return;
        if (this.phase !== 'wait' && this.phase !== 'draw') return;
        if (this.taps[playerIndex]) return;

        const now = this.now();
        let t = Number(input.t);
        if (!Number.isFinite(t) || t > now + 100 || t < now - 2000) t = now;   // impossible -> use arrival time
        const drawServer = this.startAt + this.drawAt;

        if (t < drawServer) {
            this.taps[playerIndex] = { falseStart: true };
            this.resolve();
            return;
        }
        let shown = Number(input.shown);
        if (!Number.isFinite(shown) || shown < drawServer || shown > drawServer + MAX_SHOWN_LAG_MS) shown = drawServer;
        const reaction = Math.max(0, Math.round(t - Math.min(shown, t)));
        this.taps[playerIndex] = { reaction };
        if (this.taps[0] && this.taps[1]) this.resolve();
    }

    resolve() {
        const [a, b] = this.taps;
        let winner = null, replay = false, falseStart = null;
        if (a && a.falseStart) { winner = 1; falseStart = 0; }
        else if (b && b.falseStart) { winner = 0; falseStart = 1; }
        else if (a && b) {
            if (a.reaction === b.reaction) replay = true;
            else winner = a.reaction < b.reaction ? 0 : 1;
        } else if (a) winner = 0;
        else if (b) winner = 1;
        else replay = true;

        if (winner !== null) this.scores[winner] += 1;
        this.last = {
            winner, replay, falseStart,
            reactions: [a && !a.falseStart ? a.reaction : null, b && !b.falseStart ? b.reaction : null]
        };
        this.phase = 'result';
        this.resultUntil = this.elapsedMs + RESULT_MS;
    }

    step() {
        const t = this.elapsedMs;
        if (this.phase === 'wait' && t >= this.drawAt) this.phase = 'draw';
        if (this.phase === 'draw' && t >= this.drawAt + TIMEOUT_MS) this.resolve();
        if (this.phase === 'result' && t >= this.resultUntil) {
            const someoneWon = this.scores[0] >= WINS_NEEDED || this.scores[1] >= WINS_NEEDED;
            const overtimeWon = this.overtime && this.scores[0] !== this.scores[1];
            if (someoneWon || overtimeWon) this.phase = 'done';
            else this.newRound(t);
        }
    }

    getSnapshot() {
        return {
            phase: this.phase, round: this.round, drawAt: this.drawAt, resultUntil: this.resultUntil,
            scores: this.scores.slice(), last: this.last, overtime: this.overtime,
            tapped: this.taps.map(x => !!x)
        };
    }

    applySnapshot(s) {
        if (!s) return;
        if (s.round !== this.round) { this.shownAt = null; this.shownRound = -1; }
        else this.resultSounds(s);
        this.phase = s.phase; this.round = s.round; this.drawAt = s.drawAt; this.resultUntil = s.resultUntil;
        this.scores = s.scores; this.last = s.last; this.overtime = s.overtime; this.tapped = s.tapped;
    }

    /** Client: the opponent's tap and the result of the round. */
    resultSounds(s) {
        const me = this.playerIndex, other = 1 - me;
        const early = s.last && s.last.falseStart === other;
        if (s.tapped && s.tapped[other] && !(this.tapped && this.tapped[other])) {
            this.sfx(s.phase === 'result' && early ? 'wrong' : 'draw-shot', { vol: 0.5, rate: 0.9 });
        }
        if (s.phase !== 'result' || this.phase === 'result' || !s.last || s.last.winner === null) return;
        if (s.scores[s.last.winner] >= WINS_NEEDED) return;         // the duel's own win or lose sound follows
        this.sfx(s.last.winner === me ? 'round-win' : 'round-lose', { delay: 0.45 });
    }

    soundFrame() {
        // the bell, in the same frame that first draws DRAW!
        if (this.round < 1 || this._bell === this.round || (this.phase !== 'wait' && this.phase !== 'draw')) return;
        const late = this.elapsedMs - this.drawAt;
        if (late < 0) return;
        this._bell = this.round;
        if (late < 400 && this.localTapRound !== this.round) this.sfx('draw-bell');
    }

    prepareInput(input) {
        return { ...input, shown: this.shownRound === this.round ? this.shownAt : null };
    }

    isFinished() {
        if (this.phase !== 'done') return null;
        return { winner: this.scores[1] > this.scores[0] ? 1 : 0, reason: 'win' };
    }

    onTimeUp(final) {
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[1] > this.scores[0] ? 1 : 0 };
        if (!final) { this.overtime = true; return { overtimeMs: 30000 }; }
        const r = this.last ? this.last.reactions : [null, null];
        if (r[0] != null && r[1] != null && r[0] !== r[1]) return { winner: r[0] < r[1] ? 0 : 1 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    botInput(playerIndex, rng) {
        if (this.phase !== 'wait' && this.phase !== 'draw') return false;
        if (this.taps[playerIndex]) return false;
        if (!this._botPlan || this._botPlan.round !== this.round) {
            this._botPlan = { round: this.round, at: this.drawAt + rng.range(170, 420), early: rng.chance(0.08) };
        }
        const when = this._botPlan.early ? this.drawAt - 600 : this._botPlan.at;
        if (this.elapsedMs < when) return false;
        return { id: 'tap', t: this.now() };
    }

    getHud() {
        return this.overtime ? 'Sudden death' : `Round ${Math.max(1, this.round)}`;
    }

    render(ctx, view) {
        const { width: W, height: H, colors, now } = view;
        const me = view.playerIndex ?? 0, other = me === 0 ? 1 : 0;
        // round 0 = no snapshot yet (countdown): drawAt is still 0 then, so never show DRAW! before round 1
        const showDraw = this.round >= 1 && (this.phase === 'wait' || this.phase === 'draw') && now >= this.drawAt;

        if (showDraw && this.shownRound !== this.round) {
            this.shownRound = this.round;
            this.shownAt = view.serverNow;
        }

        ctx.fillStyle = showDraw ? colors.ink : colors.bg;
        ctx.fillRect(0, 0, W, H);

        // two duelists, opponent at the top, you at the bottom
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        const tapped = (i) => (this.tapped && this.tapped[i]) || (i === me && this.localTapRound === this.round);
        const duelist = (i, y) => {
            circle(ctx, W / 2, y, 54, pc(i));
            text(ctx, view, this.playerNames[i] || `Player ${i + 1}`, W / 2, y + (y < H / 2 ? -86 : 86),
                { size: 26, color: showDraw ? colors.card : colors.ink });
            if (tapped(i) && (this.phase === 'wait' || this.phase === 'draw')) {
                text(ctx, view, 'BANG', W / 2, y, { size: 26, weight: 900, color: colors.card });
            }
        };
        duelist(other, 170);
        duelist(me, H - 170);

        let big = '', small = '', bigColor = colors.ink;
        if (this.phase === 'wait' && !showDraw) {
            big = 'Wait…';
            small = 'Tap only when you see DRAW!';
            bigColor = colors.muted;
        } else if (showDraw) {
            big = 'DRAW!';
            bigColor = colors.p2;
            small = '';
        } else if ((this.phase === 'result' || this.phase === 'done') && this.last) {
            const L = this.last;
            if (L.replay) { big = 'Tie!'; small = 'Replay the round'; }
            else {
                big = L.winner === me ? 'You win the round' : `${this.playerNames[L.winner]} wins the round`;
                bigColor = pc(L.winner);
                if (L.falseStart !== null) small = `${L.falseStart === me ? 'You' : this.playerNames[L.falseStart]} drew too early`;
                else {
                    const f = (v) => (v == null ? 'no tap' : `${v} ms`);
                    small = `You ${f(L.reactions[me])}  ·  ${this.playerNames[other]} ${f(L.reactions[other])}`;
                }
            }
        }
        if (big) {
            const size = big === 'DRAW!' ? 132 : big.length > 14 ? 40 : 64;
            text(ctx, view, big, W / 2, H / 2 - 10, { size, weight: 900, color: bigColor });
        }
        if (small) text(ctx, view, small, W / 2, H / 2 + 62, { size: 22, weight: 700, color: showDraw ? colors.card : colors.muted });

        // round pips
        for (let i = 0; i < 2; i++) {
            for (let k = 0; k < WINS_NEEDED; k++) {
                const y = i === me ? H - 300 : 300;
                const x = W / 2 + (k - 1) * 34;
                roundRect(ctx, x - 11, y - 11, 22, 22, 6, k < this.scores[i] ? pc(i) : null, showDraw ? colors.card : colors.line, 2);
            }
        }
    }
}
