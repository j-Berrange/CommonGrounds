// WebSocket connection: hello / resume, automatic reconnect with backoff, clock sync (8.2, 8.3).

import { messageType, networkMessage } from '/shared/networkMessages.js';
import { consts, storageKeys } from '/shared/constant.js';
import { load, save, remove } from './storage.js';

// testing aid: ?lag=80 delays every message 80 ms each way (a 160 ms round trip), to try prediction
const LAG_MS = Math.max(0, Math.min(1000, Number(new URLSearchParams(location.search).get('lag')) || 0));

export class Connection {
    constructor() {
        this.socket = null;
        this.userId = null;
        this.name = null;
        this.handlers = new Map();
        this.wanted = false;           // true while we want to stay connected (in a room)
        this.attempt = 0;
        this.retryTimer = null;
        this.offset = 0;               // serverTime - Date.now()
        this.rtt = 80;                 // round trip in ms (median of recent pings)
        this.pendingHello = null;      // { resolve, reject, timer } until the welcome arrives
        this.reconnecting = false;     // a reconnect attempt is running
        this.statusFn = () => { };
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && this.wanted && !this.isOpen()) this.reconnectNow();
        });
        window.addEventListener('online', () => { if (this.wanted && !this.isOpen()) this.reconnectNow(); });
    }

    on(type, fn) { this.handlers.set(type, fn); }

    /**
     * Resolves with { type, data } at the first of `types` the server sends (before its handler runs),
     * rejects after timeoutMs. Used to show a spinner until the server answers a button.
     */
    waitFor(types, timeoutMs = 8000) {
        if (!this.waiters) this.waiters = new Set();
        return new Promise((resolve, reject) => {
            const w = { types: new Set(types), resolve, reject };
            w.timer = setTimeout(() => {
                this.waiters.delete(w);
                reject(new Error('The server did not answer. Check your connection and try again.'));
            }, timeoutMs);
            this.waiters.add(w);
        });
    }
    onStatus(fn) { this.statusFn = fn; }
    isOpen() { return !!this.socket && this.socket.readyState === WebSocket.OPEN; }
    serverNow() { return Date.now() + this.offset; }
    get resumeToken() { return load(storageKeys.resumeToken, null, 'session'); }

    send(type, data = {}) {
        if (!this.isOpen()) return false;
        const payload = (type === messageType.hello || type === messageType.resume) ? data : { ...data, userId: this.userId };
        const json = new networkMessage(type, payload).toJSON();
        if (LAG_MS) { const s = this.socket; setTimeout(() => { if (s.readyState === WebSocket.OPEN) s.send(json); }, LAG_MS); }
        else this.socket.send(json);
        return true;
    }

    open() {
        return new Promise((resolve, reject) => {
            const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
            let socket;
            try { socket = new WebSocket(`${proto}//${location.host}`); } catch (e) { reject(e); return; }
            const before = this.socket;
            this.socket = socket;
            if (before) try { before.close(); } catch (e) { /* ignore */ }      // an attempt that was still connecting
            const timer = setTimeout(() => { reject(new Error('Cannot reach the server.')); this.drop(socket); }, consts.connectTimeoutMs);
            socket.addEventListener('open', () => { clearTimeout(timer); resolve(socket); }, { once: true });
            socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Cannot reach the server.')); }, { once: true });
            socket.addEventListener('message', (ev) => (LAG_MS ? setTimeout(() => this.dispatch(ev.data), LAG_MS) : this.dispatch(ev.data)));
            socket.addEventListener('close', (ev) => {
                clearTimeout(timer);
                if (this.socket !== socket) return;
                this.socket = null;
                this.failHello(new Error('The connection was lost. Try again.'));
                if (ev.code === consts.closeReplaced) { this.wanted = false; this.statusFn('replaced'); return; }
                if (this.wanted) this.scheduleReconnect();
            });
        });
    }

    /** An open socket. Rejects when another attempt took over while this one was connecting. */
    async ensureOpen() {
        if (this.isOpen()) return;
        const socket = await this.open();
        if (this.socket !== socket) throw new Error('Replaced by a newer attempt.');
    }

    /** Gives up on a socket that does not answer. */
    drop(socket) {
        if (this.socket === socket) this.socket = null;
        try { socket.close(); } catch (e) { /* ignore */ }
        if (this.wanted) this.scheduleReconnect();
    }

    /** Sends hello or resume. Resolves with the welcome data; rejects when it does not come. */
    greet(type, data) {
        this.failHello(new Error('Replaced by a newer attempt.'));
        const socket = this.socket;
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.failHello(new Error('The server did not answer. Check your connection and try again.'));
                this.drop(socket);
            }, consts.connectTimeoutMs);
            this.pendingHello = { resolve, reject, timer };
            this.send(type, data);
        });
    }

    failHello(err) {
        const p = this.pendingHello;
        this.pendingHello = null;
        if (p) { clearTimeout(p.timer); p.reject(err); }
    }

    dispatch(raw) {
        let msg;
        try { msg = networkMessage.from(raw); } catch (e) { console.warn('bad message', e); return; }
        if (msg.type === messageType.pong) return this.onPong(msg.data);
        if (msg.type === messageType.welcome) {
            this.userId = msg.data.userId;
            this.name = msg.data.name;
            save(storageKeys.resumeToken, msg.data.resumeToken, 'session');
            this.attempt = 0;
            this.statusFn('online');
            this.syncClock();
            if (this.pendingHello) { clearTimeout(this.pendingHello.timer); this.pendingHello.resolve(msg.data); this.pendingHello = null; }
        }
        if (msg.type === messageType.error && this.pendingHello && (msg.data.code === 'badName' || msg.data.code === 'resumeFailed')) {
            this.failHello(Object.assign(new Error(msg.data.message), { code: msg.data.code }));
            if (msg.data.code === 'resumeFailed') { remove(storageKeys.resumeToken, 'session'); }
        }
        if (this.waiters && this.waiters.size) {
            for (const w of [...this.waiters]) {
                if (!w.types.has(msg.type)) continue;
                clearTimeout(w.timer);
                this.waiters.delete(w);
                w.resolve({ type: msg.type, data: msg.data });
            }
        }
        const fn = this.handlers.get(msg.type);
        if (fn) {
            try { fn(msg.data); } catch (e) { console.error(`handler ${msg.type} failed`, e); }
        }
    }

    /** Connects (if needed) and says hello with a name. Resolves with the welcome data. */
    async hello(name) {
        if (this.isOpen() && this.userId) return { userId: this.userId, name: this.name };
        this.stopRetry();
        await this.ensureOpen();
        return this.greet(messageType.hello, { name });
    }

    /** Connects and resumes a session from sessionStorage. */
    async resume() {
        const token = this.resumeToken;
        if (!token) throw Object.assign(new Error('no session'), { code: 'resumeFailed' });
        await this.ensureOpen();
        return this.greet(messageType.resume, { resumeToken: token });
    }

    stopRetry() {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
    }

    scheduleReconnect() {
        if (this.retryTimer) return;            // one lost socket can report itself twice (error, then close)
        this.statusFn('reconnecting');
        const list = consts.reconnectBackoffMs;
        const delay = list[Math.min(this.attempt, list.length - 1)];
        this.attempt++;
        this.retryTimer = setTimeout(() => this.reconnectNow(), delay);
    }

    async reconnectNow() {
        this.stopRetry();
        const busy = this.socket && this.socket.readyState <= WebSocket.OPEN;       // open, or connecting right now
        if (busy || !this.wanted || this.reconnecting) return;
        this.reconnecting = true;
        try {
            await this.resume();
        } catch (e) {
            if (e && e.code === 'resumeFailed') { this.wanted = false; this.statusFn('expired'); return; }
            if (this.wanted && !this.socket) this.scheduleReconnect();       // else its close event does it
        } finally {
            this.reconnecting = false;
        }
    }

    /** Leave networking completely (single player). */
    close() {
        this.wanted = false;
        this.stopRetry();
        this.failHello(new Error('The connection was closed.'));
        const s = this.socket;
        this.socket = null;
        this.userId = null;
        remove(storageKeys.resumeToken, 'session');
        if (s) try { s.close(); } catch (e) { /* ignore */ }
        this.statusFn('offline');
    }

    // ---- clock sync: 5 pings, median offset
    /** Keeps measuring the round trip (every 2 s) while a predicted duel runs. */
    keepSyncing(on) {
        clearInterval(this.syncTimer);
        if (on) this.syncTimer = setInterval(() => this.send(messageType.ping, { t0: Date.now() }), 2000);
    }

    syncClock() {
        this.samples = [];
        for (let i = 0; i < consts.clockSyncPings; i++) {
            setTimeout(() => this.send(messageType.ping, { t0: Date.now() }), i * 120);
        }
    }

    onPong({ t0, serverTime }) {
        const t1 = Date.now();
        if (typeof t0 !== 'number' || typeof serverTime !== 'number') return;
        const rtt = t1 - t0;
        this.samples.push({ offset: serverTime + rtt / 2 - t1, rtt });
        if (this.samples.length > 12) this.samples.shift();
        const sorted = this.samples.map(s => s.offset).sort((a, b) => a - b);
        this.offset = sorted[Math.floor(sorted.length / 2)];
        const rtts = this.samples.map(s => s.rtt).sort((a, b) => a - b);
        this.rtt = rtts[Math.floor(rtts.length / 2)];
    }
}
