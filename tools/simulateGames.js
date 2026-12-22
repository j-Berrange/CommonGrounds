// Headless duel test: plays whole duels between two bots with a fake clock (fast-forward),
// through the real DuelRunner, and checks every game always ends with exactly one winner.
//
//   node tools/simulateGames.js                 every game in the registry, 6 runs each
//   node tools/simulateGames.js headSoccer       one game
//   node tools/simulateGames.js headSoccer --runs 20 --verbose
//   node tools/simulateGames.js --file shared/games/HeadSoccer.js   a game not in registry.js yet
//
// What it checks per run:
//   - the duel ends (win, time or overtime) with winner 0 or 1, before cap + max overtime
//   - no exception in init/onInput/step/getSnapshot/applySnapshot/isFinished/onTimeUp/render
//   - snapshots survive a JSON round trip and are applied on two client copies (player 0 and 1)
//   - render() runs on both clients against a fake canvas context
// It does not test loadAssets() (needs a browser) or how the game looks. Use /?duel=<id> for that.

import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { DuelRunner, loadMinigames, validateRegistry } from '../server/duelRunner.js';
import { Minigame } from '../shared/games/Minigame.js';
import { DuelBot } from '../server/duelBot.js';
import { consts } from '../shared/constant.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const runsArg = args.indexOf('--runs');
const fileIdx = args.indexOf('--file');
const fileArg = fileIdx >= 0 ? args[fileIdx + 1] : null;
const only = args.find((a, i) => !a.startsWith('--') && i !== runsArg + 1 && i !== fileIdx + 1);
const RUNS = runsArg >= 0 ? Number(args[runsArg + 1]) || 6 : 6;
const VERBOSE = args.includes('--verbose');

const COLORS = { bg: '#f4f1ea', ink: '#141414', muted: '#6b675f', line: '#ddd6c8', card: '#fffdf8', panel: '#efebe2', p1: '#3267e2', p2: '#f25c5c', accent: '#e9952b' };

/** A canvas 2D context that accepts every call and property. */
function mockCtx() {
    const fn = () => target;
    const target = new Proxy(function () { }, {
        get(t, prop) {
            if (prop === 'measureText') return (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 10, actualBoundingBoxDescent: 3 });
            if (prop === 'canvas') return { width: 540, height: 960 };
            if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
            if (prop === Symbol.toPrimitive) return () => 0;
            return fn;
        },
        set() { return true; },
        apply() { return target; }
    });
    return target;
}

