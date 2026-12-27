// The questions of the Fact Blitz duel (shared/games/FactBlitz.js). Two lists:
//
// TRUE_FALSE      [statement, true]  or  [statement, false, what is true instead]
//                 statement up to 100 characters, the correction up to 60. Keep about half of them true.
// HIGHER_LOWER    [question, thing, value, other thing, value, unit]
//                 question up to 50 characters, a thing up to 28, a unit up to 12. The order of the two
//                 things does not matter: the bigger value is right, except for the questions in
//                 LOWER_WINS, where the smaller value is right. The unit 'year' shows a plain year.
//
// Easy to medium, and true for years to come (no records or counts that change).
// checkFacts() runs when the server starts.

export const TRUE_FALSE = [
    // true: animals
    ['Cats cannot taste sweet things.', true],
    ['An ostrich\'s eye is bigger than its brain.', true],
    ['Sharks have no bones.', true],
    ['Starfish have no brain.', true],
    ['Female reindeer grow antlers too.', true],
    ['A garden snail has thousands of tiny teeth.', true],
    ['Only female mosquitoes bite people.', true],
    ['An octopus has blue blood.', true],
    ['Dolphins sleep with one half of their brain at a time.', true],
    // true: space and places
    ['On Venus, the Sun rises in the west.', true],
    ['Saturn is less dense than water.', true],
    ['The Moon is slowly moving away from Earth.', true],
    ['Africa lies in all four hemispheres: north, south, east and west.', true],
    ['Alaska is both the most western and the most eastern US state.', true],
    ['Rio de Janeiro was once the capital of the Portuguese Empire.', true],
    ['The Sahara was once green, with lakes and hippos.', true],
    ['Australia is wider than the Moon.', true],
    ['The Scottish village of Dull is paired with the American town of Boring.', true],
    // true: food and body
    ['Eating far too many carrots can turn your skin orange.', true],
    ['Green tea and black tea come from the same plant.', true],
    ['A cashew nut grows on the outside of a fruit.', true],
    ['Tomatoes and potatoes belong to the same plant family.', true],
    ['You are a little taller in the morning than in the evening.', true],
    ['Your left lung is smaller than your right lung.', true],
    // true: history and things
    ['Oxford University is older than the Aztec Empire.', true],
    ['Cleopatra lived closer in time to the Moon landing than to the building of the Great Pyramid.', true],
    ['The shortest war in history lasted less than an hour.', true],
    ['The Eiffel Tower grows a little taller in summer.', true],
    ['The Eiffel Tower was only meant to stand for 20 years.', true],
    ['Big Ben is really the name of a bell.', true],
    ['Nintendo started out making playing cards.', true],
    ['In early chess, the queen was one of the weakest pieces.', true],
    ['Tug of war used to be an Olympic sport.', true],
    ['Bubble wrap was first meant to be wallpaper.', true],
    ['Some of the ashes of the man who designed the Pringles can are buried in one.', true],

    // false: animals
    ['Goldfish have a memory of only three seconds.', false, 'They can remember things for months.'],
    ['Bats are blind.', false, 'All bats can see.'],
    ['Bulls get angry when they see the colour red.', false, 'They cannot see red. The movement does it.'],
    ['Ostriches bury their heads in the sand when they are scared.', false, 'They run away, or lie flat on the ground.'],
    ['Chameleons change colour mainly to match their background.', false, 'They mostly do it to send signals and stay warm.'],
    ['Wild penguins live at the North Pole.', false, 'Almost all of them live south of the equator.'],
    ['Camels store water in their humps.', false, 'The humps are full of fat.'],
    ['Every kind of bee dies after it stings you.', false, 'Bumblebees can sting again and again.'],
    // false: space and places
    ['You can see the Great Wall of China from the Moon.', false, 'It is far too narrow to see from there.'],
    ['Lightning never strikes the same place twice.', false, 'Tall buildings are hit many times a year.'],
    ['Measured from base to top, Mount Everest is the tallest mountain.', false, 'Mauna Kea in Hawaii is, from the sea floor.'],
    ['Istanbul is the capital of Turkey.', false, 'The capital is Ankara.'],
    ['Summer comes when Earth is closest to the Sun.', false, 'The seasons come from the tilt of the Earth.'],
    ['Water boils at 100 °C everywhere on Earth.', false, 'High up on a mountain it boils sooner.'],
    // false: food and body
    ['Pineapples grow on trees.', false, 'They grow on a low plant, close to the ground.'],
    ['Fortune cookies were invented in China.', false, 'The idea came from Japan, by way of California.'],
    ['Swallowed chewing gum stays in your stomach for seven years.', false, 'It leaves your body within days.'],
    ['Decaf coffee contains no caffeine at all.', false, 'A little always stays behind.'],
    ['Sugar makes children hyperactive.', false, 'Studies found no link.'],
    ['Humans use only 10% of their brains.', false, 'You use all of it.'],
    ['Hair and nails keep growing after you die.', false, 'The skin dries out and pulls back.'],
    ['Cracking your knuckles gives you arthritis.', false, 'Studies found no link.'],
    ['The blood in your veins is blue.', false, 'Blood is always red. The veins only look blue.'],
    ['Identical twins have identical fingerprints.', false, 'Their fingerprints are different.'],
    // false: history and things
    ['Vikings wore helmets with horns in battle.', false, 'The horns come from 19th-century costumes.'],
    ['Napoleon was unusually short for his time.', false, 'He was about average height.'],
    ['Albert Einstein failed maths at school.', false, 'He was far ahead in maths by the age of 15.'],
    ['Thomas Edison made the very first light bulb.', false, 'Others came first. His was the first practical one.'],
    ['Marie Antoinette said "Let them eat cake".', false, 'There is no evidence that she ever said it.'],
    ['One horsepower is the most power a horse can give.', false, 'A horse can briefly reach about 15 horsepower.'],
    ['The black box in a plane is black.', false, 'It is bright orange, so it is easy to find.'],
    ['A golf ball has fewer than 100 dimples.', false, 'Most have 300 to 500.'],
    ['In the book, Frankenstein is the name of the monster.', false, 'He is the scientist. The monster has no name.'],
    ['Darth Vader says "Luke, I am your father".', false, 'The real line is "No, I am your father".'],
    ['"Elementary, my dear Watson" is a line from the Sherlock Holmes books.', false, 'Conan Doyle never wrote exactly that.']
];

