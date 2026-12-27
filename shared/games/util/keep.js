// Remembers a player's own secret state on their own device during one duel, for games where the
// server may not send it: a snapshot goes to both players, so it cannot hold a hidden guess or word.
// After a reconnect or a page reload the client reads its own state back from here.
// sessionStorage is per tab. It may be blocked, and it does not exist on every server: then nothing is kept.

const KEY = 'cg.duel.own.v1';

/** tag: which duel and round this belongs to (game id, seed, player, round). */
export function keepOwn(tag, value) {
    try { sessionStorage.setItem(KEY, JSON.stringify({ tag, value })); } catch (e) { /* not available */ }
}

/** The value last kept under this tag, or null. */
export function readOwn(tag) {
    try {
        const d = JSON.parse(sessionStorage.getItem(KEY));
        return d && d.tag === tag ? d.value : null;
    } catch (e) { return null; }
}
