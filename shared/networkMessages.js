/**
 * @typedef {typeof messageType[keyof typeof messageType]} messageTypeValue
 */

export const messageType = Object.freeze({
    // client -> server
    hello: 'hello',
    resume: 'resume',
    createRoom: 'createRoom',
    joinRoom: 'joinRoom',
    leaveRoom: 'leaveRoom',
    startGame: 'startGame',
    setPacks: 'setPacks',
    pull: 'pull',
    accept: 'accept',
    stealAnswer: 'stealAnswer',
    duelReady: 'duelReady',
    duelInput: 'duelInput',
    duelReport: 'duelReport',
    closeQuestion: 'closeQuestion',
    ping: 'ping',
    debugDuel: 'debugDuel',          // only accepted when the server runs with DEBUG_DUELS=1 (12.4 step 7)

    // server -> client
    welcome: 'welcome',
    roomState: 'roomState',
    players: 'players',
    counts: 'counts',
    cardPulled: 'cardPulled',
    reshuffled: 'reshuffled',
    stealOffer: 'stealOffer',
    offerSent: 'offerSent',
    questionOpen: 'questionOpen',
    questionClosed: 'questionClosed',
    duelIntro: 'duelIntro',
    duelReadyState: 'duelReadyState',
    duelStart: 'duelStart',
    duelState: 'duelState',
    duelPaused: 'duelPaused',
    duelResumed: 'duelResumed',
    duelEnd: 'duelEnd',
    leftRoom: 'leftRoom',
    error: 'error',
    pong: 'pong'
});

const VALID = new Set(Object.values(messageType));

export class networkMessage {
    type;
    data;

    constructor(type, payload) {
        if (!VALID.has(type)) throw new Error(`Bad message type: ${type}`);
        this.type = type;
        this.data = payload;
    }

    toJSON() {
        return JSON.stringify({ type: this.type, data: this.data });
    }

    static from(objString) {
        const obj = JSON.parse(objString);
        if (!obj || typeof obj !== 'object') throw new Error('Bad message');
        return new networkMessage(obj.type, obj.data);
    }
}
