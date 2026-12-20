// Loads and validates shared/packs.json, and reloads it when the file changes on disk (section 6).
// Read-only: nothing in the app writes this file.

import fs from 'fs';
import path from 'path';
import { normalizePacks } from '../shared/deck.js';

let current = [];
let loadError = null;
const listeners = new Set();

export function getPacks() { return current; }
export function getPacksError() { return loadError; }
export function onPacksChanged(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function load(file) {
    let raw;
    try {
        raw = fs.readFileSync(file, 'utf8');
    } catch (err) {
        current = [];
        loadError = `packs.json not found at ${file}`;
        console.error(`[packs] ${loadError}. The server runs without card packs.`);
        return;
    }
    let json;
    try {
        json = JSON.parse(raw);
    } catch (err) {
        // keep the last good packs while someone is halfway through saving the file
        loadError = `packs.json is not valid JSON: ${err.message}`;
        console.error(`[packs] ${loadError}${current.length ? ' (keeping the previous packs)' : ''}`);
        return;
    }
    const { packs, warnings } = normalizePacks(json);
    for (const w of warnings) console.warn(`[packs] ${w}`);
    current = packs;
    loadError = packs.length ? null : 'packs.json has no usable packs';
    const cards = packs.reduce((n, p) => n + p.cards.length, 0);
    console.log(`[packs] loaded ${packs.length} packs, ${cards} cards`);
    for (const fn of listeners) { try { fn(current); } catch (e) { console.error(e); } }
}

/** Loads the file now and watches its folder (editors often replace the file, so watch the dir). */
export function startPacks(file) {
    load(file);
    let timer = null;
    const dir = path.dirname(file);
    const base = path.basename(file);
    try {
        fs.watch(dir, (event, name) => {
            if (name && name !== base) return;
            clearTimeout(timer);
            timer = setTimeout(() => load(file), 500);
        });
    } catch (err) {
        console.error(`[packs] cannot watch ${dir}: ${err.message}`);
    }
}
