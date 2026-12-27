// The riddles of the Emoji Riddle duel (shared/games/EmojiRiddle.js).
//
// One line per riddle:  [emojis, ANSWER, category]
// ANSWER: only A-Z and single spaces, 4 to 14 letters, no word longer than 10 letters (one row of slots).
// category: the hint, up to 12 characters.
// emojis: 1 to 5, only from Emoji 12 (2019) or earlier, so older phones can draw them. No flags (Windows
// does not draw them), no joined emojis (families, jobs) and no skin tones. Emojis that are plain text by
// default (sun, heart, snowflake, ...) need the emoji variation selector U+FE0F after them.
//
// checkRiddles() runs when the server starts.

export const RIDDLES = [
    // films and TV
    ['🦁👑', 'THE LION KING', 'Film'],
    ['🚢🧊💔', 'TITANIC', 'Film'],
    ['🕷️👨', 'SPIDER MAN', 'Film'],
    ['🦇👨', 'BATMAN', 'Film'],
    ['❄️👸⛄', 'FROZEN', 'Film'],
    ['🔍🐠', 'FINDING NEMO', 'Film'],
    ['🧸📖', 'TOY STORY', 'Film'],
    ['🦖🌳🚙', 'JURASSIC PARK', 'Film'],
    ['🦈🏖️😱', 'JAWS', 'Film'],
    ['🏠👦🎄', 'HOME ALONE', 'Film'],
    ['⭐⚔️', 'STAR WARS', 'Film'],
    ['🧙💍🌋', 'LORD OF THE RINGS', 'Film'],
    ['🥋🐼', 'KUNG FU PANDA', 'Film'],
    ['👠🎃🕛', 'CINDERELLA', 'Film'],
    ['🧞🐒🕌', 'ALADDIN', 'Film'],
    ['🐘👂🎪', 'DUMBO', 'Film'],
    ['🦌👶🌲', 'BAMBI', 'Film'],
    ['👔🕶️👽', 'MEN IN BLACK', 'Film'],
    ['🦍🏙️✈️', 'KING KONG', 'Film'],
    ['🥊🏃🏆', 'ROCKY', 'Film'],
    ['💀🎸👦', 'COCO', 'Film'],
    ['🐝🎬', 'BEE MOVIE', 'Film'],
    ['🧙👦⚡', 'HARRY POTTER', 'Film'],
    ['🤡🃏', 'JOKER', 'Film'],
    ['🧊🐿️🌰', 'ICE AGE', 'Film'],
    ['🦁🚪❄️', 'NARNIA', 'Film'],
    ['👹🧅🐴', 'SHREK', 'Film'],
    ['🍪👹', 'COOKIE MONSTER', 'TV'],
    ['🧽🍍🌊', 'SPONGEBOB', 'TV'],

    // songs
    ['💜🌧️', 'PURPLE RAIN', 'Song'],
    ['🎄🔔🔔', 'JINGLE BELLS', 'Song'],
    ['😊🎂🎵', 'HAPPY BIRTHDAY', 'Song'],
    ['💃👑', 'DANCING QUEEN', 'Song'],
    ['🚀👨', 'ROCKET MAN', 'Song'],
    ['☔🎤', 'UMBRELLA', 'Song'],
    ['🎆🎤', 'FIREWORK', 'Song'],
    ['⬜🎄', 'WHITE CHRISTMAS', 'Song'],
    ['🤫🌙', 'SILENT NIGHT', 'Song'],
    ['💍🔥', 'RING OF FIRE', 'Song'],
    ['🧟💃🌕', 'THRILLER', 'Song'],
    ['👶🦈', 'BABY SHARK', 'Song'],
    ['🎹👨', 'PIANO MAN', 'Song'],
    ['👁️🐯', 'EYE OF THE TIGER', 'Song'],
    ['🧊🧊👶', 'ICE ICE BABY', 'Song'],
    ['🤠🛣️🏡', 'COUNTRY ROADS', 'Song'],
    ['✨✨⭐', 'TWINKLE TWINKLE', 'Song'],

    // sayings and words
    ['🌧️🐱🐶', 'CATS AND DOGS', 'Saying'],
    ['🍰👌', 'PIECE OF CAKE', 'Saying'],
    ['💔', 'BROKEN HEART', 'Saying'],
    ['🌅🐦🐛', 'EARLY BIRD', 'Saying'],
    ['⏰💰', 'TIME IS MONEY', 'Saying'],
    ['🥶🦶', 'COLD FEET', 'Saying'],
    ['😭🐺', 'CRY WOLF', 'Saying'],
    ['🤞', 'FINGERS CROSSED', 'Saying'],
    ['🖤🐑', 'BLACK SHEEP', 'Saying'],
    ['🐢🐇🏆', 'SLOW AND STEADY', 'Saying'],
    ['🐟🏜️', 'FISH OUT OF WATER', 'Saying'],
    ['🔨🧊', 'BREAK THE ICE', 'Saying'],
    ['❤️🙈', 'LOVE IS BLIND', 'Saying'],
    ['📖🐛', 'BOOKWORM', 'Saying'],
    ['🌙🦉', 'NIGHT OWL', 'Saying'],
    ['🥜🐚', 'IN A NUTSHELL', 'Saying'],
    ['👍🍀', 'GOOD LUCK', 'Saying'],
    ['💡🧠', 'BRIGHT IDEA', 'Saying'],
    ['🐒💼', 'MONKEY BUSINESS', 'Saying'],
    ['🧠⛈️', 'BRAINSTORM', 'Word'],
    ['🍯🌕', 'HONEYMOON', 'Word'],

    // food
    ['🔥🐶', 'HOT DOG', 'Food'],
    ['🍳🎂', 'PANCAKE', 'Food'],
    ['🧀🎂', 'CHEESECAKE', 'Food'],
    ['🍎🥧', 'APPLE PIE', 'Food'],
    ['🐟🍟', 'FISH AND CHIPS', 'Food'],
    ['🥛🤝', 'MILKSHAKE', 'Drink'],
    ['🥜🧈', 'PEANUT BUTTER', 'Food'],
    ['🌽💥', 'POPCORN', 'Food'],
    ['🧊🥛🍦', 'ICE CREAM', 'Food'],
    ['💧🍈', 'WATERMELON', 'Food'],
    ['🥓🥚', 'BACON AND EGGS', 'Food'],
    ['🍝🍅', 'SPAGHETTI', 'Food'],
    ['🧄🍞', 'GARLIC BREAD', 'Food'],
    ['🔥🥩🍺', 'BRAAI', 'Food'],
    ['🍞🔥', 'TOAST', 'Food'],

    // places
    ['🗽🍎🚕', 'NEW YORK', 'Place'],
    ['🗼🥐🎨', 'PARIS', 'Place'],
    ['⛰️🏖️🍷', 'CAPE TOWN', 'Place'],
    ['🎰🎲🌵', 'LAS VEGAS', 'Place'],
    ['🐫🔺🏜️', 'EGYPT', 'Place'],
    ['🦘🏄🐨', 'AUSTRALIA', 'Place'],
    ['🍣🗻🌸', 'JAPAN', 'Place'],
    ['🍕🍝🛵', 'ITALY', 'Place'],
    ['🎥🌴⭐', 'HOLLYWOOD', 'Place'],
    ['🐧🧊🥶', 'ANTARCTICA', 'Place'],
    ['🎅🧊🏠', 'NORTH POLE', 'Place'],
    ['🐼🧱🥢', 'CHINA', 'Place'],
    ['🧊🏝️🌋', 'ICELAND', 'Place'],
    ['🐭🏰🎢', 'DISNEYLAND', 'Place'],
    ['🌮🌵💀', 'MEXICO', 'Place'],
    ['🥨🍺🏰', 'GERMANY', 'Place'],
    ['💂☕🎡', 'LONDON', 'Place'],
    ['🍁🏒🥞', 'CANADA', 'Place'],

    // stories and characters
    ['🦷🧚', 'TOOTH FAIRY', 'Character'],
    ['🧛🏰🦇', 'DRACULA', 'Character'],
    ['🎅🎁🦌', 'SANTA CLAUS', 'Character'],
    ['🌕🐺👨', 'WEREWOLF', 'Character'],
    ['🕵️🔍🎻', 'SHERLOCK HOLMES', 'Character'],
    ['🐻🍯🎈', 'WINNIE THE POOH', 'Character'],
    ['🏹🌳💰', 'ROBIN HOOD', 'Character'],
    ['🧚👦🐊', 'PETER PAN', 'Story'],
    ['👸🍎😴', 'SNOW WHITE', 'Story'],
    ['🤥👃🐳', 'PINOCCHIO', 'Story'],
    ['👧🧺🐺', 'RED RIDING HOOD', 'Story'],
    ['🐸💋👑', 'FROG PRINCE', 'Story'],
    ['🦆😢🦢', 'UGLY DUCKLING', 'Story'],

    // animals, nature, sport and things
    ['⭐🐟', 'STARFISH', 'Animal'],
    ['🌊🐴', 'SEAHORSE', 'Animal'],
    ['❄️🐻', 'POLAR BEAR', 'Animal'],
    ['🍮🐟', 'JELLYFISH', 'Animal'],
    ['🔥🦟', 'FIREFLY', 'Animal'],
    ['🐝🏠', 'BEEHIVE', 'Nature'],
    ['☀️🌸', 'SUNFLOWER', 'Nature'],
    ['🌧️🎀', 'RAINBOW', 'Nature'],
    ['🏔️🔥', 'VOLCANO', 'Nature'],
    ['🦶⚽', 'FOOTBALL', 'Sport'],
    ['🧺🏀', 'BASKETBALL', 'Sport'],
    ['🔥👨', 'FIREMAN', 'Job'],
    ['☀️👓', 'SUNGLASSES', 'Thing'],
    ['❄️👨🥕', 'SNOWMAN', 'Thing'],
    ['🔑🛹', 'KEYBOARD', 'Thing'],
    ['🌕🚶', 'MOONWALK', 'Dance'],
    ['🦁🐘🚙', 'SAFARI', 'Holiday']
];

