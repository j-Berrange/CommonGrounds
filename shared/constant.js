// Shared constants for the client and the server.

const consts = Object.freeze({
    // motion (section 4.2)
    overlapMs: 200,
    holdToPickMs: 450,
    toastLifetimeMs: 3200,

    // names (5.7.1)
    nameMaxLength: 20,
    nameCookie: 'cg_name',

    // rooms
    roomCodeLength: 6,
    roomCodeChars: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    historyMax: 60,

    // networking (8.1, 8.2)
    maxPayloadBytes: 16 * 1024,
    maxMessagesPerSecond: 120,     // on average; a client that keeps sending more is dropped
    maxMessageBurst: 480,          // at once: after a network stall, seconds of messages arrive together
    heartbeatMs: 25000,
    resumeGraceMs: 120000,
    duelGraceMs: 15000,
    closeReplaced: 4001,           // WebSocket close code: the same session was opened in another tab
    connectTimeoutMs: 10000,       // client: connecting, and waiting for the server's welcome
    reconnectBackoffMs: [500, 1000, 2000, 4000, 8000],
    clockSyncPings: 5,

    // duels (11)
    duelCountdownLeadMs: 3500,
    duelReadyTimeoutMs: 60000,     // both players tap Start on the intro; after this the duel starts anyway
    duelResultHoldMs: 2200,
    duelTickMs: 1000 / 60,
    duelMaxOvertimeMs: 60000,
    duelRecentGames: 3,            // the last few games of a room are never picked again right away
    duelReplayWeight: 0.2,         // each earlier play in the room makes a game this much as likely (1 = no effect)
    duelInputsPerSecond: 300,
    duelMoveEveryMs: 25,           // client: a moving finger or stick sends its position this often, on any screen
    interpolationDelayMs: 100,

    playerColors: ['#3267e2', '#f25c5c']
});

const screens = Object.freeze({
    table: 'table',
    levelPicker: 'levelPicker',
    duel: 'duel'
});

const apiUrls = Object.freeze({
    getPacks: '/api/packs',
    getConfig: '/api/config'
});

const LEVELS = Object.freeze([
    Object.freeze({ n: 1, name: 'Perception', color: '#e9952b', blurb: 'First impressions, and the assumptions we make about each other.' }),
    Object.freeze({ n: 2, name: 'Connection', color: '#1f8a7d', blurb: 'The rarely asked questions, to connect on a deeper level.' }),
    Object.freeze({ n: 3, name: 'Reflection', color: '#5b4bd6', blurb: 'Reflect on the game and on each other.' })
]);

const storageKeys = Object.freeze({
    active: 'cg.active.v1',
    level: 'cg.level.v1',
    collapsed: 'cg.collapsed.v1',
    muted: 'cg.muted.v1',
    resumeToken: 'cg.resume.v1'
});

const texts = Object.freeze({
    reshuffled: (n) => `Level ${n} reshuffled. Every card is back in the deck.`,
    noActivePacks: 'Every pack is switched off. Open Packs and switch one on.',
    levelEmpty: (n) => `The selected packs have no Level ${n} cards.`,
    noPacksOnServer: 'No card packs on the server yet.',
    left: (n) => `${n} left`
});

/** Trims a display name and checks the 1–20 character rule. Returns the name or null. */
function cleanName(raw) {
    if (typeof raw !== 'string') return null;
    const name = raw.replace(/\s+/g, ' ').trim();
    if (name.length < 1 || name.length > consts.nameMaxLength) return null;
    return name;
}

export { consts, screens, apiUrls, LEVELS, storageKeys, texts, cleanName };
