// Track definitions for the racing minigame. Each track is a closed Catmull-Rom loop through its
// control points (world pixels, y down). buildTrack(id) turns it into a dense centre-line, the
// checkpoint gates (gate 0 = start/finish line, then in driving order) and the start grid.
// Pure data + maths: safe on the server and in the browser.

export const TRACKS = [
    {
        id: 0, name: 'Speedway', width: 190, gateSpacing: 700,
        control: [
            [0, -1100], [800, -1050], [1350, -500], [1350, 500], [800, 1050], [0, 1100],
            [-800, 1050], [-1350, 500], [-1350, -500], [-800, -1050]
        ].map(([x, y]) => [x * 0.9, y * 0.9])
    },
    {
        id: 1, name: 'Hairpin Run', width: 180, gateSpacing: 650,
        control: [
            [-900, -800], [-100, -900], [800, -900], [1300, -450], [900, 50], [100, 100],
            [-300, 450], [100, 850], [900, 950], [1100, 1450], [400, 1750], [-500, 1700],
            [-1250, 1300], [-1350, 500], [-1400, -200]
        ]
    },
    {
        id: 2, name: 'Twisty Ring', width: 170, gateSpacing: 620,
        control: [
            [-1100, -700], [-400, -1050], [300, -750], [900, -1100], [1500, -600], [1000, -50],
            [1450, 550], [900, 1100], [200, 800], [-400, 1150], [-1100, 800], [-800, 150], [-1300, -250]
        ]
    }
];

const cache = new Map();

function catmull(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return [
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
    ];
}

/** { id, name, width, pts: [{x,y}], n, step, length, gates, grid, heading, bounds } */
export function buildTrack(id) {
    const def = TRACKS[id] || TRACKS[0];
    if (cache.has(def.id)) return cache.get(def.id);
    const C = def.control, m = C.length;
    const dense = [];
    for (let i = 0; i < m; i++) {
        const p0 = C[(i + m - 1) % m], p1 = C[i], p2 = C[(i + 1) % m], p3 = C[(i + 2) % m];
        for (let k = 0; k < 40; k++) dense.push(catmull(p0, p1, p2, p3, k / 40));
    }
    // cumulative length, then resample evenly
    const cum = [0];
    for (let i = 1; i <= dense.length; i++) {
        const a = dense[i - 1], b = dense[i % dense.length];
        cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const length = cum[dense.length];
    const n = Math.round(length / 30);
    const step = length / n;
    const pts = [];
    let j = 0;
    for (let i = 0; i < n; i++) {
        const s = i * step;
        while (cum[j + 1] < s) j++;
        const a = dense[j], b = dense[(j + 1) % dense.length];
        const f = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
        pts.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f });
    }
    const tangent = (i) => {
        const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
        return Math.atan2(b.y - a.y, b.x - a.x);
    };
    const gateCount = Math.max(8, Math.min(16, Math.round(length / def.gateSpacing)));
    const gates = [];
    for (let g = 0; g < gateCount; g++) {
        const i = Math.round(g * n / gateCount) % n;
        const h = tangent(i), nx = -Math.sin(h), ny = Math.cos(h);
        const half = def.width * 0.85;
        const p = pts[i];
        gates.push({
            i, x: p.x, y: p.y, h,
            ax: p.x + nx * half, ay: p.y + ny * half, bx: p.x - nx * half, by: p.y - ny * half
        });
    }
    const h0 = tangent(0), p0 = pts[0];
    const fx = Math.cos(h0), fy = Math.sin(h0), nx0 = -fy, ny0 = fx;
    const grid = [-1, 1].map((side, k) => ({
        x: p0.x - fx * (70 + k * 0) + nx0 * side * 42,
        y: p0.y - fy * (70 + k * 0) + ny0 * side * 42
    }));
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (const p of pts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    const track = {
        id: def.id, name: def.name, width: def.width, pts, n, step, length, gates, grid, heading: h0,
        bounds: { minX, minY, maxX, maxY }
    };
    cache.set(def.id, track);
    return track;
}
