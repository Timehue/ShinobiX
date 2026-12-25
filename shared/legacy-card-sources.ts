/** Mechanically extracted from api/_legacy-defs.ts. Keep this small, browser-safe
 * source manifest in drift tests with the authoritative Legacy roster. */
export type ChronicleLegacySource = {
    id: string;
    name: string;
    rarity: "basic" | "rare" | "legendary" | "mythic";
    category: string;
    villageAffinity?: string;
    title: string;
    flavor: string;
    badge: string;
};

export const CHRONICLE_LEGACY_SOURCES = [
    {
        "id": "first-flame",
        "name": "Legacy of the First Flame",
        "rarity": "mythic",
        "category": "explorer",
        "title": "First Flame Bearer",
        "flavor": "This shinobi carried the first torch into lands the patrols had abandoned, and five countries now travel by the trail.",
        "badge": "first-flame"
    },
    {
        "id": "gate-opener",
        "name": "Legacy of the Sundered Seal",
        "rarity": "mythic",
        "category": "pve",
        "title": "Sundered Seal",
        "flavor": "Seventy-five times this shinobi has gone down into the Hollow Gate, where one bad extraction turns most away for good.",
        "badge": "gate-opener"
    },
    {
        "id": "hundred-storms",
        "name": "Legacy of the Hundred Storms",
        "rarity": "mythic",
        "category": "ninjutsu",
        "title": "Hundred Storms",
        "flavor": "Thousands have fallen to this shinobi’s ninjutsu, great beasts among them, and its storms have reshaped the ground of border wars.",
        "badge": "hundred-storms"
    },
    {
        "id": "duel-sovereign",
        "name": "Legacy of the Duel Sovereign",
        "rarity": "mythic",
        "category": "pvp",
        "title": "Duel Sovereign",
        "flavor": "Four hundred victories stand behind this crown, won from ranked rivals and from shinobi who held every advantage at the bell.",
        "badge": "duel-sovereign"
    },
    {
        "id": "silent-empire",
        "name": "Legacy of the Silent Empire",
        "rarity": "mythic",
        "category": "genjutsu",
        "title": "Silent Emperor",
        "flavor": "This empire of genjutsu crosses every border, and inside it soldiers obey orders nobody gave and wake to find the battle lost.",
        "badge": "silent-empire"
    },
    {
        "id": "last-bastion",
        "name": "Legacy of the Last Bastion",
        "rarity": "mythic",
        "category": "support",
        "title": "The Last Bastion",
        "flavor": "When every other position broke, this one held, and hundreds of people reached shelter behind it.",
        "badge": "last-bastion"
    },
    {
        "id": "founders-shadow",
        "name": "Legacy of the Founder's Shadow",
        "rarity": "mythic",
        "category": "village",
        "title": "Founder's Shadow",
        "flavor": "For years the village has rested its whole weight on one pair of shoulders, and they have never given way.",
        "badge": "founders-shadow"
    },
    {
        "id": "world-awakener",
        "name": "Legacy of the World Awakener",
        "rarity": "mythic",
        "category": "pve",
        "title": "World Awakener",
        "flavor": "Through eight seasons of great beasts, this shinobi has been there at the strike that brought them down.",
        "badge": "world-awakener"
    },
    {
        "id": "horizons-end",
        "name": "Legacy of the Horizon's End",
        "rarity": "mythic",
        "category": "explorer",
        "title": "Horizon's End",
        "flavor": "The maps run out, and these boots have walked for years in the white space beyond them.",
        "badge": "horizons-end"
    },
    {
        "id": "deathless-ember",
        "name": "Legacy of the Deathless Ember",
        "rarity": "mythic",
        "category": "taijutsu",
        "title": "Deathless Ember",
        "flavor": "This shinobi has taken wounds that should have ended the fight, and has stood up every time to finish it.",
        "badge": "deathless-ember"
    },
    {
        "id": "elemental-cataclysm",
        "name": "Legacy of the Elemental Cataclysm",
        "rarity": "legendary",
        "category": "ninjutsu",
        "title": "Cataclysm",
        "flavor": "Rivers burn in this shinobi's wake, and lightning climbs out of the broken ground to meet the sky.",
        "badge": "elemental-cataclysm"
    },
    {
        "id": "thousand-seals",
        "name": "Legacy of the Thousand Seals",
        "rarity": "legendary",
        "category": "ninjutsu",
        "title": "Thousand Seals",
        "flavor": "Ten fingers blur like dragonfly wings, and the horizon catches fire before the last sign closes.",
        "badge": "thousand-seals"
    },
    {
        "id": "moonlit-ghost",
        "name": "Legacy of the Moonlit Ghost",
        "rarity": "legendary",
        "category": "genjutsu",
        "villageAffinity": "Moonshadow",
        "title": "Moonlit Ghost",
        "flavor": "Pale trickster of the Moonshadow canals. War bands have slashed at the reflection while the mask smiled from the bridge.",
        "badge": "moonlit-ghost"
    },
    {
        "id": "void-whisper",
        "name": "Legacy of the Void Whisper",
        "rarity": "legendary",
        "category": "genjutsu",
        "title": "Void Whisper",
        "flavor": "Soft voice of the starless dark. At one whispered word, a charging army loses the ground beneath its feet.",
        "badge": "void-whisper"
    },
    {
        "id": "arena-demon",
        "name": "Legacy of the Arena Demon",
        "rarity": "legendary",
        "category": "taijutsu",
        "title": "Arena Demon",
        "flavor": "Bare-handed terror of the fighting sands, grinning through the dust as the arena wall gives way behind another champion.",
        "badge": "arena-demon"
    },
    {
        "id": "unbroken-body",
        "name": "Legacy of the Unbroken Body",
        "rarity": "legendary",
        "category": "taijutsu",
        "title": "Unbroken",
        "flavor": "War hammers snap across this bare back, and the answering fist flattens a gatehouse.",
        "badge": "unbroken-body"
    },
    {
        "id": "blade-saint",
        "name": "Legacy of the Blade Saint",
        "rarity": "legendary",
        "category": "bukijutsu",
        "title": "Blade Saint",
        "flavor": "Serene master of the long blade, whose single stroke parts the rain and leaves a dry road through the storm.",
        "badge": "blade-saint"
    },
    {
        "id": "thousand-cuts",
        "name": "Legacy of the Thousand Cuts",
        "rarity": "legendary",
        "category": "bukijutsu",
        "title": "Thousand Cuts",
        "flavor": "The first cut from this blade barely stings, and the thousandth brings down beasts as tall as temples.",
        "badge": "thousand-cuts"
    },
    {
        "id": "duel-king",
        "name": "Legacy of the Duel King",
        "rarity": "legendary",
        "category": "pvp",
        "title": "Duel King",
        "flavor": "Undisputed ruler of the chalk ring. Two hundred challengers have stepped in with brave words and crept out without them.",
        "badge": "duel-king"
    },
    {
        "id": "village-reaper",
        "name": "Legacy of the Village Reaper",
        "rarity": "legendary",
        "category": "war",
        "title": "Village Reaper",
        "flavor": "Dread harvester of the front lines. A hundred enemy warriors have fallen like barley, and the harvest goes on.",
        "badge": "village-reaper"
    },
    {
        "id": "bloodstained-path",
        "name": "Legacy of the Bloodstained Path",
        "rarity": "legendary",
        "category": "pvp",
        "title": "Bloodstained",
        "flavor": "Red footprints run from one fallen champion to the next, and the wounded feet that left them are still walking.",
        "badge": "bloodstained-path"
    },
    {
        "id": "gatebreaker",
        "name": "Legacy of the Gatebreaker",
        "rarity": "legendary",
        "category": "pve",
        "title": "Gatebreaker",
        "flavor": "Hammer of the Hollow Gate. Thirty descents have taught the monsters below to bar their own doors from the inside.",
        "badge": "gatebreaker"
    },
    {
        "id": "trial-conqueror",
        "name": "Legacy of the Trial Conqueror",
        "rarity": "legendary",
        "category": "pve",
        "title": "Trial Conqueror",
        "flavor": "Forty dungeons lie open to the daylight, their guardians in pieces and the victor whistling on the last stair.",
        "badge": "trial-conqueror"
    },
    {
        "id": "ancient-hunter",
        "name": "Legacy of the Ancient Hunter",
        "rarity": "legendary",
        "category": "pve",
        "title": "Ancient Hunter",
        "flavor": "Stalker of horned giants older than the forest, already in midair when they lift their heads.",
        "badge": "ancient-hunter"
    },
    {
        "id": "ashen-will",
        "name": "Legacy of the Ashen Will",
        "rarity": "legendary",
        "category": "village",
        "villageAffinity": "Ashen Leaf",
        "title": "Ashen Will",
        "flavor": "Unbending heart of Ashen Leaf. War after war has marched in roaring and gone home as cold ash.",
        "badge": "ashen-will"
    },
    {
        "id": "storm-fang",
        "name": "Legacy of the Storm Fang",
        "rarity": "legendary",
        "category": "village",
        "villageAffinity": "Stormveil",
        "title": "Storm Fang",
        "flavor": "Stormveil's fiercest answer. Challenges go up on the board at dusk, and by dawn an enemy gate lies in the surf.",
        "badge": "storm-fang"
    },
    {
        "id": "frostbound-shield",
        "name": "Legacy of the Frostbound Shield",
        "rarity": "legendary",
        "category": "village",
        "villageAffinity": "Frostfang",
        "title": "Frostbound Shield",
        "flavor": "Living wall of Frostfang. Armies have beaten themselves blue against it and never set a print in the snow behind.",
        "badge": "frostbound-shield"
    },
    {
        "id": "moonlit-oath",
        "name": "Legacy of the Moonlit Oath",
        "rarity": "legendary",
        "category": "village",
        "villageAffinity": "Moonshadow",
        "title": "Oath of the Moon",
        "flavor": "Keeper of Moonshadow's deadliest secrets. Thieves who come for them drown in moonlight on a dry stone floor.",
        "badge": "moonlit-oath"
    },
    {
        "id": "village-guardian",
        "name": "Legacy of the Village Guardian",
        "rarity": "legendary",
        "category": "support",
        "title": "Village Guardian",
        "flavor": "Healer and rampart in one. The wounded rise at this touch, and burning arrows gutter out above the sleeping rooftops.",
        "badge": "village-guardian"
    },
    {
        "id": "oathkeeper",
        "name": "Legacy of the Oathkeeper",
        "rarity": "legendary",
        "category": "support",
        "title": "Oathkeeper",
        "flavor": "An oath with a heartbeat. Blows that could split a tower fall on this shield, and those behind it feel only wind.",
        "badge": "oathkeeper"
    },
    {
        "id": "mapless-one",
        "name": "Legacy of the Mapless One",
        "rarity": "legendary",
        "category": "explorer",
        "title": "The Mapless One",
        "flavor": "Bold strider of unwritten country, at home where the rivers have no names and the stars are strangers.",
        "badge": "mapless-one"
    },
    {
        "id": "shrine-seeker",
        "name": "Legacy of the Shrine Seeker",
        "rarity": "legendary",
        "category": "explorer",
        "title": "Shrine Seeker",
        "flavor": "At this pilgrim's step the vines fall back, and incense smolders again in shrines cold for a hundred years.",
        "badge": "shrine-seeker"
    },
    {
        "id": "beast-sovereign",
        "name": "Legacy of the Beast Sovereign",
        "rarity": "legendary",
        "category": "pets",
        "title": "Beast Sovereign",
        "flavor": "Old tigers walk at this tamer's heel like house cats, and one low whistle brings the whole forest running.",
        "badge": "beast-sovereign"
    },
    {
        "id": "silent-gambit",
        "name": "Legacy of the Silent Gambit",
        "rarity": "legendary",
        "category": "cards",
        "title": "The Silent Gambit",
        "flavor": "One card turns without a word, and the painted army across the table falls down to its last general.",
        "badge": "silent-gambit"
    },
    {
        "id": "warborn-banner",
        "name": "Legacy of the Warborn Banner",
        "rarity": "legendary",
        "category": "war",
        "title": "Bannerlord",
        "flavor": "Torn by blades and black with smoke, the banner climbs the rampart in one fist, and an army roars behind it.",
        "badge": "warborn-banner"
    },
    {
        "id": "elemental-storm",
        "name": "Legacy of the Elemental Storm",
        "rarity": "rare",
        "category": "ninjutsu",
        "title": "Elemental Storm",
        "flavor": "Weather with a temper. Hail falls through flame around this shinobi, and every puddle boils.",
        "badge": "elemental-storm"
    },
    {
        "id": "burning-vanguard",
        "name": "Legacy of the Burning Vanguard",
        "rarity": "rare",
        "category": "ninjutsu",
        "villageAffinity": "Ashen Leaf",
        "title": "Burning Vanguard",
        "flavor": "Flame-cloaked spearhead of Ashen Leaf, first into the breach with a forest fire running close behind.",
        "badge": "burning-vanguard"
    },
    {
        "id": "chakra-tempest",
        "name": "Legacy of the Chakra Tempest",
        "rarity": "rare",
        "category": "ninjutsu",
        "title": "Chakra Tempest",
        "flavor": "Perfectly calm at the center of the gale, with boulders wheeling overhead like crows.",
        "badge": "chakra-tempest"
    },
    {
        "id": "stormcallers-path",
        "name": "Legacy of the Stormcaller's Path",
        "rarity": "rare",
        "category": "ninjutsu",
        "villageAffinity": "Stormveil",
        "title": "Stormcaller",
        "flavor": "Up on the Stormveil breakwater in driving rain, one pointing hand shows the lightning where to land.",
        "badge": "stormcallers-path"
    },
    {
        "id": "shadow-strategist",
        "name": "Legacy of the Shadow Strategist",
        "rarity": "rare",
        "category": "genjutsu",
        "title": "Shadow Strategist",
        "flavor": "Quiet schemer of lamplight and long shadows. The enemy picks every turning, and every turning leads to the same dead end.",
        "badge": "shadow-strategist"
    },
    {
        "id": "silent-fang",
        "name": "Legacy of the Silent Fang",
        "rarity": "rare",
        "category": "genjutsu",
        "villageAffinity": "Moonshadow",
        "title": "Silent Fang",
        "flavor": "One tilt of this Moonshadow mask puts five pursuers face down on the stones without a sound.",
        "badge": "silent-fang"
    },
    {
        "id": "dream-weaver",
        "name": "Legacy of the Dream Weaver",
        "rarity": "rare",
        "category": "genjutsu",
        "title": "Dream Weaver",
        "flavor": "Assassins come to this door with drawn knives and lie down on the step, smiling, fast asleep.",
        "badge": "dream-weaver"
    },
    {
        "id": "mirage-dancer",
        "name": "Legacy of the Mirage Dancer",
        "rarity": "rare",
        "category": "genjutsu",
        "title": "Mirage Dancer",
        "flavor": "Seven dancers whirl through the heat haze, six of them laughing as the blade goes through.",
        "badge": "mirage-dancer"
    },
    {
        "id": "iron-fist",
        "name": "Legacy of the Iron Fist",
        "rarity": "rare",
        "category": "taijutsu",
        "title": "Iron Fist",
        "flavor": "An iron-bound shield folds like wet paper around this shinobi's straight right hand.",
        "badge": "iron-fist"
    },
    {
        "id": "bloodied-knuckle",
        "name": "Legacy of the Bloodied Knuckle",
        "rarity": "rare",
        "category": "taijutsu",
        "title": "Bloodied Knuckle",
        "flavor": "Red to the wrists and ready for more, the last one upright in a brawl full of dropped swords.",
        "badge": "bloodied-knuckle"
    },
    {
        "id": "mountain-stance",
        "name": "Legacy of the Mountain Stance",
        "rarity": "rare",
        "category": "taijutsu",
        "villageAffinity": "Frostfang",
        "title": "Mountain Stance",
        "flavor": "The avalanche came down on Frostfang, reached these two planted feet and thought better of it.",
        "badge": "mountain-stance"
    },
    {
        "id": "crashing-wave",
        "name": "Legacy of the Crashing Wave",
        "rarity": "rare",
        "category": "taijutsu",
        "villageAffinity": "Stormveil",
        "title": "Crashing Wave",
        "flavor": "Driven back against the Stormveil sea wall, this fighter rolls forward again with the whole ocean in one shoulder.",
        "badge": "crashing-wave"
    },
    {
        "id": "warborn-blade",
        "name": "Legacy of the Warborn Blade",
        "rarity": "rare",
        "category": "bukijutsu",
        "title": "Warborn Blade",
        "flavor": "Notched steel in a steady grip, singing on long after the loudest battles have shouted themselves hoarse.",
        "badge": "warborn-blade"
    },
    {
        "id": "crimson-duelist",
        "name": "Legacy of the Crimson Duelist",
        "rarity": "rare",
        "category": "bukijutsu",
        "title": "Crimson Duelist",
        "flavor": "Scarlet-sleeved and soft-spoken, all courtesy at the bow and all wildfire at the first clash of steel.",
        "badge": "crimson-duelist"
    },
    {
        "id": "quiet-scabbard",
        "name": "Legacy of the Quiet Scabbard",
        "rarity": "rare",
        "category": "bukijutsu",
        "title": "Quiet Scabbard",
        "flavor": "A single soft click of steel going home, and the bamboo behind the enemy begins to slide apart.",
        "badge": "quiet-scabbard"
    },
    {
        "id": "hunters-edge",
        "name": "Legacy of the Hunter's Edge",
        "rarity": "rare",
        "category": "bukijutsu",
        "title": "Hunter's Edge",
        "flavor": "Low in the reeds with steel laid flat, this hunter lets the tusks come close enough to touch.",
        "badge": "hunters-edge"
    },
    {
        "id": "proving-grounds",
        "name": "Legacy of the Proving Grounds",
        "rarity": "rare",
        "category": "pvp",
        "title": "Proven",
        "flavor": "A rival limps off in search of a bandage, and this fighter is only now rolling up the other sleeve.",
        "badge": "proving-grounds"
    },
    {
        "id": "ranked-ascendant",
        "name": "Legacy of the Ranked Ascendant",
        "rarity": "rare",
        "category": "pvp",
        "title": "Ascendant",
        "flavor": "This climber uses rivals for rungs and bows politely to each one on the way up.",
        "badge": "ranked-ascendant"
    },
    {
        "id": "giant-slayer",
        "name": "Legacy of the Giant Slayer",
        "rarity": "rare",
        "category": "pvp",
        "title": "Giant Slayer",
        "flavor": "Ten giants laughed at the size of this challenger. The ground shook ten times.",
        "badge": "giant-slayer"
    },
    {
        "id": "wall-of-defiance",
        "name": "Legacy of the Wall of Defiance",
        "rarity": "rare",
        "category": "pvp",
        "title": "The Wall",
        "flavor": "Exhausted rivals sit in a half circle around this guard, too tired to lift another fist at it.",
        "badge": "wall-of-defiance"
    },
    {
        "id": "hollow-seeker",
        "name": "Legacy of the Hollow Seeker",
        "rarity": "rare",
        "category": "pve",
        "title": "Hollow Seeker",
        "flavor": "Down where the Hollow Gate swallows lamplight, this shinobi walks on with one hand along the breathing wall.",
        "badge": "hollow-seeker"
    },
    {
        "id": "tower-climber",
        "name": "Legacy of the Endless Ascent",
        "rarity": "rare",
        "category": "pve",
        "title": "Endless Ascent",
        "flavor": "Stairs coil up into the clouds, and far above the last landing one climber is taking them two at a time.",
        "badge": "tower-climber"
    },
    {
        "id": "mission-hound",
        "name": "Legacy of the Mission Hound",
        "rarity": "rare",
        "category": "pve",
        "title": "Mission Hound",
        "flavor": "Nose to the wind and off on the next hard errand before the mud of the last one has dried.",
        "badge": "mission-hound"
    },
    {
        "id": "beast-tracker",
        "name": "Legacy of the Beast Tracker",
        "rarity": "rare",
        "category": "pve",
        "title": "Beast Tracker",
        "flavor": "Crouched over one bent fern, this tracker knows the beast's weight and which leg it favors.",
        "badge": "beast-tracker"
    },
    {
        "id": "boss-breaker",
        "name": "Legacy of the Boss Breaker",
        "rarity": "rare",
        "category": "pve",
        "title": "Boss Breaker",
        "flavor": "Straight up the great beast's arm at a dead run, heading for the crack in its armor.",
        "badge": "boss-breaker"
    },
    {
        "id": "dungeon-delver",
        "name": "Legacy of the Dungeon Delver",
        "rarity": "rare",
        "category": "pve",
        "title": "Dungeon Delver",
        "flavor": "Cheerful plunderer of the buried dark, with cobwebs for a crown and fifteen old keys jingling on the belt.",
        "badge": "dungeon-delver"
    },
    {
        "id": "ashen-hearth",
        "name": "Legacy of the Ashen Hearth",
        "rarity": "rare",
        "category": "village",
        "villageAffinity": "Ashen Leaf",
        "title": "Hearthkeeper",
        "flavor": "Keeper of Ashen Leaf's founding fire, with soot to the elbows and another log tucked under one arm.",
        "badge": "ashen-hearth"
    },
    {
        "id": "embers-discipline",
        "name": "Legacy of the Ember's Discipline",
        "rarity": "rare",
        "category": "village",
        "villageAffinity": "Ashen Leaf",
        "title": "Ember Disciple",
        "flavor": "Sparks swirl through the forest of Ashen Leaf, and this disciple steps between them without one scorched thread.",
        "badge": "embers-discipline"
    },
    {
        "id": "tidebreaker",
        "name": "Legacy of the Tidebreaker",
        "rarity": "rare",
        "category": "village",
        "villageAffinity": "Stormveil",
        "title": "Tidebreaker",
        "flavor": "Twenty-five enemy warriors rolled in like surf and broke on this black rock of the Stormveil coast.",
        "badge": "tidebreaker"
    },
    {
        "id": "thunder-raider",
        "name": "Legacy of the Thunder Raider",
        "rarity": "rare",
        "category": "village",
        "villageAffinity": "Stormveil",
        "title": "Thunder Raider",
        "flavor": "Stormveil's quickest pair of heels, over the enemy palisade with the lightning and halfway home before the thunder arrives.",
        "badge": "thunder-raider"
    },
    {
        "id": "northern-fang",
        "name": "Legacy of the Northern Fang",
        "rarity": "rare",
        "category": "village",
        "villageAffinity": "Frostfang",
        "title": "Northern Fang",
        "flavor": "Lean wolf of the Frostfang passes, snarling in the gap until the last rescue row is safely home.",
        "badge": "northern-fang"
    },
    {
        "id": "winter-sentinel",
        "name": "Legacy of the Winter Sentinel",
        "rarity": "rare",
        "category": "village",
        "villageAffinity": "Frostfang",
        "title": "Winter Sentinel",
        "flavor": "Icicles hang from the hood on Frostfang's wall. A dozen attackers have mistaken this sentinel for a statue, once each.",
        "badge": "winter-sentinel"
    },
    {
        "id": "veiled-lantern",
        "name": "Legacy of the Veiled Lantern",
        "rarity": "rare",
        "category": "village",
        "villageAffinity": "Moonshadow",
        "title": "Veiled Lantern",
        "flavor": "A shuttered lantern slips along Moonshadow's black canals, and doors missing from every chart swing open in its glow.",
        "badge": "veiled-lantern"
    },
    {
        "id": "midnight-errand",
        "name": "Legacy of the Midnight Errand",
        "rarity": "rare",
        "category": "village",
        "villageAffinity": "Moonshadow",
        "title": "Midnight Runner",
        "flavor": "The midnight bell is still humming when this runner drops from a Moonshadow roof with the errand done.",
        "badge": "midnight-errand"
    },
    {
        "id": "hidden-path",
        "name": "Legacy of the Hidden Path",
        "rarity": "rare",
        "category": "explorer",
        "title": "Pathfinder",
        "flavor": "Fox-footed finder of forgotten ways, gone behind the waterfall and out on the far side of the mountain.",
        "badge": "hidden-path"
    },
    {
        "id": "wayfarers-mark",
        "name": "Legacy of the Wayfarer's Mark",
        "rarity": "rare",
        "category": "explorer",
        "title": "Wayfarer",
        "flavor": "A chalk arrow on a far-off stone, and farther off still, a small figure drawing the next one.",
        "badge": "wayfarers-mark"
    },
    {
        "id": "rumor-chaser",
        "name": "Legacy of the Rumor Chaser",
        "rarity": "rare",
        "category": "explorer",
        "title": "Rumor Chaser",
        "flavor": "Half a whisper in a tavern corner, and this shinobi is out the gate with the stool rocking behind.",
        "badge": "rumor-chaser"
    },
    {
        "id": "strangers-friend",
        "name": "Legacy of the Stranger's Friend",
        "rarity": "rare",
        "category": "explorer",
        "title": "Stranger's Friend",
        "flavor": "Waist-deep in a flooded ford with an old peddler riding piggyback and the peddler's goose on top.",
        "badge": "strangers-friend"
    },
    {
        "id": "shielding-palm",
        "name": "Legacy of the Shielding Palm",
        "rarity": "rare",
        "category": "support",
        "title": "Shielding Palm",
        "flavor": "An open hand that turns spears aside like straw, always raised over somebody else's head.",
        "badge": "shielding-palm"
    },
    {
        "id": "field-medic",
        "name": "Legacy of the Field Medic",
        "rarity": "rare",
        "category": "support",
        "title": "Field Medic",
        "flavor": "This medic runs toward the screaming with a full satchel and scolds the wounded only after they are mended.",
        "badge": "field-medic"
    },
    {
        "id": "purifying-light",
        "name": "Legacy of the Purifying Light",
        "rarity": "rare",
        "category": "support",
        "title": "Purifier",
        "flavor": "White light runs from these fingertips into the wound, and the poison slithers out like a beaten snake.",
        "badge": "purifying-light"
    },
    {
        "id": "pack-leader",
        "name": "Legacy of the Pack Leader",
        "rarity": "rare",
        "category": "pets",
        "title": "Pack Leader",
        "flavor": "Head of a loud and loyal pack, always last to the supper bowl and first into the charge.",
        "badge": "pack-leader"
    },
    {
        "id": "wild-heart",
        "name": "Legacy of the Wild Heart",
        "rarity": "rare",
        "category": "pets",
        "title": "Wild Heart",
        "flavor": "This shinobi runs the high ridges shoulder to flank with a half-tame companion, both of them muddy and neither one tired.",
        "badge": "wild-heart"
    },
    {
        "id": "coliseum-tamer",
        "name": "Legacy of the Colosseum Tamer",
        "rarity": "rare",
        "category": "pets",
        "title": "Colosseum Tamer",
        "flavor": "Tamer and beast circle the Colosseum sand like two halves of one bite.",
        "badge": "coliseum-tamer"
    },
    {
        "id": "card-sharp",
        "name": "Legacy of the Card Sharp",
        "rarity": "rare",
        "category": "cards",
        "title": "Card Sharp",
        "flavor": "The deck leaps between these hands like a river fish, and the winning card surfaces right on time.",
        "badge": "card-sharp"
    },
    {
        "id": "tables-shadow",
        "name": "Legacy of the Table's Shadow",
        "rarity": "rare",
        "category": "cards",
        "title": "The Table's Shadow",
        "flavor": "Hood low in the corner where the candle fails, this player lets a rival talk and quietly takes the table.",
        "badge": "tables-shadow"
    },
    {
        "id": "sector-warden",
        "name": "Legacy of the Sector Warden",
        "rarity": "rare",
        "category": "war",
        "title": "Sector Warden",
        "flavor": "Long after the signal fires burn down, this warden stands across the border road with folded arms.",
        "badge": "sector-warden"
    },
    {
        "id": "banner-taker",
        "name": "Legacy of the Banner Taker",
        "rarity": "rare",
        "category": "war",
        "title": "Banner Taker",
        "flavor": "Bold thief of battle standards, running home under fire with enemy colors streaming behind like kites.",
        "badge": "banner-taker"
    },
    {
        "id": "siege-runner",
        "name": "Legacy of the Siege Runner",
        "rarity": "rare",
        "category": "war",
        "title": "Siege Runner",
        "flavor": "Thirty raids, every one at a sprint. Arrows tend to land where this runner was a moment ago.",
        "badge": "siege-runner"
    },
    {
        "id": "war-drummer",
        "name": "Legacy of the War Drummer",
        "rarity": "rare",
        "category": "war",
        "title": "War Drummer",
        "flavor": "Booming heart of the marching host. When this drum begins, tired legs turn to thunder.",
        "badge": "war-drummer"
    },
    {
        "id": "wandering-shinobi",
        "name": "Legacy of the Wandering Shinobi",
        "rarity": "basic",
        "category": "explorer",
        "title": "Wanderer",
        "flavor": "Happy traveler with burrs in both socks, always certain there is something good beyond the next hill.",
        "badge": "wandering-shinobi"
    },
    {
        "id": "village-veteran",
        "name": "Legacy of the Village Veteran",
        "rarity": "basic",
        "category": "village",
        "title": "Veteran",
        "flavor": "An early riser with an oil can, on good terms with every squeaky gate in the village.",
        "badge": "village-veteran"
    },
    {
        "id": "proven-fighter",
        "name": "Legacy of the Proven Fighter",
        "rarity": "basic",
        "category": "pvp",
        "title": "Fighter",
        "flavor": "Scrappy victor of fifteen bouts, with a chipped tooth and a very good handshake.",
        "badge": "proven-fighter"
    },
    {
        "id": "road-worn-shinobi",
        "name": "Legacy of the Road-Worn Shinobi",
        "rarity": "basic",
        "category": "explorer",
        "title": "Road-Worn",
        "flavor": "Twenty-five hunts in one pair of patched boots. The left one leaks, and the right one is thinking about it.",
        "badge": "road-worn-shinobi"
    },
    {
        "id": "ember-student",
        "name": "Legacy of the Ember Student",
        "rarity": "basic",
        "category": "ninjutsu",
        "title": "Ember Student",
        "flavor": "One eyebrow is singed, but the little flame in this student's palm sits up straight and does as it's told.",
        "badge": "ember-student"
    },
    {
        "id": "quiet-mind",
        "name": "Legacy of the Quiet Mind",
        "rarity": "basic",
        "category": "genjutsu",
        "title": "Quiet Mind",
        "flavor": "Calm as a pond at dusk, and quite happy to let an enemy argue with a tree.",
        "badge": "quiet-mind"
    },
    {
        "id": "calloused-fist",
        "name": "Legacy of the Calloused Fist",
        "rarity": "basic",
        "category": "taijutsu",
        "title": "Calloused Fist",
        "flavor": "Rough-knuckled and cheerful, this fighter taps the training post good morning and sends it over the fence.",
        "badge": "calloused-fist"
    },
    {
        "id": "steel-apprentice",
        "name": "Legacy of the Steel Apprentice",
        "rarity": "basic",
        "category": "bukijutsu",
        "title": "Steel Apprentice",
        "flavor": "The sword is still a little too long, but it has learned to go where this apprentice points.",
        "badge": "steel-apprentice"
    },
    {
        "id": "field-hand",
        "name": "Legacy of the Field Hand",
        "rarity": "basic",
        "category": "pve",
        "title": "Field Hand",
        "flavor": "This shinobi chases bandits before lunch and lost goats after, and the goats are usually harder to catch.",
        "badge": "field-hand"
    },
    {
        "id": "beast-friend",
        "name": "Legacy of the Beast Friend",
        "rarity": "basic",
        "category": "pets",
        "title": "Beast Friend",
        "flavor": "Nose to nose with a scruffy companion, sharing the last dumpling after a hard-won match.",
        "badge": "beast-friend"
    },
    {
        "id": "table-regular",
        "name": "Legacy of the Table Regular",
        "rarity": "basic",
        "category": "cards",
        "title": "Table Regular",
        "flavor": "Elbows on the table and tea gone cold, hiding one very good card behind one very bad bluff.",
        "badge": "table-regular"
    },
    {
        "id": "lantern-bearer",
        "name": "Legacy of the Lantern Bearer",
        "rarity": "basic",
        "category": "support",
        "title": "Lantern Bearer",
        "flavor": "A small lantern comes bobbing through the dark, with clean bandages and a kind voice right behind it.",
        "badge": "lantern-bearer"
    },
    {
        "id": "first-steps",
        "name": "Legacy of the First Steps",
        "rarity": "basic",
        "category": "explorer",
        "title": "Trailblazer",
        "flavor": "Curious new trailblazer, lost twice since breakfast and thrilled with the view both times.",
        "badge": "first-steps"
    },
    {
        "id": "honest-ryo",
        "name": "Legacy of the Honest Ryo",
        "rarity": "basic",
        "category": "village",
        "title": "Honest Hand",
        "flavor": "Every coin in this purse was honestly earned, and most of them are already promised to somebody's leaky roof.",
        "badge": "honest-ryo"
    },
    {
        "id": "steadfast-neighbor",
        "name": "Legacy of the Steadfast Neighbor",
        "rarity": "basic",
        "category": "village",
        "title": "Steadfast",
        "flavor": "Four times the alarm bell rang, and four times this neighbor ran toward it with one sandal on.",
        "badge": "steadfast-neighbor"
    }
] as const satisfies readonly ChronicleLegacySource[];