/** Questions where the smaller value is the right answer. */
export const LOWER_WINS = ['Which came first?', 'Who was born first?'];

export const HIGHER_LOWER = [
    // height and depth
    ['Which is taller?', 'Eiffel Tower', 330, 'Statue of Liberty', 93, 'm'],
    ['Which is taller?', 'Big Ben\'s tower', 96, 'Great Pyramid of Giza', 139, 'm'],
    ['Which is taller?', 'Christ the Redeemer', 38, 'Nelson\'s Column', 52, 'm'],
    ['Which is taller?', 'London Eye', 135, 'Arc de Triomphe', 50, 'm'],
    ['Which is taller?', 'Taj Mahal', 73, 'Sydney Opera House', 65, 'm'],
    ['Which is taller?', 'Burj Khalifa', 828, 'Angel Falls', 979, 'm'],
    ['Which is taller?', 'Leaning Tower of Pisa', 56, 'Victoria Falls', 108, 'm'],
    ['Which mountain is higher?', 'Kilimanjaro', 5895, 'Mont Blanc', 4806, 'm'],
    ['Which mountain is higher?', 'Mount Fuji', 3776, 'Matterhorn', 4478, 'm'],
    ['Which mountain is higher?', 'Ben Nevis', 1345, 'Mount Olympus', 2918, 'm'],
    // length
    ['Which river is longer?', 'River Thames', 346, 'River Seine', 777, 'km'],
    ['Which river is longer?', 'Danube', 2850, 'Rhine', 1230, 'km'],
    ['Which canal is longer?', 'Panama Canal', 82, 'Suez Canal', 193, 'km'],
    ['Which bridge is longer?', 'Golden Gate Bridge', 2737, 'Brooklyn Bridge', 1834, 'm'],
    ['Which bridge is longer?', 'Sydney Harbour Bridge', 1149, 'Tower Bridge in London', 287, 'm'],
    ['Which is longer?', 'Titanic', 269, 'Airbus A380', 73, 'm'],
    // weight
    ['Which is heavier?', 'Golf ball', 46, 'Tennis ball', 58, 'g'],
    ['Which is heavier?', 'Cricket ball', 160, 'Baseball', 145, 'g'],
    ['Which is heavier?', 'Eiffel Tower', 10100, 'Titanic', 52310, 't'],
    ['Which is heavier?', 'A litre of water', 1000, 'A litre of honey', 1400, 'g'],
    // speed
    ['Which is faster?', 'Usain Bolt', 44, 'An ostrich', 70, 'km/h'],
    ['Which is faster?', 'A diving peregrine falcon', 320, 'A running cheetah', 104, 'km/h'],
    ['Which is faster?', 'Concorde', 2179, 'Sound', 1235, 'km/h'],
    // size of planets and countries
    ['Which is bigger across?', 'Earth', 12742, 'Venus', 12104, 'km'],
    ['Which is bigger across?', 'Neptune', 49244, 'Uranus', 50724, 'km'],
    ['Which is bigger across?', 'Pluto', 2377, 'The Moon', 3474, 'km'],
    ['Which covers more land?', 'Greenland', 2.17, 'Australia', 7.69, 'million km²'],
    ['Which covers more land?', 'South Africa', 1.22, 'Egypt', 1, 'million km²'],
    ['Which covers more land?', 'Madagascar', 593, 'United Kingdom', 244, '000 km²'],
    ['Which covers more land?', 'Japan', 378, 'New Zealand', 263, '000 km²'],
    ['Which covers more land?', 'India', 3.29, 'Argentina', 2.78, 'million km²'],
    // on the map
    ['Which city is further north?', 'London', 51.5, 'New York', 40.7, '° north'],
    ['Which city is further north?', 'Toronto', 43.7, 'Paris', 48.9, '° north'],
    ['Which city is further north?', 'Cairo', 30, 'Los Angeles', 34.1, '° north'],
    ['Which city is further south?', 'Johannesburg', 26.2, 'Rio de Janeiro', 22.9, '° south'],
    ['Which city is further south?', 'Cape Town', 33.9, 'Melbourne', 37.8, '° south'],
    // food (typical values per 100 g or 100 ml)
    ['Which has more vitamin C per 100 g?', 'Orange', 53, 'Kiwi', 93, 'mg'],
    ['Which has more sugar per 100 g?', 'Banana', 12, 'Strawberry', 5, 'g'],
    ['Which has more sugar per 100 g?', 'Apple', 10, 'Grapes', 15, 'g'],
    ['Which has more caffeine per 100 ml?', 'Espresso', 212, 'Red Bull', 32, 'mg'],
    // animals
    ['Which is pregnant for longer?', 'Horse', 340, 'Human', 280, 'days'],
    ['Which is pregnant for longer?', 'Rabbit', 30, 'Dog', 63, 'days'],
    ['Which has more teeth?', 'Adult dog', 42, 'Adult cat', 30, 'teeth'],
    // melting
    ['Which melts at a higher temperature?', 'Gold', 1064, 'Iron', 1538, '°C'],
    ['Which melts at a higher temperature?', 'Aluminium', 660, 'Silver', 962, '°C'],
    // games, sport and film
    ['Which letter is worth more in Scrabble?', 'X', 8, 'Z', 10, 'points'],
    ['Which letter is worth more in Scrabble?', 'K', 5, 'J', 8, 'points'],
    ['Which team has more players on the field?', 'Rugby union', 15, 'Cricket', 11, 'players'],
    ['Which team has more players on court?', 'Basketball', 5, 'Netball', 7, 'players'],
    ['Which game has more pieces?', 'Chess', 32, 'Draughts', 24, 'pieces'],
    ['Which game has more pieces?', 'Standard dominoes', 28, 'Mahjong', 144, 'tiles'],
    ['Which instrument has more strings?', 'Mandolin', 8, 'Ukulele', 4, 'strings'],
    ['Which film is longer?', 'Frozen', 102, 'Toy Story', 81, 'minutes'],
    // which came first
    ['Which came first?', 'Coca-Cola', 1886, 'Eiffel Tower', 1889, 'year'],
    ['Which came first?', 'First telephone patent', 1876, 'First fax machine patent', 1843, 'year'],
    ['Which came first?', 'First person on the Moon', 1969, 'First network email', 1971, 'year'],
    ['Which came first?', 'Google', 1998, 'Wikipedia', 2001, 'year'],
    ['Which came first?', 'YouTube', 2005, 'Facebook', 2004, 'year'],
    ['Which came first?', 'Game Boy', 1989, 'PlayStation', 1994, 'year'],
    ['Which came first?', 'Super Mario Bros.', 1985, 'Pac-Man', 1980, 'year'],
    ['Which came first?', 'Tin can patent', 1810, 'Can opener patent', 1855, 'year'],
    ['Which came first?', 'Pizza Hut', 1958, 'McDonald\'s', 1940, 'year'],
    ['Which came first?', 'First Harry Potter book', 1997, 'Toy Story', 1995, 'year'],
    ['Which came first?', 'Jurassic Park (film)', 1993, 'Titanic (film)', 1997, 'year'],
    ['Which came first?', 'Star Wars', 1977, 'Jaws', 1975, 'year'],
    ['Which came first?', 'Sliced bread in shops', 1928, 'First public TV demo', 1926, 'year'],
    ['Which came first?', 'London Underground', 1863, 'New York City Subway', 1904, 'year'],
    ['Which came first?', 'Barbie', 1959, 'Hot Wheels', 1968, 'year'],
    ['Which came first?', 'Snow White (Disney film)', 1937, 'The Wizard of Oz (film)', 1939, 'year'],
    ['Who was born first?', 'Mozart', 1756, 'Shakespeare', 1564, 'year']
];

