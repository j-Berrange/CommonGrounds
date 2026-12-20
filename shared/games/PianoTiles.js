// Piano tiles (solo game). Both players play the same song chart at the same time, each on their
// own copy; the server only checks the progress reports. The chart is built at server start from a
// MIDI file (see serverPrepare), the MP3 is played with Web Audio on the client (see loadAssets).
//
// Time: the chart is in song time (ms from startAtMs of the MP3). Game time = song time + LEAD_MS,
// so the first tiles have room to scroll in after GO.

import { Minigame } from './Minigame.js';
import { text, roundRect } from './util/draw.js';

const W = 540, H = 960;
const LANES = 4;
const LANE_W = W / LANES;
const LEAD_MS = 2000;               // game time at which song time 0 happens
const HIT_Y = 790;                  // the hit line
const SPEED = 0.55;                 // px per ms
const TILE_HALF = 62;               // half height of a tap tile
const WIN_PERFECT = 50, WIN_GOOD = 100, WIN_OK = 160;
const HOLD_MIN_MS = 400;
const HOLD_BONUS = 2;               // points (times the multiplier) for holding a hold tile to its end
const HOLD_END_SLACK = 160;         // releasing this early still counts as "held to the end"
const MAX_LENGTH_MS = 75000;
const CHORD_MS = 60;
const KEY_LABELS = ['D', 'F', 'J', 'K'];

const multFor = (combo) => (combo >= 50 ? 4 : combo >= 25 ? 3 : combo >= 10 ? 2 : 1);

/** Cumulative maximum score after the first k tiles (all Perfect, every hold held). */
function maxCumulative(tiles) {
    const cum = [0];
    let s = 0;
    for (let i = 0; i < tiles.length; i++) {
        s += (3 + (tiles[i].dur > 0 ? HOLD_BONUS : 0)) * multFor(i);
        cum.push(s);
    }
    return cum;
}

/** Chart per section 12.3. midi = a parsed @tonejs/midi Midi, song = songs.json entry. */
function buildChart(midi, song) {
    const tracks = midi.tracks.filter(t => t.notes && t.notes.length);
    if (!tracks.length) throw new Error('no notes in the MIDI file');
    let track = null;
    const mt = song.melodyTrack;
    if (Number.isInteger(mt) && midi.tracks[mt] && midi.tracks[mt].notes.length) track = midi.tracks[mt];
    else if (typeof mt === 'string') {
        track = midi.tracks.find(t => t.notes.length && String(t.name).toLowerCase() === mt.toLowerCase()) || null;
    }
    if (!track) track = tracks.find(t => String(t.name || '').toLowerCase().includes('melody')) || null;
    if (!track) track = tracks.reduce((a, b) => (b.notes.length > a.notes.length ? b : a));

    // chords: notes starting within 60 ms of the group's first note keep only the highest
    const notes = track.notes.map(n => ({ t: n.time * 1000, dur: n.duration * 1000, pitch: n.midi }))
        .sort((a, b) => a.t - b.t || b.pitch - a.pitch);
    const kept = [];
    let groupStart = -Infinity;
    for (const n of notes) {
        if (n.t - groupStart < CHORD_MS) {
            const last = kept[kept.length - 1];
            if (n.pitch > last.pitch) kept[kept.length - 1] = n;
        } else {
            kept.push(n);
            groupStart = n.t;
        }
    }

    // lanes: distinct pitches sorted, split into 4 equal groups (low = left)
    const pitches = [...new Set(kept.map(n => n.pitch))].sort((a, b) => a - b);
    const rank = new Map(pitches.map((p, i) => [p, i]));
    const lanes = kept.map(n => Math.min(LANES - 1, Math.floor(rank.get(n.pitch) * LANES / pitches.length)));
    for (let i = 2; i < kept.length; i++) {
        if (lanes[i] === lanes[i - 1] && lanes[i] === lanes[i - 2] && kept[i].pitch !== kept[i - 1].pitch) {
            const L = lanes[i], up = kept[i].pitch > kept[i - 1].pitch;
            const cands = [];
            for (let c = 0; c < LANES; c++) if (c !== L) cands.push(c);
            cands.sort((a, b) => Math.abs(a - L) - Math.abs(b - L) || ((up ? b - a : a - b)));
            lanes[i] = cands[0];
        }
    }

    const offset = Number(song.offsetMs) || 0;
    const startAt = Number(song.startAtMs) || 0;
    const length = Math.min(MAX_LENGTH_MS, Number(song.lengthMs) > 0 ? Number(song.lengthMs) : MAX_LENGTH_MS);
    const tiles = [];
    kept.forEach((n, i) => {
        const t = Math.round(n.t + offset - startAt);
        if (t < 0 || t > length) return;
        let dur = n.dur >= HOLD_MIN_MS ? Math.round(n.dur) : 0;
        if (dur > 0) dur = Math.min(dur, length - t);
        tiles.push({ t, lane: lanes[i], dur: dur >= HOLD_MIN_MS ? dur : 0 });
    });
    return tiles;
}

