// Limits how often a finger, mouse or stick that keeps moving sends its position.
//
// A move event comes once per screen frame: 144 a second on a 144 Hz phone, and twice that with a stick
// under each thumb. The server drops a socket that sends too much (consts.maxMessagesPerSecond).
// The first move goes out at once, later ones at most every `everyMs` per control, and always the newest
// position. Presses and releases do not come through here: call flush() before sending one, so that the
// order stays right.

export class MoveThrottle {
    /**
     * @param {(value:any)=>void} deliver
     * @param {number} everyMs   per control id
     * @param {()=>number} [now]
     */
    constructor(deliver, everyMs, now = () => performance.now()) {
        this.deliver = deliver;
        this.everyMs = everyMs;
        this.now = now;
        this.sentAt = new Map();       // control id -> when its last move went out
        this.pending = new Map();      // control id -> { value, timer }
    }

    push(id, value) {
        const waiting = this.pending.get(id);
        if (waiting) { waiting.value = value; return; }
        const wait = this.everyMs - (this.now() - (this.sentAt.get(id) ?? -Infinity));
        if (wait <= 0) { this.out(id, value); return; }
        const entry = { value, timer: 0 };
        entry.timer = setTimeout(() => { this.pending.delete(id); this.out(id, entry.value); }, wait);
        this.pending.set(id, entry);
    }

    out(id, value) {
        this.sentAt.set(id, this.now());
        this.deliver(value);
    }

    /** Sends what is still waiting, now. */
    flush() {
        const all = [...this.pending];
        this.pending.clear();
        for (const [id, e] of all) { clearTimeout(e.timer); this.out(id, e.value); }
    }

    /** Forgets what is still waiting (pause, end of the duel). */
    clear() {
        for (const e of this.pending.values()) clearTimeout(e.timer);
        this.pending.clear();
    }
}
