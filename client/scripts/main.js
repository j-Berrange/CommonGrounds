// Entry: socket, screen switching, wiring (section 3).

import { messageType } from '/shared/networkMessages.js';
import { consts, apiUrls, LEVELS, storageKeys, texts, cleanName } from '/shared/constant.js';
import { Deck } from '/shared/deck.js';
import { Connection } from './connection.js';
import { load, save, getCookie, setCookie } from './storage.js';
import { initToasts, toast } from './ui/toast.js';
import { flow, EASE, interrupt } from './ui/motion.js';
import { CardTable, levelColor } from './ui/cardTable.js';
import { PacksPanel } from './ui/packsPanel.js';
import { LobbyModal } from './ui/lobbyModal.js';
import { StealPopup } from './ui/stealPopup.js';
import { QuestionView } from './ui/questionView.js';
import { DuelScreen, loadRegistry } from './duel/duelScreen.js';
import { preload, setAudioMuted, startMenuMusic } from './audio/audio.js';
import { TABLE_SOUNDS } from './audio/sounds.js';
import { setBusy, showLoading } from './ui/busy.js';

// ---------------------------------------------------------------------------------------
// elements (NetworkSync pattern: $ throws on a missing id)
// ---------------------------------------------------------------------------------------
const $ = (id) => {
    const node = document.getElementById(id);
    if (!node) throw new Error(`Missing element: #${id}`);
    return node;
};
const doc = {
    packsButton: $('packs-button'),
    lobbyButton: $('lobby-button'), soundButton: $('sound-button'),
    table: $('table'),
    intro: $('intro'),
    slotA: $('slot-a'), slotB: $('slot-b'), slotC: $('slot-c'), slotD: $('slot-d'),
    acceptButton: $('accept-button'),
    banner: $('question-banner'), bannerRole: $('qb-role'), bannerSub: $('qb-sub'),
    deck: $('deck'), deckLabel: $('deck-label'), optionsButton: $('options-button'), optionsLevel: $('options-level'),
    tableSoundButton: $('table-sound-button'),
    levelPicker: $('level-picker'), levelRows: $('level-rows'),
    duel: $('duel'),
    cardLayer: $('card-layer'),
    scrim: $('scrim'), sidePanel: $('side-panel'), panelLobby: $('panel-lobby'), panelPlayers: $('panel-players'),
    packGroups: $('pack-groups'), packsNote: $('packs-note'),
    lobbyModal: $('lobby-modal'),
    nameInput: $('name-input'), joinNameInput: $('join-name-input'), codeInput: $('code-input'),
    singleButton: $('single-button'), createButton: $('create-button'), joinViewButton: $('join-view-button'),
    joinButton: $('join-button'), joinBackButton: $('join-back-button'),
    codeBox: $('code-box'), codeText: $('code-text'), playerList: $('player-list'),
    startButton: $('start-button'), leaveButton: $('leave-button'),
    stealPopup: $('steal-popup'), stealText: $('steal-text'), stealCard: $('steal-card'),
    duelButton: $('duel-button'), nahButton: $('nah-button'),
    waitingPopup: $('waiting-popup'), waitingText: $('waiting-text'), waitingCard: $('waiting-card'),
    netBanner: $('net-banner'),
    toastContainer: $('toast-container'), toastTemplate: $('toast-template'),
    cardTemplate: $('card-template'), miniCardTemplate: $('mini-card-template'),
    categoryTemplate: $('category-template'), packRowTemplate: $('pack-row-template'), levelRowTemplate: $('level-row-template')
};

initToasts(doc.toastContainer, doc.toastTemplate);

// ---------------------------------------------------------------------------------------
// state
// ---------------------------------------------------------------------------------------
const conn = new Connection();
const state = {
    packs: [],
    level: [1, 2, 3].includes(load(storageKeys.level, 1)) ? load(storageKeys.level, 1) : 1,
    active: new Set(),            // single player packs
    collapsed: null,              // Set of collapsed category names
    deck: null,                   // single player Deck
    mode: 'single',               // 'single' | 'room'
    room: null,                   // { code, phase, hostId, players, packIds, counts, isDebug }
    question: null,               // { card, askerId, answererId, closedByMe, single }
    pullPending: false,
    inDuel: false,
    queuedQuestion: null,
    packsUnconfirmed: 0,          // host: pack changes the server has not answered yet
    levelPickerOpen: false
};

