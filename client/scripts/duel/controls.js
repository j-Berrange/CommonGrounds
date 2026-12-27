// Builds a duel's touch controls and keyboard/mouse mapping from meta.controls (12.1).
// Generic: knows no game by name. Every input goes through `emit`, which the duel screen
// passes to the game locally (prediction) and to the server.
//
// Inputs are always in canonical arena coordinates: for player 1 in twoEnded games the screen
// is rotated 180°, so pointer positions, joystick vectors and swipe directions are turned back.

const W = 540, H = 960;
const FLIP_DIR = { up: 'down', down: 'up', left: 'right', right: 'left' };
const KEY_DIR = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };
const WASD = { KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] };
const ARROWS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };

export const isTouchDevice = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

export class Controls {
    /**
     * @param {object} o
     * @param {object} o.meta          the game's static meta
     * @param {Function} [o.custom]    the game's static customControls, if any
     * @param {HTMLCanvasElement} o.canvas
     * @param {HTMLElement} o.surface  element that receives arena touches (the arena box)
     * @param {HTMLElement} o.strip    controls strip under the arena
     * @param {boolean} o.flipped      player 1 in a twoEnded game
     * @param {(input:object, move:boolean)=>void} o.emit   move: see send()
     * @param {()=>number} o.now        server time
     */
    constructor({ meta, custom, canvas, surface, strip, flipped, emit, now }) {
        this.canvas = canvas;
        this.surface = surface;
        this.strip = strip;
        this.flipped = flipped;
        this.emit = emit;
        this.now = now;
        this.isTouch = isTouchDevice();
        this.cleanups = [];
        this.enabled = false;
        this.keysDown = new Set();
        this.realtime = meta.kind === 'realtime';    // elsewhere a button is a single press, never "held"
        this.syncers = [];                           // send the state of one stick or button, if it is held

        strip.replaceChildren();
        this.left = this.group('left');
        this.right = this.group('right');

        const api = {
            canvas, surface, strip, isTouch: this.isTouch, flipped,
            toArena: (x, y) => this.toArena(x, y),
            send: (input, move) => this.send(input, move),
            now,
            listen: (el, type, fn, opts) => this.listen(el, type, fn, opts)
        };
        if (typeof custom === 'function') {
            custom(api);
        } else {
            const list = (meta.controls || []).filter(c => !c.devices || (c.devices === 'touch') === this.isTouch);
            const hasLeftStick = list.some(c => c.type === 'joystick' && (c.side || 'left') === 'left');
            const buttons = list.filter(c => c.type === 'button');
            buttons.forEach((c, i) => {
                c._side = c.side || (hasLeftStick ? 'right' : (buttons.length >= 2 && i < Math.floor(buttons.length / 2) ? 'left' : 'right'));
            });
            for (const c of list) this.build(c);
        }
        strip.hidden = !(this.left.childElementCount || this.right.childElementCount);
        if (strip.hidden) strip.replaceChildren();
        this.listen(window, 'blur', () => this.releaseAll());
    }

    group(side) {
        const g = document.createElement('div');
        g.className = `ctl-group ${side}`;
        this.strip.appendChild(g);
        return g;
    }

    listen(el, type, fn, opts) {
        // The Start button lies on top of the arena. A press on it is not a press on the arena: if a control
        // captured that pointer, the browser would send the mouse click to the arena instead of the button.
        const own = el === this.surface && type === 'pointerdown' ? (e) => { if (!e.target.closest('button')) fn(e); } : fn;
        el.addEventListener(type, own, opts);
        this.cleanups.push(() => el.removeEventListener(type, own, opts));
    }

    /**
     * While off, sticks and buttons still follow the fingers and keys, but nothing is sent. Turned on again,
     * the ones that are held are sent (GO, or the end of a pause: the server let go of everything).
     */
    setEnabled(on) {
        if (on === this.enabled) return;
        this.enabled = on;
        if (on) for (const sync of this.syncers) sync();
    }

    /**
     * move: true for a position that keeps changing while a finger, mouse or stick moves. The duel screen
     * sends those at a limited rate and may skip some. Never for a press or a release.
     */
    send(input, move = false) {
        if (!this.enabled) return;
        this.emit(input, move);
    }