export class PianoTiles extends Minigame {
    static meta = {
        id: 'pianoTiles',
        title: 'Piano Tiles',
        goal: 'Hit the tiles as they reach the line. Highest score wins.',
        kind: 'solo',
        maxDurationMs: 78000,
        howTo: { touch: 'Tap the lane when a tile reaches the line. Hold long tiles.', keys: 'Press D F J K for the four lanes. Hold for long tiles.' },
        controls: [{ type: 'lanes', id: 'lane', count: LANES, keys: ['KeyD', 'KeyF', 'KeyJ', 'KeyK'] }],
        twoEnded: false,
        assets: [],
        enabled: true,
        interpolate: []
    };

    /** Usable songs: [{ id, title, composer, mp3, lengthMs, tiles }]. Filled by serverPrepare (server only). */
    static songs = [];

    static async serverPrepare({ filesDir, log } = {}) {
        const fs = await import('fs');
        const path = await import('path');
        const warn = (...a) => (log ? log(...a) : console.warn(...a));
        PianoTiles.songs = [];
        let list = [];
        try {
            const doc = JSON.parse(fs.readFileSync(path.join(filesDir, 'songs.json'), 'utf8'));
            list = Array.isArray(doc.songs) ? doc.songs : [];
        } catch (e) {
            warn(`pianoTiles: cannot read songs.json (${e.message})`);
            return false;
        }
        let Midi;
        try {
            const mod = await import('@tonejs/midi');
            Midi = mod.Midi || (mod.default && mod.default.Midi);
        } catch (e) {
            warn(`pianoTiles: @tonejs/midi is not available (${e.message})`);
            return false;
        }
        for (const song of list) {
            try {
                if (!song || typeof song.id !== 'string' || typeof song.mp3 !== 'string' || typeof song.mid !== 'string') throw new Error('entry needs id, mp3, mid');
                if (!fs.existsSync(path.join(filesDir, song.mp3))) throw new Error(`MP3 missing: ${song.mp3}`);
                const midi = new Midi(new Uint8Array(fs.readFileSync(path.join(filesDir, song.mid))));
                const tiles = buildChart(midi, song);
                if (tiles.length < 10) throw new Error(`only ${tiles.length} tiles`);
                const lengthMs = Math.min(MAX_LENGTH_MS, Number(song.lengthMs) > 0 ? Math.round(Number(song.lengthMs)) : MAX_LENGTH_MS);
                PianoTiles.songs.push({ id: song.id, title: String(song.title || song.id), composer: String(song.composer || ''), mp3: song.mp3, startAtMs: Math.max(0, Math.round(Number(song.startAtMs) || 0)), lengthMs, tiles });
            } catch (e) {
                warn(`pianoTiles: song "${song && song.id}" skipped: ${e.message}`);
            }
        }
        return PianoTiles.songs.length > 0 ? true : false;
    }