/** The emojis of a riddle as a list, or null if it holds anything else (plain text, joined emojis, skin tones). */
export function splitEmojis(str) {
    const list = str.match(/\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/gu) || [];
    return list.join('') === str ? list : null;
}

/** true for an emoji that is newer than Emoji 12, or a flag. */
function tooNew(emoji) {
    const c = emoji.codePointAt(0);
    const inside = (ranges) => ranges.some(([a, b]) => c >= a && c <= b);
    // the emojis of the newest block that did exist in Emoji 12
    if (c >= 0x1FA70) return !inside([[0x1FA70, 0x1FA73], [0x1FA78, 0x1FA7A], [0x1FA80, 0x1FA82], [0x1FA90, 0x1FA95]]);
    return inside([
        [0x1F6D6, 0x1F6DF], [0x1F6FB, 0x1F6FF], [0x1F7F0, 0x1F7F0], [0x1F90C, 0x1F90C], [0x1F972, 0x1F972], [0x1F977, 0x1F979],
        [0x1F9A3, 0x1F9A4], [0x1F9AB, 0x1F9AD], [0x1F9CB, 0x1F9CC],                                      // Emoji 13 and later
        [0x1F1E6, 0x1F1FF], [0x1F3C1, 0x1F3C1], [0x1F6A9, 0x1F6A9], [0x1F38C, 0x1F38C], [0x1F3F3, 0x1F3F4]   // flags
    ]);
}

