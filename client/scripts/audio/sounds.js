// Every sound effect and song, by name. Files: client/sounds/<name>.mp3 and client/music/<name>.mp3,
// made from the original recordings by tools/prepareSounds.js (trimmed, evenly loud, small).
// Plain data only: the browser and the tool both read it.
//
//   vol    volume in the mix, 0..1 (all files are about equally loud)
//   start  the tool cuts everything before this level (part of the peak, default 0.1)
//   max    the tool cuts the file to this many seconds
//   loop   seconds of the seamless part of a looping sound (the file is a little longer)

export const SOUNDS = {
    // duel screen
    'count-beep': { vol: 0.35 },
    'count-go': { vol: 0.4 },
    'time-tick': { vol: 0.6 },
    'your-turn': { vol: 0.45 },
    'wrong': { vol: 0.5 },
    'perfect': { vol: 0.55 },
    'whoosh': { vol: 0.5, max: 0.7 },
    'round-win': { vol: 0.5 },
    'round-lose': { vol: 0.5 },
    'buzzer': { vol: 0.4 },
    'duel-win': { vol: 0.65 },
    'duel-lose': { vol: 0.6, max: 3.2 },
    // football
    'ball-kick': { vol: 0.8 },
    'ball-bounce': { vol: 0.6 },
    'ball-post': { vol: 0.6 },
    'jump': { vol: 0.3 },
    'whistle': { vol: 0.25 },
    'goal-cheer': { vol: 0.7 },
    'crowd-groan': { vol: 0.6 },
    // other action games
    'hoop-rim': { vol: 0.6 },
    'hoop-board': { vol: 0.7 },
    'net': { vol: 0.7 },
    'sumo-hit': { vol: 0.8 },
    'sumo-fall': { vol: 0.6 },
    'sumo-rumble': { vol: 0.4, loop: 1.5 },
    'tank-shot': { vol: 0.55 },
    'tank-ricochet': { vol: 0.35, max: 0.4 },
    'tank-explode': { vol: 0.8, max: 2 },
    'car-engine': { vol: 0.3, loop: 4 },
    'car-bump': { vol: 0.7 },
    'lap': { vol: 0.55 },
    'draw-bell': { vol: 0.6 },
    'draw-shot': { vol: 0.7 },
    'rope-pull': { vol: 0.3, max: 0.22 },
    // board and puzzle games
    'block-land': { vol: 0.7 },
    'block-cut': { vol: 0.45 },
    'block-miss': { vol: 0.7 },
    'disc-slide': { vol: 0.6 },
    'disc-hit': { vol: 0.8 },
    'c4-drop': { vol: 0.7 },
    'c4-win': { vol: 0.55 },
    'c4-clear': { vol: 0.6 },
    'card-flip': { vol: 0.6, start: 0.05 },
    'card-match': { vol: 0.55 },
    'line-draw': { vol: 0.5 },
    'box-claim': { vol: 0.6 }
};

/**
 * Sounds a game asks for that have no recording of their own yet: the closest existing one stands in.
 * To replace one: add its file, move its name to SOUNDS and remove it here.
 */
export const STAND_INS = {
    'keeper-save': { use: 'hoop-board', rate: 0.9, vol: 1 },
    'cycle-crash': { use: 'tank-explode', rate: 1.2, vol: 0.8 },
    'disc-wall': { use: 'disc-hit', rate: 0.75, vol: 0.7 },
    'disc-fall': { use: 'block-miss', rate: 1, vol: 0.8 }
};

/** Loaded for every duel, on top of the game's own meta.sounds. */
export const DUEL_SOUNDS = ['count-beep', 'count-go', 'time-tick', 'duel-win', 'duel-lose', 'round-win', 'round-lose', 'your-turn'];

export const SONGS = ['songOne', 'songTwo', 'songThree'];
