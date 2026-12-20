// Every duel minigame, one import + one array entry per game (section 12.1, README "Adding a minigame").
// The server picks duels at random from this list (only meta.enabled games whose serverPrepare did
// not return false). Nothing else in the app needs to know a game by name.

import { QuickDraw } from './QuickDraw.js';
import { TugOfWar } from './TugOfWar.js';
import { ConnectFour } from './ConnectFour.js';
import { MemoryRace } from './MemoryRace.js';
import { Hoops } from './Hoops.js';
import { AirHockey } from './AirHockey.js';
import { PingPong } from './PingPong.js';
import { Sumo } from './Sumo.js';
import { LightCycles } from './LightCycles.js';
import { TankRicochet } from './TankRicochet.js';
import { HeadSoccer } from './HeadSoccer.js';
import { Pool8 } from './Pool8.js';
import { Racing } from './Racing.js';
import { PianoTiles } from './PianoTiles.js';

export const MINIGAMES = [
    QuickDraw,
    TugOfWar,
    ConnectFour,
    MemoryRace,
    Hoops,
    AirHockey,
    PingPong,
    Sumo,
    LightCycles,
    TankRicochet,
    HeadSoccer,
    Pool8,
    Racing,
    PianoTiles
];
