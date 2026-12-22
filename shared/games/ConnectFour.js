// Connect Four (turn game). 7 columns x 6 rows, random first player, 10 s turn timer (a random
// legal move on timeout). Four in a row wins the duel. A full board is a draw: the board is
// cleared and the other player starts the next game (first game win ends the duel).
// The server owns the board; the client only draws snapshots and sends the chosen column.

import { Minigame } from './Minigame.js';
import { text, roundRect, circle } from './util/draw.js';

const COLS = 7, ROWS = 6;
const TURN_MS = 10000;
const FALL_MS = 480;            // disc fall animation
const WIN_HOLD_MS = 1900;       // show the winning four before the duel ends
const DRAW_HOLD_MS = 1900;      // show the full board before the rematch

// ---- pure board helpers (board is an array of 42 values: -1 empty, 0 or 1 player; index = row * 7 + col, row 0 is the top) ----
function dropRow(board, c) {
    for (let r = ROWS - 1; r >= 0; r--) if (board[r * COLS + c] === -1) return r;
    return -1;
}

/** The cells (indexes, 4 or more) of a line through (r, c) for player p, or null. */
function findLine(board, r, c, p) {
    const dirs = [[0, 1], [1, 0], [1, 1], [1, -1]];
    for (const [dr, dc] of dirs) {
        const cells = [r * COLS + c];
        for (const s of [1, -1]) {
            let rr = r + dr * s, cc = c + dc * s;
            while (rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS && board[rr * COLS + cc] === p) {
                cells.push(rr * COLS + cc);
                rr += dr * s; cc += dc * s;
            }
        }
        if (cells.length >= 4) return cells.sort((x, y) => x - y);   // 4 or more: highlight all of them
    }
    return null;
}

