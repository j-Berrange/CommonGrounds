// The questions of the Billionaire Quiz duel (shared/games/BillionaireQuiz.js).
//
// One line per question:  [question, RIGHT answer, wrong, wrong, wrong]
// The right answer always comes first here; the game shuffles the four answers.
// Keep them short (question up to 110 characters, answer up to 30), easy to medium, and true for
// years to come (no records or counts that change). checkQuestions() runs when the server starts.

export const QUESTIONS = [
    // animals
    ['How many hearts does an octopus have?', 'Three', 'One', 'Two', 'Five'],
    ['What is a group of flamingos called?', 'A flamboyance', 'A parade', 'A blush', 'A carnival'],
    ['What is a group of crows called?', 'A murder', 'A shadow', 'A scream', 'A funeral'],
    ['What is a group of lions called?', 'A pride', 'A pack', 'A crown', 'A herd'],
    ['Which is the only mammal that can truly fly?', 'Bat', 'Flying squirrel', 'Sugar glider', 'Flying lemur'],
    ['What colour is a polar bear\'s skin under its fur?', 'Black', 'White', 'Pink', 'Grey'],
    ['What is the fastest animal on land?', 'Cheetah', 'Lion', 'Ostrich', 'Greyhound'],
    ['What is the largest animal known to have ever lived?', 'Blue whale', 'Megalodon', 'African elephant', 'Tyrannosaurus rex'],
    ['What shape is wombat poo?', 'Cubes', 'Spirals', 'Stars', 'Flat discs'],
    ['Which living bird lays the largest egg?', 'Ostrich', 'Emu', 'Albatross', 'Emperor penguin'],
    ['How many legs does a spider have?', 'Eight', 'Six', 'Ten', 'Twelve'],
    ['What do sea otters often hold while they sleep?', 'Each other\'s paws', 'A fish', 'Their own tail', 'A sleeping crab'],
    ['What is a baby kangaroo called?', 'A joey', 'A kit', 'A cub', 'A pup'],
    ['In which animal does the male give birth?', 'Seahorse', 'Dolphin', 'Penguin', 'Platypus'],
    ['How many neck bones does a giraffe have?', 'Seven, just like you', 'Fourteen', 'Twenty-five', 'Fifty'],
    ['What colour is most of a giraffe\'s tongue?', 'Dark purple', 'Bright green', 'Orange', 'White'],
    ['Which bird can fly backwards?', 'Hummingbird', 'Eagle', 'Pigeon', 'Swan'],
    ['Where is a shrimp\'s heart?', 'In its head', 'In its tail', 'In its legs', 'It has no heart'],
    ['How many compartments does a cow\'s stomach have?', 'Four', 'One', 'Two', 'Eight'],
    ['Which continent has no native ants?', 'Antarctica', 'Europe', 'Australia', 'South America'],
    ['Which animal has fingerprints that look almost human?', 'Koala', 'Rabbit', 'Otter', 'Kangaroo'],
    ['What does a butterfly taste with?', 'Its feet', 'Its wings', 'Its eyes', 'Its belly'],
    ['What makes flamingos pink?', 'The food they eat', 'Sunburn', 'Salt water', 'They are born pink'],
    ['Why do honeybees "dance" in the hive?', 'To show where food is', 'To stay warm', 'To scare off wasps', 'To fall asleep'],
    ['Which bird can turn its head about 270 degrees?', 'Owl', 'Duck', 'Parrot', 'Chicken'],
    ['What do Dalmatian puppies look like at birth?', 'White, without spots', 'Black all over', 'Covered in spots', 'Striped'],
    ['What do giant pandas mostly eat?', 'Bamboo', 'Fish', 'Honey', 'Eucalyptus leaves'],
    ['What is the national animal of Scotland?', 'Unicorn', 'Lion', 'Highland cow', 'Red deer'],
    ['Which of these mammals lays eggs?', 'Platypus', 'Hedgehog', 'Armadillo', 'Beaver'],
    ['What does a snake use its tongue for?', 'Smelling', 'Hearing', 'Stinging', 'Cooling down'],
    ['Sharks have been around longer than which of these?', 'Trees', 'The Moon', 'The oceans', 'Bacteria'],
    ['Which animals living today descend from dinosaurs?', 'Birds', 'Lizards', 'Crocodiles', 'Frogs'],

    // space
    ['Which planet has the hottest surface?', 'Venus', 'Mercury', 'Mars', 'Jupiter'],
    ['On which planet does one spin take longer than its year?', 'Venus', 'Saturn', 'Neptune', 'Earth'],
    ['What is the largest planet in our solar system?', 'Jupiter', 'Saturn', 'Neptune', 'Earth'],
    ['Which planet is called the Red Planet?', 'Mars', 'Venus', 'Mercury', 'Uranus'],
    ['About how long does sunlight take to reach Earth?', '8 minutes', '8 seconds', '8 hours', '8 days'],
    ['Who was the first person to walk on the Moon?', 'Neil Armstrong', 'Buzz Aldrin', 'Yuri Gagarin', 'John Glenn'],
    ['Who was the first human in space?', 'Yuri Gagarin', 'Neil Armstrong', 'Alan Shepard', 'Valentina Tereshkova'],
    ['Which is the closest star to Earth?', 'The Sun', 'Sirius', 'Polaris', 'Proxima Centauri'],
    ['Which planet spins tipped over on its side?', 'Uranus', 'Mars', 'Jupiter', 'Mercury'],
    ['What was the first animal to orbit Earth?', 'A dog', 'A monkey', 'A cat', 'A mouse'],
    ['Which planet became a "dwarf planet" in 2006?', 'Pluto', 'Neptune', 'Mercury', 'Uranus'],
    ['Where is the tallest known volcano in the solar system?', 'Mars', 'Earth', 'Venus', 'The Moon'],
    ['What colour is a sunset on Mars?', 'Blue', 'Green', 'Red', 'Purple'],
    ['What is the name of our galaxy?', 'The Milky Way', 'Andromeda', 'The Big Dipper', 'Orion'],

    // the human body
    ['How many bones does an adult human have?', '206', '106', '306', '412'],
    ['Where is the smallest bone in your body?', 'In your ear', 'In your nose', 'In your little toe', 'In your wrist'],
    ['What is the largest organ of the human body?', 'Skin', 'Liver', 'Brain', 'Lungs'],
    ['Compared with an adult, a newborn baby has...', 'More bones', 'Fewer bones', 'The same number of bones', 'No bones yet'],
    ['What is the hardest substance in the human body?', 'Tooth enamel', 'Skull bone', 'Fingernail', 'Kneecap'],
    ['Which body part has no blood vessels?', 'The cornea of the eye', 'The tongue', 'The liver', 'The big toe'],
    ['Which blood type can be given to almost anyone?', 'O negative', 'AB positive', 'A positive', 'B negative'],
    ['How many teeth does a full adult set have, with wisdom teeth?', '32', '24', '28', '40'],
    ['Where in your body is the femur?', 'Thigh', 'Arm', 'Neck', 'Foot'],
    ['Which organ uses about 20% of your energy?', 'Brain', 'Stomach', 'Heart', 'Lungs'],
    ['How many chambers does a human heart have?', 'Four', 'Two', 'Three', 'Six'],

    // food and drink
    ['Which food can last for thousands of years if sealed?', 'Honey', 'Bread', 'Cheese', 'Butter'],
    ['Which of these is a berry, according to botanists?', 'Banana', 'Strawberry', 'Raspberry', 'Blackberry'],
    ['What is the main ingredient of guacamole?', 'Avocado', 'Peas', 'Cucumber', 'Green pepper'],
    ['Which spice is the most expensive by weight?', 'Saffron', 'Cinnamon', 'Vanilla', 'Black pepper'],
    ['Before orange ones took over, many carrots were...', 'Purple', 'Blue', 'Green', 'Pink'],
    ['Which nut is marzipan made from?', 'Almond', 'Walnut', 'Cashew', 'Hazelnut'],
    ['In which country was Hawaiian pizza invented?', 'Canada', 'Italy', 'United States', 'Australia'],
    ['The croissant grew out of a pastry from which country?', 'Austria', 'Spain', 'Belgium', 'Portugal'],
    ['What is tofu made from?', 'Soybeans', 'Rice', 'Milk', 'Potatoes'],
    ['A peanut is not really a nut. What is it?', 'A legume', 'A grain', 'A fruit stone', 'A root'],
    ['Which fruit wears its "seeds" on the outside?', 'Strawberry', 'Kiwi', 'Fig', 'Blueberry'],
    ['Most "wasabi" served with sushi is actually coloured...', 'Horseradish', 'Avocado', 'Ginger', 'Mustard leaves'],
    ['What makes chillies taste hot?', 'Capsaicin', 'Caffeine', 'Citric acid', 'Chlorophyll'],
    ['In the 1830s, tomato ketchup was sold as...', 'Medicine', 'Paint', 'Shampoo', 'Pet food'],
    ['What does white chocolate not contain?', 'Cocoa solids', 'Cocoa butter', 'Sugar', 'Milk'],
    ['Which fruit is dried to make prunes?', 'Plums', 'Grapes', 'Dates', 'Figs'],
    ['Why do apples float in water?', 'They are about 25% air', 'They are full of oil', 'Their skin is waxy', 'They are hollow'],
    ['Which country does feta cheese come from?', 'Greece', 'France', 'Switzerland', 'Mexico'],

    // places
    ['What is the largest country by area?', 'Russia', 'Canada', 'China', 'United States'],
    ['What is the smallest country in the world?', 'Vatican City', 'Monaco', 'Malta', 'San Marino'],
    ['What is the largest hot desert in the world?', 'Sahara', 'Kalahari', 'Gobi', 'Mojave'],
    ['Deserts can be cold. Which is the largest of all?', 'Antarctica', 'Sahara', 'Gobi', 'Arabian Desert'],
    ['Which country is shaped like a boot?', 'Italy', 'Greece', 'Portugal', 'Norway'],
    ['What is the capital of Australia?', 'Canberra', 'Sydney', 'Melbourne', 'Perth'],
    ['Which country has three capital cities?', 'South Africa', 'Brazil', 'India', 'Egypt'],
    ['Which country lies completely inside South Africa?', 'Lesotho', 'Botswana', 'Namibia', 'Zimbabwe'],
    ['How many official languages does South Africa have?', '12', '2', '5', '8'],
    ['Table Mountain looks out over which city?', 'Cape Town', 'Durban', 'Nairobi', 'Rio de Janeiro'],
    ['Which mountain is the highest above sea level?', 'Mount Everest', 'K2', 'Kilimanjaro', 'Mont Blanc'],
    ['Where is the deepest known point in the ocean?', 'Mariana Trench', 'Bermuda Triangle', 'Red Sea', 'Great Barrier Reef'],
    ['Which is the largest ocean?', 'Pacific', 'Atlantic', 'Indian', 'Arctic'],
    ['Which country has the most lakes?', 'Canada', 'Egypt', 'Brazil', 'India'],
    ['Counting overseas areas, who has the most time zones?', 'France', 'Russia', 'United States', 'China'],
    ['Which city lies on two continents?', 'Istanbul', 'Athens', 'Cairo', 'Moscow'],
    ['Which country\'s flag is not a rectangle?', 'Nepal', 'Japan', 'Bhutan', 'Peru'],
    ['Which leaf is on the flag of Canada?', 'Maple', 'Oak', 'Clover', 'Fern'],
    ['In which salty lake do people float without trying?', 'The Dead Sea', 'Lake Victoria', 'Loch Ness', 'Lake Superior'],
    ['What is the capital of Iceland?', 'Reykjavik', 'Oslo', 'Helsinki', 'Copenhagen'],
    ['Which continent has the most countries?', 'Africa', 'Asia', 'Europe', 'South America'],
    ['Which of these countries has no permanent rivers?', 'Saudi Arabia', 'Egypt', 'Spain', 'Mexico'],
    ['Which country has the most islands?', 'Sweden', 'Greece', 'Indonesia', 'Philippines'],
    ['In which country is Machu Picchu?', 'Peru', 'Mexico', 'Chile', 'Bolivia'],
    ['In which country is Petra, the city carved into rock?', 'Jordan', 'Egypt', 'Turkey', 'Greece'],
    ['Where is Angel Falls, the tallest waterfall on land?', 'Venezuela', 'Canada', 'Zambia', 'Iceland'],

    // old music
    ['Who is called the "King of Rock and Roll"?', 'Elvis Presley', 'Chuck Berry', 'Buddy Holly', 'Johnny Cash'],
    ['Which city did The Beatles come from?', 'Liverpool', 'London', 'Manchester', 'Dublin'],
    ['Which composer kept writing music after going deaf?', 'Beethoven', 'Mozart', 'Bach', 'Chopin'],
    ['Who was the lead singer of Queen?', 'Freddie Mercury', 'David Bowie', 'Mick Jagger', 'Elton John'],
    ['Who released the album "Thriller" in 1982?', 'Michael Jackson', 'Prince', 'Stevie Wonder', 'Lionel Richie'],
    ['Which country did ABBA come from?', 'Sweden', 'Norway', 'Germany', 'Netherlands'],
    ['Who composed "The Four Seasons"?', 'Vivaldi', 'Beethoven', 'Handel', 'Wagner'],
    ['Who composed the opera "The Magic Flute"?', 'Mozart', 'Verdi', 'Bach', 'Puccini'],
    ['Which style of music made Bob Marley famous?', 'Reggae', 'Jazz', 'Disco', 'Blues'],
    ['Who sang "What a Wonderful World" in 1967?', 'Louis Armstrong', 'Frank Sinatra', 'Nat King Cole', 'Ray Charles'],
    ['Which instrument was Jimi Hendrix famous for?', 'Electric guitar', 'Drums', 'Piano', 'Saxophone'],
    ['Which band recorded "Hotel California"?', 'Eagles', 'Fleetwood Mac', 'The Beach Boys', 'The Doors'],
    ['Who wrote and sang "Imagine" in 1971?', 'John Lennon', 'Paul McCartney', 'Bob Dylan', 'Paul Simon'],
    ['Who composed the ballet "Swan Lake"?', 'Tchaikovsky', 'Mozart', 'Vivaldi', 'Debussy'],
    ['Who is known as the "Queen of Soul"?', 'Aretha Franklin', 'Tina Turner', 'Diana Ross', 'Donna Summer'],
    ['Who wrote "I Will Always Love You"?', 'Dolly Parton', 'Whitney Houston', 'Celine Dion', 'Cher'],
    ['What is on the cover of "The Dark Side of the Moon"?', 'A prism and a rainbow', 'A banana', 'A flying pig', 'A full moon'],

    // art
    ['Who painted the Mona Lisa?', 'Leonardo da Vinci', 'Michelangelo', 'Rembrandt', 'Raphael'],
    ['In which museum does the Mona Lisa hang?', 'The Louvre', 'The British Museum', 'The Prado', 'The Uffizi'],
    ['Who painted "The Starry Night"?', 'Vincent van Gogh', 'Claude Monet', 'Pablo Picasso', 'Paul Cézanne'],
    ['Which body part did Van Gogh famously cut?', 'His ear', 'His nose', 'His thumb', 'His toe'],
    ['Who painted the ceiling of the Sistine Chapel?', 'Michelangelo', 'Leonardo da Vinci', 'Donatello', 'Botticelli'],
    ['Who painted "The Scream"?', 'Edvard Munch', 'Gustav Klimt', 'Salvador Dalí', 'Henri Matisse'],
    ['Which artist is famous for melting clocks?', 'Salvador Dalí', 'Andy Warhol', 'Pablo Picasso', 'Claude Monet'],
    ['Who made art out of Campbell\'s soup cans?', 'Andy Warhol', 'Banksy', 'Jackson Pollock', 'Roy Lichtenstein'],
    ['Who painted about 250 pictures of water lilies?', 'Claude Monet', 'Edgar Degas', 'Vincent van Gogh', 'Rembrandt'],
    ['Which country was the painter Frida Kahlo from?', 'Mexico', 'Spain', 'Argentina', 'Cuba'],
    ['Which two paint colours do you mix to get green?', 'Blue and yellow', 'Red and blue', 'Red and yellow', 'Black and yellow'],
    ['Which art style did Picasso help invent?', 'Cubism', 'Impressionism', 'Pop art', 'Baroque'],
    ['In Vermeer\'s famous painting, the girl wears a...', 'Pearl earring', 'Gold crown', 'Diamond ring', 'Silver necklace'],
    ['What is Michelangelo\'s statue of David carved from?', 'Marble', 'Bronze', 'Wood', 'Granite'],
    ['What is the Japanese art of folding paper called?', 'Origami', 'Ikebana', 'Bonsai', 'Haiku'],
    ['What kind of art is Banksy famous for?', 'Street art', 'Glass blowing', 'Pottery', 'Ice sculpture'],

    // well-known history
    ['Which famous ship sank on its first voyage in 1912?', 'Titanic', 'Lusitania', 'Mayflower', 'Bismarck'],
    ['In which year did the Berlin Wall fall?', '1989', '1969', '1979', '1999'],
    ['In which year did World War I begin?', '1914', '1900', '1918', '1939'],
    ['In which year did World War II end?', '1945', '1918', '1939', '1952'],
    ['Who was the first president of the United States?', 'George Washington', 'Abraham Lincoln', 'Thomas Jefferson', 'Benjamin Franklin'],
    ['Which Roman city was buried when Vesuvius erupted?', 'Pompeii', 'Rome', 'Venice', 'Carthage'],
    ['Who made the first powered aeroplane flight, in 1903?', 'The Wright brothers', 'Charles Lindbergh', 'Amelia Earhart', 'Henry Ford'],
    ['Which country gave the USA the Statue of Liberty?', 'France', 'United Kingdom', 'Italy', 'Spain'],
    ['What is the picture writing of ancient Egypt called?', 'Hieroglyphs', 'Runes', 'Latin', 'Morse code'],
    ['How many years did Nelson Mandela spend in prison?', '27', '7', '17', '37'],
    ['When was South Africa\'s first democratic election?', '1994', '1976', '1984', '2004'],
    ['In which country did the Olympic Games begin?', 'Greece', 'Italy', 'Egypt', 'France'],
    ['Where did gladiators fight in ancient Rome?', 'The Colosseum', 'The Pantheon', 'The Parthenon', 'The Vatican'],
    ['What was the Black Death?', 'A plague', 'A war', 'A volcano', 'A famine'],
    ['Who led Britain for most of World War II?', 'Winston Churchill', 'Margaret Thatcher', 'Tony Blair', 'Neville Chamberlain'],
    ['Which French emperor lost the Battle of Waterloo?', 'Napoleon', 'Louis XIV', 'Charlemagne', 'Julius Caesar'],
    ['What is Anne Frank famous for writing?', 'A diary', 'A cookbook', 'A play', 'A national anthem'],

    // science and nature
    ['What is the chemical symbol for gold?', 'Au', 'Go', 'Gd', 'Ag'],
    ['What is dry ice made of?', 'Carbon dioxide', 'Salt water', 'Oxygen', 'Glass'],
    ['Which metal is liquid at room temperature?', 'Mercury', 'Silver', 'Lead', 'Tin'],
    ['What is the hardest natural material?', 'Diamond', 'Gold', 'Granite', 'Iron'],
    ['What is the lightest element?', 'Hydrogen', 'Helium', 'Oxygen', 'Carbon'],
    ['Which gas do plants take in to make food?', 'Carbon dioxide', 'Helium', 'Nitrogen', 'Methane'],
    ['Which gas makes up most of the air we breathe?', 'Nitrogen', 'Oxygen', 'Carbon dioxide', 'Hydrogen'],
    ['Compared with the surface of the Sun, lightning is...', 'About 5 times hotter', 'About the same', 'Half as hot', 'Much colder'],
    ['Sound cannot travel through...', 'Empty space', 'Water', 'Steel', 'Wood'],
    ['What is the "lead" in a pencil made of?', 'Graphite', 'Lead', 'Coal', 'Iron'],
    ['Bananas are very slightly...', 'Radioactive', 'Magnetic', 'Explosive', 'Alcoholic'],
    ['What is the smell of rain on dry ground called?', 'Petrichor', 'Ozone', 'Aurora', 'Monsoon'],
    ['What does water do when it freezes?', 'It expands', 'It shrinks', 'It gets heavier', 'It turns salty'],
    ['How many colours are traditionally in a rainbow?', 'Seven', 'Five', 'Six', 'Nine'],
    ['What is arachnophobia a fear of?', 'Spiders', 'Heights', 'Snakes', 'The dark'],
    ['What can you learn by counting a tree\'s rings?', 'Its age', 'Its height', 'Its weight', 'Its number of leaves'],

    // technology and words
    ['What was the first computer mouse made of?', 'Wood', 'Glass', 'Rubber', 'Cardboard'],
    ['What was the first item sold on eBay?', 'A broken laser pointer', 'A used car', 'A teddy bear', 'A signed football'],
    ['What was Google called at first?', 'BackRub', 'SearchIt', 'WebCrawler', 'FindMe'],
    ['Bluetooth is named after...', 'A Viking king', 'A blue whale', 'A dentist', 'A type of cheese'],
    ['What does "www" stand for?', 'World Wide Web', 'Wide World Wires', 'Web Without Wires', 'World Web Window'],
    ['Which country did emoji come from?', 'Japan', 'United States', 'South Korea', 'Finland'],
    ['What is the dot on a lowercase "i" called?', 'A tittle', 'A speck', 'A jot', 'A pip'],
    ['Which letter is in no US state name?', 'Q', 'Z', 'X', 'J'],
    ['Which letter is used most in English?', 'E', 'A', 'S', 'T'],
    ['Which language gave us the word "robot"?', 'Czech', 'Japanese', 'German', 'Latin'],
    ['Which of these words reads the same backwards?', 'Racecar', 'Banana', 'Rainbow', 'Teapot'],
    ['What does the Japanese word "karaoke" mean?', 'Empty orchestra', 'Loud friend', 'Night song', 'Golden voice'],

    // games, sport, film and music
    ['What was Super Mario first called?', 'Jumpman', 'Plumber Joe', 'Captain Pipe', 'Red Cap'],
    ['How many dots are on a pair of dice in total?', '42', '36', '24', '48'],
    ['What do opposite sides of a die add up to?', 'Seven', 'Six', 'Eight', 'Nine'],
    ['How many squares are on a chessboard, one by one?', '64', '48', '81', '100'],
    ['How many cards are in a standard deck, without jokers?', '52', '48', '50', '56'],
    ['What is Barbie\'s full first name?', 'Barbara', 'Beatrice', 'Bernadette', 'Barbette'],
    ['Which country does LEGO come from?', 'Denmark', 'Germany', 'Sweden', 'Netherlands'],
    ['Which sport did an astronaut play on the Moon in 1971?', 'Golf', 'Tennis', 'Cricket', 'Basketball'],
    ['How many rings are on the Olympic flag?', 'Five', 'Four', 'Six', 'Seven'],
    ['About how long is a marathon?', '42 km', '21 km', '35 km', '50 km'],
    ['What is a score of zero called in tennis?', 'Love', 'Duck', 'Nil', 'Blank'],
    ['In which sport can you score an "eagle"?', 'Golf', 'Bowling', 'Archery', 'Darts'],
    ['What did the first basketball players throw the ball into?', 'Peach baskets', 'Fishing nets', 'Flower pots', 'Buckets'],
    ['What does SpongeBob SquarePants live in?', 'A pineapple', 'A coconut', 'A rock', 'A treasure chest'],
    ['What was the first fully computer-animated feature film?', 'Toy Story', 'Shrek', 'Finding Nemo', 'The Lion King'],
    ['What is the name of the snowman in Frozen?', 'Olaf', 'Sven', 'Hans', 'Kristoff'],
    ['Which Pokémon is number 25 in the Pokédex?', 'Pikachu', 'Charizard', 'Bulbasaur', 'Eevee'],
    ['How many keys does a standard piano have?', '88', '66', '76', '100'],
    ['How many strings does a violin have?', 'Four', 'Five', 'Six', 'Eight']
];

/** Every mistake in a question list, as text (empty = all fine). */
export function checkQuestions(list) {
    const problems = [];
    const seen = new Set();
    list.forEach((q, i) => {
        const label = `question ${i + 1} (${Array.isArray(q) ? q[0] : q})`;
        if (!Array.isArray(q) || q.length !== 5 || q.some(s => typeof s !== 'string' || !s.trim())) {
            problems.push(`${label}: needs [question, right answer, wrong, wrong, wrong]`);
            return;
        }
        if (q[0].length > 110) problems.push(`${label}: the question is longer than 110 characters`);
        if (q.slice(1).some(s => s.length > 30)) problems.push(`${label}: an answer is longer than 30 characters`);
        if (new Set(q.slice(1).map(s => s.toLowerCase())).size !== 4) problems.push(`${label}: two answers are the same`);
        if (seen.has(q[0].toLowerCase())) problems.push(`${label}: is in the list twice`);
        seen.add(q[0].toLowerCase());
    });
    return problems;
}
