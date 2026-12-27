// The questions of the Closest Guess duel (shared/games/ClosestGuess.js).
//
// One line per question:  [question, answer, min, max, step, unit]
// min, max and step describe the slider. The answer does not have to be on a step, but it must lie
// inside the range, not in the middle (45% to 55%) and not right at an end (5%). A slider has 15 to
// 1000 steps. Question up to 110 characters, unit up to 16 ('' = no unit, 'year' = a plain year).
//
// Easy to medium, and true for years to come (no records or counts that change).
// checkGuesses() runs when the server starts.

export const GUESSES = [
    // animals
    ['Up to how many hours a day does a koala sleep?', 20, 0, 24, 1, 'hours'],
    ['About how tall is a newborn giraffe?', 180, 50, 250, 5, 'cm'],
    ['About how heavy is the heart of a blue whale?', 180, 10, 1000, 10, 'kg'],
    ['Up to how many eggs can a queen honeybee lay in one day?', 2000, 0, 6000, 50, 'eggs'],
    ['For about how many months is an elephant pregnant?', 22, 5, 30, 1, 'months'],
    ['Up to how many eyes can a scallop have?', 200, 10, 500, 10, 'eyes'],
    ['About how long is a giraffe\'s tongue?', 45, 10, 100, 1, 'cm'],
    ['Up to how many times a minute can a hummingbird\'s heart beat?', 1260, 100, 3000, 20, 'beats'],
    ['How many days does a chicken egg take to hatch?', 21, 5, 60, 1, 'days'],

    // the human body
    ['How many ribs do most people have?', 24, 8, 60, 1, 'ribs'],
    ['How many baby teeth does a child get in total?', 20, 8, 40, 1, 'teeth'],
    ['How many bones are in one human hand, wrist included?', 27, 5, 40, 1, 'bones'],
    ['How many bones are in one human foot, ankle included?', 26, 5, 60, 1, 'bones'],
    ['How many bones make up the human skull?', 22, 2, 60, 1, 'bones'],
    ['About how many times does a human heart beat in one day?', 100000, 20000, 300000, 1000, 'beats'],
    ['About how long is the DNA from one human cell, stretched out?', 2, 0.1, 10, 0.1, 'm'],

    // space
    ['About how far away is the Moon, on average?', 384400, 100000, 1000000, 1000, 'km'],
    ['How wide is planet Earth?', 12742, 5000, 30000, 100, 'km'],
    ['How many Earth days does a year on Mars last?', 687, 200, 1000, 1, 'days'],
    ['How many Earth days does a year on Mercury last?', 88, 20, 400, 1, 'days'],
    ['About how long is one day on Jupiter?', 10, 2, 40, 1, 'hours'],
    ['About how many minutes does the International Space Station need for one trip around Earth?', 93, 20, 300, 1, 'minutes'],
    ['How many astronauts walked on the Moon in the Apollo programme?', 12, 1, 30, 1, 'astronauts'],
    ['About how many years pass between two visits of Halley\'s Comet?', 76, 10, 200, 1, 'years'],
    ['About how many Earths would fit inside Jupiter?', 1300, 100, 5000, 50, 'Earths'],
    ['How fast does Earth travel around the Sun?', 30, 5, 100, 1, 'km per second'],
    ['About how hot is the surface of the Sun?', 5500, 1000, 20000, 100, '°C'],
    ['You weigh 60 kg on Earth. What would the same scale show on the Moon?', 10, 1, 50, 1, 'kg'],
    ['How many minutes did Yuri Gagarin\'s space flight last, from launch to landing?', 108, 20, 400, 1, 'minutes'],

    // places
    ['How high is Mount Everest?', 8849, 5000, 11000, 10, 'm'],
    ['How deep is the deepest point of the ocean?', 10935, 4000, 15000, 50, 'm'],
    ['How high is Table Mountain in Cape Town?', 1085, 300, 3000, 10, 'm'],
    ['How deep is Lake Baikal, the deepest lake in the world?', 1642, 200, 6000, 20, 'm'],
    ['About how far is it by road from Cape Town to Johannesburg?', 1400, 500, 3000, 10, 'km'],
    ['How many countries in Africa are members of the United Nations?', 54, 20, 120, 1, 'countries'],
    ['How many countries are members of the United Nations?', 193, 100, 400, 1, 'countries'],
    ['How many countries share a land border with China?', 14, 2, 40, 1, 'countries'],
    ['How long is the Great Wall of China, with all its branches?', 21196, 2000, 30000, 100, 'km'],
    ['How big is the Sahara?', 9.2, 1, 25, 0.1, 'million km²'],
    ['How wide is the Strait of Gibraltar at its narrowest point?', 14, 2, 60, 1, 'km'],
    ['How wide is the English Channel at its narrowest point?', 33, 5, 100, 1, 'km'],
    ['How much of the Earth\'s surface is covered by water?', 71, 30, 90, 1, '%'],
    ['How much of all the water on Earth is fresh water?', 2.5, 0, 20, 0.5, '%'],
    ['How big is the Kruger National Park?', 19623, 1000, 60000, 500, 'km²'],

    // buildings and big things
    ['How many steps go from the ground to the very top of the Eiffel Tower?', 1665, 300, 4000, 5, 'steps'],
    ['How far does the Leaning Tower of Pisa lean today?', 4, 1, 15, 0.1, 'degrees'],
    ['How many spikes are on the Statue of Liberty\'s crown?', 7, 3, 20, 1, 'spikes'],
    ['How many floors does the Burj Khalifa have above the ground?', 163, 50, 400, 1, 'floors'],
    ['How many lifeboats did the Titanic carry?', 20, 4, 60, 1, 'lifeboats'],
    ['How many days did it take to build the Empire State Building?', 410, 100, 2000, 10, 'days'],
    ['About how many blocks of stone are in the Great Pyramid of Giza?', 2.3, 0.2, 10, 0.1, 'million blocks'],
    ['How many capsules does the London Eye have?', 32, 10, 100, 1, 'capsules'],
    ['How long is each minute hand on the clock of Big Ben?', 4.3, 1, 15, 0.1, 'm'],
    ['How wide is an Airbus A380, from wing tip to wing tip?', 80, 30, 200, 1, 'm'],
    ['How tall is Michelangelo\'s statue of David?', 5.17, 1, 12, 0.1, 'm'],
    ['How tall is the Mona Lisa, without the frame?', 77, 30, 250, 1, 'cm'],

    // sport and games
    ['How wide is a football goal, between the posts?', 7.32, 3, 20, 0.1, 'm'],
    ['How high does a basketball hoop hang?', 3.05, 1.5, 6, 0.05, 'm'],
    ['How long is a tennis court?', 23.77, 10, 60, 0.5, 'm'],
    ['How long is a cricket pitch, from wicket to wicket?', 20.12, 5, 60, 0.5, 'm'],
    ['How much water does an Olympic swimming pool hold, if it is 2 m deep?', 2.5, 0.5, 10, 0.1, 'million litres'],
    ['How wide is the hole on a golf course?', 10.8, 4, 30, 0.1, 'cm'],
    ['How heavy is a table tennis ball?', 2.7, 0.5, 15, 0.1, 'g'],
    ['What is the highest score with three darts?', 180, 60, 400, 1, 'points'],
    ['What is a perfect score in ten-pin bowling?', 300, 100, 800, 5, 'points'],
    ['What is the maximum break in snooker, without free balls?', 147, 50, 400, 1, 'points'],
    ['How many coloured stickers are on a classic Rubik\'s Cube?', 54, 20, 150, 1, 'stickers'],
    ['How many letter tiles are in an English Scrabble set, blanks included?', 100, 20, 300, 1, 'tiles'],
    ['How many spaces go around a Monopoly board?', 40, 16, 100, 1, 'spaces'],
    ['How many pockets does a European roulette wheel have?', 37, 10, 100, 1, 'pockets'],
    ['In chess, how many different first moves can White choose from?', 20, 4, 60, 1, 'moves'],
    ['In how many ways can you join six 2x4 LEGO bricks of one colour?', 915, 10, 3000, 5, 'million ways'],

    // food
    ['About how many calories are in a medium banana?', 105, 20, 300, 1, 'kcal'],
    ['About how many calories are in one tablespoon of olive oil?', 119, 20, 400, 1, 'kcal'],
    ['About how many litres of milk go into 1 kg of hard cheese?', 10, 1, 40, 1, 'litres'],
    ['About how many flowers do you need for 1 gram of saffron?', 150, 10, 500, 5, 'flowers'],

    // in which year?
    ['In which year did the first iPhone go on sale?', 2007, 1990, 2015, 1, 'year'],
    ['In which year was the first text message (SMS) sent?', 1992, 1960, 2005, 1, 'year'],
    ['In which year was the Great Fire of London?', 1666, 1200, 1900, 1, 'year'],
    ['In which year did Columbus first reach the Americas?', 1492, 1300, 1600, 1, 'year'],
    ['In which year was the Magna Carta first agreed?', 1215, 1000, 1800, 1, 'year'],
    ['In which year did the French Revolution begin?', 1789, 1500, 1900, 1, 'year'],
    ['In which year were the first modern Olympic Games?', 1896, 1750, 1950, 1, 'year'],
    ['In which year was the first football World Cup?', 1930, 1880, 1960, 1, 'year'],
    ['In which year was penicillin discovered?', 1928, 1800, 1990, 1, 'year'],
    ['In which year did Jan van Riebeeck land at the Cape?', 1652, 1400, 1800, 1, 'year'],
    ['In which year was the first human heart transplant, in Cape Town?', 1967, 1900, 2000, 1, 'year'],
    ['In which year AD did Vesuvius bury Pompeii?', 79, 1, 400, 1, 'year'],
    ['In which year did people first reach the top of Mount Everest?', 1953, 1850, 2000, 1, 'year'],

    // history and people
    ['For how many years was Elizabeth II queen?', 70, 20, 100, 1, 'years'],
    ['How many years did the Hundred Years\' War last?', 116, 50, 150, 1, 'years'],
    ['How far did the Wright brothers\' very first flight go?', 37, 5, 200, 1, 'm'],
    ['For how many years did the Berlin Wall stand?', 28, 5, 80, 1, 'years'],
    ['How many of his prison years did Nelson Mandela spend on Robben Island?', 18, 1, 27, 1, 'years'],
    ['How old was Mozart when he died?', 35, 15, 90, 1, 'years'],
    ['How old was Mozart when he wrote his first symphony?', 8, 2, 30, 1, 'years'],

    // music, books and films
    ['How many symphonies did Beethoven finish?', 9, 1, 40, 1, 'symphonies'],
    ['How many sonnets did Shakespeare publish in his famous 1609 book?', 154, 20, 500, 1, 'sonnets'],
    ['How many staircases does Hogwarts have in the first Harry Potter book?', 142, 20, 500, 1, 'staircases'],
    ['How many points is the Golden Snitch worth in Quidditch?', 150, 10, 400, 5, 'points'],
    ['How many episodes of the TV series Friends were made?', 236, 50, 600, 1, 'episodes'],
    ['About how many strings are inside a piano?', 230, 60, 600, 5, 'strings'],

    // science, words and numbers
    ['How fast does light travel?', 299792, 100000, 1000000, 1000, 'km per second'],
    ['How fast does sound travel through air at 20 °C?', 343, 100, 1000, 1, 'm per second'],
    ['How many elements are in the periodic table?', 118, 60, 150, 1, 'elements'],
    ['How many seconds are in one day?', 86400, 20000, 200000, 200, 'seconds'],
    ['How many hours are in one year of 365 days?', 8760, 2000, 20000, 20, 'hours'],
    ['How many letters are in the Greek alphabet?', 24, 10, 60, 1, 'letters'],
    ['How many letters are in the Russian alphabet?', 33, 15, 60, 1, 'letters'],
    ['How many letters are in the longest town name in Wales?', 58, 20, 120, 1, 'letters']
];

