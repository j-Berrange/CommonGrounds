// Small 2D vector and collision helpers for minigames. Plain objects { x, y }.

export const clamp = (v, min, max) => (v < min ? min : v > max ? max : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const len = (x, y) => Math.hypot(x, y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (a, s) => ({ x: a.x * s, y: a.y * s });

export function normalize(v) {
    const l = Math.hypot(v.x, v.y);
    return l > 1e-9 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
}

/** Rotates a vector by `a` radians. */
export function rotate(v, a) {
    const c = Math.cos(a), s = Math.sin(a);
    return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

/** Moves `cur` toward `target` by at most `maxStep`. */
export function approach(cur, target, maxStep) {
    const dx = target.x - cur.x, dy = target.y - cur.y;
    const d = Math.hypot(dx, dy);
    if (d <= maxStep || d < 1e-9) return { x: target.x, y: target.y };
    return { x: cur.x + dx / d * maxStep, y: cur.y + dy / d * maxStep };
}

export function circleCircle(a, ar, b, br) {
    return dist(a, b) < ar + br;
}

/** Circle vs axis-aligned rectangle { x, y, w, h } (x, y = top-left). */
export function circleRect(c, r, rect) {
    const nx = clamp(c.x, rect.x, rect.x + rect.w);
    const ny = clamp(c.y, rect.y, rect.y + rect.h);
    return (c.x - nx) ** 2 + (c.y - ny) ** 2 < r * r;
}

/** Closest point on segment ab to point p. */
export function closestOnSegment(p, a, b) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const l2 = abx * abx + aby * aby;
    const t = l2 > 0 ? clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / l2, 0, 1) : 0;
    return { x: a.x + abx * t, y: a.y + aby * t };
}

/** Does segment p1-p2 cross segment p3-p4? */
export function segmentsCross(p1, p2, p3, p4) {
    const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
    if (Math.abs(d) < 1e-12) return false;
    const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
    const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}
