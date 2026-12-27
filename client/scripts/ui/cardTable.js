// The card table (5.2, 5.3): slot a (the pulled card), history slots b, c, d, and the deck.
// Every card lives in one fixed layer and is moved between slot rectangles with transforms,
// so animation #1 (deck -> a) and #2 (a -> b -> c -> d) are plain Web Animations.

import { LEVELS } from '/shared/constant.js';
import { flow, EASE, interrupt, reducedMotion } from './motion.js';
import { play } from '../audio/audio.js';

const SLOTS = ['a', 'b', 'c', 'd'];
const Z = { a: 40, b: 30, c: 20, d: 10, flying: 50 };
// deck backs: top first; the last one hides behind the third
const DECK_POS = [
    { x: 0, y: 0, r: 0, o: 1 },
    { x: -6, y: -3, r: -3.5, o: 1 },
    { x: 7, y: -6, r: 4, o: 1 },
    { x: 7, y: -6, r: 4, o: 0 }
];
const D = { lift: 280, settle: 300, travel: 420, flip: 360, shift: 420 };
const FLIP_SOUND_LEAD = 80;     // ms: the snap comes a moment into the recording, and should land on the turn

export function levelColor(level) {
    const L = LEVELS.find(l => l.n === level) || LEVELS[0];
    return L.color;
}

/** Fills a card (or mini card) element from a card object. Text only via textContent. */
export function fillCard(root, card) {
    root.style.setProperty('--lvl', levelColor(card.level));
    root.classList.toggle('wild', !!card.wild);
    const lvl = root.querySelector('.card-level');
    if (lvl) lvl.textContent = `Level ${card.level}`;
    const name = root.querySelector('.card-pack-name');
    if (name) name.textContent = card.packName || '';
    const dot = root.querySelector('.card-pack .dot');
    if (dot) dot.style.background = card.packColor || 'var(--ink)';
    const text = root.querySelector('.card-text, .mini-card-text');
    if (text) {
        text.textContent = card.text;
        text.classList.toggle('long', card.text.length > 130 && card.text.length <= 220);
        text.classList.toggle('xlong', card.text.length > 220);
    }
}

export class CardTable {
    /**
     * @param {object} o
     * @param {HTMLElement} o.layer      fixed layer holding the moving cards
     * @param {{a,b,c,d}} o.slots        placeholder elements
     * @param {HTMLElement} o.deck
     * @param {HTMLTemplateElement} o.template
     * @param {HTMLElement} o.intro
     */
    constructor({ layer, slots, deck, template, intro }) {
        this.layer = layer;
        this.slots = slots;
        this.deck = deck;
        this.template = template;
        this.intro = intro;
        this.cards = { a: null, b: null, c: null, d: null };   // { el, card }
        this.hiddenHeld = null;                                  // target's own card during a question
        this.busyUntil = 0;
        this.introShown = true;
        this.deckOrder = [...deck.querySelectorAll('.deck-card')];
        this.layoutDeck();
        new ResizeObserver(() => this.relayout()).observe(document.documentElement);
        window.addEventListener('resize', () => this.relayout());
    }

    // ---------------------------------------------------------------- geometry
    rect(slot) { return this.slots[slot].getBoundingClientRect(); }

    /** transform that puts a full-size card exactly over `slot` */
    slotT(slot, dy = 0) {
        const a = this.rect('a');
        const r = this.rect(slot);
        const s = a.width ? r.width / a.width : 1;
        return `translate(${r.left}px, ${r.top + dy}px) scale(${s})`;
    }

    /** unscaled card height that fills `slot` (history slots are taller than slot a, so the card grows instead of stretching its text) */
    slotH(slot) {
        const a = this.rect('a');
        const r = this.rect(slot);
        return a.width && r.width ? r.height * a.width / r.width : a.height;
    }

    deckT(dy = 0) {
        const a = this.rect('a');
        const r = this.deck.getBoundingClientRect();
        const s = a.width ? r.width / a.width : 1;
        return `translate(${r.left}px, ${r.top + dy}px) scale(${s})`;
    }

    relayout() {
        const w = this.rect('a').width;
        for (const slot of SLOTS) {
            const c = this.cards[slot];
            if (!c) continue;
            interrupt(c.el);
            c.el.style.opacity = '1';           // it may have been stopped while it was still fading in
            c.el.classList.remove('lifted');
            c.el.style.width = `${w}px`;
            c.el.style.height = `${this.slotH(slot)}px`;
            c.el.style.transform = this.slotT(slot);
        }
        if (this.hiddenHeld) {
            this.hiddenHeld.el.style.width = `${w}px`;
            this.hiddenHeld.el.style.height = `${this.rect('a').height}px`;
            this.hiddenHeld.el.style.transform = this.slotT('a');
        }
    }

