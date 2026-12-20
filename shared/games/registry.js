// Every duel minigame, one import + one array entry per game (section 12.1, README "Adding a minigame").
// The server picks duels at random from this list (only meta.enabled games whose serverPrepare did
// not return false). Nothing else in the app needs to know a game by name.

import { QuickDraw } from './QuickDraw.js';

export const MINIGAMES = [
    QuickDraw
];