    static pickExtra(rng) {
        const songs = PianoTiles.songs;
        if (!songs.length) return {};
        const s = rng.pick(songs);
        return {
            songId: s.id, title: s.title, composer: s.composer, mp3: s.mp3,
            startAtMs: s.startAtMs, lengthMs: s.lengthMs,
            tiles: s.tiles.map(t => ({ t: t.t, lane: t.lane, dur: t.dur }))
        };
    }

    init() {
        const ex = this.extra || {};
        this.tiles = (Array.isArray(ex.tiles) ? ex.tiles : []).map(t => ({ t: t.t + LEAD_MS, lane: t.lane, dur: t.dur || 0, state: 0, holdAt: 0 }));
        // state: 0 waiting, 1 hit (tap done / hold released), 2 missed, 3 holding
        this.nextIdx = 0;                           // first tile that may still be waiting
        const last = this.tiles[this.tiles.length - 1];
        this.doneAt = Math.min(PianoTiles.meta.maxDurationMs - 300, last ? last.t + last.dur + 600 : 1000);
        this.score = 0; this.combo = 0; this.maxCombo = 0; this.misses = 0; this.hits = 0;
        this.done = false;
        this.down = [false, false, false, false];
        this.holding = [null, null, null, null];    // tile being held per lane
        this.flashes = [];                          // { lane, label, color, at }
        if (this.isServer) {
            this.cum = maxCumulative(this.tiles);
        } else {
            this.audioBuf = null; this.audioSrc = null; this.audioCtx = null; this.audioStarted = false;
        }
    }

    // ---- scoring ----
    mult() { return multFor(this.combo); }

    gain(points) {
        this.score += points * this.mult();
        if (!this.isServer && this.playerIndex !== null && this.playerIndex !== undefined) this.scores[this.playerIndex] = this.score;
    }

    flash(lane, label, kind) {
        this.flashes.push({ lane, label, kind, at: this.elapsedMs });
        if (this.flashes.length > 12) this.flashes.shift();
    }

    breakCombo() { this.combo = 0; this.misses++; }

    /** Game time of an input (ms): its server time t when plausible, else our own clock. */
    gameTimeOf(input) {
        const t = Number(input.t);
        if (Number.isFinite(t) && this.startAt) {
            const g = t - this.startAt;
            if (Math.abs(g - this.elapsedMs) < 1000) return g;
        }
        return this.elapsedMs;
    }

    onInput(playerIndex, input) {
        if (this.isServer || this.done) return;     // solo: the server never plays
        if (!input || input.id !== 'lane') return;
        const lane = input.lane;
        if (!Number.isInteger(lane) || lane < 0 || lane >= LANES) return;
        const ms = this.gameTimeOf(input);
        if (input.down === true) {
            if (this.down[lane]) return;
            this.down[lane] = true;
            this.press(lane, ms);
        } else if (input.down === false) {
            this.down[lane] = false;
            this.release(lane, ms);
        }
    }

    press(lane, ms) {
        let best = null, bestD = Infinity;
        for (let i = this.nextIdx; i < this.tiles.length; i++) {
            const tile = this.tiles[i];
            if (tile.t - ms > WIN_OK) break;
            if (tile.lane !== lane || tile.state !== 0) continue;
            const d = Math.abs(tile.t - ms);
            if (d <= WIN_OK && d < bestD) { best = tile; bestD = d; }
        }
        if (!best) { this.breakCombo(); this.flash(lane, 'Miss', 0); return; }
        const pts = bestD <= WIN_PERFECT ? 3 : bestD <= WIN_GOOD ? 2 : 1;
        this.gain(pts);
        this.combo++; this.hits++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.flash(lane, pts === 3 ? 'Perfect' : pts === 2 ? 'Good' : 'OK', pts);
        if (best.dur > 0) { best.state = 3; this.holding[lane] = best; } else best.state = 1;
    }