    /** client px -> canonical arena coordinates */
    toArena(clientX, clientY) {
        const r = this.canvas.getBoundingClientRect();
        let x = (clientX - r.left) / r.width * W;
        let y = (clientY - r.top) / r.height * H;
        if (this.flipped) { x = W - x; y = H - y; }
        return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    }

    flipVec(x, y) { return this.flipped ? [-x, -y] : [x, y]; }

    isTypingTarget(e) {
        const t = e.target;
        return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    }

    // ------------------------------------------------------------------ builders
    build(c) {
        switch (c.type) {
            case 'pointer': return this.buildPointer(c);
            case 'drag': return this.buildDrag(c);
            case 'grid': return this.buildGrid(c);
            case 'tap': return this.buildTap(c);
            case 'lanes': return this.buildLanes(c);
            case 'swipe': return this.buildSwipe(c);
            case 'joystick': return this.buildJoystick(c);
            case 'button': return this.buildButton(c);
            default: console.warn('unknown control type', c.type);
        }
    }

    buildPointer(c) {
        let activeId = null;
        let queued = null, raf = 0;
        const flush = () => { raf = 0; if (queued) { this.send(queued, true); queued = null; } };
        const queue = (input) => { queued = input; if (!raf) raf = requestAnimationFrame(flush); };
        this.listen(this.surface, 'pointerdown', (e) => {
            if (activeId !== null && e.pointerType !== 'mouse') return;
            activeId = e.pointerId;
            try { this.surface.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            const p = this.toArena(e.clientX, e.clientY);
            this.send({ id: c.id, x: p.x, y: p.y, down: true });
        });
        this.listen(this.surface, 'pointermove', (e) => {
            const isMouse = e.pointerType === 'mouse';
            if (!isMouse && e.pointerId !== activeId) return;
            const p = this.toArena(e.clientX, e.clientY);
            queue({ id: c.id, x: p.x, y: p.y, down: isMouse ? (e.buttons & 1) === 1 : true });
        });
        const up = (e) => {
            if (e.pointerId !== activeId) return;
            activeId = null;
            const p = this.toArena(e.clientX, e.clientY);
            queued = null;
            this.send({ id: c.id, x: p.x, y: p.y, down: false });
        };
        this.listen(this.surface, 'pointerup', up);
        this.listen(this.surface, 'pointercancel', up);
        this.cleanups.push(() => cancelAnimationFrame(raf));
    }

    buildDrag(c) {
        let activeId = null, raf = 0, queued = null;
        const flush = () => { raf = 0; if (queued) { this.send(queued, true); queued = null; } };
        this.listen(this.surface, 'pointerdown', (e) => {
            if (activeId !== null) return;
            if (e.button !== undefined && e.button !== 0) return;
            activeId = e.pointerId;
            try { this.surface.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            const p = this.toArena(e.clientX, e.clientY);
            this.send({ id: c.id, phase: 'start', x: p.x, y: p.y });
        });
        this.listen(this.surface, 'pointermove', (e) => {
            if (e.pointerId !== activeId) return;
            const p = this.toArena(e.clientX, e.clientY);
            queued = { id: c.id, phase: 'move', x: p.x, y: p.y };
            if (!raf) raf = requestAnimationFrame(flush);
        });
        const end = (e) => {
            if (e.pointerId !== activeId) return;
            activeId = null;
            if (queued) { this.send(queued, true); queued = null; }
            const p = this.toArena(e.clientX, e.clientY);
            this.send({ id: c.id, phase: 'end', x: p.x, y: p.y });
        };
        this.listen(this.surface, 'pointerup', end);
        this.listen(this.surface, 'pointercancel', end);
        this.cleanups.push(() => cancelAnimationFrame(raf));
    }

    buildGrid(c) {
        this.listen(this.surface, 'pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            const p = this.toArena(e.clientX, e.clientY);
            if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) return;
            this.send({ id: c.id, x: p.x, y: p.y });
        });
    }