    layoutDeck() {
        this.deckOrder.forEach((el, i) => {
            const p = DECK_POS[i];
            el.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`;
            el.style.opacity = p.o;
            el.style.zIndex = String(DECK_POS.length - i);
            el.classList.toggle('top', i === 0);     // only the top card shows the name
        });
    }

    // ---------------------------------------------------------------- cards
    makeCard(card) {
        const el = this.template.content.firstElementChild.cloneNode(true);
        fillCard(el, card);
        el.style.width = `${this.rect('a').width}px`;
        el.style.height = `${this.rect('a').height}px`;
        el.dataset.cardId = card.id;
        this.layer.appendChild(el);
        return { el, card };
    }

    held() { return this.cards.a ? this.cards.a.card : null; }

    canPull() { return performance.now() >= this.busyUntil; }

    hideIntro() {
        if (!this.introShown) return;
        this.introShown = false;
        flow([{ el: this.intro, keyframes: [{ opacity: 0, transform: 'translateY(-10px)' }], duration: 240, easing: EASE.in }])
            .then(() => { this.intro.hidden = true; });
    }

    showIntro() {
        this.introShown = true;
        this.intro.hidden = false;
        interrupt(this.intro);
        this.intro.style.opacity = '';
        this.intro.style.transform = '';
    }

    /** Animation #2 as a group of steps: a -> b, b -> c, c -> d; the old d stands still and is covered. */
    shiftSteps() {
        const { a, b, c, d } = this.cards;
        if (!a) return null;
        const steps = [];
        const move = (item, to) => {
            item.el.classList.remove('lifted');
            item.el.style.zIndex = String(Z[to]);
            steps.push({ el: item.el, keyframes: [{ transform: this.slotT(to), height: `${this.slotH(to)}px` }], duration: D.shift, easing: EASE.inOut });
        };
        move(a, 'b');
        if (b) move(b, 'c');
        if (c) move(c, 'd');
        const oldD = c ? d : null;
        this.cards = { a: null, b: a, c: b, d: c || d };
        this.pendingCover = oldD ? { under: oldD, over: c } : null;
        return steps;
    }

    /** After flow() started: remove the old d card only once the card from c has covered it. */
    removeCovered() {
        const p = this.pendingCover;
        this.pendingCover = null;
        if (!p) return;
        const anims = p.over.el.getAnimations().filter(a => a.constructor === Animation);
        Promise.all(anims.map(a => a.finished.catch(() => null))).then(() => p.under.el.remove());
    }

    /** Pull: animation #2 (if a card is on the table) flowing into animation #1. */
    pull(card) {
        this.hideIntro();
        const shift = this.shiftSteps();
        const item = this.makeCard(card);
        const { el } = item;
        const inner = el.querySelector('.card-inner');
        el.style.zIndex = String(Z.flying);
        el.style.transform = this.deckT();
        inner.style.transform = 'rotateY(180deg)';
        el.style.opacity = '0';
        el.classList.add('lifted');

        // the deck: top card is taken, the others rotate forward into a neat stack
        const taken = this.deckOrder.shift();
        this.deckOrder.push(taken);
        const settle = this.deckOrder.map((dEl, i) => {
            const p = DECK_POS[i];
            dEl.style.zIndex = String(DECK_POS.length - i);
            dEl.classList.toggle('top', i === 0);
            if (dEl === taken) {
                interrupt(dEl);
                dEl.style.opacity = '0';
                dEl.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`;
                return null;
            }
            return { el: dEl, keyframes: [{ transform: `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`, opacity: p.o }], duration: D.settle, easing: EASE.out };
        }).filter(Boolean);
        // the hidden back card fades in at the bottom of the stack
        settle.push({ el: taken, keyframes: [{ opacity: 0 }, { opacity: DECK_POS[3].o }], duration: D.settle, easing: EASE.out, interrupt: false });

        const steps = [];
        if (shift) steps.push(shift);
        steps.push([
            { el, keyframes: [{ opacity: 1, transform: this.deckT() }, { opacity: 1, transform: this.deckT(-46) }], duration: D.lift, easing: EASE.out }
        ]);
        steps.push(settle);
        steps.push({ el, keyframes: [{ transform: this.slotT('a') }], duration: D.travel, easing: EASE.inOut });
        steps.push({ el: inner, keyframes: [{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }], duration: D.flip, easing: EASE.out });

        const durations = [];
        if (shift) durations.push(D.shift);
        durations.push(D.lift, D.settle, D.travel, D.flip);
        let total = 0;
        durations.forEach((d, i) => { total += i === durations.length - 1 ? d : d - 200; });
        this.busyUntil = performance.now() + (reducedMotion() ? 0 : total - 200);