const table = new CardTable({
    layer: doc.cardLayer,
    slots: { a: doc.slotA, b: doc.slotB, c: doc.slotC, d: doc.slotD },
    deck: doc.deck, template: doc.cardTemplate, intro: doc.intro
});
const qv = new QuestionView({ banner: doc.banner, role: doc.bannerRole, sub: doc.bannerSub, button: doc.acceptButton });
const panel = new PacksPanel({
    panel: doc.sidePanel, scrim: doc.scrim, button: doc.packsButton, groupsEl: doc.packGroups, note: doc.packsNote,
    lobbySection: doc.panelLobby, playersEl: doc.panelPlayers,
    categoryTemplate: doc.categoryTemplate, rowTemplate: doc.packRowTemplate,
    onToggle: togglePacks, onCollapse: setCollapsed
});
const modal = new LobbyModal({
    wrap: doc.lobbyModal,
    views: {
        menu: doc.lobbyModal.querySelector('[data-view="menu"]'),
        room: doc.lobbyModal.querySelector('[data-view="room"]'),
        join: doc.lobbyModal.querySelector('[data-view="join"]')
    },
    nameInputs: [doc.nameInput, doc.joinNameInput], codeInput: doc.codeInput,
    codeBox: doc.codeBox, codeText: doc.codeText, playerList: doc.playerList,
    startButton: doc.startButton, leaveButton: doc.leaveButton
});
const steal = new StealPopup({
    stealWrap: doc.stealPopup, stealText: doc.stealText, stealCard: doc.stealCard,
    duelButton: doc.duelButton, nahButton: doc.nahButton,
    waitWrap: doc.waitingPopup, waitText: doc.waitingText, waitCard: doc.waitingCard,
    miniTemplate: doc.miniCardTemplate,
    onAnswer: (wantsDuel) => answerSteal(wantsDuel)
});
const duel = new DuelScreen({ root: doc.duel, conn });
// debug duels (/?duel=<id>) expose the duel screen for testing from the console
// test hooks: ?duel= (debug duel) and ?lag= (lag test, e.g. two tabs in a room)
if (['duel', 'lag'].some(k => new URLSearchParams(location.search).has(k))) window.__duel = duel;

// ---------------------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------------------
const inRoom = () => state.mode === 'room' && !!state.room;
const youId = () => conn.userId;
const isHost = () => inRoom() && state.room.hostId === youId();
const otherPlayer = () => (state.room ? state.room.players.find(p => p.id !== youId()) : null);
const otherName = () => (otherPlayer() ? otherPlayer().name : 'the other player');
const nameOf = (id) => {
    const p = state.room && state.room.players.find(x => x.id === id);
    return p ? p.name : 'Someone';
};

/** Room view of the lobby modal, from state.room. */
function renderRoomView() {
    const { code, players, packIds, hostId } = state.room;
    modal.setRoom({ code, players, packIds, hostId, youId: youId() });
}

function counts() {
    if (inRoom()) return state.room.counts || { 1: { left: 0, total: 0 }, 2: { left: 0, total: 0 }, 3: { left: 0, total: 0 } };
    return state.deck ? state.deck.counts() : { 1: { left: 0, total: 0 }, 2: { left: 0, total: 0 }, 3: { left: 0, total: 0 } };
}

function activeIds() {
    return inRoom() ? new Set(state.room.packIds) : state.active;
}

function setLevel(n, { quiet = false } = {}) {
    if (![1, 2, 3].includes(n)) return;
    state.level = n;
    save(storageKeys.level, n);
    document.documentElement.style.setProperty('--accent', levelColor(n));
    updateDeckLabel();
    if (state.levelPickerOpen) renderLevelRows();
    doc.optionsLevel.textContent = String(n);
    if (!quiet) doc.deck.setAttribute('aria-label', `Deck, level ${n}. Tap to pull a card.`);
}

/** Header buttons: nothing during a duel; Packs only outside a running online game (the lobby is fine). */
function refreshTopButtons() {
    const gameRunning = inRoom() && state.room.phase !== 'lobby';
    doc.lobbyButton.disabled = !!state.inDuel;
    doc.packsButton.disabled = !!state.inDuel || gameRunning;
    doc.optionsButton.disabled = !!state.inDuel;
    if (doc.packsButton.disabled && panel.isOpen) panel.close();
}

function updateDeckLabel() {
    const c = counts()[state.level];
    const L = LEVELS[state.level - 1];
    doc.deckLabel.textContent = `Level ${L.n} · ${L.name} · ${texts.left(c ? c.left : 0)}`;
}

