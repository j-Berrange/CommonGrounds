// localStorage / sessionStorage / cookie access that never throws (storage may be blocked).
// If saving fails the app keeps working in memory and shows one toast.

import { toast } from './ui/toast.js';

const memory = new Map();
let warned = false;

function warnOnce() {
    if (warned) return;
    warned = true;
    toast('Your browser blocks saving. Settings last until you close this tab.', 'info');
}

function store(kind) {
    try { return kind === 'session' ? window.sessionStorage : window.localStorage; } catch (e) { return null; }
}

export function load(key, fallback, kind = 'local') {
    const mk = `${kind}:${key}`;
    try {
        const s = store(kind);
        const raw = s ? s.getItem(key) : null;
        if (raw !== null) return JSON.parse(raw);
    } catch (e) { /* blocked or broken JSON */ }
    return memory.has(mk) ? memory.get(mk) : fallback;
}

export function save(key, value, kind = 'local') {
    memory.set(`${kind}:${key}`, value);
    try {
        const s = store(kind);
        if (!s) throw new Error('no storage');
        s.setItem(key, JSON.stringify(value));
    } catch (e) { warnOnce(); }
}

export function remove(key, kind = 'local') {
    memory.delete(`${kind}:${key}`);
    try { const s = store(kind); if (s) s.removeItem(key); } catch (e) { /* ignore */ }
}

export function getCookie(name) {
    try {
        for (const part of document.cookie.split(';')) {
            const [k, ...v] = part.trim().split('=');
            if (k === name) return decodeURIComponent(v.join('='));
        }
    } catch (e) { /* blocked */ }
    return memory.get(`cookie:${name}`) ?? null;
}

export function setCookie(name, value) {
    memory.set(`cookie:${name}`, value);
    try {
        document.cookie = `${name}=${encodeURIComponent(value)}; max-age=31536000; path=/; SameSite=Lax`;
        if (getCookieRaw(name) === null) throw new Error('cookie blocked');
    } catch (e) { warnOnce(); }
}

function getCookieRaw(name) {
    try {
        for (const part of document.cookie.split(';')) {
            const [k] = part.trim().split('=');
            if (k === name) return true;
        }
    } catch (e) { /* blocked */ }
    return null;
}