    release(lane, ms) {
        const tile = this.holding[lane];
        if (!tile) return;
        this.holding[lane] = null;
        tile.state = 1;
        if (ms >= tile.t + tile.dur - HOLD_END_SLACK) this.holdDone(tile);
    }

    holdDone(tile) {
        this.gain(HOLD_BONUS);
        this.flash(tile.lane, 'Hold!', 3);
    }

    step() {
        if (this.isServer || this.done) return;
        this.startAudio();
        const ms = this.elapsedMs;
        for (let i = this.nextIdx; i < this.tiles.length; i++) {
            const tile = this.tiles[i];
            if (tile.t - ms > WIN_OK) break;
            if (tile.state === 0 && ms - tile.t > WIN_OK) {
                tile.state = 2;
                this.breakCombo();
                this.flash(tile.lane, 'Miss', 0);
            } else if (tile.state === 3 && ms >= tile.t + tile.dur) {
                tile.state = 1;
                this.holding[tile.lane] = null;
                this.holdDone(tile);
            }
        }
        while (this.nextIdx < this.tiles.length && (this.tiles[this.nextIdx].state === 1 || this.tiles[this.nextIdx].state === 2)) this.nextIdx++;
        if (ms >= this.doneAt && !this.done) {
            this.done = true;
            this.stopAudio();
        }
    }

    getProgress() {
        return { score: this.score, done: this.done, combo: this.combo, maxCombo: this.maxCombo, misses: this.misses, hits: this.hits };
    }

    // ---- server (solo): reports and the decision ----
    validateReport(playerIndex, r) {
        const isInt = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
        if (typeof r.score !== 'number' || !Number.isFinite(r.score) || r.score < 0 || r.score > 1e7) return false;
        if (!Number.isInteger(r.score)) return false;
        const n = this.tiles ? this.tiles.length : 0;
        if (!isInt(r.combo, n) || !isInt(r.maxCombo, n) || !isInt(r.hits, n) || !isInt(r.misses, 100000)) return false;
        if (r.maxCombo < r.combo) return false;
        if (typeof r.done !== 'boolean') return false;
        if (r.score > this.cum[n] + 1) return false;
        // score cannot be higher than what the tiles reached so far could give (slack for latency)
        const reachable = this.elapsedMs + 2500;
        let k = 0;
        while (k < n && this.tiles[k].t <= reachable) k++;
        if (r.score > this.cum[Math.min(n, k + 1)] + 1) return false;
        if (r.done && this.elapsedMs < this.doneAt - 4000) return false;
        const prev = this.reports[playerIndex];
        if (prev && r.score < prev.score) return false;
        return true;
    }

    /** Compare two finished runs. Tie-break: higher max combo, then fewer misses, then the seeded rng. */
    decide() {
        const a = this.reports[0] || { score: 0, maxCombo: 0, misses: 0 };
        const b = this.reports[1] || { score: 0, maxCombo: 0, misses: 0 };
        if (a.score !== b.score) return a.score > b.score ? 0 : 1;
        if (a.maxCombo !== b.maxCombo) return a.maxCombo > b.maxCombo ? 0 : 1;
        if (a.misses !== b.misses) return a.misses < b.misses ? 0 : 1;
        return this.rng() < 0.5 ? 0 : 1;
    }

    isFinished() {
        if (this.reports[0] && this.reports[0].done && this.reports[1] && this.reports[1].done) return { winner: this.decide(), reason: 'win' };
        return null;
    }

    onTimeUp() { return { winner: this.decide() }; }