export class ConnectFour extends Minigame {
    static meta = {
        id: 'connectFour',
        title: 'Connect Four',
        goal: 'Drop discs and get four in a row before your opponent does.',
        kind: 'turn',
        maxDurationMs: 240000,
        howTo: { touch: 'Tap a column to drop your disc.', keys: 'Click a column, or press 1 to 7.' },
        controls: [{ type: 'lanes', id: 'col', count: 7, keys: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7'] }],
        twoEnded: false,
        assets: [],
        sounds: ['c4-drop', 'c4-win', 'c4-clear'],
        enabled: true,
        interpolate: []
    };

    init() {
        this.board = new Array(COLS * ROWS).fill(-1);
        this.starter = this.rng() < 0.5 ? 0 : 1;
        this.turn = this.starter;
        this.tEnd = TURN_MS;
        this.phase = 'play';            // play | won | draw
        this.game = 1;
        this.last = null;               // { c, r, p, at } the most recent disc (for the fall animation)
        this.winLine = null;
        this.winner = null;
        this.resolveAt = 0;
        this.scores = [0, 0];
        // client only
        this.ghost = null;              // { c, at } local tap preview
    }

    // ---- moves (server) ----
    play(p, c) {
        const r = dropRow(this.board, c);
        if (r < 0) return false;
        this.board[r * COLS + c] = p;
        this.last = { c, r, p, at: Math.round(this.elapsedMs) };
        const line = findLine(this.board, r, c, p);
        if (line) {
            this.phase = 'won';
            this.winLine = line;
            this.winner = p;
            this.scores[p] += 1;
            this.resolveAt = this.elapsedMs + WIN_HOLD_MS;
        } else if (this.board.every(v => v !== -1)) {
            this.phase = 'draw';
            this.resolveAt = this.elapsedMs + DRAW_HOLD_MS;
        } else {
            this.turn = p === 0 ? 1 : 0;
            this.tEnd = this.elapsedMs + TURN_MS;
        }
        return true;
    }

    legalColumns() {
        const out = [];
        for (let c = 0; c < COLS; c++) if (this.board[c] === -1) out.push(c);
        return out;
    }

    onInput(playerIndex, input) {
        if (!input || input.id !== 'col') return;
        const lane = input.lane;
        if (!Number.isInteger(lane) || lane < 0 || lane >= COLS) return;
        if (input.down !== true) return;
        if (!this.isServer) {                              // client: only a local preview
            if (this.phase === 'play' && this.turn === this.playerIndex) this.ghost = { c: lane, at: this.elapsedMs };
            return;
        }
        if (playerIndex !== 0 && playerIndex !== 1) return;
        if (this.phase !== 'play' || this.turn !== playerIndex) return;
        this.play(playerIndex, lane);
    }

    step() {
        if (!this.isServer) return;
        if (this.phase === 'play') {
            if (this.elapsedMs >= this.tEnd) {
                const legal = this.legalColumns();
                if (legal.length) this.play(this.turn, legal[Math.floor(this.rng() * legal.length)]);
            }
        } else if (this.phase === 'draw' && this.elapsedMs >= this.resolveAt) {
            this.board.fill(-1);
            this.starter = this.starter === 0 ? 1 : 0;      // the other player starts the rematch
            this.turn = this.starter;
            this.game += 1;
            this.last = null;
            this.phase = 'play';
            this.tEnd = this.elapsedMs + TURN_MS;
        }
    }

    getSnapshot() {
        let b = '';
        for (const v of this.board) b += v === -1 ? '.' : String(v);
        return {
            b, turn: this.turn, tEnd: Math.round(this.tEnd), ph: this.phase, g: this.game,
            last: this.last, win: this.winLine, w: this.winner, w01: this.scores.slice(), st: this.starter
        };
    }

    applySnapshot(s) {
        if (!s || typeof s.b !== 'string') return;
        if (this.snd) this.snapSounds(s);
        for (let i = 0; i < COLS * ROWS; i++) this.board[i] = s.b[i] === '.' ? -1 : Number(s.b[i]);
        this.turn = s.turn; this.tEnd = s.tEnd; this.phase = s.ph; this.game = s.g;
        this.last = s.last; this.winLine = s.win; this.winner = s.w; this.starter = s.st;
        this.scores = s.w01.slice();
        if (this.last && this.ghost) this.ghost = null;
    }

    /** Client: what changed from the last snapshot to s. */
    snapSounds(s) {
        const me = this.playerIndex, first = !this._heard, was = this.last;
        this._heard = true;
        let land = 0;                                       // seconds until the falling disc lands
        if (!first && s.last && !(was && was.at === s.last.at && was.c === s.last.c)) {
            land = Math.max(0, (s.last.at + FALL_MS * 0.8 - this.elapsedMs) / 1000);
            this.sfx('c4-drop', { delay: land, jitter: 0.04 });
        }
        if (!first && s.ph === 'won' && this.phase !== 'won') this.sfx(s.w === me ? 'c4-win' : 'round-lose', { delay: land + 0.25 });
        if (!first && s.g > this.game) this.sfx('c4-clear');
        this.turnChime(s.ph === 'play' && s.turn === me, first ? 0.7 : land + 0.15);
    }

    isFinished() {
        if (this.phase === 'won' && this.elapsedMs >= this.resolveAt) return { winner: this.winner, reason: 'win' };
        return null;
    }

    onTimeUp(final) {
        if (this.scores[0] !== this.scores[1]) return { winner: this.scores[1] > this.scores[0] ? 1 : 0 };
        return { winner: this.rng() < 0.5 ? 0 : 1 };
    }

    getHud() {
        return `Game ${this.game}`;
    }

    // ---- debug bot: win if possible, block if needed, otherwise prefer the centre ----
    botInput(playerIndex, rng) {
        if (this.phase !== 'play' || this.turn !== playerIndex) return false;
        if (!rng.chance(0.3)) return false;                 // think for a moment
        const legal = this.legalColumns();
        if (!legal.length) return false;
        const other = playerIndex === 0 ? 1 : 0;
        const wins = (p, c) => {
            const r = dropRow(this.board, c);
            if (r < 0) return false;
            this.board[r * COLS + c] = p;
            const ok = !!findLine(this.board, r, c, p);
            this.board[r * COLS + c] = -1;
            return ok;
        };
        let pick = null;
        if (rng.chance(0.85)) pick = legal.find(c => wins(playerIndex, c)) ?? legal.find(c => wins(other, c)) ?? null;
        if (pick === null) {
            const weights = legal.map(c => 4 - Math.abs(c - 3) + rng());
            pick = legal[weights.indexOf(Math.max(...weights))];
            if (rng.chance(0.3)) pick = rng.pick(legal);
        }
        return { id: 'col', lane: pick, down: true, t: this.now() };
    }

    // ---- drawing ----
    render(ctx, view) {
        const { width: W, height: H, colors, now } = view;
        const me = view.playerIndex ?? 0, other = me === 0 ? 1 : 0;
        const pc = (i) => (i === 0 ? colors.p1 : colors.p2);
        const cw = W / COLS;                                 // lane width = column width
        const boardTop = 250, boardH = ROWS * cw;
        const rad = cw * 0.4;

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);

        // turn banner + timer bar
        const myTurn = this.phase === 'play' && this.turn === me;
        let banner = '', bannerColor = colors.ink;
        if (this.phase === 'play') {
            banner = myTurn ? 'Your turn' : `${this.playerNames[this.turn] || 'Opponent'}'s turn`;
            bannerColor = pc(this.turn);
        } else if (this.phase === 'won') {
            banner = this.winner === me ? 'Four in a row! You win' : `${this.playerNames[this.winner]} wins`;
            bannerColor = pc(this.winner);
        } else {
            banner = 'Board full: rematch';
            bannerColor = colors.accent;
        }
        text(ctx, view, banner, W / 2, 110, { size: banner.length > 20 ? 34 : 46, weight: 900, color: bannerColor });
        if (this.phase === 'play') {
            const left = Math.max(0, Math.min(TURN_MS, this.tEnd - now));
            const bw = 400, bx = (W - bw) / 2;
            roundRect(ctx, bx, 160, bw, 18, 9, colors.panel, colors.line, 2);
            if (left > 0) roundRect(ctx, bx, 160, Math.max(18, bw * left / TURN_MS), 18, 9, left < 3000 ? colors.accent : pc(this.turn));
            text(ctx, view, `${Math.ceil(left / 1000)}`, W / 2, 205, { size: 22, weight: 700, color: colors.muted });
        } else if (this.phase === 'draw') {
            text(ctx, view, `${this.playerNames[this.starter === 0 ? 1 : 0] || 'The other player'} starts the next game`, W / 2, 175, { size: 22, weight: 700, color: colors.muted });
        }

        // local tap preview: an arrow above the tapped column
        if (this.ghost && now - this.ghost.at < 400 && myTurn) {
            const gx = (this.ghost.c + 0.5) * cw;
            ctx.beginPath();
            ctx.moveTo(gx - 14, boardTop - 36); ctx.lineTo(gx + 14, boardTop - 36); ctx.lineTo(gx, boardTop - 12);
            ctx.closePath();
            ctx.fillStyle = pc(me);
            ctx.fill();
        }

        // board
        roundRect(ctx, 0, boardTop - 8, W, boardH + 16, 18, colors.card, colors.ink, 3);
        const falling = this.last && (now - this.last.at) >= 0 && (now - this.last.at) < FALL_MS ? this.last : null;
        for (let r = 0; r < ROWS; r++) {
            for (let c = 0; c < COLS; c++) {
                const x = (c + 0.5) * cw, y = boardTop + (r + 0.5) * cw;
                const v = this.board[r * COLS + c];
                const isFalling = falling && falling.r === r && falling.c === c;
                if (v === -1 || isFalling) circle(ctx, x, y, rad, colors.panel, colors.line, 2);
                else circle(ctx, x, y, rad, pc(v), colors.ink, 2);
            }
        }
        if (falling) {
            const t = (now - falling.at) / FALL_MS;
            const x = (falling.c + 0.5) * cw;
            const yEnd = boardTop + (falling.r + 0.5) * cw, yStart = boardTop - cw * 0.6;
            let e = t * t;                                           // gravity ease-in
            let y = yStart + (yEnd - yStart) * e;
            if (t > 0.8) y = yEnd - Math.sin((t - 0.8) / 0.2 * Math.PI) * 6;   // tiny bounce on landing
            circle(ctx, x, y, rad, pc(falling.p), colors.ink, 2);
        }

        // winning four
        if (this.winLine && this.phase === 'won' && !falling) {
            const pulse = 0.5 + 0.5 * Math.sin(now / 130);
            for (const idx of this.winLine) {
                const c = idx % COLS, r = Math.floor(idx / COLS);
                circle(ctx, (c + 0.5) * cw, boardTop + (r + 0.5) * cw, rad + 4 + pulse * 3, null, colors.ink, 5);
            }
        }

        // games won (this duel ends at the first win, but a drawn board restarts the game)
        const by = boardTop + boardH + 70;
        text(ctx, view, `Game ${this.game}`, W / 2, by, { size: 26, weight: 800, color: colors.muted });
        const row = (i, y) => {
            circle(ctx, 130, y, 18, pc(i), colors.ink, 2);
            text(ctx, view, i === me ? 'You' : (this.playerNames[i] || 'Opponent'), 165, y, { size: 26, color: colors.ink, align: 'left' });
            text(ctx, view, `${this.scores[i]} won`, W - 100, y, { size: 24, weight: 700, color: colors.muted, align: 'right' });
            if (this.phase === 'play' && this.turn === i) roundRect(ctx, 90, y - 28, W - 180, 56, 16, null, pc(i), 3);
        };
        row(me, by + 70);
        row(other, by + 140);
    }
}
