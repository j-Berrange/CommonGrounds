// Fact Blitz (event game). 15 questions, a mix of "true or false" and "higher or lower", each player at
// their own speed. Right within 5 seconds +2, right later +1, wrong -1; most points wins. Both players
// get the same questions in the same order (from the seed). The questions are in quiz/facts.js.
//
// The server marks every answer. The client marks its own answer at once too, like the Billionaire Quiz.
//
// TIME: the stopwatch starts when the question shows on the player's own screen, so the client sends the
// time it measured. The server keeps its own timeline per player (showAt) and only believes a time that is
// at most NET_SLACK_MS away from what it measured itself. The next question then starts from the moment
// it accepted, so a client that always claims too little gains NET_SLACK_MS once, not per question.
//
// The duel ends when both players are done. Tie: less total answer time, then the seeded coin.

import { Minigame } from './Minigame.js';
import { text, roundRect, fitText, withUnit, GOOD, BAD } from './util/draw.js';
import { TRUE_FALSE, HIGHER_LOWER, LOWER_WINS, checkFacts } from './quiz/facts.js';

const COUNT = 15;
const BONUS_MS = 5000;
const RIGHT_MS = 1300;          // how long a marked answer stays on screen before the next question
const WRONG_MS = 2300;          // longer, so the right answer can be read
const NET_SLACK_MS = 400;
const UNCONFIRMED_MS = 2500;    // client: an answer the server has not counted by then was lost

// layout (arena 540 x 960)
const PAD = 30, BOX_W = 540 - 2 * PAD;
const BAR_Y = 158, BAR_H = 16;
const Q_Y = 196, Q_H = 262;
const T_Y = 478, T_H = 320, T_GAP = 16, T_W = (BOX_W - T_GAP) / 2;
const P_Y = 846, P_PITCH = 52;

/** The colour of the bonus bar: green when it starts, red when it runs out (f from 1 to 0). */
function bonusColor(f) {
    const from = [214, 69, 69], to = [47, 166, 106];
    return `rgb(${from.map((c, i) => Math.round(c + (to[i] - c) * f)).join(',')})`;
}

export class FactBlitz extends Minigame {
    static meta = {
        id: 'factBlitz',
        title: 'Fact Blitz',
        goal: '15 quick facts. Right within 5 seconds +2, right later +1, wrong −1. Most points wins.',
        kind: 'event',
        maxDurationMs: 300000,
        howTo: { touch: 'Tap the right answer. Be quick for the bonus point.', keys: 'Click the right answer, or press ← or →.' },
        controls: [
            { type: 'grid', id: 'pick' },
            { type: 'button', id: 'left', label: '←', keys: ['ArrowLeft', 'KeyA', 'Digit1'], devices: 'desktop' },
            { type: 'button', id: 'right', label: '→', keys: ['ArrowRight', 'KeyD', 'Digit2'], devices: 'desktop' }
        ],
        twoEnded: false,
        assets: [],
        sounds: ['card-match', 'perfect', 'wrong'],
        enabled: true,
        interpolate: []
    };

    static async serverPrepare({ log }) {
        const problems = checkFacts(TRUE_FALSE, HIGHER_LOWER);
        if (problems.length) throw new Error('shared/games/quiz/facts.js:\n  - ' + problems.join('\n  - '));
        log(`${TRUE_FALSE.length} true or false, ${HIGHER_LOWER.length} higher or lower`);
    }

    init() {
        // same questions for both players: the first thing drawn from the seeded rng
        const rng = this.rng;
        const facts = rng.shuffle(TRUE_FALSE), pairs = rng.shuffle(HIGHER_LOWER);
        const kinds = rng.shuffle(Array.from({ length: COUNT }, (_, i) => i < 7 || (i === 7 && rng.chance(0.5))));
        this.deck = kinds.map(isFact => {
            if (isFact) {
                const [q, isTrue, note] = facts.pop();
                return { head: 'True or false?', q, options: ['True', 'False'], values: null, right: isTrue ? 0 : 1, note: note || '' };
            }
            const [q, a, av, b, bv, unit] = pairs.pop();
            const two = rng.shuffle([[a, av], [b, bv]]);
            const firstWins = LOWER_WINS.includes(q) ? two[0][1] < two[1][1] : two[0][1] > two[1][1];
            return { head: '', q, options: two.map(o => o[0]), values: two.map(o => withUnit(o[1], unit)), right: firstWins ? 0 : 1, note: '' };
        });
        this.coin = rng.chance(0.5) ? 0 : 1;
        this.n = [0, 0];                // questions answered = index of the current question
        this.wrong = [0, 0];
        this.time = [0, 0];             // total answer time in ms
        this.showAt = [0, 0];           // elapsed ms at which the current question shows
        // client only
        this.last = null;               // own last answer: { q, choice, ok, pts, ms, at }
        this.fits = new Map();          // text layout per string
        this.bot = [null, null];
    }

