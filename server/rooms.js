// Room state machine (section 9): lobby -> searching -> offer -> (duel) -> question -> searching.

import { consts } from '../shared/constant.js';
import { texts } from '../shared/constant.js';
import { messageType } from '../shared/networkMessages.js';
import { room as Room, player as Player } from '../shared/gameClasses.js';
import { Deck } from '../shared/deck.js';
import { DuelRunner, pickGame } from './duelRunner.js';
import { DuelBot } from './duelBot.js';

export class Rooms {
    /**
     * @param {object} o
     * @param {(plr, type, data)=>void} o.send
     * @param {()=>object[]} o.getPacks
     * @param {{byId:Map, prepared:Set, pickable:Function[]}} o.games
     * @param {boolean} o.debugDuels
     * @param {string|null} [o.forceGame]  debug only: every room duel is this game id
     */
    constructor({ send, getPacks, games, debugDuels, forceGame = null }) {
        this.send = send;
        this.getPacks = getPacks;
        this.games = games;
        this.debugDuels = debugDuels;
        this.forceGame = debugDuels && forceGame ? games.byId.get(forceGame) || null : null;
        if (forceGame && debugDuels && !this.forceGame) console.log(`--force-game: no minigame "${forceGame}"`);
        this.rooms = new Map();
    }

    // -----------------------------------------------------------------------------------
    // helpers
    // -----------------------------------------------------------------------------------

    newCode() {
        const chars = consts.roomCodeChars;
        let code;
        do {
            code = '';
            for (let i = 0; i < consts.roomCodeLength; i++) code += chars[Math.floor(Math.random() * chars.length)];
        } while (this.rooms.has(code));
        return code;
    }

    roomOf(plr) {
        return plr.roomCode ? this.rooms.get(plr.roomCode) || null : null;
    }

    error(plr, message) {
        this.send(plr, messageType.error, { message });
    }

    toAll(r, type, data) {
        for (const p of r.players.values()) this.deliver(r, p, type, data);
    }

    /** Sends to a real socket, or to the debug bot. */
    deliver(r, p, type, data) {
        if (p.isBot) { if (r.duel && r.duel.bot) r.duel.bot.receive(type, data); return; }
        this.send(p, type, data);
    }

    playersList(r) {
        return [...r.players.values()].map(p => ({ id: p.userId, name: p.name, isHost: p.userId === r.hostId, connected: p.connected }));
    }

    broadcastPlayers(r) {
        this.toAll(r, messageType.players, { players: this.playersList(r) });
    }

    pushHistory(r, userId, card) {
        if (!card) return;
        const h = r.history.get(userId) || [];
        h.unshift(card);
        if (h.length > consts.historyMax) h.length = consts.historyMax;
        r.history.set(userId, h);
    }

    nameOf(r, id) {
        const p = r.players.get(id);
        return p ? p.name : 'Someone';
    }

    /** Full snapshot for one player (sent on create/join/start/resume). */
    stateFor(r, plr) {
        const q = r.question;
        return {
            code: r.code,
            phase: r.phase,
            hostId: r.hostId,
            isDebug: r.isDebug,
            players: this.playersList(r),
            packIds: r.packIds.slice(),
            counts: r.deck.counts(),
            you: { userId: plr.userId, heldCard: r.held.get(plr.userId) || null, history: (r.history.get(plr.userId) || []).slice(0, 3) },
            offer: r.offer ? {
                chooserId: r.offer.chooserId, targetId: r.offer.targetId, card: r.offer.card,
                chooserName: this.nameOf(r, r.offer.chooserId), targetName: this.nameOf(r, r.offer.targetId)
            } : null,
            question: q ? { card: q.card, askerId: q.askerId, answererId: q.answererId, closed: [...q.closed] } : null,
            duel: r.duel ? r.duel.runner.resumeInfo(r.duel.playerIds.indexOf(plr.userId)) : null
        };
    }

