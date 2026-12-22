// Top-down sliding disc physics for the disc games (Shuffleboard, Closest to the Dot).
//
// A whole shot is simulated at once and returned as 60 Hz frames, so the server and both clients can
// each work it out from the same start and play it back. That only holds if every JS engine gets the
// same numbers: use + - * / and Math.sqrt only in here (never hypot, sin, pow, ...).

const SUB = 4;                          // substeps per 60 Hz frame
const H = 1 / 60 / SUB;                 // seconds
const MAX_FRAMES = 60 * 9;
const SHRINK_FRAMES = 16;               // a disc that falls off / is taken away shrinks for this long
const E_DISC = 0.94;                    // bounciness disc against disc

const r3 = (v) => Math.round(v * 1000) / 1000;

/**
 * @param {{p:number,x:number,y:number}[]} discs  discs at rest on the court (not the shot disc)
 * @param {{p:number,vx:number,vy:number}} shot   player and launch velocity (px/s) from court.spot
 * @param {object} court
 *   r         disc radius
 *   friction  px/s^2
 *   spot      [x, y] launch point
 *   box       [x0, y0, x1, y1]
 *   open      true: discs fall off the edges; false: they bounce off walls
 *   bounce    wall bounciness (closed courts)
 *   line      discs whose centre comes to rest below this y are taken away
 * @returns {{ ps:number[], frames:number[][][], final:{p,x,y}[], hits:{f,type,v}[] }}
 *   hits (for sounds only) = what happened in which frame: "disc" | "wall" | "fall", v = impact speed
 *   frames[f][i] = [x, y, scale] of disc i (the shot disc is the last one); scale 0 = gone
 */
export function simulateShot(discs, shot, court) {
    const { r, friction, spot, box, open, bounce = 0.75, line } = court;
    const list = discs.map(d => ({ p: d.p, x: d.x, y: d.y, vx: 0, vy: 0, out: 0 }));
    list.push({ p: shot.p, x: spot[0], y: spot[1], vx: shot.vx, vy: shot.vy, out: 0 });

    const frames = [], hits = [];
    const record = () => frames.push(list.map(d => [d.x, d.y, 1 - Math.min(1, d.out / SHRINK_FRAMES)]));
    record();

    const slow = friction * H;
    for (let f = 0; f < MAX_FRAMES; f++) {
        for (let s = 0; s < SUB; s++) {
            for (const d of list) {
                const v = Math.sqrt(d.vx * d.vx + d.vy * d.vy);
                if (v <= slow) { d.vx = 0; d.vy = 0; continue; }
                const k = (v - slow) / v;
                d.vx *= k; d.vy *= k;
                d.x += d.vx * H; d.y += d.vy * H;
                if (d.out) continue;
                if (open) {
                    if (d.x < box[0] || d.x > box[2] || d.y < box[1] || d.y > box[3]) { d.out = 1; hits.push({ f, type: 'fall', v: 0 }); }
                } else {
                    if (d.x < box[0] + r || d.x > box[2] - r) hits.push({ f, type: 'wall', v: Math.abs(d.vx) });
                    if (d.y < box[1] + r || d.y > box[3] - r) hits.push({ f, type: 'wall', v: Math.abs(d.vy) });
                    if (d.x < box[0] + r) { d.x = box[0] + r; if (d.vx < 0) d.vx *= -bounce; }
                    else if (d.x > box[2] - r) { d.x = box[2] - r; if (d.vx > 0) d.vx *= -bounce; }
                    if (d.y < box[1] + r) { d.y = box[1] + r; if (d.vy < 0) d.vy *= -bounce; }
                    else if (d.y > box[3] - r) { d.y = box[3] - r; if (d.vy > 0) d.vy *= -bounce; }
                }
            }
            for (let i = 0; i < list.length; i++) {
                for (let j = i + 1; j < list.length; j++) {
                    const v = collide(list[i], list[j], r);
                    if (v > 0) hits.push({ f, type: 'disc', v });
                }
            }
        }
        let busy = false;
        for (const d of list) {
            if (d.out && d.out < SHRINK_FRAMES) { d.out++; busy = true; }
            else if (!d.out && (d.vx !== 0 || d.vy !== 0)) busy = true;
        }
        record();
        if (!busy) break;
    }

    // everything lies still: discs behind the line are taken away
    const short = list.filter(d => !d.out && d.y > line);
    if (short.length) {
        for (let f = 0; f < SHRINK_FRAMES; f++) {
            for (const d of short) d.out++;
            record();
        }
    }
    const final = list.filter(d => !d.out).map(d => ({ p: d.p, x: r3(d.x), y: r3(d.y) }));
    return { ps: list.map(d => d.p), frames, final, hits };
}

/** Equal masses: push apart, then swap most of the speed along the line of contact. Returns the impact speed, 0 = none. */
function collide(a, b, r) {
    if (a.out || b.out) return 0;
    const dx = b.x - a.x, dy = b.y - a.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= 4 * r * r || d2 < 1e-9) return 0;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
    const push = (2 * r - d) / 2;
    a.x -= nx * push; a.y -= ny * push;
    b.x += nx * push; b.y += ny * push;
    const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (vn >= 0) return 0;
    const j = -(1 + E_DISC) * vn / 2;
    a.vx -= j * nx; a.vy -= j * ny;
    b.vx += j * nx; b.vy += j * ny;
    return -vn;
}
