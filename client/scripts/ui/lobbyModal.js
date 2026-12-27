// Lobby modal (5.7): menu / room / join views that cross-fade, plus the display name (5.7.1).

import { flow, EASE } from './motion.js';

export class LobbyModal {
    constructor({ wrap, views, nameInputs, codeInput, codeBox, codeText, playerList, startButton, leaveButton }) {
        Object.assign(this, { wrap, views, nameInputs, codeInput, codeBox, codeText, playerList, startButton, leaveButton });
        this.isOpen = false;
        this.view = 'menu';
        wrap.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', () => this.close()));
        // the join field upper-cases input and ignores spaces
        codeInput.addEventListener('input', () => {
            const v = codeInput.value.toUpperCase().replace(/\s+/g, '');
            if (v !== codeInput.value) codeInput.value = v;
        });
        for (const input of nameInputs) {
            input.addEventListener('input', () => {
                input.classList.remove('invalid');
                for (const other of nameInputs) if (other !== input) other.value = input.value;
            });
        }
    }

    setName(name) { for (const i of this.nameInputs) i.value = name || ''; }
    nameValue() { return this.nameInputs[0].value; }
    markNameInvalid() {
        for (const i of this.nameInputs) i.classList.add('invalid');
        const visible = this.nameInputs.find(i => i.offsetParent !== null);
        if (visible) visible.focus();
    }

    open(view = 'menu') {
        const card = this.wrap.querySelector('.modal');
        const scrim = this.wrap.querySelector('.modal-scrim');
        this.showView(view, true);
        if (this.isOpen) return;
        this.isOpen = true;
        this.wrap.hidden = false;
        flow([[
            { el: card, keyframes: [{ opacity: 0, transform: 'translateY(18px) scale(.97)' }, { opacity: 1, transform: 'none' }], duration: 360, easing: EASE.out },
            { el: scrim, keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 320, easing: EASE.out }
        ]]);
        // never a text field: focusing one pops the phone keyboard over the menu
        const first = this.views[view].querySelector('button:not(:disabled)');
        if (first) setTimeout(() => first.focus({ preventScroll: true }), 30);
    }

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        const card = this.wrap.querySelector('.modal');
        const scrim = this.wrap.querySelector('.modal-scrim');
        flow([[
            { el: card, keyframes: [{ opacity: 0, transform: 'translateY(14px) scale(.97)' }], duration: 260, easing: EASE.in },
            { el: scrim, keyframes: [{ opacity: 0 }], duration: 260, easing: EASE.in }
        ]]).then(() => { if (!this.isOpen) this.wrap.hidden = true; });
    }

    /** Cross-fade between views: the old one fades out while the new one fades in (overlapping). */
    showView(name, instant = false) {
        if (!this.views[name]) return;
        const from = this.views[this.view];
        const to = this.views[name];
        this.view = name;
        if (from === to) { to.hidden = false; return; }
        if (instant || !this.isOpen) {
            from.hidden = true;
            to.hidden = false;
            to.style.opacity = '';
            return;
        }
        flow([
            { el: from, keyframes: [{ opacity: 1 }, { opacity: 0 }], duration: 200, easing: EASE.in },
            {
                el: to, keyframes: [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], duration: 320, easing: EASE.out,
                onStart: () => { from.hidden = true; to.hidden = false; }
            }
        ], 160);
        const first = to.querySelector('button:not(:disabled)');
        if (first) setTimeout(() => first.focus({ preventScroll: true }), 60);
    }

    /** Room view: code, player list, Start (host, 2 players) or "Waiting for host". */
    setRoom({ code, players, packIds, hostId, youId }) {
        this.codeText.textContent = code;
        this.playerList.replaceChildren();
        for (const p of players) {
            const li = document.createElement('li');
            const n = document.createElement('span');
            n.textContent = p.id === youId ? `${p.name} (you)` : p.name;
            li.appendChild(n);
            if (p.isHost) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'Host'; li.appendChild(b); }
            if (!p.connected) { const b = document.createElement('span'); b.className = 'badge off'; b.textContent = 'Away'; li.appendChild(b); }
            this.playerList.appendChild(li);
        }
        const isHost = hostId === youId;
        const noPacks = !packIds.length;
        this.startButton.disabled = !(isHost && players.length === 2 && !noPacks);
        this.startButton.textContent = !isHost ? 'Waiting for host'
            : players.length !== 2 ? 'Start (waiting for a player)' : noPacks ? 'Start (switch a pack on)' : 'Start';
    }
}