    sendState(r, plr) {
        if (!plr.isBot) this.send(plr, messageType.roomState, this.stateFor(r, plr));
    }

    buildDeck(packIds) {
        const packs = this.getPacks();
        const known = new Set(packs.map(p => p.id));
        let ids = (Array.isArray(packIds) ? packIds : []).filter(id => typeof id === 'string' && known.has(id));
        if (!ids.length) ids = packs.filter(p => p.core).map(p => p.id);
        return new Deck(packs, ids);
    }

    // -----------------------------------------------------------------------------------
    // message handling
    // -----------------------------------------------------------------------------------

    handle(plr, type, data) {
        switch (type) {
            case messageType.createRoom: return this.createRoom(plr, data);
            case messageType.joinRoom: return this.joinRoom(plr, data);
            case messageType.leaveRoom: return this.leave(plr, 'You left the room.', true);
            case messageType.startGame: return this.startGame(plr);
            case messageType.setPacks: return this.setPacks(plr, data);
            case messageType.pull: return this.pull(plr, data);
            case messageType.accept: return this.accept(plr, data);
            case messageType.stealAnswer: return this.stealAnswer(plr, data);
            case messageType.duelReady: return this.duelCall(plr, (d, i) => d.runner.ready(i));
            case messageType.duelInput: return this.duelCall(plr, (d, i) => d.runner.input(i, data.input, data.seq, data.at));
            case messageType.duelReport: return this.duelCall(plr, (d, i) => d.runner.report(i, data.report));
            case messageType.closeQuestion: return this.closeQuestion(plr);
            case messageType.debugDuel: return this.debugDuel(plr, data);
            default: return this.error(plr, 'Unknown request.');
        }
    }

    createRoom(plr, data) {
        if (this.roomOf(plr)) this.leave(plr, null, false);
        const r = new Room(this.newCode(), plr.userId);
        r.deck = this.buildDeck(data.packIds);
        r.packIds = r.deck.activeIds();
        r.addPlayer(plr);
        plr.roomCode = r.code;
        this.rooms.set(r.code, r);
        console.log(`[room ${r.code}] created by ${plr.name}`);
        this.sendState(r, plr);
    }

    joinRoom(plr, data) {
        const code = String(data.code || '').toUpperCase().replace(/\s+/g, '');
        const r = this.rooms.get(code);
        if (!r || r.isDebug) return this.error(plr, 'Room not found. Check the code.');
        if (r.players.has(plr.userId)) return this.sendState(r, plr);
        if (r.players.size >= 2) return this.error(plr, 'That room is full.');
        if (r.phase !== 'lobby') return this.error(plr, 'That game has already started.');
        if (this.roomOf(plr)) this.leave(plr, null, false);
        r.addPlayer(plr);
        plr.roomCode = r.code;
        console.log(`[room ${r.code}] ${plr.name} joined`);
        this.sendState(r, plr);
        for (const p of r.players.values()) if (p !== plr) this.deliver(r, p, messageType.players, { players: this.playersList(r) });
    }

    startGame(plr) {
        const r = this.roomOf(plr);
        if (!r) return this.error(plr, 'You are not in a room.');
        if (r.hostId !== plr.userId) return this.error(plr, 'Only the host can start the game.');
        if (r.phase !== 'lobby') return this.error(plr, 'The game is already running.');
        if (r.players.size !== 2) return this.error(plr, 'You need 2 players to start.');
        if (!r.packIds.length) return this.error(plr, texts.noActivePacks);
        r.deck = new Deck(r.deck.packs, r.packIds);
        r.phase = 'searching';
        for (const id of r.players.keys()) { r.held.set(id, null); r.history.set(id, []); }
        r.offer = null; r.question = null;
        console.log(`[room ${r.code}] started`);
        for (const p of r.players.values()) this.sendState(r, p);
    }

