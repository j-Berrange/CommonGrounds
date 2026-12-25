// Billionaire quiz (event game). Two minutes of multiple-choice questions, each player at their own
// speed: +1 for a right answer, -1 for a wrong one, most points wins. Both players get the same
// questions in the same order (from the seed). The questions are in quiz/questions.js.
//
// The server marks every answer. The client marks its own answer at once too, so there is no wait
// for the network; the next snapshot confirms it, or puts it back if the answer never arrived.
// A tie at 0:00 goes to sudden death: both get the same new question at the same moment, and the
// first answer decides (right = win, wrong = lose).

import { Minigame } from './Minigame.js';
import { text, roundRect, FONT } from './util/draw.js';
import { QUESTIONS, checkQuestions } from './quiz/questions.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const RIGHT_MS = 500;           // how long a marked answer stays on screen before the next question
const WRONG_MS = 1200;          // longer, so the right answer can be read
const NET_SLACK_MS = 350;       // answers may reach the server this much closer together than they were given
const UNCONFIRMED_MS = 2500;    // client: an answer the server has not counted by then was lost
const SUDDEN_MS = 30000;
const SUDDEN_LEAD_MS = 2000;    // "Sudden death" is announced this long before its question shows

// layout (arena 540 x 960)
const PAD = 30, BOX_W = 540 - 2 * PAD;
const Q_Y = 84, Q_H = 316;
const A_Y = 424, A_H = 104, A_PITCH = 120;

const GOOD = '#2fa66a', BAD = '#d64545';

/** Splits str into lines no wider than maxW in the current font. */
function wrap(ctx, str, maxW) {
    const lines = [];
    let line = '';
    for (const word of str.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > maxW) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
}

/** The largest size (from max down to min) at which str fits in w and in maxLines lines. */
function fitText(ctx, str, w, maxLines, max, min, weight) {
    for (let size = max; ; size -= 2) {
        ctx.font = `${weight} ${size}px ${FONT}`;
        const lines = wrap(ctx, str, w);
        if (size <= min || (lines.length <= maxLines && lines.every(l => ctx.measureText(l).width <= w))) return { size, lines };
    }
}

export class BillionaireQuiz extends Minigame {
    static meta = {
        id: 'billionaireQuiz',
        title: 'Billionaire Quiz',
        goal: 'Most points after 2 minutes wins. Right answer +1, wrong answer −1.',
        kind: 'event',
        maxDurationMs: 120000,
        howTo: { touch: 'Tap the right answer. Go as fast as you can.', keys: 'Click the right answer, or press A B C D or 1 2 3 4.' },
        controls: [
            { type: 'grid', id: 'pick' },
            // keyboard only: on touch the answers themselves are the buttons
            ...LETTERS.map((l, i) => ({ type: 'button', id: `key${i}`, label: l, keys: [`Key${l}`, `Digit${i + 1}`, `Numpad${i + 1}`], devices: 'desktop' }))
        ],
        twoEnded: false,
        assets: [],
        sounds: ['card-match', 'wrong', 'draw-bell'],
        enabled: true,
        interpolate: []
    };

    static async serverPrepare({ log }) {
        const problems = checkQuestions(QUESTIONS);
        if (problems.length) throw new Error('shared/games/quiz/questions.js:\n  - ' + problems.join('\n  - '));
        log(`${QUESTIONS.length} questions`);
    }

    init() {
        // same questions and same answer order for both players: the first thing drawn from the seeded rng
        this.deck = this.rng.shuffle(QUESTIONS).map(([q, ...answers]) => {
            const order = this.rng.shuffle([0, 1, 2, 3]);
            return { q, options: order.map(k => answers[k]), right: order.indexOf(0) };
        });
        this.n = [0, 0];                // questions answered = index of the current question
        this.wrong = [0, 0];
        this.showAt = [0, 0];           // elapsed ms from which the current question can be answered
        this.sudden = 0;                // elapsed ms at which the sudden-death question shows, 0 = not yet
        // client only
        this.last = null;               // own last answer: { q, choice, ok, at }
        this.fits = new Map();          // text layout per string
        this.bot = [null, null];
    }

