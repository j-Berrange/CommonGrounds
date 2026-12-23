// STEAL? popup for the other player (5.5) and the chooser's "Waiting for [Name]…" card.

import { flow, EASE } from './motion.js';
import { fillCard, levelColor } from './cardTable.js';
import { play } from '../audio/audio.js';

function fillMini(box, template, card) {
    box.replaceChildren(template.content.firstElementChild.cloneNode(true));
    fillCard(box, card);
    box.style.setProperty('--lvl', levelColor(card.level));
}

export class StealPopup {
    constructor({ stealWrap, stealText, stealCard, duelButton, nahButton, waitWrap, waitText, waitCard, miniTemplate, onAnswer }) {
        Object.assign(this, { stealWrap, stealText, stealCard, duelButton, nahButton, waitWrap, waitText, waitCard, miniTemplate });
        this.current = null;     // 'steal' | 'wait' | null
        duelButton.addEventListener('click', () => this.answer(true));
        nahButton.addEventListener('click', () => this.answer(false));
        this.onAnswer = onAnswer;
    }

    answer(duel) {
        if (this.current !== 'steal' || this.answered) return;
        this.answered = true;
        this.duelButton.disabled = this.nahButton.disabled = true;
        this.onAnswer(duel);
    }

    /** The answer did not go through: let the player answer again. */
    reopen() {
        if (this.current !== 'steal') return;
        this.answered = false;
        this.duelButton.disabled = this.nahButton.disabled = false;
    }

    /** again: this offer was already open and is only redrawn (after a reconnect), so no second sound. */
    showOffer({ fromName, card, again = false }) {
        this.answered = false;
        this.duelButton.disabled = this.nahButton.disabled = false;
        this.stealText.replaceChildren();
        const b = document.createElement('b');
        b.textContent = fromName;
        this.stealText.append(b, ' has chosen a card. Do you want to steal?');
        fillMini(this.stealCard, this.miniTemplate, card);
        this.duelButton.style.setProperty('--accent', levelColor(card.level));
        this.show('steal');
        if (!again) play('popup');
        setTimeout(() => this.duelButton.focus({ preventScroll: true }), 50);
    }

    showWaiting({ toName, card }) {
        this.waitText.textContent = `Waiting for ${toName}…`;
        fillMini(this.waitCard, this.miniTemplate, card);
        this.show('wait');
    }

    show(kind) {
        if (this.current && this.current !== kind) this.hide();
        this.current = kind;
        const wrap = kind === 'steal' ? this.stealWrap : this.waitWrap;
        wrap.hidden = false;
        flow([[
            { el: wrap.querySelector('.modal'), keyframes: [{ opacity: 0, transform: 'translateY(20px) scale(.96)' }, { opacity: 1, transform: 'none' }], duration: 380, easing: EASE.out },
            { el: wrap.querySelector('.modal-scrim'), keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 320, easing: EASE.out }
        ]]);
    }

    /** toDuel: shrink away (the duel screen expands in at the same time). */
    hide({ toDuel = false } = {}) {
        const kind = this.current;
        if (!kind) return Promise.resolve();
        this.current = null;
        const wrap = kind === 'steal' ? this.stealWrap : this.waitWrap;
        return flow([[
            { el: wrap.querySelector('.modal'), keyframes: [{ opacity: 0, transform: toDuel ? 'scale(.82)' : 'translateY(16px) scale(.97)' }], duration: toDuel ? 340 : 260, easing: EASE.in },
            { el: wrap.querySelector('.modal-scrim'), keyframes: [{ opacity: 0 }], duration: 280, easing: EASE.in }
        ]]).then(() => { if (this.current !== kind) wrap.hidden = true; });
    }
}