/** Can this player pull right now? */
function canPull() {
    if (state.inDuel || state.levelPickerOpen || modal.isOpen) return false;
    if (!table.canPull()) return false;
    if (inRoom()) {
        const ph = state.room.phase;
        if (ph === 'searching') return !state.pullPending;
        if (ph === 'question') return !!(state.question && state.question.closedByMe) && !state.pullPending;
        return false;
    }
    return !state.question;
}

function refreshDeck() {
    let enabled;
    if (inRoom()) {
        const ph = state.room.phase;
        enabled = ph === 'searching' || (ph === 'question' && !!(state.question && state.question.closedByMe));
    } else enabled = !state.question;
    table.setDeckEnabled(enabled);
    updateDeckLabel();
}

/** Puts the Accept / Close button in the right state for what is on the table. */
function refreshAction() {
    if (state.question && !state.question.closedByMe) {
        const q = state.question;
        const role = q.single ? 'single' : (q.askerId === youId() ? 'asking' : 'answering');
        qv.set('question', { role, otherName: otherName() });
        return;
    }
    const held = table.held();
    if (!held) { qv.set('idle'); return; }
    if (inRoom() && state.room.phase === 'question') {
        qv.set('blocked', { label: `Waiting for ${otherName()}…` });
        return;
    }
    if (inRoom() && state.room.phase !== 'searching') { qv.set('idle'); return; }
    qv.set('accept');
}

