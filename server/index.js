import express from 'express';
import http from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import { getLocalIP } from './utils/ip.js';
import { messageType, networkMessage } from '../shared/networkMessages.js';
import { apiUrls, consts, cleanName } from '../shared/constant.js';
import { player as Player } from '../shared/gameClasses.js';
import { startPacks, getPacks } from './packs.js';
import { loadMinigames } from './duelRunner.js';
import { Rooms } from './rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
// DEBUG_DUELS=1 (or --debug-duels, handy on Windows): /?duel=<id> plays any minigame against a bot
const DEBUG_DUELS = process.env.DEBUG_DUELS === '1' || process.argv.includes('--debug-duels');
// with debug duels only: --force-game=<id> makes every room duel (two real players) that game
const FORCE_GAME = DEBUG_DUELS ? (process.argv.find(a => a.startsWith('--force-game=')) || '').slice('--force-game='.length) || null : null;

// ---------------------------------------------------------------------------------------
// startup: packs and minigames (refuses to start on a broken minigame registry)
// ---------------------------------------------------------------------------------------
startPacks(path.join(ROOT, 'shared/packs.json'));
let games;
try {
    games = await loadMinigames(path.join(ROOT, 'shared/minigameFiles'));
} catch (err) {
    console.error('\n' + err.message + '\n\nThe server did not start. Fix shared/games/registry.js and try again.\n');
    process.exit(1);
}

// ---------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
const server = http.createServer(app);

app.use('/', express.static(path.join(ROOT, 'client')));
app.use('/shared', express.static(path.join(ROOT, 'shared'), {
    setHeaders: (res, file) => { if (file.endsWith('.json')) res.setHeader('Cache-Control', 'no-cache'); }
}));
// `root` matters: with a bare absolute path, send() refuses any path that contains a dot-folder
// (for example a checkout under .claude/ or ~/.apps/), and Rapier would 404.
app.get('/vendor/rapier.mjs', (req, res) =>
    res.sendFile('rapier.mjs', { root: path.join(ROOT, 'node_modules/@dimforge/rapier2d-deterministic-compat') })
);
// read-only: the normalised packs. No route writes packs.
app.get(apiUrls.getPacks, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPacks());
});
app.get(apiUrls.getConfig, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ debugDuels: DEBUG_DUELS, games: games.all.map(G => G.meta.id) });
});

// ---------------------------------------------------------------------------------------
// WebSocket
// ---------------------------------------------------------------------------------------
const wss = new WebSocketServer({ server, maxPayload: consts.maxPayloadBytes });
const playersById = new Map();
const playersByToken = new Map();

function sendRaw(socket, type, data = {}) {
    if (!socket || socket.readyState !== 1) return;
    try { socket.send(new networkMessage(type, data).toJSON()); } catch (err) { console.error('send failed', err); }
}
function send(plr, type, data = {}) {
    if (plr && plr.connected && !plr.isBot) sendRaw(plr.socket, type, data);
}

const rooms = new Rooms({ send, getPacks, games, debugDuels: DEBUG_DUELS, forceGame: FORCE_GAME });

function forgetPlayer(plr) {
    clearTimeout(plr.graceTimer);
    rooms.leave(plr, null, false);
    playersById.delete(plr.userId);
    playersByToken.delete(plr.resumeToken);
}