    // ---- bot ----
    botInput(playerIndex, rng) {
        if (this.done) return false;
        const ms = this.elapsedMs;
        // release holds that reached their end
        for (let l = 0; l < LANES; l++) {
            const tile = this.holding[l];
            if (tile && ms >= tile.t + tile.dur - rng.range(0, 90)) return { id: 'lane', lane: l, down: false, t: this.now() };
        }
        // a lane still down (a tile that was hit, or a plain tap): let go
        for (let l = 0; l < LANES; l++) if (this.down[l] && !this.holding[l]) return { id: 'lane', lane: l, down: false, t: this.now() };
        for (let i = this.nextIdx; i < this.tiles.length; i++) {
            const tile = this.tiles[i];
            if (tile.t - ms > 160) break;
            if (tile.state !== 0 || this.down[tile.lane]) continue;
            if (tile.plan === undefined) tile.plan = rng.chance(0.07) ? null : rng.range(-150, -20);
            if (tile.plan === null) continue;                       // the bot "misses" this one
            if (ms >= tile.t + tile.plan) return { id: 'lane', lane: tile.lane, down: true, t: this.now() };
        }
        return false;
    }

    // ---- audio (client) ----
    async loadAssets(api) {
        try {
            const ctx = api.audioContext();
            if (!ctx || !this.extra.mp3) return;
            const res = await fetch(api.fileUrl(this.extra.mp3));
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data = await res.arrayBuffer();
            this.audioBuf = await new Promise((resolve, reject) => ctx.decodeAudioData(data, resolve, reject));
            this.audioCtx = ctx;
        } catch (e) {
            console.warn('pianoTiles: audio unavailable, playing silently', e);
            this.audioBuf = null;
        }
    }

    /** Start the MP3 so that song time 0 plays at game time LEAD_MS. gameMs = current game time. */
    playFrom(gameMs) {
        if (!this.audioBuf || !this.audioCtx || this.done) return;
        this.stopAudio();
        const ctx = this.audioCtx;
        const src = ctx.createBufferSource();
        src.buffer = this.audioBuf;
        src.connect(ctx.destination);
        const songMs = gameMs - LEAD_MS + (this.extra.startAtMs || 0);
        try {
            if (songMs < 0) src.start(ctx.currentTime + (-songMs) / 1000, (this.extra.startAtMs || 0) / 1000);
            else if (songMs / 1000 < this.audioBuf.duration) src.start(ctx.currentTime, songMs / 1000);
            else return;
        } catch (e) { return; }
        this.audioSrc = src;
    }

    startAudio() {
        if (this.audioStarted || !this.startAt || this.isServer) return;
        this.audioStarted = true;
        this.playFrom(this.now() - this.startAt);
    }

    stopAudio() {
        if (this.audioSrc) { try { this.audioSrc.stop(); } catch (e) { /* already stopped */ } this.audioSrc = null; }
    }

    onPause() { this.stopAudio(); }
    onResume() { if (!this.isServer && this.audioStarted) this.playFrom(this.elapsedMs); }
    destroy() { this.stopAudio(); this.audioBuf = null; }

