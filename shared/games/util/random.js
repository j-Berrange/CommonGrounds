// Seeded random numbers for minigames. Games must use this (this.rng), never Math.random,
// so the server and both clients can build the same world from the same seed.

/** mulberry32: small, fast, good enough for games. Returns a function giving floats in [0, 1). */
export function makeRng(seed) {
    let a = (Number(seed) >>> 0) || 0x9e3779b9;
    const rng = function () {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    /** float in [min, max) */
    rng.range = (min, max) => min + (max - min) * rng();
    /** integer in [min, max] (both inclusive) */
    rng.int = (min, max) => Math.floor(min + (max - min + 1) * rng());
    /** one element of an array */
    rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
    /** true with probability p */
    rng.chance = (p) => rng() < p;
    /** Fisher–Yates shuffle of a copy */
    rng.shuffle = (arr) => {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            const t = a[i]; a[i] = a[j]; a[j] = t;
        }
        return a;
    };
    return rng;
}

/** A random 32-bit seed. Only for the framework (server), never inside a game. */
export function randomSeed() {
    return (Math.random() * 4294967296) >>> 0;
}