    /** Client: turns a tap or key into an answer to the question on screen. */
    prepareInput(input) {
        const me = this.playerIndex, t = this.elapsedMs;
        if (!input || input.id === 'answer' || this.n[me] >= COUNT || t < this.showAt[me]) return input;
        let choice = -1;
        if (input.id === 'pick') {
            if (input.y >= T_Y && input.y <= T_Y + T_H) {
                if (input.x >= PAD && input.x <= PAD + T_W) choice = 0;
                else if (input.x >= PAD + T_W + T_GAP && input.x <= PAD + BOX_W) choice = 1;
            }
        } else if (input.down) choice = ['left', 'right'].indexOf(input.id);
        return choice < 0 ? input : { id: 'answer', q: this.n[me], choice, ms: Math.round(t - this.showAt[me]) };
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'answer') return;
        const { q, choice } = input;
        if (choice !== 0 && choice !== 1) return;
        if (q !== this.n[playerIndex] || q >= COUNT) return;     // only the current question, only once
        const slack = this.isServer ? NET_SLACK_MS : 0;
        const measured = this.elapsedMs - this.showAt[playerIndex];
        if (measured < -slack) return;
        let ms = Number.isFinite(input.ms) ? input.ms : measured;
        ms = Math.round(Math.max(0, measured - slack, Math.min(measured + slack, ms)));

