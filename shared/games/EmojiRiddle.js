// Emoji Riddle (event game). Both players see the same emojis and spell what they stand for by tapping
// scrambled letter tiles. The first player to spell it wins the duel. A wrong word empties the slots and
// locks that player out for 5 seconds. Nobody within 30 seconds: the answer shows, then a new riddle.
// The riddles are in quiz/riddles.js.
//
// The server checks every word. A player sends all their slots after each change ({ id: "set", s: [tile per
// slot, -1 = empty] }), so a lost message repairs itself with the next one. The client checks its own word at
// once too. Snapshots go to both players, so they only say HOW MANY slots each player has filled, never with
// what. A player's own letters are kept on their own device (util/keep.js) for a reconnect.

import { Minigame } from './Minigame.js';
import { text, roundRect, fitText, GOOD, BAD } from './util/draw.js';
import { keepOwn, readOwn } from './util/keep.js';
import { RIDDLES, checkRiddles, splitEmojis } from './quiz/riddles.js';

const RIDDLE_MS = 30000;
const SHOW_MS = 3500;           // how long the answer shows when nobody found it
const WON_MS = 2200;            // and when somebody did
const LOCK_MS = 5000;
const NET_SLACK_MS = 400;       // letters may reach the server this much later (or earlier after a lockout)
const UNCONFIRMED_MS = 2500;    // client: a right word the server has not confirmed by then was lost
const EXTRA_POOL = 'AEIOURSTLNDMCGHPBKYFW';      // extra letters come from here: no Q, X or Z that give themselves away

// layout (arena 540 x 960)
const PAD = 20, BOX_W = 540 - 2 * PAD;
const E_Y = 84, E_H = 186;                              // emojis
const S_TOP = 288, S_BOTTOM = 528, S_H = 64;            // slots, up to 3 rows
const M_Y = 562;                                        // message line
const T_TOP = 594, T_COLS = 7, T_GAP = 8, T_W = (BOX_W - (T_COLS - 1) * T_GAP) / T_COLS, T_H = 76;
const C_Y = 868, C_H = 68, C_W = 160;                   // clear button

/** Rows of whole words, at most 10 letters wide (a space counts as half a slot). */
function rowsOf(answer) {
    const rows = [];
    for (const word of answer.split(' ')) {
        const last = rows[rows.length - 1];
        const wide = last ? last.reduce((n, w) => n + w.length + 0.5, 0) : 0;
        if (last && wide + word.length <= 10) last.push(word); else rows.push([word]);
    }
    return rows;
}

/** Where every slot of an answer is drawn: [{ x, y, w }] in reading order. */
function layoutSlots(answer) {
    const rows = rowsOf(answer);
    const widest = Math.max(...rows.map(r => r.reduce((n, w) => n + w.length, 0) + (r.length - 1) * 0.5));
    const pitch = Math.min(60, BOX_W / widest);
    const rowH = S_H + 14, top = (S_TOP + S_BOTTOM - rows.length * rowH + 14) / 2;
    const out = [];
    rows.forEach((row, r) => {
        const wide = row.reduce((n, w) => n + w.length, 0) + (row.length - 1) * 0.5;
        let x = (540 - wide * pitch) / 2;
        for (const word of row) {
            for (let i = 0; i < word.length; i++) { out.push({ x: x + 2.5, y: top + r * rowH, w: pitch - 5 }); x += pitch; }
            x += pitch * 0.5;
        }
    });
    return out;
}

/** Top left corner of tile i of n; the last row is centred. */
function tileAt(i, n) {
    const r = Math.floor(i / T_COLS), inRow = Math.min(T_COLS, n - r * T_COLS);
    const wide = inRow * T_W + (inRow - 1) * T_GAP;
    return { x: (540 - wide) / 2 + (i % T_COLS) * (T_W + T_GAP), y: T_TOP + r * (T_H + T_GAP) };
}

const LETTER_KEYS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