    setPacks(plr, data) {
        const r = this.roomOf(plr);
        if (!r) return this.error(plr, 'You are not in a room.');
        if (r.hostId !== plr.userId) return this.error(plr, 'The host picks the packs.');
        const known = new Set(r.deck.packs.map(p => p.id));
        const ids = (Array.isArray(data.packIds) ? data.packIds : []).filter(id => typeof id === 'string' && known.has(id));
        r.deck.setActive(ids);           // keeps drawn cards drawn
        r.packIds = r.deck.activeIds();
        this.toAll(r, messageType.counts, { counts: r.deck.counts(), packIds: r.packIds.slice() });
    }

    pull(plr, data) {
        const r = this.roomOf(plr);
        if (!r) return this.error(plr, 'You are not in a room.');
        const canPull = r.phase === 'searching' || (r.phase === 'question' && r.question && r.question.closed.has(plr.userId));
        if (!canPull) return this.error(plr, r.phase === 'question' ? 'Close the question first.' : 'Wait for the current card to be settled.');
        const L = Number(data.level);
        if (![1, 2, 3].includes(L)) return this.error(plr, 'Pick a level first.');
        const res = r.deck.pull(L);
        if (!res.ok) return this.error(plr, res.error === 'noActivePacks' ? texts.noActivePacks : texts.levelEmpty(L));
        this.pushHistory(r, plr.userId, r.held.get(plr.userId));   // skipping the old card
        r.held.set(plr.userId, res.card);
        const counts = r.deck.counts();
        this.send(plr, messageType.cardPulled, { card: res.card, counts });
        const other = r.other(plr.userId);
        if (other) this.deliver(r, other, messageType.counts, { counts, packIds: r.packIds.slice() });
        if (res.reshuffled) this.toAll(r, messageType.reshuffled, { level: L });
    }

    accept(plr, data) {
        const r = this.roomOf(plr);
        if (!r) return this.error(plr, 'You are not in a room.');
        if (r.phase === 'offer' || r.phase === 'duel') {
            const chooser = r.offer ? this.nameOf(r, r.offer.chooserId) : 'The other player';
            return this.error(plr, r.offer && r.offer.chooserId === plr.userId ? 'Your offer is already out.' : `${chooser} chose first.`);
        }
        if (r.phase === 'question') return this.error(plr, `Waiting for ${this.nameOf(r, r.other(plr.userId)?.userId)}…`);
        if (r.phase !== 'searching') return this.error(plr, 'The game has not started.');
        const held = r.held.get(plr.userId);
        if (!held || held.id !== data.cardId) return this.error(plr, 'That card is no longer on your table.');
        const target = r.other(plr.userId);
        if (!target) return this.error(plr, 'Wait for a second player.');
        r.held.set(plr.userId, null);
        r.offer = { chooserId: plr.userId, targetId: target.userId, card: held };
        r.phase = 'offer';
        this.deliver(r, target, messageType.stealOffer, { fromName: plr.name, card: held });
        this.send(plr, messageType.offerSent, { toName: target.name, card: held });
    }

    stealAnswer(plr, data) {
        const r = this.roomOf(plr);
        if (!r || r.phase !== 'offer' || !r.offer) return this.error(plr, 'There is no offer to answer.');
        if (r.offer.targetId !== plr.userId) return this.error(plr, 'Only the other player can answer the offer.');
        if (data.duel === true) return this.startDuel(r);
        this.openQuestion(r, r.offer.card, r.offer.chooserId, r.offer.targetId);
    }

    openQuestion(r, card, askerId, answererId) {
        r.phase = 'question';
        r.offer = null;
        r.question = { card, askerId, answererId, closed: new Set() };
        this.toAll(r, messageType.questionOpen, { card, askerId, answererId });
    }