        const ok = choice === this.deck[q].right;
        const pts = !ok ? -1 : ms <= BONUS_MS ? 2 : 1;
        const at = this.showAt[playerIndex] + ms;
        this.scores[playerIndex] += pts;
        if (!ok) this.wrong[playerIndex] += 1;
        this.time[playerIndex] += ms;
        this.n[playerIndex] = q + 1;
        this.showAt[playerIndex] = at + (ok ? RIGHT_MS : WRONG_MS);
        if (!this.isServer) {
            this.last = { q, choice, ok, pts, ms, at };
            this.sfx(!ok ? 'wrong' : pts === 2 ? 'perfect' : 'card-match');
        }
    }

    getSnapshot() {
        return { n: this.n.slice(), s: this.scores.slice(), w: this.wrong.slice(), ms: this.time.slice(), at: this.showAt.map(Math.round) };
    }

    applySnapshot(snap) {
        if (!snap || !Array.isArray(snap.n)) return;
        const me = this.playerIndex, other = me === 0 ? 1 : 0;
        const take = (i) => { this.n[i] = snap.n[i]; this.scores[i] = snap.s[i]; this.wrong[i] = snap.w[i]; this.time[i] = snap.ms[i]; };
        take(other);
        this.showAt[other] = snap.at[other];
        if (snap.n[me] > this.n[me]) {                  // after a reconnect
            take(me);
            this.showAt[me] = snap.at[me];
            this.last = null;
        } else if (snap.n[me] === this.n[me]) {
            // the server may have measured the answer on the other side of the 5 seconds
            if (this.last && this.last.q === this.n[me] - 1) this.last.pts += snap.s[me] - this.scores[me];
            take(me);
        } else if (this.last && this.elapsedMs - this.last.at > UNCONFIRMED_MS) {
            take(me);                                   // the answer never arrived: ask it again
            this.showAt[me] = snap.at[me];
            this.last = null;
        }
    }

    // ---- ending ----
    /** Answer time so far, with the question a player is still thinking about. */
    totalTime(i) {
        return this.time[i] + (this.n[i] < COUNT ? Math.max(0, this.elapsedMs - this.showAt[i]) : 0);
    }

    decide() {
        const [a, b] = this.scores;
        if (a !== b) return a > b ? 0 : 1;
        const ta = Math.round(this.totalTime(0)), tb = Math.round(this.totalTime(1));
        if (ta !== tb) return ta < tb ? 0 : 1;
        return this.coin;
    }

    isFinished() {
        if (this.n[0] < COUNT || this.n[1] < COUNT) return null;
        // showAt is now the moment the last marked answer has been on screen long enough
        if (this.elapsedMs < Math.max(this.showAt[0], this.showAt[1])) return null;
        return { winner: this.decide(), reason: 'win' };
    }

    onTimeUp() { return { winner: this.decide() }; }

    // ---- debug bot: takes a few seconds per question and is right about three times in four ----
    botInput(playerIndex, rng) {
        const n = this.n[playerIndex], t = this.elapsedMs;
        if (n >= COUNT || t < this.showAt[playerIndex]) return false;
        const b = this.bot[playerIndex];
        if (!b || b.n !== n) { this.bot[playerIndex] = { n, at: t + rng.range(1800, 6500) }; return false; }
        if (t < b.at) return false;
        const { right } = this.deck[n];
        return { id: 'answer', q: n, choice: rng.chance(0.75) ? right : 1 - right };
    }

    // ---- drawing ----
    fit(ctx, str, ...how) {
        const key = `${how[0]}|${str}`;
        let f = this.fits.get(key);
        if (!f) { f = fitText(ctx, str, ...how); this.fits.set(key, f); }
        return f;
    }

    /** Draws str as large as it fits, centred on (x, y). */
    block(ctx, view, str, x, y, color, ...how) {
        const f = this.fit(ctx, str, ...how), lh = f.size * 1.2;
        f.lines.forEach((l, i) => text(ctx, view, l, x, y + (i - (f.lines.length - 1) / 2) * lh, { size: f.size, color }));
    }

    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const me = view.playerIndex ?? 0, t = this.elapsedMs;
        const mine = me === 0 ? colors.p1 : colors.p2;
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        const marked = t < this.showAt[me] ? this.last : null;       // the answer just given, with its result
        const right = this.n[me] - this.wrong[me];
        const row = (label) => {
            text(ctx, view, label, PAD, 46, { size: 26, weight: 900, color: colors.ink, align: 'left' });
            text(ctx, view, `✓ ${right}   ✕ ${this.wrong[me]}`, W - PAD, 46, { size: 26, color: colors.muted, align: 'right' });
        };
        this.drawProgress(ctx, view, me);
        if (this.n[me] >= COUNT && !marked) {
            row('Finished');
            return this.drawWaiting(ctx, view, me, mine);
        }
        const q = marked ? marked.q : this.n[me];
        row(`Question ${q + 1} of ${COUNT}`);

        // stopwatch and bonus bar
        const ms = marked ? marked.ms : Math.max(0, t - this.showAt[me]);
        const left = Math.max(0, 1 - ms / BONUS_MS);
        const tenths = Math.floor(ms / 100);
        text(ctx, view, Math.floor(tenths / 10), W / 2, 108, { size: 64, weight: 900, color: colors.ink, align: 'right' });
        text(ctx, view, `.${tenths % 10}`, W / 2, 108, { size: 64, weight: 900, color: colors.ink, align: 'left' });
        text(ctx, view, left > 0 ? '+2' : '+1', W - PAD, 116, { size: 34, weight: 900, color: left > 0 ? bonusColor(left) : colors.muted, align: 'right' });
        roundRect(ctx, PAD, BAR_Y, BOX_W, BAR_H, BAR_H / 2, colors.panel, colors.line, 2);
        if (left > 0) roundRect(ctx, PAD, BAR_Y, Math.max(BAR_H, BOX_W * left), BAR_H, BAR_H / 2, bonusColor(left));

        // the question
        roundRect(ctx, PAD, Q_Y, BOX_W, Q_H, 24, colors.card, colors.ink, 3);
        if (t <= 0 || (t < this.showAt[me] && !marked)) {
            text(ctx, view, 'Get ready', W / 2, Q_Y + Q_H / 2, { size: 42, weight: 900, color: mine });
            for (const x of [PAD, PAD + T_W + T_GAP]) roundRect(ctx, x, T_Y, T_W, T_H, 24, colors.panel, colors.line, 3);
            return;
        }
        const cur = this.deck[q];
        if (cur.head) text(ctx, view, cur.head, W / 2, Q_Y + 32, { size: 24, color: mine });
        const cy = cur.head ? Q_Y + 122 : Q_Y + Q_H / 2;
        this.block(ctx, view, cur.q, W / 2, cy, colors.ink, BOX_W - 48, 4, cur.head ? 34 : 44, 24, 800);
        if (marked && cur.note) this.block(ctx, view, cur.note, W / 2, Q_Y + Q_H - 38, GOOD, BOX_W - 47, 2, 26, 22, 800);

        // the two answers
        for (let i = 0; i < 2; i++) {
            const x = PAD + i * (T_W + T_GAP), cx = x + T_W / 2, my = T_Y + T_H / 2;
            const good = !!marked && i === cur.right;
            const bad = !!marked && i === marked.choice && !marked.ok;
            const fill = good ? GOOD : bad ? BAD : colors.card;
            const ink = good || bad ? '#ffffff' : marked ? colors.muted : colors.ink;
            roundRect(ctx, x, T_Y, T_W, T_H, 24, fill, good || bad ? fill : marked ? colors.line : colors.ink, 3);
            if (good || bad) text(ctx, view, good ? '✓' : '✕', cx, T_Y + 32, { size: 36, weight: 900, color: ink });
            this.block(ctx, view, cur.options[i], cx, marked && cur.values ? my - 12 : my, ink, T_W - 28, 4, 40, 22, 800);
            if (marked && cur.values) this.block(ctx, view, cur.values[i], cx, T_Y + T_H - 56, ink, T_W - 24, 2, 36, 22, 900);
        }
        if (marked) {
            const p = Math.min(1, (t - marked.at) / 400);
            text(ctx, view, `${marked.ok ? '+' : '−'}${Math.abs(marked.pts)}`, W - PAD - 40, Q_Y + 48 - 14 * p, { size: 44, weight: 900, color: marked.ok ? GOOD : BAD });
        }
    }

    /** Both players' progress through the questions, at the bottom. */
    drawProgress(ctx, view, me) {
        const { colors } = view;
        [me, 1 - me].forEach((i, k) => {
            const y = P_Y + k * P_PITCH, c = i === 0 ? colors.p1 : colors.p2;
            const f = fitText(ctx, k === 0 ? 'You' : this.playerNames[i], 152, 2, 24, 8, 800);
            f.lines.forEach((l, j) => text(ctx, view, l, PAD, y + (j - (f.lines.length - 1) / 2) * f.size * 1.05, { size: f.size, color: c, align: 'left' }));
            const x = PAD + 164, w = BOX_W - 164 - 84;
            roundRect(ctx, x, y - 8, w, 16, 8, colors.panel, colors.line, 2);
            if (this.n[i]) roundRect(ctx, x, y - 8, Math.max(16, w * this.n[i] / COUNT), 16, 8, c);
            text(ctx, view, `${this.n[i]}/${COUNT}`, PAD + BOX_W, y, { size: 24, color: colors.ink, align: 'right' });
        });
    }

    drawWaiting(ctx, view, me, mine) {
        const { width: W, colors } = view;
        const other = 1 - me, theirs = other === 0 ? colors.p1 : colors.p2;
        const done = this.n[other] >= COUNT;
        roundRect(ctx, PAD, Q_Y - 60, BOX_W, Q_H + 60, 24, colors.card, colors.ink, 3);
        this.block(ctx, view, done ? 'Both done!' : `Waiting for ${this.playerNames[other]}`, W / 2, Q_Y + 14, colors.ink, BOX_W - 40, 2, 42, 22, 900);
        text(ctx, view, `${this.n[other]} of ${COUNT}`, W / 2, Q_Y + 114, { size: 64, weight: 900, color: theirs });
        text(ctx, view, 'questions answered', W / 2, Q_Y + 172, { size: 26, color: colors.muted });
        roundRect(ctx, PAD, T_Y, BOX_W, 220, 24, colors.panel, colors.line, 3);
        text(ctx, view, 'You', W / 2, T_Y + 42, { size: 26, color: mine });
        const pts = this.scores[me];
        text(ctx, view, `${pts < 0 ? '−' : ''}${Math.abs(pts)} ${Math.abs(pts) === 1 ? 'point' : 'points'}`, W / 2, T_Y + 102, { size: 50, weight: 900, color: colors.ink });
        text(ctx, view, `in ${(this.time[me] / 1000).toFixed(1)} s of thinking`, W / 2, T_Y + 164, { size: 26, color: colors.muted });
    }
}
