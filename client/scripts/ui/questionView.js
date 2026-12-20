// Question view (5.8) and the Accept button states of the card table.

import { flow, EASE } from './motion.js';

export class QuestionView {
    constructor({ banner, role, sub, button }) {
        Object.assign(this, { banner, role, sub, button });
        this.mode = 'idle';
    }

    /**
     * mode:
     *   'idle'     no card on the table: button hidden
     *   'accept'   a pulled card: "Accept"
     *   'blocked'  Accept disabled: "Waiting for [Name]…"
     *   'question' the open question: banner + "Close"
     */
    set(mode, opts = {}) {
        const prev = this.mode;
        this.mode = mode;
        const b = this.button;
        if (mode === 'idle') { b.hidden = true; }
        else {
            b.hidden = false;
            b.disabled = mode === 'blocked' || !!opts.disabled;
            b.textContent = mode === 'question' ? 'Close' : mode === 'blocked' ? (opts.label || 'Waiting…') : 'Accept';
            if (prev === 'idle' || prev !== mode) {
                flow([{ el: b, keyframes: [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], duration: 220, easing: EASE.out }]);
            }
        }
        if (mode === 'question') this.showBanner(opts);
        else this.hideBanner();
    }

    /** opts.role: 'asking' | 'answering' | 'single'; opts.otherName */
    showBanner({ role, otherName }) {
        this.role.classList.toggle('answering', role === 'answering');
        if (role === 'single') { this.role.textContent = 'Your question'; this.sub.textContent = ''; }
        else if (role === 'asking') { this.role.textContent = 'You are asking'; this.sub.textContent = `${otherName} answers`; }
        else { this.role.textContent = 'You are answering'; this.sub.textContent = `${otherName} asks`; }
        if (this.banner.hidden) {
            this.banner.hidden = false;
            flow([{ el: this.banner, keyframes: [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], duration: 320, easing: EASE.out }]);
        }
    }

    hideBanner() {
        if (this.banner.hidden) return;
        flow([{ el: this.banner, keyframes: [{ opacity: 0, transform: 'translateY(-8px)' }], duration: 200, easing: EASE.in }])
            .then(() => { if (this.mode !== 'question') this.banner.hidden = true; });
    }
}