    buildTap(c) {
        const keys = Array.isArray(c.keys) ? c.keys : [];
        this.listen(this.surface, 'pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            this.send({ id: c.id, t: Math.round(this.now()) });
        });
        this.listen(window, 'keydown', (e) => {
            if (e.repeat || this.isTypingTarget(e) || !keys.includes(e.code)) return;
            e.preventDefault();
            this.send({ id: c.id, t: Math.round(this.now()) });
        });
    }

    buildLanes(c) {
        const count = Math.max(1, c.count || 4);
        const keys = Array.isArray(c.keys) ? c.keys : [];
        const byPointer = new Map();
        const laneAt = (e) => {
            const p = this.toArena(e.clientX, e.clientY);
            return Math.max(0, Math.min(count - 1, Math.floor(p.x / (W / count))));
        };
        this.listen(this.surface, 'pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            try { this.surface.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            const lane = laneAt(e);
            byPointer.set(e.pointerId, lane);
            this.send({ id: c.id, lane, down: true, t: Math.round(this.now()) });
        });
        const up = (e) => {
            if (!byPointer.has(e.pointerId)) return;
            const lane = byPointer.get(e.pointerId);
            byPointer.delete(e.pointerId);
            this.send({ id: c.id, lane, down: false, t: Math.round(this.now()) });
        };
        this.listen(this.surface, 'pointerup', up);
        this.listen(this.surface, 'pointercancel', up);
        this.listen(window, 'keydown', (e) => {
            const lane = keys.indexOf(e.code);
            if (lane < 0 || this.isTypingTarget(e)) return;
            e.preventDefault();
            if (e.repeat) return;
            this.keysDown.add(e.code);
            this.send({ id: c.id, lane, down: true, t: Math.round(this.now()) });
        });
        this.listen(window, 'keyup', (e) => {
            const lane = keys.indexOf(e.code);
            if (lane < 0) return;
            this.keysDown.delete(e.code);
            this.send({ id: c.id, lane, down: false, t: Math.round(this.now()) });
        });
    }

    buildSwipe(c) {
        let start = null;
        const MIN = 22;
        this.listen(this.surface, 'pointerdown', (e) => {
            start = { id: e.pointerId, x: e.clientX, y: e.clientY };
            try { this.surface.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        });
        this.listen(this.surface, 'pointermove', (e) => {
            if (!start || e.pointerId !== start.id) return;
            const dx = e.clientX - start.x, dy = e.clientY - start.y;
            if (Math.hypot(dx, dy) < MIN) return;
            let dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
            if (this.flipped) dir = FLIP_DIR[dir];
            this.send({ id: c.id, dir });
            start = { id: e.pointerId, x: e.clientX, y: e.clientY };   // allow chained swipes
        });
        const end = () => { start = null; };
        this.listen(this.surface, 'pointerup', end);
        this.listen(this.surface, 'pointercancel', end);
        this.listen(window, 'keydown', (e) => {
            let dir = KEY_DIR[e.code];
            if (!dir || this.isTypingTarget(e)) return;
            e.preventDefault();
            if (e.repeat) return;
            if (this.flipped) dir = FLIP_DIR[dir];
            this.send({ id: c.id, dir });
        });
    }

    buildJoystick(c) {
        const side = c.side || 'left';
        const keyMode = c.keys || (side === 'left' ? 'both' : 'none');
        const map = keyMode === 'wasd' ? WASD : keyMode === 'arrows' ? ARROWS : keyMode === 'both' ? { ...WASD, ...ARROWS } : {};
        let last = { x: 0, y: 0 };
        const out = (x, y, move = false) => {
            const q = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 20) / 20;
            let [fx, fy] = this.flipVec(q(x), q(y));
            fx = fx || 0; fy = fy || 0;   // no -0
            if (fx === last.x && fy === last.y) return;
            last = { x: fx, y: fy };
            this.send({ id: c.id, x: fx, y: fy }, move);
        };
        if (this.realtime) this.syncers.push(() => { if (last.x || last.y) this.send({ id: c.id, ...last }); });

        if (this.isTouch) {
            const stick = document.createElement('div');
            stick.className = 'ctl-stick';
            const knob = document.createElement('div');
            knob.className = 'knob';
            stick.appendChild(knob);
            if (c.label) { const l = document.createElement('span'); l.className = 'ctl-stick-label'; l.textContent = c.label; stick.appendChild(l); }
            (side === 'right' ? this.right : this.left).appendChild(stick);
            let active = null;
            const move = (e, moving) => {
                const r = stick.getBoundingClientRect();
                const R = r.width / 2;
                let dx = (e.clientX - (r.left + R)) / R, dy = (e.clientY - (r.top + R)) / R;
                const len = Math.hypot(dx, dy);
                if (len > 1) { dx /= len; dy /= len; }
                knob.style.transform = `translate(${dx * R * 0.6}px, ${dy * R * 0.6}px)`;
                out(dx, dy, moving);
            };
            this.listen(stick, 'pointerdown', (e) => {
                active = e.pointerId;
                try { stick.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
                move(e, false);
            });
            this.listen(stick, 'pointermove', (e) => { if (e.pointerId === active) move(e, true); });
            const end = (e) => {
                if (e.pointerId !== active) return;
                active = null;
                knob.style.transform = '';
                out(0, 0);
            };
            this.listen(stick, 'pointerup', end);
            this.listen(stick, 'pointercancel', end);
        }

        if (Object.keys(map).length) {
            const held = new Set();
            const update = () => {
                let x = 0, y = 0;
                for (const code of held) { x += map[code][0]; y += map[code][1]; }
                const len = Math.hypot(x, y);
                if (len > 1) { x /= len; y /= len; }
                out(x, y);
            };
            this.listen(window, 'keydown', (e) => {
                if (!map[e.code] || this.isTypingTarget(e)) return;
                e.preventDefault();
                if (held.has(e.code)) return;
                held.add(e.code);
                update();
            });
            this.listen(window, 'keyup', (e) => {
                if (!map[e.code]) return;
                held.delete(e.code);
                update();
            });
            this.releasers = this.releasers || [];
            this.releasers.push(() => { held.clear(); update(); });
        }
    }

    buildButton(c) {
        const keys = Array.isArray(c.keys) ? c.keys : [];
        let down = false;
        const set = (on) => {
            if (on === down) return;
            down = on;
            if (btn) btn.classList.toggle('down', on);
            this.send({ id: c.id, down: on });
        };
        if (this.realtime) this.syncers.push(() => { if (down) this.send({ id: c.id, down: true }); });
        let btn = null;
        if (this.isTouch) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ctl-button';
            btn.textContent = c.label || c.id;
            (c._side === 'left' ? this.left : this.right).appendChild(btn);
            const pointers = new Set();
            this.listen(btn, 'pointerdown', (e) => {
                e.preventDefault();
                pointers.add(e.pointerId);
                try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
                set(true);
            });
            const up = (e) => { pointers.delete(e.pointerId); if (!pointers.size) set(false); };
            this.listen(btn, 'pointerup', up);
            this.listen(btn, 'pointercancel', up);
            this.listen(btn, 'contextmenu', (e) => e.preventDefault());
        }
        const keyCodes = keys.filter(k => k !== 'Mouse0');
        if (keyCodes.length) {
            const held = new Set();
            this.listen(window, 'keydown', (e) => {
                if (!keyCodes.includes(e.code) || this.isTypingTarget(e)) return;
                e.preventDefault();
                held.add(e.code);
                set(true);
            });
            this.listen(window, 'keyup', (e) => {
                if (!keyCodes.includes(e.code)) return;
                held.delete(e.code);
                if (!held.size) set(false);
            });
        }
        if (keys.includes('Mouse0') && !this.isTouch) {
            this.listen(this.surface, 'mousedown', (e) => { if (e.button === 0) set(true); });
            this.listen(window, 'mouseup', (e) => { if (e.button === 0) set(false); });
        }
        this.releasers = this.releasers || [];
        this.releasers.push(() => set(false));
    }

    releaseAll() {
        const wasEnabled = this.enabled;
        this.enabled = true;   // let the release inputs go out
        for (const r of this.releasers || []) { try { r(); } catch (e) { /* ignore */ } }
        this.enabled = wasEnabled;
    }

    destroy() {
        for (const fn of this.cleanups) { try { fn(); } catch (e) { /* ignore */ } }
        this.cleanups = [];
        this.strip.replaceChildren();
    }
}