wss.on('connection', (socket) => {
    let socketPlayer = null;
    socket.missedPongs = 0;
    socket.on('pong', () => { socket.missedPongs = 0; });
    const rate = { left: consts.maxMessageBurst, at: Date.now(), dropped: false };

    socket.on('message', (raw) => {
        if (rate.dropped) return;           // what was still in the buffer
        // drop clients that flood: the allowance refills all the time, up to one burst
        const now = Date.now();
        rate.left = Math.min(consts.maxMessageBurst, rate.left + Math.max(0, now - rate.at) / 1000 * consts.maxMessagesPerSecond);
        rate.at = now;
        if (--rate.left < 0) {
            console.warn(`[net] dropped ${socketPlayer ? socketPlayer.name : 'a client'}: more than ${consts.maxMessagesPerSecond} messages a second`);
            rate.dropped = true;
            socket.terminate();
            return;
        }

        let msg;
        try {
            msg = networkMessage.from(raw.toString());
        } catch (err) {
            sendRaw(socket, messageType.error, { message: 'Invalid message' });
            return;
        }
        if (!msg.data || typeof msg.data !== 'object' || Array.isArray(msg.data)) {
            sendRaw(socket, messageType.error, { message: 'Invalid message data' });
            return;
        }

        try {
            if (msg.type === messageType.hello) return onHello(msg.data);
            if (msg.type === messageType.resume) return onResume(msg.data);

            // every other message must come from a known player on their own socket
            const plr = playersById.get(msg.data.userId);
            if (!plr) return sendRaw(socket, messageType.error, { message: 'Unknown player. Reload the page.', code: 'unknownPlayer' });
            if (plr.socket !== socket) return sendRaw(socket, messageType.error, { message: 'Not original request from player' });

            if (msg.type === messageType.ping) {
                return send(plr, messageType.pong, { t0: msg.data.t0, serverTime: Date.now() });
            }
            rooms.handle(plr, msg.type, msg.data);
        } catch (err) {
            console.error(`Error handling '${msg.type}':`, err);
            sendRaw(socket, messageType.error, { message: 'Server error' });
        }
    });

    function onHello(data) {
        if (socketPlayer) return sendRaw(socket, messageType.error, { message: 'Already said hello' });
        const name = cleanName(data.name);
        if (!name) return sendRaw(socket, messageType.error, { message: 'Pick a name of 1 to 20 characters.', code: 'badName' });
        let userId;
        do { userId = randomUUID(); } while (playersById.has(userId));
        const token = randomUUID();
        const plr = new Player(userId, name, socket, token);
        playersById.set(userId, plr);
        playersByToken.set(token, plr);
        socketPlayer = plr;
        sendRaw(socket, messageType.welcome, { userId, resumeToken: token, name });
    }

    function onResume(data) {
        if (socketPlayer) return sendRaw(socket, messageType.error, { message: 'Already connected' });
        const plr = playersByToken.get(String(data.resumeToken || ''));
        if (!plr) return sendRaw(socket, messageType.error, { message: 'Your session has expired.', code: 'resumeFailed' });
        clearTimeout(plr.graceTimer);
        plr.graceTimer = null;
        if (plr.socket && plr.socket !== socket) {
            const old = plr.socket;
            old.replaced = true;
            // its own close code: if that socket is another tab, the tab must not reconnect and take over again
            try { old.close(consts.closeReplaced, 'replaced'); } catch (e) { /* ignore */ }
        }
        plr.socket = socket;
        plr.connected = true;
        socketPlayer = plr;
        sendRaw(socket, messageType.welcome, { userId: plr.userId, resumeToken: plr.resumeToken, name: plr.name, resumed: true });
        if (!rooms.onResume(plr)) sendRaw(socket, messageType.leftRoom, { reason: null });
    }

    socket.on('close', () => {
        const plr = socketPlayer;
        socketPlayer = null;
        if (!plr || plr.socket !== socket || socket.replaced) return;
        plr.connected = false;
        rooms.onDisconnect(plr);
        // keep the player (and their room) for the grace time, then remove them as if they left
        plr.graceTimer = setTimeout(() => forgetPlayer(plr), consts.resumeGraceMs);
    });
    socket.on('error', (err) => console.error('socket error', err.message));
});

// heartbeat: ping every 25 s, drop sockets that missed two pongs
setInterval(() => {
    for (const socket of wss.clients) {
        if (socket.missedPongs >= 2) { socket.terminate(); continue; }
        socket.missedPongs++;
        try { socket.ping(); } catch (e) { /* ignore */ }
    }
}, consts.heartbeatMs);

// ---------------------------------------------------------------------------------------
const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, () => {
    console.log(`Common Grounds Online on http://localhost:${PORT} and http://${getLocalIP()}:${PORT}`);
    if (DEBUG_DUELS) console.log(`DEBUG_DUELS=1: open /?duel=<id> to play any minigame against a bot (${games.all.map(G => G.meta.id).join(', ')})`);
});