/** Every mistake in the two lists, as text (empty = all fine). */
export function checkFacts(trueFalse, higherLower) {
    const problems = [];
    const isText = (s, max) => typeof s === 'string' && !!s.trim() && s.length <= max;
    const seen = new Set();
    const once = (label, key) => {
        if (seen.has(key.toLowerCase())) problems.push(`${label}: is in the list twice`);
        seen.add(key.toLowerCase());
    };

    trueFalse.forEach((f, i) => {
        const label = `true/false ${i + 1} (${Array.isArray(f) ? f[0] : f})`;
        if (!Array.isArray(f) || !isText(f[0], 100) || typeof f[1] !== 'boolean') {
            problems.push(`${label}: needs [statement up to 100 characters, true or false]`);
            return;
        }
        if (f[1] ? f.length !== 2 : f.length !== 3 || !isText(f[2], 60)) {
            problems.push(`${label}: a false statement (and only a false one) needs a correction up to 60 characters`);
        }
        once(label, f[0]);
    });
    const right = trueFalse.filter(f => Array.isArray(f) && f[1] === true).length;
    if (right < trueFalse.length * 0.4 || right > trueFalse.length * 0.6) problems.push(`${right} of ${trueFalse.length} statements are true: keep it between 40% and 60%`);

    higherLower.forEach((h, i) => {
        const label = `higher/lower ${i + 1} (${Array.isArray(h) ? `${h[0]} ${h[1]} / ${h[3]}` : h})`;
        if (!Array.isArray(h) || h.length !== 6 || !isText(h[0], 50) || !isText(h[1], 28) || !isText(h[3], 28) || !isText(h[5], 12)
            || !Number.isFinite(h[2]) || !Number.isFinite(h[4])) {
            problems.push(`${label}: needs [question up to 50 characters, thing up to 28, number, thing up to 28, number, unit up to 12]`);
            return;
        }
        if (h[2] === h[4]) problems.push(`${label}: the two values are the same`);
        if (h[1].toLowerCase() === h[3].toLowerCase()) problems.push(`${label}: the two things are the same`);
        once(label, [h[0], ...[h[1], h[3]].sort()].join('|'));
    });
    return problems;
}
