// Room and player data classes (NetworkSync pattern). The room logic lives in server/rooms.js.

export class player {
    userId;
    name;
    socket;
    resumeToken;
    roomCode = null;
    connected = true;
    isBot = false;
    graceTimer = null;

    constructor(userId, name, socket, resumeToken) {
        this.userId = userId;
        this.name = name;
        this.socket = socket;
        this.resumeToken = resumeToken;
    }
}

export class room {
    code;
    hostId;
    players = new Map();          // userId -> player (join order = player index)
    phase = 'lobby';              // lobby | searching | offer | duel | question
    packIds = [];
    deck = null;                  // Deck from shared/deck.js
    held = new Map();             // userId -> card | null
    history = new Map();          // userId -> card[] (newest first, max 60)
    offer = null;                 // { chooserId, targetId, card }
    question = null;              // { card, askerId, answererId, closed: Set<userId> }
    duel = null;                  // { gameId, title, runner, playerIds:[id0,id1], intro }
    playedGameIds = [];           // every duel game of this room, oldest first (pickGame)
    isDebug = false;

    constructor(code, hostId) {
        this.code = code;
        this.hostId = hostId;
    }

    addPlayer(plr) {
        this.players.set(plr.userId, plr);
        if (!this.held.has(plr.userId)) this.held.set(plr.userId, null);
        if (!this.history.has(plr.userId)) this.history.set(plr.userId, []);
    }

    removePlayer(userId) {
        this.players.delete(userId);
        this.held.delete(userId);
        this.history.delete(userId);
    }

    other(userId) {
        for (const p of this.players.values()) if (p.userId !== userId) return p;
        return null;
    }
}
