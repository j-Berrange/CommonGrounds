// Feedback while the app waits for the server: a spinner on the pressed button, and a full-screen
// loading layer for longer waits (connecting, resuming a room). Both appear only after a short
// delay, so a fast answer never flashes a spinner.

const SHOW_AFTER_MS = 180;

/** Marks a button as waiting: disabled, spinner, optional label. Returns a function that undoes it. */
export function setBusy(btn, label) {
    if (!btn) return () => { };
    const before = { text: btn.textContent, disabled: btn.disabled };
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.classList.add('is-busy');
    if (label) btn.textContent = label;
    let undone = false;
    return ({ restoreText = true } = {}) => {
        if (undone) return;
        undone = true;
        btn.classList.remove('is-busy');
        btn.removeAttribute('aria-busy');
        // the caller may have changed the button meanwhile (a new state from the server): keep that
        if (btn.textContent === label && restoreText) btn.textContent = before.text;
        btn.disabled = before.disabled;
    };
}

/**
 * Runs `work` (async) with `btn` busy and waits for one of the server answers.
 * conn.waitFor rejects after timeoutMs; the error message is shown by the caller.
 */
export async function serverAction(btn, label, work) {
    const done = setBusy(btn, label);
    try { return await work(); } finally { done(); }
}

let screenEl = null, textEl = null, showTimer = 0, depth = 0;

/** Full-screen loading layer, e.g. "Reconnecting to your room…". Calls nest; hide when all are done. */
export function showLoading(text) {
    if (!screenEl) {
        screenEl = document.createElement('div');
        screenEl.className = 'loading-screen';
        screenEl.setAttribute('role', 'status');
        screenEl.setAttribute('aria-live', 'polite');
        const spin = document.createElement('span');
        spin.className = 'spinner big';
        textEl = document.createElement('p');
        textEl.className = 'loading-text';
        screenEl.append(spin, textEl);
        screenEl.hidden = true;
        document.body.appendChild(screenEl);
    }
    depth++;
    textEl.textContent = text;
    clearTimeout(showTimer);
    if (screenEl.hidden) showTimer = setTimeout(() => { if (depth > 0) screenEl.hidden = false; }, SHOW_AFTER_MS);
    let closed = false;
    return () => {
        if (closed) return;
        closed = true;
        depth = Math.max(0, depth - 1);
        if (depth === 0) { clearTimeout(showTimer); screenEl.hidden = true; }
    };
}
