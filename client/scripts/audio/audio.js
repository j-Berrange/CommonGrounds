// All sound of the app: one AudioContext, short effects, looping effects and the duel music.
// Players are usually on a video call, so everything is mixed low and the music sits far below speech.
// Nothing in here ever throws: a phone without sound still plays the game.

import { SOUNDS, STAND_INS, SONGS } from './sounds.js';

const MASTER = 0.6;             // all sound
const MUSIC = 0.18;             // music on top of that: very soft, under a conversation
const MUSIC_FADE_IN = 5;        // seconds
const MUSIC_FADE_OUT = 1.2;
const REPEAT_GAP = 0.03;        // the same effect at most once in this many seconds

let ctx = null, master = null, fxBus = null, musicBus = null;
const buffers = new Map();      // url -> Promise<{ buf, from }>
const ready = new Map();        // url -> { buf, from }
const lastPlayed = new Map();   // name -> context time
let muted = false;              // the player's mute button
let music = null;               // { song, posOf, src, gain }
export const audioLog = [];     // the last things played, for debugging and tests

/** The shared AudioContext. Call it from a tap: browsers only allow sound after a user gesture. */
export function primeAudio() {
    try {
        if (!ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            // iPhone: mix with other audio, so the game never interrupts a call (it follows the silent switch)
            try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) { /* not supported */ }
            ctx = new AC({ latencyHint: 'interactive' });
            master = ctx.createGain(); master.gain.value = muted ? 0 : MASTER; master.connect(ctx.destination);
            fxBus = ctx.createGain(); fxBus.connect(master);
            musicBus = ctx.createGain(); musicBus.gain.value = MUSIC; musicBus.connect(master);
            document.addEventListener('visibilitychange', onVisibility);
        }
        // "interrupted" is what iPhones report after a phone call
        if (ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) ctx.resume().catch(() => { });
    } catch (e) { ctx = null; }
    return ctx;
}

/** The mute button: silences everything. While muted, no song is downloaded. */
export function setAudioMuted(on) {
    muted = !!on;
    if (!ctx) return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(muted ? 0 : MASTER, ctx.currentTime, 0.03);
    if (!muted && music && !music.src) beginMusic(music);
}

function onVisibility() {
    if (!ctx) return;
    if (document.hidden) { ctx.suspend().catch(() => { }); return; }
    ctx.resume().then(() => { if (music) startSource(music, 1); }).catch(() => { });   // back in step with the other phone
}

function log(what, name, vol) {
    audioLog.push({ at: Math.round(performance.now()), what, name, vol: Math.round(vol * 100) / 100 });
    if (audioLog.length > 300) audioLog.shift();
}

function load(url) {
    if (!buffers.has(url)) {
        const p = (async () => {
            const res = await fetch(url);
            if (!res.ok) throw new Error(`${url}: ${res.status}`);
            const data = await res.arrayBuffer();
            // the callback form works on old Safari versions too
            const buf = await new Promise((ok, no) => { const r = ctx.decodeAudioData(data, ok, no); if (r && r.catch) r.catch(no); });
            // some browsers keep the short silence MP3 encoders add in front: skip it
            const a = buf.getChannelData(0), end = Math.min(a.length, Math.round(buf.sampleRate * 0.1));
            let i = 0;
            while (i < end && Math.abs(a[i]) < 0.01) i++;
            const entry = { buf, from: i < end ? Math.max(0, i / buf.sampleRate - 0.002) : 0 };
            ready.set(url, entry);
            return entry;
        })();
        p.catch((e) => { buffers.delete(url); console.warn('sound not loaded', e); });   // try again next time
        buffers.set(url, p);
    }
    return buffers.get(url);
}

function resolve(name) {
    const st = STAND_INS[name];
    const file = st ? st.use : name;
    const def = SOUNDS[file];
    if (!def) return null;
    return { url: `/sounds/${file}.mp3`, vol: def.vol * (st ? st.vol : 1), rate: st ? st.rate : 1, loop: def.loop || 0 };
}

/** Downloads and decodes effects ahead of time. */
export function preload(names) {
    if (!primeAudio()) return;
    for (const n of new Set(names)) { const r = resolve(n); if (r) load(r.url).catch(() => { }); else console.warn(`unknown sound "${n}"`); }
}

/**
 * Plays an effect once.
 * @param {{ vol?: number, rate?: number, delay?: number, jitter?: number }} [o]
 *   vol 0..1 on top of the mix, rate = speed and pitch, delay in seconds, jitter = random pitch change (0.05 = 5 %)
 * @returns {{ stop: () => void } | null}
 */
export function play(name, { vol = 1, rate = 1, delay = 0, jitter = 0 } = {}) {
    try {
        const r = resolve(name);
        if (!r || !ctx || ctx.state !== 'running' || document.hidden) return null;
        const e = ready.get(r.url);
        if (!e) { load(r.url).catch(() => { }); return null; }       // too late for this one, there for the next
        const at = ctx.currentTime + Math.max(0, delay);
        if (Math.abs(at - (lastPlayed.get(name) ?? -9)) < REPEAT_GAP) return null;
        lastPlayed.set(name, at);
        const src = ctx.createBufferSource(), g = ctx.createGain();
        src.buffer = e.buf;
        src.playbackRate.value = r.rate * rate * (1 + (Math.random() * 2 - 1) * jitter);
        g.gain.value = r.vol * Math.max(0, Math.min(1, vol));
        src.connect(g); g.connect(fxBus);
        src.start(at, e.from);
        src.onended = () => g.disconnect();
        log('play', name, g.gain.value);
        return { stop: () => { try { src.stop(); } catch (err) { /* already over */ } } };
    } catch (err) { return null; }
}

