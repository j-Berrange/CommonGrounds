// Canvas drawing helpers for minigames (flat look: solid shapes, no textures).

export const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/** Rounded rectangle path + fill/stroke. */
export function roundRect(ctx, x, y, w, h, r, fill, stroke, lineWidth = 2) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
}

export function circle(ctx, x, y, r, fill, stroke, lineWidth = 2) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
}

/**
 * Draws text that always reads upright, even when the framework has rotated the arena 180°
 * for player 1 (view.flipped). Coordinates are canonical arena coordinates.
 */
export function text(ctx, view, str, x, y, { size = 32, weight = 800, color = '#141414', align = 'center', baseline = 'middle' } = {}) {
    ctx.save();
    ctx.translate(x, y);
    if (view && view.flipped) ctx.rotate(Math.PI);
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    ctx.fillText(String(str), 0, 0);
    ctx.restore();
}

/** Ease-out-expo, for small in-game flourishes (matches --ease-out-expo in spirit). */
export const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** Colours of a right and a wrong answer in the quiz games. */
export const GOOD = '#2fa66a', BAD = '#d64545';

/** Splits str into lines no wider than maxW in the current font. */
export function wrap(ctx, str, maxW) {
    const lines = [];
    let line = '';
    for (const word of str.split(' ')) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > maxW) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
}

/** The largest size (from max down to min) at which str fits in w and in maxLines lines. */
export function fitText(ctx, str, w, maxLines, max, min, weight) {
    for (let size = max; ; size -= 2) {
        ctx.font = `${weight} ${size}px ${FONT}`;
        const lines = wrap(ctx, str, w);
        if (size <= min || (lines.length <= maxLines && lines.every(l => ctx.measureText(l).width <= w))) return { size, lines };
    }
}

/** 12742 -> "12 742" (a space that never breaks a line). decimals: fixed number of them, else as they are. */
export function num(v, decimals) {
    const [whole, part] = (decimals === undefined ? String(v) : v.toFixed(decimals)).split('.');
    return whole.replace(/\B(?=(\d{3})+$)/g, '\u00a0') + (part ? `.${part}` : '');
}

/** A number with its unit: "330 m", "71%", "1 538°C". The unit 'year' gives a plain year. */
export function withUnit(v, unit, decimals) {
    if (unit === 'year') return String(v);
    return num(v, decimals) + (!unit ? '' : /^[%°]/.test(unit) ? unit : `\u00a0${unit}`);
}
