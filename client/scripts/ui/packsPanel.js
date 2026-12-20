// Side panel (5.6): lobby players (rooms only) and packs grouped by collapsible category.

import { flow, EASE } from './motion.js';

export class PacksPanel {
    constructor({ panel, scrim, button, groupsEl, note, lobbySection, playersEl, categoryTemplate, rowTemplate, onToggle, onCollapse }) {
        Object.assign(this, { panel, scrim, button, groupsEl, note, lobbySection, playersEl, categoryTemplate, rowTemplate, onToggle, onCollapse });
        this.isOpen = false;
        scrim.addEventListener('click', () => this.close());
        button.addEventListener('click', () => this.toggle());
    }

    toggle() { this.isOpen ? this.close() : this.open(); }

    open() {
        if (this.isOpen) return;
        this.isOpen = true;
        this.panel.hidden = false;
        this.scrim.hidden = false;
        this.button.setAttribute('aria-expanded', 'true');
        flow([[
            { el: this.panel, keyframes: [{ transform: 'translateX(-100%)' }, { transform: 'translateX(0)' }], duration: 360, easing: EASE.out },
            { el: this.scrim, keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 320, easing: EASE.out }
        ]]);
        const first = this.panel.querySelector('button:not(:disabled)');
        if (first) first.focus({ preventScroll: true });
    }

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.button.setAttribute('aria-expanded', 'false');
        flow([[
            { el: this.panel, keyframes: [{ transform: 'translateX(-100%)' }], duration: 280, easing: EASE.in },
            { el: this.scrim, keyframes: [{ opacity: 0 }], duration: 260, easing: EASE.in }
        ]]).then(() => {
            if (this.isOpen) return;
            this.panel.hidden = true;
            this.scrim.hidden = true;
        });
    }

    /** players: [{id,name,isHost,connected}] or null in single player */
    setPlayers(players, youId) {
        this.lobbySection.hidden = !players;
        this.playersEl.replaceChildren();
        for (const p of players || []) {
            const li = document.createElement('li');
            const name = document.createElement('span');
            name.textContent = p.id === youId ? `${p.name} (you)` : p.name;
            li.appendChild(name);
            if (p.isHost) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = 'Host'; li.appendChild(b); }
            if (!p.connected) { const b = document.createElement('span'); b.className = 'badge off'; b.textContent = 'Away'; li.appendChild(b); }
            this.playersEl.appendChild(li);
        }
    }

    /**
     * packs: normalised packs; active: Set of ids; collapsed: Set of category names;
     * readOnly: guest in a room.
     */
    render({ packs, active, collapsed, readOnly }) {
        this.note.hidden = !readOnly;
        // re-rendering replaces every control: remember which one had focus and restore it after
        const focused = document.activeElement;
        const focusKey = focused && this.groupsEl.contains(focused) ? focused.dataset.focusKey : null;
        this.groupsEl.replaceChildren();
        if (!packs.length) {
            const p = document.createElement('p');
            p.className = 'panel-empty';
            p.textContent = 'No card packs on the server yet.';
            this.groupsEl.appendChild(p);
            return;
        }
        const groups = new Map();
        for (const p of packs) {
            if (!groups.has(p.category)) groups.set(p.category, []);
            groups.get(p.category).push(p);
        }
        for (const [category, list] of groups) {
            const g = this.categoryTemplate.content.firstElementChild.cloneNode(true);
            const toggle = g.querySelector('.pack-group-toggle');
            const sign = g.querySelector('.sign');
            const ul = g.querySelector('.pack-list');
            const isCollapsed = collapsed.has(category);
            g.querySelector('.pack-group-name').textContent = category;
            toggle.dataset.focusKey = `cat:${category}`;
            toggle.setAttribute('aria-expanded', String(!isCollapsed));
            sign.textContent = isCollapsed ? '+' : '–';
            ul.hidden = isCollapsed;
            toggle.addEventListener('click', () => {
                const nowCollapsed = !ul.hidden;
                ul.hidden = nowCollapsed;
                sign.textContent = nowCollapsed ? '+' : '–';
                toggle.setAttribute('aria-expanded', String(!nowCollapsed));
                if (!nowCollapsed) flow([{ el: ul, keyframes: [{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], duration: 240, easing: EASE.out }]);
                this.onCollapse(category, nowCollapsed);
            });

            if (list.length > 1) {
                const all = g.querySelector('.all-toggle');
                const allOn = list.every(p => active.has(p.id));
                all.hidden = false;
                all.dataset.focusKey = `all:${category}`;
                all.disabled = readOnly;
                all.textContent = allOn ? 'All off' : 'All on';
                all.addEventListener('click', () => this.onToggle(list.map(p => p.id), !allOn));
            }

            for (const p of list) {
                const li = this.rowTemplate.content.firstElementChild.cloneNode(true);
                li.querySelector('.dot').style.background = p.color || 'var(--ink)';
                li.querySelector('.pack-name').textContent = p.name;
                const meta = `${p.cards.length} cards${p.description ? ' · ' + p.description : ''}`;
                li.querySelector('.pack-meta').textContent = meta;
                const sw = li.querySelector('.switch');
                const on = active.has(p.id);
                sw.setAttribute('aria-pressed', String(on));
                sw.setAttribute('aria-label', `${p.name} ${on ? 'on' : 'off'}`);
                sw.disabled = readOnly;
                sw.dataset.focusKey = `pack:${p.id}`;
                sw.addEventListener('click', () => this.onToggle([p.id], !on));
                ul.appendChild(li);
            }
            this.groupsEl.appendChild(g);
        }
        if (focusKey) {
            const again = [...this.groupsEl.querySelectorAll('[data-focus-key]')].find(el => el.dataset.focusKey === focusKey);
            if (again && !again.disabled) again.focus({ preventScroll: true });
        }
    }
}
