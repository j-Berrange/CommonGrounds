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