    closeQuestion(plr) {
        const r = this.roomOf(plr);
        if (!r || r.phase !== 'question' || !r.question) return this.error(plr, 'There is no open question.');
        const q = r.question;
        if (q.closed.has(plr.userId)) return;
        q.closed.add(plr.userId);
        this.pushHistory(r, plr.userId, q.card);
        const bothClosed = [...r.players.keys()].every(id => q.closed.has(id) || r.players.get(id).isBot);
        if (bothClosed) {
            r.question = null;
            r.phase = 'searching';
        }
        this.toAll(r, messageType.questionClosed, { byId: plr.userId, bothClosed });
        if (r.isDebug) this.closeRoom(r, 'Debug duel finished. Reload the page to play again.');
    }

    // -----------------------------------------------------------------------------------
    // duels
    // -----------------------------------------------------------------------------------

    async startDuel(r, forcedGame = null) {
        const G = forcedGame || this.forceGame || pickGame(this.games.pickable, r.playedGameIds);
        if (!G) {
            // no games at all: fall back to Nah so the room never gets stuck
            this.toAll(r, messageType.error, { message: 'No duel games are available. The chooser asks.' });
            return this.openQuestion(r, r.offer.card, r.offer.chooserId, r.offer.targetId);
        }
        // player index 0 = chooser, 1 = target
        const playerIds = [r.offer.chooserId, r.offer.targetId];
        const names = playerIds.map(id => this.nameOf(r, id));
        r.phase = 'duel';
        r.playedGameIds.push(G.meta.id);

        const duel = { gameId: G.meta.id, playerIds, runner: null, bot: null, card: r.offer.card };
        const runner = new DuelRunner({
            GameClass: G,
            playerNames: names,
            send: (i, type, data) => {
                const p = r.players.get(playerIds[i]);
                if (p && r.duel === duel) this.deliver(r, p, type, data);
            },
            onEnd: (winner, reason) => this.endDuel(r, duel, winner, reason)
        });
        duel.runner = runner;
        r.duel = duel;
        try {
            await runner.init();
        } catch (err) {
            console.error(`[room ${r.code}] duel ${G.meta.id} failed to start:`, err);
            r.duel = null;
            this.toAll(r, messageType.error, { message: 'The duel could not start. The chooser asks.' });
            return this.openQuestion(r, duel.card, playerIds[0], playerIds[1]);
        }
        if (r.duel !== duel) return runner.destroy();          // room changed while loading
        for (const p of r.players.values()) if (p.isBot) duel.bot = new DuelBot(runner, playerIds.indexOf(p.userId));
        console.log(`[room ${r.code}] duel: ${G.meta.id} (${names.join(' vs ')})`);
        runner.begin();
        // a player who is offline right now pauses the duel straight away
        playerIds.forEach((id, i) => {
            const p = r.players.get(id);
            if (p && !p.connected && !p.isBot) runner.pause(i, p.name);
        });
    }

    endDuel(r, duel, winner, reason) {
        if (r.duel !== duel) return;
        const winnerId = duel.playerIds[winner];
        const loserId = duel.playerIds[winner === 0 ? 1 : 0];
        console.log(`[room ${r.code}] duel ${duel.gameId} won by ${this.nameOf(r, winnerId)} (${reason})`);
        this.toAll(r, messageType.duelEnd, { winnerId, winnerName: this.nameOf(r, winnerId), reason });
        if (duel.bot) duel.bot.stop();
        duel.runner.destroy();
        r.duel = null;
        r.offer = { chooserId: duel.playerIds[0], targetId: duel.playerIds[1], card: duel.card };
        this.openQuestion(r, duel.card, winnerId, loserId);
    }

    duelCall(plr, fn) {
        const r = this.roomOf(plr);
        if (!r || !r.duel || !r.duel.runner) return;
        const i = r.duel.playerIds.indexOf(plr.userId);
        if (i < 0) return;
        fn(r.duel, i);
    }