// ---------------------------------------------------------------------------------------
// packs
// ---------------------------------------------------------------------------------------
async function fetchPacks() {
    try {
        const res = await fetch(apiUrls.getPacks, { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const list = await res.json();
        state.packs = Array.isArray(list) ? list : [];
    } catch (err) {
        console.error('packs', err);
        toast('Could not load the card packs. Check your connection.', 'error');
    }
    if (!state.packs.length) toast(texts.noPacksOnServer, 'info');
}

function initSingleDeck() {
    const known = new Set(state.packs.map(p => p.id));
    const stored = load(storageKeys.active, null);
    let ids = Array.isArray(stored) ? stored.filter(id => known.has(id)) : state.packs.filter(p => p.core).map(p => p.id);
    if (Array.isArray(stored) && stored.length && !ids.length) ids = state.packs.filter(p => p.core).map(p => p.id);
    state.active = new Set(ids);
    state.deck = new Deck(state.packs, [...state.active]);
}

function initCollapsed() {
    const stored = load(storageKeys.collapsed, null);
    if (Array.isArray(stored)) { state.collapsed = new Set(stored); return; }
    // first category open, the others closed
    const cats = [...new Set(state.packs.map(p => p.category))];
    state.collapsed = new Set(cats.slice(1));
}

function setCollapsed(category, collapsed) {
    if (collapsed) state.collapsed.add(category); else state.collapsed.delete(category);
    save(storageKeys.collapsed, [...state.collapsed]);
}

function renderPanel() {
    panel.render({ packs: state.packs, active: activeIds(), collapsed: state.collapsed, readOnly: inRoom() && !isHost() });
    panel.setPlayers(inRoom() ? state.room.players : null, youId());
}

function togglePacks(ids, on) {
    if (inRoom()) {
        if (!isHost()) { toast('The host picks the packs.', 'info'); return; }
        const next = new Set(state.room.packIds);
        for (const id of ids) on ? next.add(id) : next.delete(id);
        if (!conn.send(messageType.setPacks, { packIds: [...next] })) { toast('Reconnecting. Try again in a moment.', 'info'); return; }
        // at once, not when the server answers: the next tap builds on this list
        state.packsUnconfirmed++;
        state.room.packIds = [...next];
        renderPanel();
        renderRoomView();
        if (!next.size) toast(texts.noActivePacks, 'info');
        return;
    }
    for (const id of ids) on ? state.active.add(id) : state.active.delete(id);
    save(storageKeys.active, [...state.active]);
    state.deck.setActive([...state.active]);
    renderPanel();
    updateDeckLabel();
    if (!state.active.size) toast(texts.noActivePacks, 'info');
}

// ---------------------------------------------------------------------------------------
// pulling, accepting, closing
// ---------------------------------------------------------------------------------------
function pull() {
    if (!canPull()) return;
    if (inRoom()) {
        state.pullPending = true;
        const answer = conn.waitFor([messageType.cardPulled, messageType.error, messageType.roomState]);
        conn.send(messageType.pull, { level: state.level });
        doc.deck.classList.add('is-busy');          // spinner shows only if the answer takes a moment (CSS delay)
        answer.catch((err) => { state.pullPending = false; toast(err.message, 'error'); })
            .finally(() => doc.deck.classList.remove('is-busy'));
        return;
    }
    const res = state.deck.pull(state.level);
    if (!res.ok) {
        toast(res.error === 'noActivePacks' ? texts.noActivePacks : texts.levelEmpty(state.level), 'info');
        return;
    }
    if (res.reshuffled) toast(texts.reshuffled(state.level), 'info');
    table.pull(res.card);
    refreshAction();
    updateDeckLabel();
}

function onActionButton() {
    if (qv.mode === 'question') return closeQuestion();
    if (qv.mode !== 'accept') return;
    const held = table.held();
    if (!held) return;
    if (inRoom()) {
        if (doc.acceptButton.classList.contains('is-busy')) return;
        const done = setBusy(doc.acceptButton, 'Accepting…');
        const answer = conn.waitFor([messageType.stealOffer, messageType.offerSent, messageType.questionOpen, messageType.roomState, messageType.error]);
        conn.send(messageType.accept, { cardId: held.id });
        answer.catch((err) => toast(err.message, 'error')).finally(() => { done({ restoreText: false }); refreshAction(); });
        return;
    }
    state.question = { card: held, single: true, closedByMe: false };
    refreshAction();
    refreshDeck();
}

/** STEAL? answer: spinner on the pressed button until the duel or the question starts. */
function answerSteal(wantsDuel) {
    const btn = wantsDuel ? doc.duelButton : doc.nahButton;
    const done = setBusy(btn, wantsDuel ? 'Starting…' : 'Sending…');
    const answer = conn.waitFor([messageType.duelIntro, messageType.questionOpen, messageType.roomState, messageType.error]);
    conn.send(messageType.stealAnswer, { duel: wantsDuel });
    // roomState: a reconnect. If the offer is still open, the answer got lost
    answer.then(({ type }) => { done(); if (type === messageType.error || type === messageType.roomState) steal.reopen(); })
        .catch((err) => { done(); toast(err.message, 'error'); steal.reopen(); });
}

function closeQuestion() {
    if (!state.question) return;
    table.closeQuestion();
    if (inRoom()) {
        state.question.closedByMe = true;
        conn.send(messageType.closeQuestion, {});
    } else {
        state.question = null;
    }
    refreshAction();
    refreshDeck();
}

function openQuestion({ card, askerId, answererId }) {
    steal.hide();
    state.room.phase = 'question';
    state.question = { card, askerId, answererId, closedByMe: false };
    table.presentInA(card);
    refreshAction();
    refreshDeck();
}

// ---------------------------------------------------------------------------------------
// level picker (5.4)
// ---------------------------------------------------------------------------------------
function renderLevelRows() {
    const c = counts();
    doc.levelRows.replaceChildren();
    for (const L of LEVELS) {
        const row = doc.levelRowTemplate.content.firstElementChild.cloneNode(true);
        row.style.setProperty('--lvl', L.color);
        row.querySelector('.level-num').textContent = String(L.n);
        row.querySelector('.level-name').textContent = L.name;
        row.querySelector('.level-blurb').textContent = L.blurb;
        row.querySelector('.level-left').textContent = texts.left(c[L.n] ? c[L.n].left : 0);
        row.setAttribute('aria-pressed', String(L.n === state.level));
        row.addEventListener('click', () => { setLevel(L.n); closeLevelPicker(); });
        doc.levelRows.appendChild(row);
    }
}

// what the level picker covers: the cards, the history row and the stage ("Pull first card", banner, button)
const tableBehindPicker = () => [doc.cardLayer, doc.table.querySelector('.history'), doc.table.querySelector('.stage')];

function openLevelPicker() {
    if (state.levelPickerOpen || state.inDuel) return;
    state.levelPickerOpen = true;
    renderLevelRows();
    doc.levelPicker.hidden = false;
    doc.optionsButton.setAttribute('aria-expanded', 'true');
    flow([[
        { el: doc.levelPicker, keyframes: [{ opacity: 0, transform: 'translateY(28px)' }, { opacity: 1, transform: 'none' }], duration: 340, easing: EASE.out },
        ...tableBehindPicker().map(el => ({ el, keyframes: [{ opacity: 0 }], duration: 220, easing: EASE.in }))
    ]]);
    const current = doc.levelRows.children[state.level - 1];
    if (current) current.focus({ preventScroll: true });
}

function closeLevelPicker() {
    if (!state.levelPickerOpen) return;
    state.levelPickerOpen = false;
    doc.optionsButton.setAttribute('aria-expanded', 'false');
    // in sequence, no overlap: the picker leaves completely, then the table fades back in
    flow([
        { el: doc.levelPicker, keyframes: [{ opacity: 0, transform: 'translateY(40px)' }], duration: 340, easing: EASE.in,
          onEnd: () => { if (!state.levelPickerOpen) doc.levelPicker.hidden = true; } },
        tableBehindPicker().map(el => ({ el, keyframes: [{ opacity: 1 }], duration: 340, easing: EASE.out }))
    ], 0);
    doc.deck.focus({ preventScroll: true });
}

// ---------------------------------------------------------------------------------------
// modes
// ---------------------------------------------------------------------------------------
function resetTable() {
    table.reset();
    state.question = null;
    state.pullPending = false;
    qv.set('idle');
    refreshDeck();
}

/** Back to single player: leaves networking, fresh deck and table. */
async function goSingle({ refetch = false } = {}) {
    if (state.inDuel) { duel.close(); state.inDuel = false; doc.cardLayer.classList.remove('hidden'); }
    steal.hide();
    conn.close();
    state.mode = 'single';
    state.room = null;
    state.queuedQuestion = null;
    if (refetch) { await fetchPacks(); }
    initSingleDeck();
    resetTable();
    renderPanel();
    refreshTopButtons();
}

function connectedName() {
    const name = cleanName(modal.nameValue());
    if (!name) {
        modal.markNameInvalid();
        toast('Pick a name of 1 to 20 characters.', 'error');
        return null;
    }
    setCookie(consts.nameCookie, name);
    return name;
}

async function ensureConnected(name) {
    if (conn.isOpen() && conn.userId && conn.name !== name) {
        if (inRoom()) { conn.send(messageType.leaveRoom, {}); goSingle(); }     // that room is gone for this page too
        else conn.close();
    }
    conn.wanted = true;
    await conn.hello(name);
}

async function createRoom() {
    const name = connectedName();
    if (!name) return;
    const done = setBusy(doc.createButton, 'Creating room…');
    try {
        await ensureConnected(name);
        const answer = conn.waitFor([messageType.roomState, messageType.error]);
        conn.send(messageType.createRoom, { packIds: [...state.active] });
        await answer;
    } catch (err) {
        toast(err.message || 'Cannot reach the server.', 'error');
    } finally {
        done();
        if (!inRoom()) conn.close();        // or it keeps reconnecting, and resets the single player table
    }
}

async function joinRoom() {
    const name = connectedName();
    if (!name) return;
    const code = doc.codeInput.value.toUpperCase().replace(/\s+/g, '');
    if (code.length !== consts.roomCodeLength) {
        doc.codeInput.classList.add('invalid');
        toast(`A room code has ${consts.roomCodeLength} characters.`, 'error');
        return;
    }
    doc.codeInput.classList.remove('invalid');
    const done = setBusy(doc.joinButton, 'Joining…');
    try {
        await ensureConnected(name);
        const answer = conn.waitFor([messageType.roomState, messageType.error]);
        conn.send(messageType.joinRoom, { code });
        await answer;
    } catch (err) {
        toast(err.message || 'Cannot reach the server.', 'error');
    } finally {
        done();
        if (!inRoom()) conn.close();
    }
}

// ---------------------------------------------------------------------------------------
// server messages
// ---------------------------------------------------------------------------------------
conn.on(messageType.roomState, (s) => {
    const prev = state.room;
    const fresh = !prev || prev.code !== s.code || state.mode !== 'room';
    state.mode = 'room';
    state.room = { code: s.code, phase: s.phase, hostId: s.hostId, players: s.players, packIds: s.packIds, counts: s.counts, isDebug: s.isDebug };
    state.pullPending = false;
    state.queuedQuestion = null;        // this snapshot is newer
    state.packsUnconfirmed = 0;
    renderRoomView();
    renderPanel();

    if (s.phase === 'lobby') {
        if (state.inDuel) { duel.close(); state.inDuel = false; doc.cardLayer.classList.remove('hidden'); }
        steal.hide();
        if (fresh || (prev && prev.phase !== 'lobby')) resetTable();
        if (!s.isDebug) modal.open('room');
        refreshDeck();
        refreshTopButtons();
        return;
    }

    // a game is running: close the lobby and redraw everything from the snapshot
    modal.close();
    loadRegistry().catch(() => { });   // prefetch the minigames
    if (prev && prev.phase === 'lobby' && s.phase === 'searching') {
        resetTable();
        refreshTopButtons();
        return;
    }
    const q = s.question;
    state.question = q ? { card: q.card, askerId: q.askerId, answererId: q.answererId, closedByMe: q.closed.includes(youId()) } : null;
    const showQ = q && !state.question.closedByMe;
    table.restore({
        a: showQ ? q.card : s.you.heldCard,
        history: s.you.history,
        hiddenHeld: showQ && s.you.heldCard && s.you.heldCard.id !== q.card.id ? s.you.heldCard : null
    });
    if (!s.you.heldCard && !showQ && !s.you.history.length) table.showIntro();
    const offerWasOpen = steal.current === 'steal';
    steal.hide();
    // a running duel owns the screen: after a reconnect nothing of the table (offer popups,
    // lobby, packs, level picker) may open on top of it. The offer stays decided by the duel.
    const duelRunning = !!(s.duel && s.duel.intro);
    if (duelRunning) {
        if (panel.isOpen) panel.close();
        if (state.levelPickerOpen) closeLevelPicker();
        modal.close();
    }
    if (s.offer && !duelRunning) {
        if (s.offer.targetId === youId()) steal.showOffer({ fromName: s.offer.chooserName, card: s.offer.card, again: offerWasOpen });
        else {
            if (!s.you.heldCard) table.restore({ a: s.offer.card, history: s.you.history });
            steal.showWaiting({ toName: s.offer.targetName, card: s.offer.card });
        }
    }
    if (duelRunning) {
        state.inDuel = true;
        doc.cardLayer.classList.add('hidden');
        refreshTopButtons();
        duel.intro(s.duel.intro, { resume: s.duel });
    } else if (state.inDuel) {
        duel.close();
        state.inDuel = false;
        doc.cardLayer.classList.remove('hidden');
    }
    refreshTopButtons();
    refreshAction();
    refreshDeck();
});

conn.on(messageType.players, ({ players }) => {
    if (!state.room) return;
    const before = state.room.players.length;
    state.room.players = players;
    renderRoomView();
    renderPanel();
    if (state.room.phase === 'lobby' && players.length > before && isHost()) {
        const joined = players.find(p => p.id !== youId());
        if (joined) toast(`${joined.name} joined.`, 'success');
    }
});

conn.on(messageType.counts, ({ counts: c, packIds }) => {
    if (!state.room) return;
    state.room.counts = c;
    if (state.packsUnconfirmed > 0) state.packsUnconfirmed--;
    // an answer to an older change must not undo a newer one
    if (Array.isArray(packIds) && !state.packsUnconfirmed) state.room.packIds = packIds;
    renderPanel();
    renderRoomView();
    updateDeckLabel();
    if (state.levelPickerOpen) renderLevelRows();
});

conn.on(messageType.cardPulled, ({ card, counts: c }) => {
    state.pullPending = false;
    if (!state.room) return;
    state.room.counts = c;
    table.pull(card);
    refreshAction();
    updateDeckLabel();
});

conn.on(messageType.reshuffled, ({ level }) => toast(texts.reshuffled(level), 'info'));

conn.on(messageType.stealOffer, ({ fromName, card }) => {
    if (!state.room || state.inDuel) return;
    state.room.phase = 'offer';
    if (panel.isOpen) panel.close();
    if (state.levelPickerOpen) closeLevelPicker();
    steal.showOffer({ fromName, card });
    refreshAction();
    refreshDeck();
});

conn.on(messageType.offerSent, ({ toName, card }) => {
    if (!state.room || state.inDuel) return;
    state.room.phase = 'offer';
    steal.showWaiting({ toName, card });
    refreshAction();
    refreshDeck();
});

conn.on(messageType.questionOpen, (data) => {
    if (!state.room) return;
    if (state.inDuel) { state.queuedQuestion = data; return; }
    openQuestion(data);
});

conn.on(messageType.questionClosed, ({ byId, bothClosed }) => {
    if (!state.room) return;
    if (byId === youId() && state.question) state.question.closedByMe = true;
    if (bothClosed) {
        state.room.phase = 'searching';
        state.question = null;
    }
    refreshAction();
    refreshDeck();
});

conn.on(messageType.duelIntro, (data) => {
    state.inDuel = true;
    if (panel.isOpen) panel.close();
    if (state.levelPickerOpen) closeLevelPicker();
    modal.close();
    refreshTopButtons();
    steal.hide({ toDuel: true });
    flow([{ el: doc.cardLayer, keyframes: [{ opacity: 0 }], duration: 260, easing: EASE.in }])
        .then(() => { if (state.inDuel) doc.cardLayer.classList.add('hidden'); });
    if (state.room) state.room.phase = 'duel';
    refreshAction();
    duel.intro(data);
});

conn.on(messageType.duelReadyState, (d) => duel.onReadyState(d));
conn.on(messageType.duelStart, ({ startAt }) => duel.start(startAt));
conn.on(messageType.duelState, (d) => duel.onState(d));
conn.on(messageType.duelPaused, (d) => duel.onPaused(d));
conn.on(messageType.duelResumed, (d) => duel.onResumed(d));

conn.on(messageType.duelEnd, async ({ winnerId, winnerName, reason }) => {
    const data = duel.data;
    const me = duel.data ? duel.data.playerIndex : 0;
    const winnerIndex = winnerId === youId() ? me : (me === 0 ? 1 : 0);
    const names = duel.data ? duel.data.playerNames : [];
    const loserName = names[winnerIndex === 0 ? 1 : 0] || otherName();
    await duel.showResult({ winnerName, winnerIndex, reason, loserName });
    if (!state.inDuel || duel.data !== data) return;        // a reconnect has already redrawn everything
    // flow back: the table fades in while the duel screen leaves (overlapping)
    doc.cardLayer.classList.remove('hidden');
    interrupt(doc.cardLayer);
    flow([{ el: doc.cardLayer, keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 380, easing: EASE.out, offset: 140 }]);
    await duel.leave();
    state.inDuel = false;
    refreshTopButtons();
    const q = state.queuedQuestion;
    state.queuedQuestion = null;
    if (q && state.room) openQuestion(q);
});

conn.on(messageType.leftRoom, ({ reason }) => {
    const wasRoom = inRoom();
    modal.close();
    goSingle();
    if (reason) toast(reason, reason.startsWith('Debug') || reason.startsWith('You') ? 'info' : 'error');
    else if (wasRoom) toast('The room has closed.', 'info');
});

conn.on(messageType.error, ({ message, kind }) => {
    state.pullPending = false;
    state.packsUnconfirmed = 0;
    if (message) toast(message, kind || 'error');
});

conn.onStatus((s) => {
    doc.netBanner.hidden = s !== 'reconnecting';
    if (s === 'reconnecting') duel.onOffline();
    if (s === 'replaced') {
        toast('Your room is now open in another tab.', 'info');
        modal.close();
        goSingle();
    }
    if (s === 'expired') {
        toast('The connection to your room was lost for too long.', 'error');
        goSingle();
    }
});

// ---------------------------------------------------------------------------------------
// UI events
// ---------------------------------------------------------------------------------------
table.bindDeck({ onTap: pull });
doc.optionsButton.addEventListener('click', () => (state.levelPickerOpen ? closeLevelPicker() : openLevelPicker()));
doc.acceptButton.addEventListener('click', onActionButton);
doc.lobbyButton.addEventListener('click', () => {
    if (panel.isOpen) panel.close();
    modal.open(inRoom() && state.room.phase === 'lobby' ? 'room' : 'menu');
});
doc.singleButton.addEventListener('click', async () => {
    if (inRoom()) conn.send(messageType.leaveRoom, {});
    modal.close();
    const loaded = showLoading('Loading the cards…');
    try { await goSingle({ refetch: true }); } finally { loaded(); }
    renderPanel();
    updateDeckLabel();
});
doc.createButton.addEventListener('click', createRoom);
doc.joinViewButton.addEventListener('click', () => modal.showView('join'));
doc.joinBackButton.addEventListener('click', () => modal.showView('menu'));
doc.joinButton.addEventListener('click', joinRoom);
doc.codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom(); });
doc.startButton.addEventListener('click', async () => {
    const done = setBusy(doc.startButton, 'Starting…');
    try {
        const answer = conn.waitFor([messageType.roomState, messageType.error]);
        conn.send(messageType.startGame, {});
        await answer;
    } catch (err) {
        toast(err.message, 'error');
    } finally {
        done({ restoreText: false });
        if (state.room) renderRoomView();
    }
});
doc.leaveButton.addEventListener('click', () => {
    conn.send(messageType.leaveRoom, {});
    modal.showView('menu');
});
doc.codeBox.addEventListener('click', async () => {
    const code = doc.codeText.textContent;
    try {
        await navigator.clipboard.writeText(code);
        toast('Copied', 'success');
    } catch (e) {
        const range = document.createRange();
        range.selectNodeContents(doc.codeText);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        toast('Press copy to copy the code.', 'info');
    }
});