    question(n) { return this.deck[n % this.deck.length]; }

    /** Client: turns a tap or key into an answer to the question on screen. */
    prepareInput(input) {
        const me = this.playerIndex;
        if (!input || input.id === 'answer' || this.elapsedMs < this.showAt[me]) return input;
        let choice = -1;
        if (input.id === 'pick') {
            const i = Math.floor((input.y - A_Y) / A_PITCH);
            const inside = input.x >= PAD && input.x <= PAD + BOX_W && input.y - A_Y - i * A_PITCH <= A_H;
            if (inside && i >= 0 && i < 4) choice = i;
        } else if (input.down) {
            choice = ['key0', 'key1', 'key2', 'key3'].indexOf(input.id);
        }
        return choice < 0 ? input : { id: 'answer', q: this.n[me], choice };
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'answer') return;
        const { q, choice } = input;
        if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
        if (q !== this.n[playerIndex]) return;          // only the current question, only once
        const t = this.elapsedMs;
        if (t < this.showAt[playerIndex] - (this.isServer ? NET_SLACK_MS : 0)) return;

        const ok = choice === this.question(q).right;
        this.scores[playerIndex] += ok ? 1 : -1;
        if (!ok) this.wrong[playerIndex] += 1;
        this.n[playerIndex] = q + 1;
        this.showAt[playerIndex] = t + (ok ? RIGHT_MS : WRONG_MS);
        if (!this.isServer) {
            this.last = { q, choice, ok, at: t };
            this.sfx(ok ? 'card-match' : 'wrong');
        }
    }

    getSnapshot() {
        return { n: this.n.slice(), s: this.scores.slice(), w: this.wrong.slice(), sudden: this.sudden };
    }

    applySnapshot(snap) {
        if (!snap || !Array.isArray(snap.n)) return;
        const me = this.playerIndex, other = me === 0 ? 1 : 0;
        const take = (i) => { this.n[i] = snap.n[i]; this.scores[i] = snap.s[i]; this.wrong[i] = snap.w[i]; };
        take(other);
        if (snap.sudden && !this.sudden) {
            take(me);
            this.sudden = snap.sudden;
            this.showAt[me] = snap.sudden;
            this.last = null;
            this.sfx('draw-bell');
        } else if (snap.n[me] >= this.n[me]) {
            take(me);
        } else if (this.last && this.elapsedMs - this.last.at > UNCONFIRMED_MS) {
            take(me);                                   // the answer never arrived: ask it again
            this.showAt[me] = 0;
            this.last = null;
        }
    }

    // ---- ending ----
    isFinished() {
        const [a, b] = this.scores;
        if (!this.sudden || a === b) return null;
        return { winner: a > b ? 0 : 1, reason: 'win' };
    }

    onTimeUp(final) {
        const [a, b] = this.scores;
        if (a !== b) return { winner: a > b ? 0 : 1 };
        if (!final) {
            // both players jump to the same question, one neither of them has seen
            const q = Math.max(this.n[0], this.n[1]) + 1;
            this.sudden = Math.round(this.elapsedMs + SUDDEN_LEAD_MS);
            this.n = [q, q];
            this.showAt = [this.sudden, this.sudden];
            return { overtimeMs: SUDDEN_LEAD_MS + SUDDEN_MS };
        }
        // nobody answered in sudden death: fewer wrong answers, then a coin flip
        if (this.wrong[0] !== this.wrong[1]) return { winner: this.wrong[0] < this.wrong[1] ? 0 : 1 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getHud() { return this.sudden ? 'Sudden death' : null; }

    // ---- debug bot: takes a few seconds per question and is right about two times in three ----
    botInput(playerIndex, rng) {
        const n = this.n[playerIndex], t = this.elapsedMs;
        if (t < this.showAt[playerIndex]) return false;
        const b = this.bot[playerIndex];
        if (!b || b.n !== n) { this.bot[playerIndex] = { n, at: t + rng.range(1800, 4800) }; return false; }
        if (t < b.at) return false;
        const { right } = this.question(n);
        return { id: 'answer', q: n, choice: rng.chance(0.65) ? right : (right + rng.int(1, 3)) % 4 };
    }

    // ---- drawing ----
    fit(ctx, str, ...how) {
        let f = this.fits.get(str);
        if (!f) { f = fitText(ctx, str, ...how); this.fits.set(str, f); }
        return f;
    }

    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const me = view.playerIndex ?? 0, t = this.elapsedMs;
        const mine = me === 0 ? colors.p1 : colors.p2;
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        const waiting = t < this.showAt[me];
        const marked = waiting ? this.last : null;      // the answer just given, with its result
        const blank = t <= 0 || (waiting && !marked);   // before GO, and before the sudden-death question

        const right = this.n[me] ? this.scores[me] + this.wrong[me] : 0;
        text(ctx, view, this.sudden ? 'Sudden death' : `Question ${(marked ? marked.q : this.n[me]) + 1}`, PAD, 46, { size: 26, weight: 900, color: colors.ink, align: 'left' });
        text(ctx, view, `✓ ${right}   ✕ ${this.wrong[me]}`, W - PAD, 46, { size: 26, color: colors.muted, align: 'right' });

        roundRect(ctx, PAD, Q_Y, BOX_W, Q_H, 24, colors.card, colors.ink, 3);
        const cy = Q_Y + Q_H / 2;
        if (blank) {
            text(ctx, view, this.sudden ? 'It is a tie!' : 'Get ready', W / 2, this.sudden ? cy - 44 : cy, { size: 42, weight: 900, color: mine });
            if (this.sudden) {
                text(ctx, view, 'First right answer wins.', W / 2, cy + 18, { size: 26, color: colors.ink });
                text(ctx, view, 'A wrong answer loses.', W / 2, cy + 56, { size: 26, color: colors.ink });
            }
            for (let i = 0; i < 4; i++) roundRect(ctx, PAD, A_Y + i * A_PITCH, BOX_W, A_H, 20, colors.panel, colors.line, 3);
            return;
        }

        const cur = this.question(marked ? marked.q : this.n[me]);
        const f = this.fit(ctx, cur.q, BOX_W - 56, 5, 40, 24, 800);
        const lh = f.size * 1.2;
        f.lines.forEach((l, i) => text(ctx, view, l, W / 2, cy + (i - (f.lines.length - 1) / 2) * lh, { size: f.size, color: colors.ink }));

        for (let i = 0; i < 4; i++) {
            const y = A_Y + i * A_PITCH, my = y + A_H / 2;
            const good = !!marked && i === cur.right;
            const bad = !!marked && i === marked.choice && !marked.ok;
            const fill = good ? GOOD : bad ? BAD : colors.card;
            const ink = good || bad ? '#ffffff' : marked ? colors.muted : colors.ink;
            roundRect(ctx, PAD, y, BOX_W, A_H, 20, fill, good || bad ? fill : marked ? colors.line : colors.ink, 3);
            text(ctx, view, good ? '✓' : bad ? '✕' : LETTERS[i], PAD + 40, my, { size: 32, weight: 900, color: good || bad ? ink : mine });
            const a = this.fit(ctx, cur.options[i], BOX_W - 100, 2, 32, 22, 800);
            a.lines.forEach((l, k) => text(ctx, view, l, PAD + 76, my + (k - (a.lines.length - 1) / 2) * a.size * 1.15, { size: a.size, color: ink, align: 'left' }));
        }

        if (marked) {
            const q = Math.min(1, (t - marked.at) / 400);
            text(ctx, view, marked.ok ? '+1' : '−1', W - PAD - 44, Q_Y + 50 - 14 * q, { size: 44, weight: 900, color: marked.ok ? GOOD : BAD });
        }
    }
}
