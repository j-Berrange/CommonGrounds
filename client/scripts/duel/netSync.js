// Snapshot buffer + interpolation for realtime duels (12.1). Generic: it blends the numbers under
// the top-level keys a game lists in meta.interpolate, and copies everything else from the older
// snapshot. Knows no game by name.

const KEEP = 40;

function blend(a, b, t) {
    if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((v, i) => blend(v, b[i], t));
    if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
        const out = {};
        for (const k of Object.keys(a)) out[k] = k in b ? blend(a[k], b[k], t) : a[k];
        return out;
    }
    return a;
}

export class NetSync {
    constructor(meta) {
        this.keys = Array.isArray(meta.interpolate) ? meta.interpolate : [];
        this.buf = [];        // [{ t, s }] sorted by game time t
    }

    push(t, s) {
        const last = this.buf[this.buf.length - 1];
        if (last && t < last.t) this.buf = this.buf.filter(x => x.t <= t);   // time went back (round reset / resume)
        this.buf.push({ t, s });
        if (this.buf.length > KEEP) this.buf.shift();
    }

    latest() { return this.buf.length ? this.buf[this.buf.length - 1].s : null; }

    /** Snapshot as it was at game time `at` (blended between the two snapshots around it). */
    sample(at) {
        const n = this.buf.length;
        if (!n) return { snap: null, alpha: 1 };
        if (n === 1 || at >= this.buf[n - 1].t) return { snap: this.buf[n - 1].s, alpha: 1 };
        if (at <= this.buf[0].t) return { snap: this.buf[0].s, alpha: 0 };
        let i = n - 2;
        while (i > 0 && this.buf[i].t > at) i--;
        const A = this.buf[i], B = this.buf[i + 1];
        const alpha = B.t > A.t ? (at - A.t) / (B.t - A.t) : 1;
        if (!this.keys.length) return { snap: A.s, alpha };
        const out = { ...A.s };
        for (const k of this.keys) if (k in A.s && k in B.s) out[k] = blend(A.s[k], B.s[k], alpha);
        return { snap: out, alpha };
    }

    clear() { this.buf = []; }
}
