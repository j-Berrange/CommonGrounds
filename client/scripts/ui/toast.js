// Toasts (5.10): bottom-centre stack, ink background, slide up + fade in, 3.2 s with a progress bar.
// NetworkSync alert pattern: template clone, info / success / error types.

import { consts } from '/shared/constant.js';
import { flow, EASE, reducedMotion } from './motion.js';

let container = null;
let template = null;
const live = new Map();   // message -> element, so the same message is not stacked twice

export function initToasts(containerEl, templateEl) {
    container = containerEl;
    template = templateEl;
}

function close(el, msgKey) {
    if (!el.isConnected || el.dataset.closing) return;
    el.dataset.closing = '1';
    live.delete(msgKey);
    flow([{ el, keyframes: [{ opacity: 0, transform: 'translateY(8px)' }], duration: 200, easing: EASE.in }])
        .then(() => el.remove());
}

/** toast('text', 'info' | 'success' | 'error'). Message text is set with textContent. */
export function toast(message, type = 'info') {
    if (!container || !template || !message) return;
    const key = `${type}:${message}`;
    if (live.has(key)) close(live.get(key), key);
    const el = template.content.firstElementChild.cloneNode(true);
    el.classList.add(type);
    el.querySelector('.toast-msg').textContent = message;
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    container.appendChild(el);
    live.set(key, el);
    el.querySelector('.toast-close').addEventListener('click', () => close(el, key));
    flow([{ el, keyframes: [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], duration: 260, easing: EASE.out }]);
    const bar = el.querySelector('.toast-progress');
    const life = consts.toastLifetimeMs;
    if (!reducedMotion()) bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: life, easing: 'linear', fill: 'forwards' });
    setTimeout(() => close(el, key), life);
}
