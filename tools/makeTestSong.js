// Generates the Piano Tiles test song: Beethoven, Fuer Elise (opening A section, public domain),
// repeated to about 52 s. Writes a MIDI file (track "Melody" + a left-hand "Bass" track) and an MP3
// synthesised from the SAME note list, so the two line up exactly (offsetMs 0). Also adds / updates
// the entry in songs.json. Needs ffmpeg on PATH.   Run: node tools/makeTestSong.js

import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'shared/minigameFiles/pianoTiles');
const SONG_ID = 'fur-elise-test';
const SAMPLE_RATE = 44100;
const BPM = 120;
const PPQ = 480;
const U = 0.125;           // one sixteenth note in seconds at 120 bpm
const REPEATS = 8;

// pitches
const [A2, E2, B2, E3, G3s, A3] = [45, 40, 47, 52, 56, 57];
const [C4, E4, G4s, A4, B4, C5, D5, D5s, E5] = [60, 64, 68, 69, 71, 72, 74, 75, 76];

// melody in sixteenths: [midi, length]
const PICKUP = [[E5, 1], [D5s, 1], [E5, 1], [D5s, 1], [E5, 1], [B4, 1], [D5, 1], [C5, 1]];
const BAR_A = [[A4, 3], [C4, 1], [E4, 1], [A4, 1]];
const BAR_B = [[B4, 3], [E4, 1], [G4s, 1], [B4, 1]];
const BAR_C = [[C5, 3], [E4, 1], [E5, 1], [D5s, 1]];
const BAR_D = [[E5, 1], [D5s, 1], [E5, 1], [B4, 1], [D5, 1], [C5, 1]];
const BAR_E = [[B4, 3], [E4, 1], [C5, 1], [B4, 1]];
const BAR_END = [[A4, 6]];
const MELODY_BARS = [PICKUP, BAR_A, BAR_B, BAR_C, BAR_D, BAR_A, BAR_E, BAR_END];
const BASS_AM = [A2, E3, A3];
const BASS_E = [E2, B2, G3s];
// bass per bar: the pickup has none
const BASS_BARS = [null, BASS_AM, BASS_E, BASS_AM, BASS_AM, BASS_AM, BASS_E, BASS_AM];

function buildNotes() {
    const melody = [], bass = [];
    let t = 0;               // in sixteenths
    for (let rep = 0; rep < REPEATS; rep++) {
        for (let b = 0; b < MELODY_BARS.length; b++) {
            const bar = MELODY_BARS[b];
            let pos = t;
            for (const [midi, len] of bar) {
                melody.push({ midi, time: pos * U, duration: len * U * (len >= 3 ? 0.97 : 0.88), velocity: 0.8 });
                pos += len;
            }
            const barLen = bar.reduce((s, n) => s + n[1], 0);
            if (BASS_BARS[b]) {
                BASS_BARS[b].forEach((midi, k) => bass.push({ midi, time: (t + k * 2) * U, duration: 2 * U * 0.95, velocity: 0.55 }));
            }
            t += barLen;
        }
        t += 2;              // short rest between repeats
    }
    return { melody, bass, endSec: t * U };
}

function synth(notes, totalSec) {
    const n = Math.ceil((totalSec + 1.2) * SAMPLE_RATE);
    const buf = new Float32Array(n);
    const harmonics = [1, 0.45, 0.25, 0.12, 0.06];
    for (const note of notes) {
        const f = 440 * Math.pow(2, (note.midi - 69) / 12);
        const start = Math.floor(note.time * SAMPLE_RATE);
        const len = Math.floor((note.duration + 0.45) * SAMPLE_RATE);
        const amp = 0.3 * note.velocity;
        for (let i = 0; i < len && start + i < n; i++) {
            const t = i / SAMPLE_RATE;
            const attack = Math.min(1, t / 0.004);
            const release = t > note.duration ? Math.exp(-(t - note.duration) / 0.07) : 1;
            let s = 0;
            for (let h = 0; h < harmonics.length; h++) {
                const decay = Math.exp(-t / (0.55 / (1 + h * 0.6)));
                s += harmonics[h] * decay * Math.sin(2 * Math.PI * f * (h + 1) * t);
            }
            buf[start + i] += amp * attack * release * s;
        }
    }
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(buf[i]));
    const g = peak > 0 ? 0.85 / peak : 1;
    for (let i = 0; i < n; i++) buf[i] *= g;
    return buf;
}

function wavBytes(samples) {
    const data = Buffer.alloc(44 + samples.length * 2);
    data.write('RIFF', 0); data.writeUInt32LE(36 + samples.length * 2, 4); data.write('WAVE', 8);
    data.write('fmt ', 12); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22);
    data.writeUInt32LE(SAMPLE_RATE, 24); data.writeUInt32LE(SAMPLE_RATE * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34);
    data.write('data', 36); data.writeUInt32LE(samples.length * 2, 40);
    for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
    return data;
}

function run(cmd, args) {
    return new Promise((resolve, reject) => {
        execFile(cmd, args, (err, _out, stderr) => (err ? reject(new Error(`${cmd} failed: ${err.message}\n${stderr}`)) : resolve()));
    });
}

const mod = await import('@tonejs/midi');
const Midi = mod.Midi || (mod.default && mod.default.Midi);

const { melody, bass, endSec } = buildNotes();
fs.mkdirSync(OUT_DIR, { recursive: true });

// MIDI
const midi = new Midi();
midi.header.tempos.push({ bpm: BPM, ticks: 0 });
midi.header.update();
const mt = midi.addTrack(); mt.name = 'Melody';
for (const n of melody) mt.addNote(n);
const bt = midi.addTrack(); bt.name = 'Bass';
for (const n of bass) bt.addNote(n);
fs.writeFileSync(path.join(OUT_DIR, "fur-elise-test.mid"), Buffer.from(midi.toArray()));

// MP3 from the same notes
const wavPath = path.join(os.tmpdir(), `${SONG_ID}-${process.pid}.wav`);
fs.writeFileSync(wavPath, wavBytes(synth([...melody, ...bass], endSec)));
try {
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', wavPath, '-codec:a', 'libmp3lame', '-b:a', '128k', path.join(OUT_DIR, 'fur-elise-test.mp3')]);
} finally {
    fs.rmSync(wavPath, { force: true });
}

// songs.json: update our entry, keep any songs the user added
const jsonPath = path.join(OUT_DIR, 'songs.json');
let doc = { songs: [] };
try { doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8')); } catch (e) { /* new file */ }
if (!Array.isArray(doc.songs)) doc.songs = [];
const entry = {
    id: SONG_ID, title: 'Für Elise (test song)', composer: 'Beethoven',
    mp3: 'fur-elise-test.mp3', mid: 'fur-elise-test.mid',
    melodyTrack: 'Melody', offsetMs: 0, startAtMs: 0,
    lengthMs: Math.min(75000, Math.ceil(endSec * 1000) + 500)
};
const at = doc.songs.findIndex(s => s && s.id === SONG_ID);
if (at >= 0) doc.songs[at] = entry; else doc.songs.push(entry);
fs.writeFileSync(jsonPath, JSON.stringify(doc, null, 2) + '\n');
console.log(`Wrote ${SONG_ID}: ${melody.length} melody notes, ${bass.length} bass notes, ${endSec.toFixed(1)} s`);