// mute: all sound and music, remembered on this phone. One button in the header (duels), one on the table
const soundButtons = [doc.soundButton, doc.tableSoundButton];
doc.tableSoundButton.append(doc.soundButton.querySelector('svg').cloneNode(true));
function setMuted(on) {
    setAudioMuted(on);
    for (const b of soundButtons) b.setAttribute('aria-pressed', String(on));
}
setMuted(load(storageKeys.muted, false) === true);
for (const b of soundButtons) b.addEventListener('click', () => {
    const on = b.getAttribute('aria-pressed') !== 'true';
    setMuted(on);
    save(storageKeys.muted, on);
    b.blur();                           // or Space (a game key, or pull a card) would press it again
});

// the menu music waits for the first tap: browsers allow no sound before it
startMenuMusic();

// every tap, not only the first: a phone call or switching apps can stop the sound again.
// It also loads the table's effects (once; again after a failed download)
const wakeAudio = () => preload(TABLE_SOUNDS);
for (const type of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(type, wakeAudio, { capture: true, passive: true });

// keyboard (13)
window.addEventListener('keydown', (e) => {
    if (state.inDuel) return;                         // duel controls own the keyboard; Escape never closes a duel
    const t = e.target;
    const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    if (e.key === 'Escape') {
        if (!doc.stealPopup.hidden && steal.current === 'steal') return;   // the offer must be answered
        if (state.levelPickerOpen) { closeLevelPicker(); return; }
        if (modal.isOpen) { modal.close(); return; }
        if (panel.isOpen) { panel.close(); return; }
        return;
    }
    if (typing || modal.isOpen || steal.current || e.ctrlKey || e.metaKey || e.altKey) return;
    const role = t && t.getAttribute ? t.getAttribute('role') : null;     // target may be document/window
    const onButton = t && (t.tagName === 'BUTTON' || role === 'button' || role === 'switch');
    if (e.code === 'Space' && !onButton) { e.preventDefault(); pull(); return; }
    if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') {
        setLevel(Number(e.code.slice(-1)));
        if (state.levelPickerOpen) closeLevelPicker();
        return;
    }
    if (e.code === 'KeyL') { state.levelPickerOpen ? closeLevelPicker() : openLevelPicker(); return; }
    if (e.key === 'Enter' && !onButton && !doc.acceptButton.hidden && !doc.acceptButton.disabled) {
        e.preventDefault();
        onActionButton();
    }
});