        this.cards.a = item;
        flow(steps).then(() => {
            if (this.cards.a === item) { el.classList.remove('lifted'); el.style.zIndex = String(Z.a); }
        });
        this.removeCovered();
        this.flipSound(el, inner, reducedMotion() ? 0 : total - D.flip - FLIP_SOUND_LEAD);
        return true;
    }

    /** The snap of a pulled card turning over, `ms` after its animation really started (a slow phone starts it late). */
    flipSound(el, inner, ms) {
        const anim = inner.getAnimations()[0];
        if (!anim) return;
        anim.ready.then(() => setTimeout(() => {
            if (el.isConnected) play('main-card-flip');         // not if the table was redrawn meanwhile
        }, ms)).catch(() => { /* cancelled: the card never turned */ });
    }

    /** Puts a card in slot a without the deck animation (question card for the other player). */
    presentInA(card) {
        if (this.cards.a && this.cards.a.card.id === card.id) return;
        this.hideIntro();
        const steps = [];
        if (this.cards.a) {
            // the target's own card steps aside until the question is closed
            this.hiddenHeld = this.cards.a;
            const hEl = this.hiddenHeld.el;
            steps.push({ el: hEl, keyframes: [{ opacity: 0, transform: this.slotT('a', 14) }], duration: 240, easing: EASE.in });
        }
        const item = this.makeCard(card);
        item.el.style.zIndex = String(Z.a);
        item.el.style.opacity = '0';
        item.el.style.transform = this.slotT('a', -18);
        item.el.classList.add('lifted');
        steps.push({ el: item.el, keyframes: [{ opacity: 1, transform: this.slotT('a') }], duration: 380, easing: EASE.out });
        this.cards.a = item;
        flow(steps).then(() => item.el.classList.remove('lifted'));
    }

    /** Close: the question card moves into history (#2); the player's own card comes back to a. */
    closeQuestion() {
        const shift = this.shiftSteps();
        const steps = [];
        if (shift) steps.push(shift);
        const back = this.hiddenHeld;
        this.hiddenHeld = null;
        if (back) {
            this.cards.a = back;
            back.el.style.zIndex = String(Z.a);
            steps.push({ el: back.el, keyframes: [{ opacity: 1, transform: this.slotT('a') }], duration: 380, easing: EASE.out });
        }
        this.busyUntil = performance.now() + (reducedMotion() ? 0 : (back ? D.shift + 380 - 400 : D.shift - 200));
        if (steps.length) flow(steps);
        this.removeCovered();
    }

    /** Instant redraw from a snapshot (after resume): history newest first. */
    restore({ a = null, history = [], hiddenHeld = null }) {
        this.clear();
        const put = (slot, card) => {
            if (!card) return;
            const item = this.makeCard(card);
            item.el.style.zIndex = String(Z[slot]);
            item.el.style.height = `${this.slotH(slot)}px`;
            item.el.style.transform = this.slotT(slot);
            this.cards[slot] = item;
        };
        put('b', history[0]); put('c', history[1]); put('d', history[2]);
        put('a', a);
        if (hiddenHeld) {
            const item = this.makeCard(hiddenHeld);
            item.el.style.opacity = '0';
            item.el.style.transform = this.slotT('a');
            this.hiddenHeld = item;
        }
        if (a || history.length) { this.introShown = false; this.intro.hidden = true; }
    }

    clear() {
        for (const slot of SLOTS) { if (this.cards[slot]) this.cards[slot].el.remove(); this.cards[slot] = null; }
        if (this.hiddenHeld) { this.hiddenHeld.el.remove(); this.hiddenHeld = null; }
        this.layer.querySelectorAll('.card').forEach(el => el.remove());
        this.busyUntil = 0;
    }

    /** New game: empty table, intro back. */
    reset() {
        this.clear();
        this.showIntro();
        this.layoutDeck();
    }

    // ---------------------------------------------------------------- deck input (tap / hold)
    /** Tap the deck to pull. The level picker has its own button (options, bottom left). */
    bindDeck({ onTap }) {
        let pressed = false;
        this.deck.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            if (this.deck.classList.contains('disabled')) return;
            pressed = true;
            try { this.deck.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        });
        this.deck.addEventListener('pointerup', () => {
            if (!pressed) return;
            pressed = false;
            onTap();
        });
        this.deck.addEventListener('pointercancel', () => { pressed = false; });
        this.deck.addEventListener('contextmenu', (e) => e.preventDefault());
        this.deck.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); onTap(); }
        });
    }

    setDeckEnabled(on) {
        this.deck.classList.toggle('disabled', !on);
        this.deck.setAttribute('aria-disabled', on ? 'false' : 'true');
    }
}
