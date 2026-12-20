// The DEBUG_DUELS bot (12.4 step 7): plays player index 1 of any minigame by sending random
// valid inputs built from meta.controls, or the game's own botInput() when it has one.
// Solo games: the bot runs its own client-side copy of the game and reports its progress,
// exactly as a browser would. Knows no game by name.

import { makeRng, randomSeed } from '../shared/games/util/random.js';
import { consts } from '../shared/constant.js';

const W = 540, H = 960;
const DIRS = ['up', 'down', 'left', 'right'];

export class DuelBot {
    constructor(runner, index = 1) {
        this.runner = runner;
        this.clock = runner.clock;
        this.manual = runner.manual;      // manual = tools/simulateGames.js drives act()/stepSolo()/reportProgress()
        this.index = index;
        this.meta = runner.meta;
        this.rng = makeRng(randomSeed());
        this.timers = [];
        this.soloGame = null;
        this.aim = { x: W / 2, y: H / 4 };
        this.aimTarget = { x: W / 2, y: H / 4 };
        this.drag = null;
        this.stopped = false;
    }

    /** Messages the runner/room would send to this player's socket. */
    receive(type, data) {
        if (this.stopped) return;
        if (type === 'duelIntro') this.onIntro();
        else if (type === 'duelStart') this.onStart(data.startAt);
        else if (type === 'duelState' && this.soloGame) {
            try { this.soloGame.applySnapshot(data.s); } catch (e) { /* ignore */ }
        }
    }

    /** Solo games: build the bot's own client-side copy of the game. */
    async prepareSolo() {
        if (this.meta.kind !== 'solo' || this.soloGame) return;
        const r = this.runner;
        const G = r.GameClass;
        this.soloGame = new G({ seed: r.seed, playerNames: r.playerNames, playerIndex: this.index, extra: r.extra, isServer: false });
        this.soloGame.attachClock(() => this.clock());
        await this.soloGame.init();
    }

    async onIntro() {
        await this.prepareSolo();
        if (!this.manual) setTimeout(() => !this.stopped && this.runner.ready(this.index), 300);
    }

    /** Solo games: advance the bot's own copy to the current server time. */
    stepSolo(dtMs) {
        const g = this.soloGame;
        if (!g || this.runner.paused || this.clock() < this.runner.startAt) return;
        g.startAt = this.runner.startAt;
        g.elapsedMs = this.clock() - this.runner.startAt;
        try { g.step(dtMs); } catch (e) { console.error('[bot] solo step failed', e); }
    }

    reportProgress() {
        if (!this.soloGame) return;
        try {
            const p = this.soloGame.getProgress();
            if (p) this.runner.report(this.index, p);
        } catch (e) { console.error('[bot] report failed', e); }
    }

    onStart(startAt) {
        this.startAt = startAt;
        if (this.manual) return;
        const every = (ms, fn) => this.timers.push(setInterval(() => { if (!this.stopped) fn(); }, ms));
        if (this.soloGame) {
            let last = this.clock();
            every(consts.duelTickMs, () => { const now = this.clock(); this.stepSolo(now - last); last = now; });
            every(150, () => this.act());
            every(250, () => this.reportProgress());
        } else {
            every(this.meta.kind === 'realtime' ? 50 : 140, () => this.act());
        }
    }

    act() {
        if (this.runner.paused || this.runner.ended || this.clock() < (this.runner.startAt || Infinity)) return;
        const game = this.soloGame || this.runner.game;
        let input = null;
        try { input = game.botInput(this.index, this.rng); } catch (e) { input = null; }
        if (input === false) return;                 // the game says: send nothing right now
        if (!input) {
            const controls = this.meta.controls || [];
            if (!controls.length) return;
            input = this.randomInput(this.rng.pick(controls));
        }
        if (!input) return;
        if (this.soloGame) {
            try { this.soloGame.onInput(this.index, input); } catch (e) { console.error('[bot] solo input failed', e); }
        } else {
            this.runner.input(this.index, input);
        }
    }

    randomInput(c) {
        const rng = this.rng;
        const now = this.clock();
        switch (c.type) {
            case 'pointer': {
                if (rng.chance(0.08)) this.aimTarget = { x: rng.range(30, W - 30), y: rng.range(30, H - 30) };
                this.aim.x += (this.aimTarget.x - this.aim.x) * 0.25;
                this.aim.y += (this.aimTarget.y - this.aim.y) * 0.25;
                return { id: c.id, x: this.aim.x, y: this.aim.y, down: true };
            }
            case 'drag': {
                if (!this.drag) {
                    this.drag = { x: rng.range(60, W - 60), y: rng.range(H * 0.5, H - 80), n: 0 };
                    return { id: c.id, phase: 'start', x: this.drag.x, y: this.drag.y };
                }
                this.drag.n++;
                const x = this.drag.x + rng.range(-200, 200), y = this.drag.y + rng.range(-260, 260);
                if (this.drag.n > rng.int(2, 6)) { this.drag = null; return { id: c.id, phase: 'end', x, y }; }
                return { id: c.id, phase: 'move', x, y };
            }
            case 'joystick': return { id: c.id, x: rng.range(-1, 1), y: rng.range(-1, 1) };
            case 'button': return { id: c.id, down: rng.chance(0.5) };
            case 'swipe': return { id: c.id, dir: rng.pick(DIRS) };
            case 'tap': return { id: c.id, t: now };
            case 'lanes': return { id: c.id, lane: rng.int(0, (c.count || 4) - 1), down: rng.chance(0.6), t: now };
            case 'grid': return { id: c.id, x: rng.range(0, W), y: rng.range(0, H) };
            default: return null;
        }
    }

    stop() {
        this.stopped = true;
        for (const t of this.timers) clearInterval(t);
        this.timers = [];
        try { this.soloGame && this.soloGame.destroy(); } catch (e) { /* ignore */ }
    }
}
