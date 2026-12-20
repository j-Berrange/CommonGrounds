// Motion rules (section 4.2), all through the Web Animations API:
//  - only three easings (EASE below), no linear except progress bars and game loops
//  - sequential steps overlap by 200 ms: start(n) = start(n-1) + duration(n-1) - 200
//  - interruptible: a new animation on a moving element commits where it is and goes on from there
//  - prefers-reduced-motion: everything jumps to its end state

export const EASE = Object.freeze({
    out: 'cubic-bezier(.16, 1, .3, 1)',        // --ease-out-expo: arriving, settling (default)
    inOut: 'cubic-bezier(.65, 0, .35, 1)',     // --ease-in-out-cubic: travelling
    in: 'cubic-bezier(.7, 0, .84, 0)'          // --ease-in-expo: leaving the screen
});

const reduceQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
export const reducedMotion = () => !!(reduceQuery && reduceQuery.matches);

/** Stops every script animation on `el`, keeping the element exactly where it is now. */
export function interrupt(el) {
    if (!el || !el.getAnimations) return;
    for (const a of el.getAnimations()) {
        if (a.constructor !== Animation) continue;      // leave CSS animations/transitions alone
        try { a.commitStyles(); } catch (e) { /* element not rendered */ }
        a.cancel();
    }
}

/**
 * steps: [{ el, keyframes, duration, easing, offset?, onStart?, onEnd? }]  or a nested array for steps that run together.
 * Each step (or group) starts 200 ms before the previous one ends. Never waits for animationend.
 * Keyframes may list only the end state: the start is then taken from wherever the element is,
 * which is what makes overlapping steps on the same element continuous.
 * Returns a Promise that resolves when the last step finishes. Respects prefers-reduced-motion.
 */
export function flow(steps, overlap = 200) {
    const reduce = reducedMotion();
    const groups = steps.filter(Boolean).map(s => (Array.isArray(s) ? s.filter(Boolean) : [s])).filter(g => g.length);
    const els = new Set();
    for (const g of groups) for (const s of g) if (s.interrupt !== false) els.add(s.el);
    els.forEach(interrupt);

    const anims = [];
    let t = 0;
    for (const g of groups) {
        let groupLen = 0;
        for (const s of g) {
            const offset = s.offset || 0;
            const a = s.el.animate(s.keyframes, {
                duration: reduce ? 0 : s.duration,
                delay: reduce ? 0 : t + offset,
                easing: s.easing || EASE.out,
                fill: 'forwards'
            });
            anims.push(a);
            groupLen = Math.max(groupLen, offset + s.duration);
            if (s.onStart) {
                if (reduce) s.onStart(); else setTimeout(s.onStart, t + offset);
            }
            a.finished.then(() => {
                try { a.commitStyles(); } catch (e) { /* not rendered */ }
                a.cancel();
                if (s.onEnd) s.onEnd();
            }).catch(() => { /* cancelled by an interrupt: onEnd does not run */ });
        }
        t += Math.max(0, groupLen - overlap);
    }
    return Promise.all(anims.map(a => a.finished.catch(() => null))).then(() => undefined);
}

/** Total time of a flow, for code that must know when a step will be "within 200 ms of finishing". */
export function flowLength(durations, overlap = 200) {
    if (reducedMotion() || !durations.length) return 0;
    let t = 0;
    durations.forEach((d, i) => { t += i === durations.length - 1 ? d : Math.max(0, d - overlap); });
    return t;
}

/** Fade + rise in. */
export function enter(el, { y = 12, scale = 1, duration = 320 } = {}) {
    return flow([{ el, keyframes: [{ opacity: 0, transform: `translateY(${y}px) scale(${scale})` }, { opacity: 1, transform: 'none' }], duration, easing: EASE.out }]);
}

/** Fade + drop out. */
export function leave(el, { y = 12, scale = 1, duration = 260 } = {}) {
    return flow([{ el, keyframes: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${y}px) scale(${scale})` }], duration, easing: EASE.in }]);
}

export const wait = (ms) => new Promise(r => setTimeout(r, reducedMotion() ? 0 : ms));