    /** /?duel=<id> with DEBUG_DUELS=1: a duel against the bot, no second player needed. */
    debugDuel(plr, data) {
        if (!this.debugDuels) return this.error(plr, 'Debug duels are off. Start the server with DEBUG_DUELS=1.');
        const G = this.games.byId.get(String(data.gameId || ''));
        if (!G) return this.error(plr, `No minigame with id "${data.gameId}". Known: ${[...this.games.byId.keys()].join(', ')}`);
        if (!this.games.prepared.has(G.meta.id)) return this.error(plr, `"${G.meta.id}" failed serverPrepare (see the server log).`);
        if (this.roomOf(plr)) this.leave(plr, null, false);

        const r = new Room(this.newCode(), plr.userId);
        r.isDebug = true;
        r.deck = this.buildDeck([]);
        r.packIds = r.deck.activeIds();
        const bot = new Player(`bot-${r.code}`, 'Bot', null, null);
        bot.isBot = true;
        r.addPlayer(plr);
        r.addPlayer(bot);
        plr.roomCode = r.code;
        this.rooms.set(r.code, r);
        const card = { id: 'debug#0', text: `Debug duel: ${G.meta.title}. The winner asks this card.`, level: 1, wild: false, packName: 'Debug', packColor: null };
        r.offer = { chooserId: plr.userId, targetId: bot.userId, card };
        r.phase = 'offer';
        this.sendState(r, plr);
        this.startDuel(r, G);
    }

    // -----------------------------------------------------------------------------------
    // leaving, disconnects, resume
    // -----------------------------------------------------------------------------------

    closeRoom(r, reason) {
        if (r.duel) { if (r.duel.bot) r.duel.bot.stop(); r.duel.runner.destroy(); r.duel = null; }
        for (const p of r.players.values()) {
            p.roomCode = null;
            if (reason && !p.isBot) this.send(p, messageType.leftRoom, { reason });
        }
        r.players.clear();
        this.rooms.delete(r.code);
        console.log(`[room ${r.code}] closed`);
    }

    /** A player leaves (button, timeout or socket gone for good). */
    leave(plr, reasonForSelf, tellSelf) {
        const r = this.roomOf(plr);
        if (!r) { if (tellSelf) this.error(plr, 'You are not in a room.'); return; }
        if (tellSelf && reasonForSelf) this.send(plr, messageType.leftRoom, { reason: reasonForSelf });
        plr.roomCode = null;

        if (r.hostId === plr.userId || r.isDebug) {
            r.players.delete(plr.userId);
            this.closeRoom(r, 'The host left the room.');
            return;
        }
        // the guest left: back to the lobby with the host alone, code still works
        if (r.duel) { if (r.duel.bot) r.duel.bot.stop(); r.duel.runner.destroy(); r.duel = null; }
        r.removePlayer(plr.userId);
        r.phase = 'lobby';
        r.offer = null;
        r.question = null;
        for (const id of r.players.keys()) { r.held.set(id, null); r.history.set(id, []); }
        r.deck = new Deck(r.deck.packs, r.packIds);
        console.log(`[room ${r.code}] ${plr.name} left, back to lobby`);
        for (const p of r.players.values()) {
            this.sendState(r, p);
            this.send(p, messageType.error, { message: `${plr.name} left the room.`, kind: 'info' });
        }
    }

    onDisconnect(plr) {
        const r = this.roomOf(plr);
        if (!r) return;
        this.broadcastPlayers(r);
        if (r.duel) {
            const i = r.duel.playerIds.indexOf(plr.userId);
            if (i >= 0) r.duel.runner.pause(i, plr.name);
        }
    }

    onResume(plr) {
        const r = this.roomOf(plr);
        if (!r) return false;
        this.sendState(r, plr);
        this.broadcastPlayers(r);
        if (r.duel) {
            const i = r.duel.playerIds.indexOf(plr.userId);
            if (i >= 0) r.duel.runner.resume(i);
        }
        return true;
    }
}