async function runOne(G, run) {
    let fake = 1_700_000_000_000 + run * 1_000_000;
    const clock = () => fake;
    const errors = [];
    const origError = console.error;
    console.error = (...a) => { errors.push(a.map(x => (x && x.stack) || String(x)).join(' ')); if (VERBOSE) origError(...a); };

    let result = null;
    let maxSnapshotBytes = 0;
    let snapshots = 0;
    const clients = [null, null];
    const bots = [null, null];
    // predicted games: the client copies run the simulation too and are corrected by every state
    const predict = G.meta.kind === 'realtime' && !!G.meta.predict;
    const drift = { max: 0, sum: 0, n: 0 };
    let roundTripBad = 0;

    const runner = new DuelRunner({
        GameClass: G, playerNames: ['Ana', 'Ben'], clock, manual: true,
        send: (i, type, data) => {
            const json = JSON.stringify(data);
            if (type === 'duelState') {
                if (i === 0) { maxSnapshotBytes = Math.max(maxSnapshotBytes, json.length); snapshots++; }
                const copy = JSON.parse(json);
                const c = G.meta.kind === 'solo' ? bots[i] && bots[i].soloGame : clients[i];
                if (c && predict) {
                    try {
                        // how far the client's own simulation drifted from the server in one state interval
                        const before = c.visualState();
                        c.setState(copy.s);
                        c.elapsedMs = copy.t;
                        const after = c.visualState();
                        for (const k of Object.keys(after || {})) {
                            if (!before || !before[k]) continue;
                            const d = Math.hypot(after[k][0] - before[k][0], after[k][1] - before[k][1]);
                            if (d > 140) continue;                    // a reset (goal, new round), not drift
                            drift.max = Math.max(drift.max, d); drift.sum += d; drift.n++;
                        }
                        // setState must restore everything getState wrote
                        if (i === 0 && JSON.stringify(c.getState()) !== json.slice(json.indexOf('"s":') + 4, json.lastIndexOf(',"hud"'))) roundTripBad++;
                    } catch (e) { errors.push(`setState (player ${i}): ${e.stack}`); }
                } else if (c) { try { c.applySnapshot(copy.s); } catch (e) { errors.push(`applySnapshot (player ${i}): ${e.stack}`); } }
            }
            if (bots[i] && type === 'duelStart') bots[i].onStart(data.startAt);
        },
        onEnd: (winner, reason) => { result = { winner, reason }; }
    });

    try {
        await runner.init();
        for (const i of [0, 1]) {
            if (G.meta.kind !== 'solo') {
                const c = new G({ seed: runner.seed, playerNames: ['Ana', 'Ben'], playerIndex: i, extra: JSON.parse(JSON.stringify(runner.extra)), isServer: false });
                c.attachClock(clock);
                await c.init();
                clients[i] = c;
            }
            bots[i] = new DuelBot(runner, i);
            await bots[i].prepareSolo();
        }
    } catch (e) {
        console.error = origError;
        return { ok: false, msg: `init failed: ${e.stack}` };
    }

    // route bot inputs through the client copy first (prepareInput + prediction), like the browser does
    const realInput = runner.input.bind(runner);
    runner.input = (i, input) => {
        let sent = input;
        const c = clients[i];
        if (c) {
            try { sent = c.prepareInput(input) || input; c.onInput(i, sent); }
            catch (e) { errors.push(`client onInput (player ${i}): ${e.stack}`); }
        }
        realInput(i, JSON.parse(JSON.stringify(sent)));
    };

    runner.begin();
    runner.ready(0);
    runner.ready(1);

    const dt = consts.duelTickMs;
    const limit = runner.startAt + G.meta.maxDurationMs + consts.duelMaxOvertimeMs + 5000;
    const ctx = mockCtx();
    let tick = 0;
    while (!result && fake < limit) {
        fake += dt;
        tick++;
        if (predict && fake >= runner.startAt) {
            for (const c of clients) {
                if (!c) continue;
                c.elapsedMs += dt;
                try { c.step(dt); c.snapToState(); } catch (e) { errors.push(`client step: ${e.stack}`); }
            }
        }
        runner.tick();
        if (result) break;
        const started = fake >= runner.startAt;
        for (const i of [0, 1]) {
            const b = bots[i];
            if (G.meta.kind === 'solo') {
                b.stepSolo(dt);
                if (tick % 9 === 0) b.act();
                if (tick % 15 === 0) b.reportProgress();
            } else if ((tick + i * 2) % (G.meta.kind === 'realtime' ? 3 : 5) === 0) {
                b.act();
            }
        }
        if (tick % 6 === 0) {
            for (const i of [0, 1]) {
                const c = G.meta.kind === 'solo' ? bots[i].soloGame : clients[i];
                if (!c) continue;
                c.startAt = runner.startAt;
                if (!predict) c.elapsedMs = started ? fake - runner.startAt : 0;
                const view = {
                    width: 540, height: 960, alpha: 1, now: c.elapsedMs, serverNow: fake, playerIndex: i,
                    colors: COLORS, flipped: !!G.meta.twoEnded && i === 1, paused: false
                };
                try { c.render(ctx, view); } catch (e) { errors.push(`render (player ${i}): ${e.stack}`); }
                try { c.getHud(); } catch (e) { errors.push(`getHud: ${e.stack}`); }
            }
        }
    }

    for (const b of bots) b && b.stop();
    for (const c of clients) { try { c && c.destroy(); } catch (e) { errors.push(`destroy: ${e.stack}`); } }
    runner.destroy();
    console.error = origError;

    const gameSeconds = ((fake - runner.startAt) / 1000).toFixed(1);
    if (!result) return { ok: false, msg: `never ended (ran ${gameSeconds}s of game time)`, errors };
    if (result.winner !== 0 && result.winner !== 1) return { ok: false, msg: `bad winner ${result.winner}`, errors };
    if (errors.length) return { ok: false, msg: `${errors.length} error(s)`, errors };
    const pred = predict ? `, drift avg ${(drift.sum / Math.max(1, drift.n)).toFixed(2)} px max ${drift.max.toFixed(1)} px, round-trip mismatches ${roundTripBad}` : '';
    if (predict && roundTripBad) return { ok: false, msg: `setState does not restore getState (${roundTripBad} times)${pred}`, errors };
    if (predict && drift.sum / Math.max(1, drift.n) > 3) return { ok: false, msg: `client simulation drifts too far from the server${pred}`, errors };
    return { ok: true, msg: `winner ${result.winner} by ${result.reason} after ${gameSeconds}s, scores ${JSON.stringify(runner.game.scores)}, ${snapshots} snapshots, max ${maxSnapshotBytes} B${pred}` };
}

let games;
if (fileArg) {
    // --file shared/games/Foo.js: test one game file that is not in registry.js yet
    const mod = await import(pathToFileURL(path.resolve(ROOT, fileArg)).href);
    const classes = Object.values(mod).filter(v => typeof v === 'function' && v.prototype instanceof Minigame);
    if (!classes.length) { console.error(`${fileArg} exports no class that extends Minigame.`); process.exit(1); }
    validateRegistry(classes);
    const prepared = new Set();
    for (const G of classes) {
        const r = await G.serverPrepare({ filesDir: path.join(ROOT, 'shared/minigameFiles', G.meta.id), log: (...a) => console.log(`[game ${G.meta.id}]`, ...a) });
        if (r !== false) prepared.add(G.meta.id);
    }
    games = { all: classes, prepared };
} else {
    games = await loadMinigames(path.join(ROOT, 'shared/minigameFiles'));
}
const list = games.all.filter(G => !only || G.meta.id === only);
if (!list.length) { console.error(`No minigame "${only}". Known: ${games.all.map(G => G.meta.id).join(', ')}`); process.exit(1); }

let failed = 0;
for (const G of list) {
    if (!games.prepared.has(G.meta.id)) { console.log(`SKIP ${G.meta.id}: serverPrepare failed or returned false`); continue; }
    console.log(`\n${G.meta.id} (${G.meta.kind})`);
    for (let r = 0; r < RUNS; r++) {
        const res = await runOne(G, r);
        console.log(`  ${res.ok ? 'ok  ' : 'FAIL'} run ${r + 1}: ${res.msg}`);
        if (!res.ok) {
            failed++;
            for (const e of (res.errors || []).slice(0, 3)) console.log('       ' + e.split('\n').slice(0, 6).join('\n       '));
        }
    }
}
console.log(failed ? `\n${failed} run(s) failed.` : '\nAll runs passed.');
process.exit(failed ? 1 : 0);
