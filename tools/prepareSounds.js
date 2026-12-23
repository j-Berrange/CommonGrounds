// Makes the sound files the game downloads from the original recordings. The originals are only read.
//
//   node tools/prepareSounds.js "<folder>"      <folder>/*.mp3|wav and <folder>/music/*.mp3
//
// Effects: silence at the start and end removed, mono, all about equally loud -> client/sounds/
//          (effects marked `original` in sounds.js are left alone: client/sounds/ has their only copy)
// Loops:   the end is blended into the start, so they repeat without a click
// Songs:   mono, 64 kbit/s, equally loud -> client/music/   (duel songs only; the menu songs there are left alone)
// Needs ffmpeg on PATH. Names, lengths and loops: client/scripts/audio/sounds.js

import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SOUNDS, SONGS } from '../client/scripts/audio/sounds.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SR = 44100;
const LOUD = 0.14;              // RMS of the loudest 100 ms
const PEAK = 0.89;
const src = process.argv[2];
if (!src || !fs.existsSync(src)) {
    console.error('Usage: node tools/prepareSounds.js "<folder with the original sounds>"');
    process.exit(1);
}

const find = (dir, name) => ['.wav', '.mp3', '.m4a'].map(e => path.join(dir, name + e)).find(f => fs.existsSync(f));

function decode(file) {
    const raw = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
    return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
}

function encode(samples, out) {
    execFileSync('ffmpeg', ['-nostdin', '-y', '-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-codec:a', 'libmp3lame', '-b:a', '96k', '-map_metadata', '-1', out],
        { input: Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength) });
}

const peakOf = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** From the first loud sample (-20 dB) to the last audible one (-42 dB), with tiny fades. */
function trim(a, max, start = 0.1) {
    const peak = peakOf(a);
    let s = 0, e = a.length - 1;
    while (s < e && Math.abs(a[s]) < peak * start) s++;
    while (e > s && Math.abs(a[e]) < peak * 0.008) e--;
    s = Math.max(0, s - Math.round(SR * 0.004));
    e = Math.min(a.length, e + 1);
    const cut = max && (e - s) / SR > max;
    if (cut) e = s + Math.round(max * SR);
    const out = a.slice(s, e);
    const fi = Math.min(out.length, Math.round(SR * 0.002)), fo = Math.min(out.length, Math.round(cut ? out.length * 0.35 : SR * 0.02));
    for (let i = 0; i < fi; i++) out[i] *= i / fi;
    for (let i = 0; i < fo; i++) out[out.length - 1 - i] *= i / fo;
    return out;
}

/** len seconds that repeat seamlessly, plus 0.6 s more of the same, so the player can loop inside the file. */
function makeLoop(a, len) {
    const n = Math.round(len * SR), x = Math.min(Math.round(0.4 * SR), a.length - n);
    if (x <= 0) throw new Error('recording is shorter than its loop');
    const L = a.slice(0, n);
    for (let i = 0; i < x; i++) {
        const k = i / x;
        L[i] = a[i] * Math.sqrt(k) + a[n + i] * Math.sqrt(1 - k);
    }
    const out = new Float32Array(n + Math.round(0.6 * SR));
    for (let i = 0; i < out.length; i++) out[i] = L[i % n];
    return out;
}

function level(a) {
    // bass counts less: phone speakers hardly play it
    const hp = new Float32Array(a.length), k = Math.exp(-2 * Math.PI * 180 / SR);
    for (let i = 1; i < a.length; i++) hp[i] = k * (hp[i - 1] + a[i] - a[i - 1]);
    const w = Math.min(a.length, Math.round(SR * 0.1));
    let sum = 0, best = 0;
    for (let i = 0; i < a.length; i++) {
        sum += hp[i] * hp[i];
        if (i >= w) sum -= hp[i - w] * hp[i - w];
        if (i >= w - 1) best = Math.max(best, sum / w);
    }
    const g = Math.min(LOUD / Math.sqrt(best || 1e-9), PEAK / (peakOf(a) || 1));
    return a.map(v => v * g);
}

const outS = path.join(ROOT, 'client', 'sounds'), outM = path.join(ROOT, 'client', 'music');
fs.mkdirSync(outS, { recursive: true });
fs.mkdirSync(outM, { recursive: true });
let bytes = 0, missing = 0;
const done = (f, info) => { const s = fs.statSync(f).size; bytes += s; console.log(path.basename(f).padEnd(22), info.padEnd(10), `${(s / 1024).toFixed(0)} KB`); };

for (const [name, o] of Object.entries(SOUNDS)) {
    if (o.original) continue;
    const file = find(src, name);
    if (!file) { console.warn(`MISSING ${name}`); missing++; continue; }
    const a = level(o.loop ? makeLoop(decode(file), o.loop) : trim(decode(file), o.max, o.start));
    const out = path.join(outS, `${name}.mp3`);
    encode(a, out);
    done(out, `${(a.length / SR).toFixed(2)} s`);
}
for (const f of fs.readdirSync(src)) {
    const name = path.parse(f).name;
    if (/\.(mp3|wav|m4a)$/i.test(f) && !SOUNDS[name]) console.warn(`not in sounds.js, skipped: ${f}`);
}
for (const name of SONGS) {
    const file = find(path.join(src, 'music'), name);
    if (!file) { console.warn(`MISSING music/${name}`); missing++; continue; }
    const out = path.join(outM, `${name}.mp3`);
    const cut = 'silenceremove=start_periods=1:start_threshold=-50dB';
    execFileSync('ffmpeg', ['-nostdin', '-y', '-v', 'error', '-i', file, '-vn', '-map_metadata', '-1', '-af',
        `${cut},areverse,${cut},areverse,loudnorm=I=-18:TP=-2:LRA=7`, '-ac', '1', '-ar', String(SR), '-codec:a', 'libmp3lame', '-b:a', '64k', out]);
    done(out, 'song');
}
console.log(`total ${(bytes / 1024 / 1024).toFixed(2)} MB${missing ? `, ${missing} missing` : ''}`);
process.exit(missing ? 1 : 0);