/** Every mistake in a riddle list, as text (empty = all fine). */
export function checkRiddles(list) {
    const problems = [];
    const answers = new Set(), pictures = new Set();
    list.forEach((r, i) => {
        const label = `riddle ${i + 1} (${Array.isArray(r) ? r[1] : r})`;
        if (!Array.isArray(r) || r.length !== 3 || r.some(s => typeof s !== 'string' || !s.trim())) {
            problems.push(`${label}: needs [emojis, ANSWER, category]`);
            return;
        }
        const [emojis, answer, category] = r;
        const parts = splitEmojis(emojis);
        if (!parts) problems.push(`${label}: the emojis hold something else (text, a joined emoji, a skin tone, or a missing U+FE0F)`);
        else {
            if (parts.length > 5) problems.push(`${label}: more than 5 emojis`);
            for (const e of parts) if (tooNew(e)) problems.push(`${label}: ${e} is a flag or newer than Emoji 12`);
        }
        if (!/^[A-Z]+( [A-Z]+)*$/.test(answer)) problems.push(`${label}: the answer may only hold A-Z and single spaces`);
        const letters = answer.replace(/ /g, '').length;
        if (letters < 4 || letters > 14) problems.push(`${label}: the answer has ${letters} letters, it needs 4 to 14`);
        if (answer.split(' ').some(w => w.length > 10)) problems.push(`${label}: a word is longer than 10 letters`);
        if (category.length > 12) problems.push(`${label}: the category is longer than 12 characters`);
        if (answers.has(answer)) problems.push(`${label}: the answer is in the list twice`);
        if (pictures.has(emojis)) problems.push(`${label}: the emojis are in the list twice`);
        answers.add(answer);
        pictures.add(emojis);
    });
    return problems;
}