/** Every mistake in a question list, as text (empty = all fine). */
export function checkGuesses(list) {
    const problems = [];
    const seen = new Set();
    list.forEach((g, i) => {
        const label = `question ${i + 1} (${Array.isArray(g) ? g[0] : g})`;
        if (!Array.isArray(g) || g.length !== 6 || typeof g[0] !== 'string' || !g[0].trim() || typeof g[5] !== 'string'
            || !g.slice(1, 5).every(Number.isFinite)) {
            problems.push(`${label}: needs [question, answer, min, max, step, unit]`);
            return;
        }
        const [q, answer, min, max, step, unit] = g;
        if (q.length > 110) problems.push(`${label}: the question is longer than 110 characters`);
        if (unit.length > 16) problems.push(`${label}: the unit is longer than 16 characters`);
        if (seen.has(q.toLowerCase())) problems.push(`${label}: is in the list twice`);
        seen.add(q.toLowerCase());
        if (!(step > 0) || !(max > min)) { problems.push(`${label}: needs min < max and a step above 0`); return; }
        const steps = (max - min) / step;
        if (Math.abs(steps - Math.round(steps)) > 1e-6) problems.push(`${label}: max - min is not a whole number of steps`);
        if (steps < 15 || steps > 1000) problems.push(`${label}: the slider has ${Math.round(steps)} steps, it needs 15 to 1000`);
        const at = (answer - min) / (max - min);
        if (at < 0.05 || at > 0.95) problems.push(`${label}: the answer is outside the range or right at its end`);
        if (at > 0.45 && at < 0.55) problems.push(`${label}: the answer is in the middle of the range`);
    });
    return problems;
}