// ---------------------------------------------------------------------------------------
// start
// ---------------------------------------------------------------------------------------
async function boot() {
    setLevel(state.level, { quiet: true });
    modal.setName(getCookie(consts.nameCookie) || '');
    const loaded = showLoading('Loading the cards…');
    try { await fetchPacks(); } finally { loaded(); }
    initSingleDeck();
    initCollapsed();
    renderPanel();
    refreshDeck();
    qv.set('idle');

    const params = new URLSearchParams(location.search);
    const debugId = params.get('duel');
    if (debugId) {
        // /?duel=<id> with DEBUG_DUELS=1: a duel against the bot (12.4 step 7)
        try {
            const name = cleanName(getCookie(consts.nameCookie) || '') || 'Tester';
            conn.wanted = true;
            const loaded = showLoading('Starting the debug duel…');
            try {
                await conn.hello(name);
                const answer = conn.waitFor([messageType.duelIntro, messageType.roomState, messageType.error]);
                conn.send(messageType.debugDuel, { gameId: debugId });
                await answer;
            } finally { loaded(); }
        } catch (err) {
            toast(err.message || 'Cannot reach the server.', 'error');
        }
        return;
    }
    if (conn.resumeToken) {
        conn.wanted = true;
        const loaded = showLoading('Reconnecting to your room…');
        try {
            await conn.resume();
        } catch (err) {
            // only an expired session is final. After a network problem the normal reconnect goes on
            if (err.code === 'resumeFailed') conn.close();
            else if (conn.wanted && !conn.isOpen()) conn.scheduleReconnect();
        } finally {
            loaded();
        }
    }
}

boot();