    // ---- drawing ----
    render(ctx, view) {
        this.startAudio();
        const { colors } = view;
        const ms = view.now != null ? view.now : this.elapsedMs;
        const me = view.playerIndex ?? 0, other = me === 0 ? 1 : 0;
        const mine = me === 0 ? colors.p1 : colors.p2;

        ctx.fillStyle = colors.bg;
        ctx.fillRect(0, 0, W, H);
        for (let l = 0; l < LANES; l++) {
            ctx.fillStyle = l % 2 === 0 ? colors.card : colors.panel;
            ctx.fillRect(l * LANE_W, 0, LANE_W, HIT_Y + 100);
            if (this.down[l]) { ctx.fillStyle = mine; ctx.globalAlpha = 0.18; ctx.fillRect(l * LANE_W, 0, LANE_W, HIT_Y + 100); ctx.globalAlpha = 1; }
        }
        ctx.strokeStyle = colors.line; ctx.lineWidth = 2;
        for (let l = 1; l < LANES; l++) { ctx.beginPath(); ctx.moveTo(l * LANE_W, 0); ctx.lineTo(l * LANE_W, HIT_Y + 100); ctx.stroke(); }

        // tiles
        const yAt = (t) => HIT_Y - (t - ms) * SPEED;
        for (let i = Math.max(0, this.nextIdx - 6); i < this.tiles.length; i++) {
            const tile = this.tiles[i];
            const yHead = yAt(tile.t);
            if (yHead - TILE_HALF > H) continue;                    // below the screen
            if (yHead + TILE_HALF < 0) break;                       // later tiles are higher up
            if (tile.state === 1 && tile.dur === 0) continue;       // a hit tap tile is gone
            const top = tile.dur > 0 ? yAt(tile.t + tile.dur) - TILE_HALF : yHead - TILE_HALF;
            const bottom = yHead + TILE_HALF;
            let fill = colors.ink;
            if (tile.state === 2) fill = colors.muted;
            else if (tile.state === 3) fill = mine;
            else if (tile.state === 1) continue;                    // released hold
            roundRect(ctx, tile.lane * LANE_W + 6, top, LANE_W - 12, bottom - top, 14, fill);
        }

        // hit line and key pads
        ctx.fillStyle = colors.ink;
        ctx.fillRect(0, HIT_Y - 3, W, 6);
        for (let l = 0; l < LANES; l++) {
            roundRect(ctx, l * LANE_W + 6, HIT_Y + 24, LANE_W - 12, 76, 16, this.down[l] ? mine : colors.card, colors.ink, 3);
            if (!view.touch) text(ctx, view, KEY_LABELS[l], l * LANE_W + LANE_W / 2, HIT_Y + 62, { size: 34, color: this.down[l] ? colors.card : colors.muted });
        }

        // hit flashes
        for (const f of this.flashes) {
            const age = this.elapsedMs - f.at;
            if (age < 0 || age > 520) continue;
            const a = 1 - age / 520;
            ctx.globalAlpha = a;
            const col = f.kind === 0 ? colors.p2 : f.kind === 3 ? colors.accent : colors.ink;
            text(ctx, view, f.label, f.lane * LANE_W + LANE_W / 2, HIT_Y - 90 - age * 0.06, { size: f.label.length > 5 ? 26 : 30, weight: 900, color: col });
            ctx.globalAlpha = 1;
        }

        // combo and multiplier
        if (this.combo >= 2) {
            text(ctx, view, `${this.combo}`, W / 2, 150, { size: 80, weight: 900, color: colors.ink });
            text(ctx, view, `combo  ×${this.mult()}`, W / 2, 205, { size: 28, weight: 800, color: colors.muted });
        }
        // opponent line
        text(ctx, view, `${this.playerNames[other] || 'Opponent'}: ${this.scores[other]}${this.opponentDone ? ' (done)' : ''}`, W / 2, 40, { size: 24, weight: 700, color: colors.muted });
        text(ctx, view, `Score ${this.score}`, W / 2, 76, { size: 30, weight: 900, color: mine });

        // song title at the start
        const intro = this.elapsedMs;
        if (intro < 4500 && this.extra.title) {
            ctx.globalAlpha = intro < 3500 ? 1 : Math.max(0, 1 - (intro - 3500) / 1000);
            roundRect(ctx, 40, 330, W - 80, 130, 20, colors.card, colors.ink, 3);
            text(ctx, view, this.extra.title, W / 2, 380, { size: 30, weight: 900, color: colors.ink });
            if (this.extra.composer) text(ctx, view, this.extra.composer, W / 2, 425, { size: 24, weight: 700, color: colors.muted });
            ctx.globalAlpha = 1;
        }
        if (this.done) text(ctx, view, this.opponentDone ? 'Finished' : 'Waiting for the other player…', W / 2, 480, { size: 30, weight: 900, color: colors.ink });
    }
}