/**
 * The sound handle one duel game gets (this.snd in a game). It goes quiet with the duel: nothing
 * plays while muted, and loops fade out when they are no longer asked for.
 */
export class GameSound {
    constructor() { this.muted = false; this.loops = new Map(); this.waiting = new Set(); }

    play(name, o) {
        if (this.muted) return;
        const h = play(name, o);
        if (h && o && o.delay > 0) {                // can still be cancelled when the duel ends
            this.waiting.add(h);
            setTimeout(() => this.waiting.delete(h), o.delay * 1000);
        }
    }

    /** Call it every frame for as long as the loop should sound. */
    loop(name, { vol = 1, rate = 1 } = {}) {
        if (this.muted || !ctx || ctx.state !== 'running') return;
        const r = resolve(name);
        if (!r || !r.loop) return;
        let l = this.loops.get(name);
        if (!l) {
            const e = ready.get(r.url);
            if (!e) { load(r.url).catch(() => { }); return; }
            const src = ctx.createBufferSource(), g = ctx.createGain();
            src.buffer = e.buf; src.loop = true; src.loopStart = 0.2; src.loopEnd = 0.2 + r.loop;
            g.gain.value = 0;
            src.connect(g); g.connect(fxBus);
            src.start();
            l = { src, g, seen: 0 };
            this.loops.set(name, l);
            log('loop', name, r.vol * vol);
        }
        l.seen = performance.now();
        l.g.gain.setTargetAtTime(r.vol * vol, ctx.currentTime, 0.08);
        l.src.playbackRate.setTargetAtTime(r.rate * rate, ctx.currentTime, 0.08);
    }

    /** Framework, once per frame: ends the loops nobody asked for. */
    update() {
        const now = performance.now();
        for (const [name, l] of this.loops) if (this.muted || now - l.seen > 150) this.end(name, l);
    }

    end(name, l) {
        this.loops.delete(name);
        try {
            l.g.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
            l.src.stop(ctx.currentTime + 0.4);
            l.src.onended = () => l.g.disconnect();
        } catch (e) { /* already stopped */ }
    }

    setMuted(on) {
        this.muted = on;
        if (!on) return;
        for (const h of this.waiting) h.stop();
        this.waiting.clear();
        this.update();
    }
}

// ---------------------------------------------------------------------------------------- music

/**
 * The song of a duel and where it starts, from the duel's seed: random, but the same on both phones,
 * so two players who hear each other over a call never hear two different songs.
 * at = 0 .. 0.5: the starting point as a part of the song's length.
 */
export function pickSong(seed) {
    let h = (Number(seed) >>> 0) ^ 0x9e3779b9;
    const next = () => {
        h = (h + 0x6d2b79f5) >>> 0;
        let t = Math.imul(h ^ (h >>> 15), 1 | h);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return { song: SONGS[Math.floor(next() * SONGS.length)], at: next() * 0.5 };
}

const songUrl = (song) => `/music/${song}.mp3`;

/** Downloads a duel's song; an earlier song is dropped, because a decoded song takes a lot of memory. */
export function preloadMusic(song) {
    if (!primeAudio() || muted) return;
    for (const s of SONGS) if (s !== song) { buffers.delete(songUrl(s)); ready.delete(songUrl(s)); }
    load(songUrl(song)).catch(() => { });
}

/**
 * Fades the song in and loops it.
 * @param {string} song
 * @param {number} at             starting point, 0..0.5 of the song
 * @param {() => number} seconds  how long the music has been going (game time), keeps both phones together
 */
export function startMusic(song, at, seconds) {
    stopMusic();
    if (!primeAudio()) return;
    music = { song, at, seconds, src: null, gain: null };
    if (!muted) beginMusic(music);
}

function beginMusic(m) {
    preloadMusic(m.song);
    load(songUrl(m.song)).then(() => { if (music === m && !m.src) startSource(m, MUSIC_FADE_IN); }).catch(() => { });
}

function startSource(m, fade) {
    const e = ready.get(songUrl(m.song));
    if (!e || !ctx || document.hidden) return;
    endSource(m, 0.1);
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = e.buf; src.loop = true;
    const d = e.buf.duration, pos = (m.at * d + Math.max(0, m.seconds())) % d, t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + fade);
    src.connect(g); g.connect(musicBus);
    src.start(t, pos);
    m.src = src; m.gain = g;
    log('music', `${m.song} at ${pos.toFixed(1)} of ${d.toFixed(1)} s`, MUSIC);
}

function endSource(m, fade) {
    const { src, gain } = m;
    if (!src) return;
    m.src = m.gain = null;
    try {
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setTargetAtTime(0, t, fade / 4);
        src.stop(t + fade * 1.5);
        src.onended = () => gain.disconnect();
    } catch (e) { /* already stopped */ }
}

export function stopMusic(fade = MUSIC_FADE_OUT) {
    const m = music;
    music = null;
    if (m) { endSource(m, fade); log('music stop', m.song, 0); }
}

/** What sounds right now, for debugging and tests. */
export function audioState() {
    return {
        state: ctx && ctx.state, muted, master: master ? master.gain.value : null, loaded: ready.size,
        music: music && { song: music.song, playing: !!music.src, fade: music.gain ? music.gain.gain.value : 0 }
    };
}