export class EmojiRiddle extends Minigame {
    static meta = {
        id: 'emojiRiddle',
        title: 'Emoji Riddle',
        goal: 'What do the emojis stand for? The first to spell it wins. A wrong word costs 5 seconds.',
        kind: 'event',
        maxDurationMs: 300000,
        howTo: { touch: 'Tap letters to fill the slots. Tap a slot to put its letter back.', keys: 'Click the letters or type them. Backspace takes the last one back.' },
        controls: [
            { type: 'grid', id: 'touch' },
            ...LETTER_KEYS.map(l => ({ type: 'button', id: `key${l}`, label: l, keys: [`Key${l}`], devices: 'desktop' })),
            { type: 'button', id: 'back', label: '⌫', keys: ['Backspace'], devices: 'desktop' }
        ],
        twoEnded: false,
        assets: [],
        sounds: ['card-flip', 'box-claim', 'wrong', 'perfect', 'round-lose', 'whoosh', 'time-tick'],
        enabled: true,
        interpolate: []
    };

    static async serverPrepare({ log }) {
        const problems = checkRiddles(RIDDLES);
        if (problems.length) throw new Error('shared/games/quiz/riddles.js:\n  - ' + problems.join('\n  - '));
        log(`${RIDDLES.length} riddles`);
    }

    init() {
        // same riddles and tiles for both players: the first thing drawn from the seeded rng
        const rng = this.rng;
        this.deck = rng.shuffle(RIDDLES).map(([emojis, answer, category]) => {
            const word = answer.replace(/ /g, '');
            const extra = rng.shuffle([...EXTRA_POOL].filter(l => !word.includes(l))).slice(0, word.length <= 6 ? 4 : 3);
            let tiles;
            do { tiles = rng.shuffle([...word, ...extra]); } while (tiles.join('').startsWith(word));
            return { emojis: splitEmojis(emojis), answer, word, category, tiles, spots: layoutSlots(answer) };
        });
        this.coin = rng.chance(0.5) ? 0 : 1;
        this.wrong = [0, 0];
        this.winner = null;
        // client only
        this.fresh = true;              // no snapshot seen yet
        this.solvedAt = 0;              // own word is right, waiting for the server
        this.failed = null;             // the wrong word just given: { s, at }
        this.fits = new Map();
        this.bot = [null, null];
        this.beginRiddle(0, 0);
    }

    get cur() { return this.deck[this.round % this.deck.length]; }
    tag() { return `emojiRiddle|${this.seed}|${this.playerIndex}|${this.round}`; }

    beginRiddle(k, at) {
        this.round = k;
        this.phase = 'play';            // 'play' | 'show' (nobody found it) | 'won'
        this.phaseAt = at;
        this.slots = [0, 1].map(() => this.cur.spots.map(() => -1));     // client: only its own are known
        this.filled = [0, 0];
        this.lockUntil = [0, 0];
        this.solvedAt = 0;
        this.failed = null;
    }

    /** May this player change their slots now? */
    open(i) {
        const t = this.elapsedMs, slack = this.isServer ? NET_SLACK_MS : 0;
        return this.phase === 'play' && !this.solvedAt && t >= this.phaseAt && t < this.phaseAt + RIDDLE_MS + slack && t >= this.lockUntil[i] - slack;
    }

    /** Client: turns taps and keys into the new content of the slots. */
    prepareInput(input) {
        const me = this.playerIndex;
        if (!input || input.id === 'set' || !this.open(me)) return input;
        const c = this.cur, s = this.slots[me].slice();
        const put = (tile) => { const free = s.indexOf(-1); if (tile < 0 || free < 0) return false; s[free] = tile; return true; };
        let changed = false;
        if (input.id === 'touch') {
            const { x, y } = input;
            const slot = c.spots.findIndex(p => x >= p.x - 3 && x <= p.x + p.w + 3 && y >= p.y - 7 && y <= p.y + S_H + 7);
            const tile = c.tiles.findIndex((_, i) => {
                const p = tileAt(i, c.tiles.length);
                return x >= p.x - T_GAP / 2 && x <= p.x + T_W + T_GAP / 2 && y >= p.y - T_GAP / 2 && y <= p.y + T_H + T_GAP / 2;
            });
            if (slot >= 0 && s[slot] >= 0) { s[slot] = -1; changed = true; }
            else if (tile >= 0 && !s.includes(tile)) changed = put(tile);
            else if (x >= PAD && x <= PAD + C_W && y >= C_Y && y <= C_Y + C_H && s.some(v => v >= 0)) { s.fill(-1); changed = true; }
        } else if (input.down && input.id === 'back') {
            const last = s.findLastIndex(v => v >= 0);
            if (last >= 0) { s[last] = -1; changed = true; }
        } else if (input.down && /^key[A-Z]$/.test(input.id)) {
            changed = put(c.tiles.findIndex((l, i) => l === input.id[3] && !s.includes(i)));
        }
        return changed ? { id: 'set', k: this.round, s } : input;
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'set' || input.k !== this.round || !this.open(playerIndex)) return;
        const c = this.cur, s = input.s;
        if (!Array.isArray(s) || s.length !== c.word.length) return;
        if (!s.every(v => Number.isInteger(v) && v >= -1 && v < c.tiles.length)) return;
        const used = s.filter(v => v >= 0);
        if (new Set(used).size !== used.length) return;             // every tile only once

