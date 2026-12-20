// Rapier (2D, deterministic build) setup for rigid-body minigames.
// Works on the server (Node resolves the package) and in the browser (the import map in
// client/index.html points the same name at /vendor/rapier.mjs).
//
// Usage inside a game:
//   import { loadRapier, PPM } from './util/physics.js';
//   async init() { const RAPIER = await loadRapier(); this.world = new RAPIER.World({ x: 0, y: 0 }); ... }
//   destroy() { this.world?.free(); }
//
// Rapier works in metres; the arena is 540 x 960 px. Divide by PPM going in, multiply coming out.

import RAPIER from '@dimforge/rapier2d-deterministic-compat';

export const PPM = 50;          // pixels per metre
export const STEP_S = 1 / 60;   // the framework steps games at 60 Hz

let ready = null;

/** Resolves to the RAPIER namespace once its WebAssembly is ready. Safe to call many times. */
export function loadRapier() {
    if (!ready) ready = RAPIER.init({}).then(() => RAPIER).catch(() => RAPIER.init().then(() => RAPIER));
    return ready;
}

/** px -> metres */
export const toM = (px) => px / PPM;
/** metres -> px */
export const toPx = (m) => m * PPM;

/**
 * Adds fixed walls (cuboids) around a rectangle given in pixels.
 * `gaps` lets you leave holes, e.g. goals: [{ side: 'top', from: 170, to: 370 }].
 */
export function addBoxWalls(RAPIER, world, { x = 0, y = 0, w = 540, h = 960, thickness = 40, restitution = 0.9, gaps = [] } = {}) {
    const t = thickness;
    const segs = [];
    const sideSegs = (side, a0, a1) => {
        const holes = gaps.filter(g => g.side === side).sort((p, q) => p.from - q.from);
        let cur = a0;
        for (const g of holes) { if (g.from > cur) segs.push([side, cur, g.from]); cur = Math.max(cur, g.to); }
        if (cur < a1) segs.push([side, cur, a1]);
    };
    sideSegs('top', x - t, x + w + t);
    sideSegs('bottom', x - t, x + w + t);
    sideSegs('left', y, y + h);
    sideSegs('right', y, y + h);
    const colliders = [];
    for (const [side, a, b] of segs) {
        let cx, cy, hw, hh;
        if (side === 'top' || side === 'bottom') {
            cx = (a + b) / 2; hw = (b - a) / 2; hh = t / 2;
            cy = side === 'top' ? y - t / 2 : y + h + t / 2;
        } else {
            cy = (a + b) / 2; hh = (b - a) / 2; hw = t / 2;
            cx = side === 'left' ? x - t / 2 : x + w + t / 2;
        }
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(toM(cx), toM(cy)));
        colliders.push(world.createCollider(
            RAPIER.ColliderDesc.cuboid(toM(hw), toM(hh)).setRestitution(restitution).setFriction(0), body));
    }
    return colliders;
}
