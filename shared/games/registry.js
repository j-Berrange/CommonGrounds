// Every duel minigame, one import + one array entry per game (section 12.1, README "Adding a minigame").
// The server picks duels at random from this list (only meta.enabled games whose serverPrepare did
// not return false). Nothing else in the app needs to know a game by name.

import { QuickDraw } from './QuickDraw.js';
import { TugOfWar } from './TugOfWar.js';
import { ConnectFour } from './ConnectFour.js';
import { MemoryRace } from './MemoryRace.js';
import { Hoops } from './Hoops.js';
import { Sumo } from './Sumo.js';
import { LightCycles } from './LightCycles.js';
import { TankRicochet } from './TankRicochet.js';
import { HeadSoccer } from './HeadSoccer.js';
import { Racing } from './Racing.js';
import { Shuffleboard } from './Shuffleboard.js';
import { ClosestToTheDot } from './ClosestToTheDot.js';
import { TowerStack } from './TowerStack.js';
import { DotsAndBoxes } from './DotsAndBoxes.js';
import { PenaltyShootout } from './PenaltyShootout.js';
import { BillionaireQuiz } from './BillionaireQuiz.js';
import { FactBlitz } from './FactBlitz.js';
import { ClosestGuess } from './ClosestGuess.js';
import { EmojiRiddle } from './EmojiRiddle.js';

export const MINIGAMES = [
    QuickDraw,
    TugOfWar,
    ConnectFour,
    MemoryRace,
    Hoops,
    Sumo,
    LightCycles,
    TankRicochet,
    HeadSoccer,
    Racing,
    Shuffleboard,
    ClosestToTheDot,
    TowerStack,
    DotsAndBoxes,
    PenaltyShootout,
    BillionaireQuiz,
    FactBlitz,
    ClosestGuess,
    EmojiRiddle
];
