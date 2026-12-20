// Pack normalising and deck logic (sections 6.2 and 7).
// Used by single player in the browser AND by rooms on the server, so both follow one set of rules.

const OTHER_CATEGORY = 'Other packs';

export function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'pack';
}

export function validColor(c) {
    return (typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim())) ? c.trim() : null;
}

/** Fisher–Yates, in place. Math.random is fine for cards (section 7). */
export function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
}

/** 1, 2, 3, "2", "level 3", "L1" -> that number. Anything else -> 0 (= every level). */
export function parseLevel(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'number') return (v === 1 || v === 2 || v === 3) ? v : 0;
    const m = String(v).match(/[123]/);
    return m ? Number(m[0]) : 0;
}

function cardText(c) {
    if (typeof c === 'string') return c;
    if (c && typeof c === 'object') return c.text || c.question || c.prompt || c.card || c.content || '';
    return '';
}

function cardIsWild(c) {
    return !!(c && typeof c === 'object' && (c.wild === true || /wild/i.test(String(c.type || ''))));
}

/** `[#hex](word)` -> `word`; a trailing `<Show name>` -> ` (Show name)`. */
export function cleanDeckText(t) {
    return String(t)
        .replace(/\[#[0-9a-fA-F]{3,6}\]\(([^)]*)\)/g, '$1')
        .replace(/\s*<([^<>]+)>\s*$/, ' ($1)');
}

/** Deck format level rule: "final" -> 3, "level N" -> N, else min(i+1,3) with several groups, else 0. */
function deckLevel(levelName, idx, groupCount) {
    const n = String(levelName || '');
    if (/final/i.test(n)) return 3;
    const m = n.match(/level\s*([123])/i);
    if (m) return Number(m[1]);
    return groupCount > 1 ? Math.min(idx + 1, 3) : 0;
}

/**
 * Turns one raw pack (deck format or app format) into
 * { id, name, description, category, color, core, cards:[{id,text,level,wild}] }.
 * Throws an Error with a readable message when the pack is unusable.
 */
export function normalizePack(raw, fallbackName = 'Pack') {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('a pack must be a JSON object');
    const deckFormat = Array.isArray(raw.questions);
    const name = String(raw.short_name || raw.name || raw.title || fallbackName)
        .replace(/\s+/g, ' ').trim().slice(0, 60) || fallbackName;

    const cards = [];
    const push = (text, level, wild) => {
        let t = String(text).replace(/\s+/g, ' ').trim();
        if (/^wild\s*card\b/i.test(t)) { wild = true; t = t.replace(/^wild\s*card\s*[:\-–]?\s*/i, ''); }
        t = t.slice(0, 500);
        if (t) cards.push({ text: t, level, wild: !!wild });
    };

    if (deckFormat) {
        const names = Array.isArray(raw.levels) ? raw.levels : [];
        // a flat array of strings counts as one group
        const groups = raw.questions.length && !Array.isArray(raw.questions[0]) ? [raw.questions] : raw.questions;
        const realGroups = groups.filter((g, i) => !/final/i.test(String(names[i] || ''))).length;
        groups.forEach((g, i) => {
            if (!Array.isArray(g)) return;
            const L = deckLevel(names[i], i, realGroups);
            for (const q of g) push(cleanDeckText(cardText(q)), L, cardIsWild(q));
        });
    } else if (Array.isArray(raw.cards)) {
        for (const c of raw.cards) {
            const lvl = (c && typeof c === 'object') ? parseLevel(c.level != null ? c.level : c.lvl) : 0;
            push(cardText(c), lvl, cardIsWild(c));
        }
    }

    if (!cards.length) throw new Error(`"${name}" has no cards`);

    let description = String(raw.description || '').replace(/\s+/g, ' ').trim();
    if (!description && raw.players) description = `${String(raw.players).trim()} players`;
    const category = String(raw.category || '').replace(/\s+/g, ' ').trim().slice(0, 40) || OTHER_CATEGORY;
    const id = slug(raw.id || name);

    return {
        id,
        name,
        description: description.slice(0, 200),
        category,
        color: validColor(raw.color),
        core: raw.core === true,
        cards: cards.map((c, i) => ({ id: `${id}#${i}`, ...c }))
    };
}

/**
 * Parses the whole packs.json value: { packs:[...] } or a bare array.
 * Returns { packs, warnings }. A broken pack is skipped with a warning; the rest still load.
 */
export function normalizePacks(json) {
    const warnings = [];
    let list = null;
    if (Array.isArray(json)) list = json;
    else if (json && typeof json === 'object' && Array.isArray(json.packs)) list = json.packs;
    if (!list) return { packs: [], warnings: ['packs.json must be an array of packs or { "packs": [...] }'] };

    const packs = [];
    const used = new Set();
    list.forEach((raw, i) => {
        let pack;
        try {
            pack = normalizePack(raw, `Pack ${i + 1}`);
        } catch (err) {
            const label = raw && typeof raw === 'object' ? (raw.short_name || raw.name || raw.id || '?') : '?';
            warnings.push(`pack #${i} (${label}) skipped: ${err.message}`);
            return;
        }
        if (used.has(pack.id)) {
            let n = 2;
            while (used.has(`${pack.id}-${n}`)) n++;
            const newId = `${pack.id}-${n}`;
            warnings.push(`pack #${i} (${pack.name}): duplicate id "${pack.id}", renamed to "${newId}"`);
            pack.id = newId;
            pack.cards = pack.cards.map((c, k) => ({ ...c, id: `${newId}#${k}` }));
        }
        used.add(pack.id);
        packs.push(pack);
    });
    return { packs, warnings };
}

/**
 * The draw pile for levels 1–3 over a set of active packs.
 * One Deck per single-player game, and exactly one per room on the server.
 */
export class Deck {
    constructor(packs = [], activeIds = []) {
        this.packs = packs;
        this.cardById = new Map();   // id -> { card, pack }
        for (const p of packs) for (const c of p.cards) this.cardById.set(c.id, { card: c, pack: p });
        this.active = new Set();
        this.drawn = new Set();
        this.deck = { 1: [], 2: [], 3: [] };
        this.setActive(activeIds);
    }

    /** Switches packs; rebuilds the piles and keeps drawn cards drawn. */
    setActive(ids) {
        const known = new Set(this.packs.map(p => p.id));
        this.active = new Set((ids || []).filter(id => known.has(id)));
        this.rebuild();
    }

    activeIds() { return [...this.active]; }

    poolFor(L) {
        const ids = [];
        for (const p of this.packs) {
            if (!this.active.has(p.id)) continue;
            for (const c of p.cards) if (c.level === L || c.level === 0) ids.push(c.id);
        }
        return ids;
    }

    remaining(L) {
        return this.deck[L].filter(id => !this.drawn.has(id)).length;
    }

    rebuild() {
        for (const L of [1, 2, 3]) this.deck[L] = shuffle(this.poolFor(L).filter(id => !this.drawn.has(id)));
    }

    reshuffle(L) {
        const pool = this.poolFor(L);
        for (const id of pool) this.drawn.delete(id);
        this.deck[L] = shuffle(pool);
    }

    counts() {
        const out = {};
        for (const L of [1, 2, 3]) out[L] = { left: this.remaining(L), total: this.poolFor(L).length };
        return out;
    }

    /**
     * Pulls one card from level L.
     * Returns { ok: true, card, reshuffled } or { ok: false, error: 'noActivePacks' | 'levelEmpty' }.
     * `card` is the client copy: { id, text, level, wild, packName, packColor }, with level = L.
     */
    pull(L) {
        if (![1, 2, 3].includes(L)) return { ok: false, error: 'levelEmpty' };
        if (this.active.size === 0) return { ok: false, error: 'noActivePacks' };
        if (this.poolFor(L).length === 0) return { ok: false, error: 'levelEmpty' };
        let reshuffled = false;
        if (this.remaining(L) === 0) { this.reshuffle(L); reshuffled = true; }
        let id;
        do { id = this.deck[L].pop(); } while (id !== undefined && this.drawn.has(id));
        if (id === undefined) return { ok: false, error: 'levelEmpty' };
        this.drawn.add(id);
        return { ok: true, card: this.cardCopy(id, L), reshuffled };
    }

    cardCopy(id, level) {
        const entry = this.cardById.get(id);
        if (!entry) return null;
        const { card, pack } = entry;
        return {
            id: card.id,
            text: card.text,
            level: level || card.level || 1,
            wild: card.wild,
            packName: pack.name,
            packColor: pack.color
        };
    }
}