        const t = this.elapsedMs, more = used.length > this.filled[playerIndex];
        this.slots[playerIndex] = s.slice();
        this.filled[playerIndex] = used.length;
        const full = used.length === s.length;
        const ok = full && this.correct(playerIndex) === s.length;
        if (full && !ok) {
            this.slots[playerIndex].fill(-1);
            this.filled[playerIndex] = 0;
            this.wrong[playerIndex] += 1;
            this.lockUntil[playerIndex] = t + LOCK_MS;
        }
        if (this.isServer) {
            if (ok) { this.winner = playerIndex; this.phase = 'won'; this.phaseAt = t; }
            return;
        }
        if (ok) this.solvedAt = t;
        if (full && !ok) this.failed = { s: s.slice(), at: t };
        this.sfx(ok ? 'perfect' : full ? 'wrong' : more ? 'box-claim' : 'card-flip');
        keepOwn(this.tag(), this.slots[playerIndex]);
    }

    /** How many letters of the current word are in the right place. */
    correct(i) {
        const { word, tiles } = this.cur;
        return this.slots[i].filter((v, n) => v >= 0 && tiles[v] === word[n]).length;
    }

    // ---- server: riddles ----
    step() {
        const t = this.elapsedMs - this.phaseAt;
        if (this.phase === 'play' && t >= RIDDLE_MS + NET_SLACK_MS) { this.phase = 'show'; this.phaseAt = this.elapsedMs; }
        else if (this.phase === 'show' && t >= SHOW_MS) this.beginRiddle(this.round + 1, this.elapsedMs);
    }

    getSnapshot() {
        return {
            k: this.round, ph: this.phase, at: Math.round(this.phaseAt), f: this.filled.slice(),
            w: this.wrong.slice(), lock: this.lockUntil.map(Math.round), win: this.winner
        };
    }

    applySnapshot(snap) {
        if (!snap || !Array.isArray(snap.f)) return;
        const me = this.playerIndex, other = 1 - me;
        const fresh = this.fresh, newRiddle = snap.k !== this.round, newPhase = snap.ph !== this.phase;
        this.fresh = false;
        if (newRiddle) this.beginRiddle(snap.k, snap.at);
        this.phase = snap.ph;
        this.phaseAt = snap.at;
        this.winner = snap.win;
        this.filled[other] = snap.f[other];
        this.wrong[other] = snap.w[other];
        this.lockUntil[other] = snap.lock[other];
        if (snap.w[me] >= this.wrong[me]) {             // not while the server has yet to see the own wrong word
            this.wrong[me] = snap.w[me];
            this.lockUntil[me] = snap.lock[me];
        }
        if (fresh) {                                    // the first one, or after a reconnect
            const own = readOwn(this.tag()), c = this.cur;
            if (Array.isArray(own) && own.length === c.word.length && own.every(v => Number.isInteger(v) && v >= -1 && v < c.tiles.length)) {
                this.slots[me] = own;
                // a full word means the server never got the last letter: it has to be tapped again
                if (this.phase === 'play' && !own.includes(-1)) own[own.length - 1] = -1;
                this.filled[me] = own.filter(v => v >= 0).length;
            }
        } else if (newRiddle) this.sfx('whoosh');
        else if (newPhase && (snap.ph === 'show' || (snap.ph === 'won' && snap.win !== me))) this.sfx('round-lose');
        if (this.phase === 'play' && this.solvedAt && this.elapsedMs - this.solvedAt > UNCONFIRMED_MS) {
            this.solvedAt = 0;                          // the right word never arrived: tap the last letter again
            this.slots[me][this.slots[me].length - 1] = -1;
            this.filled[me] -= 1;
        }
    }

    soundFrame() {
        const left = this.phase === 'play' && !this.solvedAt ? Math.ceil((this.phaseAt + RIDDLE_MS - this.elapsedMs) / 1000) : 0;
        if (left !== this.lastLeft && this.lastLeft && left >= 1 && left <= 5) this.sfx('time-tick');
        this.lastLeft = left;
    }

    // ---- ending ----
    isFinished() {
        if (this.winner === null || this.elapsedMs - this.phaseAt < WON_MS) return null;
        return { winner: this.winner, reason: 'win' };
    }

    onTimeUp() {
        if (this.winner !== null) return { winner: this.winner };
        const a = this.correct(0), b = this.correct(1);
        if (a !== b) return { winner: a > b ? 0 : 1 };
        if (this.wrong[0] !== this.wrong[1]) return { winner: this.wrong[0] < this.wrong[1] ? 0 : 1 };
        return { winner: this.coin };
    }

    getHud() { return `Riddle ${this.round + 1}`; }

    // ---- debug bot: about a letter a second, and now and then a wrong one ----
    botInput(playerIndex, rng) {
        if (!this.open(playerIndex) || this.elapsedMs < this.lockUntil[playerIndex]) return false;
        const t = this.elapsedMs, c = this.cur;
        const b = this.bot[playerIndex];
        if (!b || b.k !== this.round) { this.bot[playerIndex] = { k: this.round, at: t + rng.range(4000, 14000) }; return false; }
        if (t < b.at) return false;
        b.at = t + rng.range(700, 1900);
        const s = this.slots[playerIndex].slice(), n = s.indexOf(-1);
        const free = c.tiles.map((_, i) => i).filter(i => !s.includes(i));
        const good = free.find(i => c.tiles[i] === c.word[n]);
        s[n] = good === undefined || rng.chance(0.06) ? rng.pick(free) : good;
        return { id: 'set', k: this.round, s };
    }

    // ---- drawing ----
    block(ctx, view, str, x, y, color, ...how) {
        const key = `${how.join()}|${str}`;
        let f = this.fits.get(key);
        if (!f) { f = fitText(ctx, str, ...how); this.fits.set(key, f); }
        f.lines.forEach((l, i) => text(ctx, view, l, x, y + (i - (f.lines.length - 1) / 2) * f.size * 1.2, { size: f.size, weight: how[4], color }));
    }

    render(ctx, view) {
        const { width: W, height: H, colors } = view;
        const me = view.playerIndex ?? 0, other = 1 - me, t = this.elapsedMs, c = this.cur;
        const pc = [colors.p1, colors.p2];
        const play = this.phase === 'play', started = t > 0;
        const lockLeft = play ? this.lockUntil[me] - t : 0;
        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // category and clock
        text(ctx, view, started ? c.category.toUpperCase() : '', PAD, 40, { size: 30, weight: 900, color: pc[me], align: 'left' });
        const left = play ? Math.max(0, Math.min(1, 1 - (t - this.phaseAt) / RIDDLE_MS)) : 0;
        const secs = Math.ceil(left * RIDDLE_MS / 1000), hurry = secs <= 5;
        if (play) {
            text(ctx, view, secs, W - PAD, 40, { size: 34, weight: 900, color: hurry ? colors.p2 : colors.ink, align: 'right' });
            roundRect(ctx, PAD, 64, BOX_W, 12, 6, colors.panel);
            if (left > 0) roundRect(ctx, PAD, 64, Math.max(12, BOX_W * left), 12, 6, hurry ? colors.p2 : colors.ink);
        }

        // the emojis, each in its own place: their widths differ per device
        roundRect(ctx, PAD, E_Y, BOX_W, E_H, 24, colors.card, colors.ink, 3);
        if (!started) {
            text(ctx, view, 'Get ready', W / 2, E_Y + E_H / 2, { size: 42, weight: 900, color: pc[me] });
            return;
        }
        const n = c.emojis.length, pitch = Math.min(136, (BOX_W - 20) / n);
        c.emojis.forEach((e, i) => text(ctx, view, e, W / 2 + (i - (n - 1) / 2) * pitch, E_Y + E_H / 2 + 4, { size: Math.min(100, pitch * 0.78), color: colors.ink }));

        // the slots: own letters, the wrong word during the first moment of a lockout, or the answer
        const over = !play || !!this.solvedAt;
        const failed = play && this.failed && t - this.failed.at < 1200 ? this.failed.s : null;
        c.spots.forEach((p, i) => {
            const v = (failed || this.slots[me])[i];
            const letter = over ? c.word[i] : v >= 0 ? c.tiles[v] : '';
            const fill = over ? GOOD : failed ? BAD : letter ? pc[me] : colors.panel;
            roundRect(ctx, p.x, p.y, p.w, S_H, 10, fill, over || failed || letter ? fill : colors.ink, 2.5);
            if (letter) text(ctx, view, letter, p.x + p.w / 2, p.y + S_H / 2 + 1, { size: 36, weight: 900, color: '#ffffff' });
        });

        // message line
        let msg = '', color = colors.muted;
        if (this.phase === 'won') { msg = this.winner === me ? 'You got it!' : `${this.playerNames[this.winner]} got it first!`; color = pc[this.winner]; }
        else if (this.phase === 'show') { msg = 'Nobody got it. Next riddle…'; color = colors.ink; }
        else if (this.solvedAt) { msg = 'Correct!'; color = GOOD; }
        else if (lockLeft > 0) { msg = `Wrong! Wait ${Math.ceil(lockLeft / 1000)} s`; color = BAD; }
        else if (left <= 0) msg = 'Time is up';
        if (msg) this.block(ctx, view, msg, W / 2, M_Y, color, BOX_W, 1, 34, 20, 900);

        // the tiles
        const usable = play && !this.solvedAt && lockLeft <= 0 && left > 0;
        c.tiles.forEach((l, i) => {
            const p = tileAt(i, c.tiles.length);
            if (this.slots[me].includes(i)) { roundRect(ctx, p.x, p.y, T_W, T_H, 14, null, colors.line, 2.5); return; }
            roundRect(ctx, p.x, p.y, T_W, T_H, 14, usable ? colors.card : colors.panel, usable ? colors.ink : colors.line, 3);
            text(ctx, view, l, p.x + T_W / 2, p.y + T_H / 2 + 1, { size: 38, weight: 900, color: usable ? colors.ink : colors.muted });
        });
        if (lockLeft > 0) {
            const cy = T_TOP + (Math.ceil(c.tiles.length / T_COLS) * (T_H + T_GAP) - T_GAP) / 2;
            roundRect(ctx, W / 2 - 60, cy - 60, 120, 120, 60, BAD);
            text(ctx, view, Math.ceil(lockLeft / 1000), W / 2, cy + 3, { size: 72, weight: 900, color: '#ffffff' });
        }

        // clear button and the opponent
        const canClear = usable && this.filled[me] > 0;
        roundRect(ctx, PAD, C_Y, C_W, C_H, 18, canClear ? colors.ink : colors.panel, canClear ? colors.ink : colors.line, 3);
        text(ctx, view, 'Clear', PAD + C_W / 2, C_Y + C_H / 2, { size: 28, weight: 900, color: canClear ? colors.card : colors.muted });
        const out = play && this.lockUntil[other] > t;
        const f = fitText(ctx, this.playerNames[other], 290, 1, 24, 14, 800);
        text(ctx, view, f.lines.join(' '), W - PAD, C_Y + 18, { size: f.size, color: pc[other], align: 'right' });
        text(ctx, view, out ? 'locked out' : `${this.filled[other]} of ${c.word.length} letters`, W - PAD, C_Y + 50, { size: 24, color: out ? BAD : colors.muted, align: 'right' });
    }
}
