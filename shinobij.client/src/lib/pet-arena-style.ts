import type { PetTechniqueStyle } from "./pet-technique-pose";

export type ArenaStrike = "dash" | "spring" | "pounce" | "dive" | "swim" | "ram" | "skitter" | "swoop" | "coil" | "gore" | "palm" | "slam" | "bite" | "lash";
export type ArenaStroke = "brush" | "comet" | "claws" | "feathers" | "wave" | "spines" | "lance" | "spiral" | "drops" | "crescent" | "fangs";
type Direction = readonly [strike: ArenaStrike, stroke: ArenaStroke, durationMs: number, approach: number];

// Direction is keyed to the painted form. Renaming a pet, using a skin at
// distance or replaying a match from the other seat cannot change its anatomy.
// Approach is the signed lateral offset in arena units, before clearance tests.
const directions: Readonly<Record<string, Direction>> = {
    "standard-0": ["dash", "brush", 2300, -0.2], // Red Fox
    "standard-1": ["spring", "comet", 2390, 0.1], // Snow Rabbit
    "standard-2": ["pounce", "claws", 2370, 0.3], // Black Cat
    "standard-3": ["dive", "feathers", 2570, -0.28], // Forest Hawk
    "standard-4": ["swim", "wave", 2610, 0.22], // River Otter
    "standard-5": ["ram", "spines", 2830, 0], // Stone Turtle
    "standard-6": ["skitter", "lance", 2240, -0.14], // Desert Lizard
    "standard-7": ["swoop", "spiral", 2460, 0.34], // Ashen Crow
    "standard-8": ["spring", "drops", 2330, 0.05], // Blue Frog
    "standard-9": ["ram", "lance", 2770, -0.06], // Wild Boar
    "standard-10": ["swoop", "feathers", 2690, -0.14], // Pine Owl
    "standard-11": ["coil", "spiral", 2500, 0], // Sand Snake
    "standard-12": ["dash", "crescent", 2150, 0.28], // Mist Ferret
    "standard-13": ["ram", "comet", 2600, 0], // Iron Beetle
    "standard-14": ["swoop", "lance", 2640, 0.25], // White Crane
    "standard-15": ["skitter", "drops", 2290, -0.23], // Cinder Rat
    "standard-16": ["gore", "brush", 2540, -0.14], // Meadow Deer
    "standard-17": ["dive", "crescent", 2510, 0.38], // Storm Gull
    "standard-18": ["swoop", "spiral", 2350, -0.35], // Shadow Bat
    "standard-19": ["spring", "wave", 2600, 0], // Mud Toad
    "standard-20": ["palm", "brush", 2410, 0.16], // Leaf Monkey
    "standard-21": ["slam", "claws", 2700, 0.03], // Frost Cub
    "standard-22": ["skitter", "spiral", 2320, 0.12], // Temple Gecko
    "standard-23": ["slam", "spines", 2640, -0.1], // Rock Badger
    "standard-24": ["bite", "fangs", 2330, 0.12], // Tiny Wolf
    "standard-25": ["bite", "crescent", 2370, -0.23], // Flint Jackal
    "standard-26": ["skitter", "spines", 2460, 0.11], // Ember Mole
    "standard-27": ["swoop", "drops", 2580, 0.23], // Cinder Moth
    "standard-28": ["skitter", "brush", 2120, 0.27], // Scorch Skink
    "standard-29": ["bite", "comet", 2410, -0.08], // Magma Pup
    "standard-30": ["swim", "spiral", 2490, -0.18], // Brook Newt
    "standard-31": ["palm", "claws", 2620, -0.24], // Pebble Crab
    "standard-32": ["swim", "drops", 2180, 0.17], // Tide Minnow
    "standard-33": ["dive", "lance", 2570, -0.17], // Reed Heron
    "standard-34": ["swim", "fangs", 2360, -0.26], // Marsh Eel
    "standard-35": ["swoop", "brush", 2170, 0.3], // Breeze Finch
    "standard-36": ["dive", "lance", 2110, 0.5], // Dust Swift
    "standard-37": ["swoop", "crescent", 2160, -0.44], // Cliff Swallow
    "standard-38": ["swoop", "feathers", 2340, 0.16], // Kite Magpie
    "standard-39": ["swoop", "drops", 2250, -0.29], // Glide Sparrow
    "standard-40": ["skitter", "fangs", 2110, 0.25], // Spark Shrew
    "standard-41": ["skitter", "comet", 2160, -0.22], // Bolt Mouse
    "standard-42": ["skitter", "spiral", 2270, 0.16], // Arc Vole
    "standard-43": ["dive", "fangs", 2240, -0.31], // Storm Shrike
    "standard-44": ["swoop", "spines", 2430, 0.22], // Zap Quail
    "standard-45": ["ram", "comet", 2860, -0.04], // Clay Tortoise
    "standard-46": ["skitter", "spines", 2480, -0.14], // Moss Hedgehog
    "standard-47": ["ram", "spiral", 2690, 0.11], // Dune Armadillo
    "standard-48": ["ram", "crescent", 2750, 0.06], // Gravel Pangolin
    "standard-49": ["spring", "spines", 2570, -0.23], // Loam Marmot
    "rare-0": ["dash", "spiral", 2230, -0.33], // Crimson Fox
    "rare-1": ["spring", "crescent", 2410, 0.18], // Frost Hare
    "rare-2": ["pounce", "fangs", 2390, -0.47], // Night Panther
    "rare-3": ["dive", "lance", 2370, 0.42], // Sky Falcon
    "rare-4": ["swim", "wave", 2550, -0.28], // Tide Otter
    "rare-5": ["ram", "spines", 2870, -0.04], // Ironback Turtle
    "rare-6": ["coil", "fangs", 2300, 0], // Dune Viper
    "rare-7": ["swoop", "drops", 2490, 0.27], // Ashwing Raven
    "rare-8": ["spring", "spiral", 2640, -0.15], // Azure Toad
    "rare-9": ["ram", "brush", 2680, -0.08], // Bristle Boar
    "rare-10": ["swoop", "crescent", 2620, 0.36], // Silver Owl
    "rare-11": ["coil", "lance", 2320, 0], // Glass Serpent
    "rare-12": ["pounce", "claws", 2450, 0.63], // Mist Lynx
    "rare-13": ["gore", "spines", 2690, 0], // Steel Beetle
    "rare-14": ["swoop", "spiral", 2760, -0.29], // Pearl Crane
    "rare-15": ["dash", "lance", 2080, 0.24], // Cinder Weasel
    "rare-16": ["gore", "spines", 2730, -0.1], // Thorn Stag
    "rare-17": ["dive", "wave", 2500, 0.48], // Stormfin Gull
    "rare-18": ["swoop", "fangs", 2310, -0.39], // Duskwings Bat
    "rare-19": ["spring", "spines", 2780, -0.08], // Mossback Toad
    "rare-20": ["palm", "comet", 2820, 0.05], // Bamboo Ape
    "rare-21": ["slam", "crescent", 2620, -0.08], // Frostbite Cub
    "rare-22": ["skitter", "drops", 2390, 0.19], // Shrine Salamander
    "rare-23": ["slam", "brush", 2700, -0.1], // Granite Badger
    "rare-24": ["bite", "claws", 2400, 0.18], // Young Direwolf
    "rare-25": ["bite", "fangs", 2320, -0.26], // Magma Hyena
    "rare-26": ["pounce", "brush", 2310, 0.41], // Ember Ocelot
    "rare-27": ["dive", "feathers", 2270, -0.43], // Pyre Kestrel
    "rare-28": ["dash", "comet", 2200, 0.29], // Scoria Mongoose
    "rare-29": ["pounce", "claws", 2330, -0.4], // Blaze Caracal
    "rare-30": ["dash", "wave", 2420, -0.24], // Tidal Mink
    "rare-31": ["swim", "drops", 2660, 0.11], // Frost Seal
    "rare-32": ["pounce", "spiral", 2480, -0.33], // Coral Serval
    "rare-33": ["dive", "lance", 2640, 0.11], // Brine Cormorant
    "rare-34": ["dash", "spines", 2280, -0.22], // Glacier Marten
    "rare-35": ["dive", "spiral", 2310, 0.46], // Cyclone Harrier
    "rare-36": ["dive", "claws", 2510, -0.36], // Zephyr Osprey
    "rare-37": ["swoop", "crescent", 2240, 0.48], // Gust Tern
    "rare-38": ["swoop", "drops", 2450, -0.39], // Squall Plover
    "rare-39": ["swoop", "wave", 2860, 0.54], // Drift Albatross
    "rare-40": ["dash", "fangs", 2100, 0.27], // Volt Polecat
    "rare-41": ["dash", "crescent", 2150, -0.31], // Surge Stoat
    "rare-42": ["spring", "fangs", 2320, -0.22], // Thunder Jerboa
    "rare-43": ["skitter", "lance", 2200, 0.19], // Static Meerkat
    "rare-44": ["dive", "spines", 2510, -0.4], // Arc Buzzard
    "rare-45": ["slam", "comet", 2880, 0.12], // Granite Wombat
    "rare-46": ["ram", "wave", 2820, -0.04], // Stoneback Tapir
    "rare-47": ["skitter", "lance", 2680, -0.09], // Quartz Aardvark
    "rare-48": ["slam", "spines", 2740, 0.14], // Terra Porcupine
    "rare-49": ["ram", "drops", 2670, 0.05], // Bramble Capybara
    "legendary-0": ["bite", "spines", 2390, -0.23], // Glacier Wolf
    "legendary-1": ["dive", "spiral", 2480, 0.52], // Tempest Hawk
    "legendary-2": ["dash", "drops", 2380, 0.49], // Umbra Fox
    "legendary-3": ["gore", "spiral", 2740, -0.28], // Spirit Deer
    "legendary-4": ["pounce", "fangs", 2550, -0.38], // Ironfang Tiger
    "legendary-5": ["gore", "wave", 2790, 0.15], // Azure Kirin
    "legendary-6": ["dive", "comet", 2680, -0.41], // Ember Phoenix
    "legendary-7": ["coil", "crescent", 2670, 0], // Moon Serpent
    "legendary-8": ["pounce", "spiral", 2710, 0.37], // Storm Lion
    "legendary-9": ["slam", "spines", 3050, -0.07], // Crystal Bear
    "legendary-10": ["swoop", "brush", 2630, 0.36], // Void Raven
    "legendary-11": ["bite", "lance", 2520, 0.16], // Thunder Drake
    "legendary-12": ["pounce", "spines", 2420, -0.53], // Frost Lynx
    "legendary-13": ["slam", "wave", 3130, -0.12], // Armored Polar Bear
    "legendary-14": ["swoop", "crescent", 2880, -0.49], // Ancient Crane
    "legendary-15": ["pounce", "brush", 2810, -0.18], // Inferno Chimera
    "legendary-16": ["dive", "claws", 2770, 0.39], // Ash Garuda
    "legendary-17": ["ram", "comet", 3120, 0], // Magma Behemoth
    "legendary-18": ["coil", "wave", 2840, 0], // Tidelord Leviathan
    "legendary-19": ["dash", "spines", 2600, -0.21], // Frost Wyrm
    "legendary-20": ["lash", "spiral", 2810, 0], // Abyss Kraken
    "legendary-21": ["dive", "lance", 2790, -0.29], // Storm Roc
    "legendary-22": ["gore", "feathers", 2650, 0.33], // Tempest Pegasus
    "legendary-23": ["pounce", "crescent", 2760, 0.48], // Cyclone Sphinx
    "legendary-24": ["bite", "fangs", 2180, 0.37], // Thunder Raiju
    "legendary-25": ["dive", "fangs", 2550, -0.34], // Storm Wyvern
    "legendary-26": ["pounce", "lance", 2630, 0.27], // Galvanic Manticore
    "legendary-27": ["palm", "spines", 3150, 0], // Titan Golem
    "legendary-28": ["palm", "claws", 2840, -0.07], // Granite Gargoyle
    "legendary-29": ["palm", "brush", 3100, 0], // Verdant Treant
    "mythic-0": ["dash", "spiral", 2640, -0.38], // Eclipse Kitsune
    "mythic-1": ["bite", "spiral", 2810, 0.19], // Worldstorm Dragon
    "mythic-2": ["palm", "spines", 3220, 0], // Ancient Frost Titan
    "mythic-3": ["gore", "comet", 2870, 0.16], // Solar Stag
    "mythic-4": ["bite", "brush", 2470, -0.21], // Abyssal Oni Hound
    "mythic-5": ["dive", "spiral", 2750, -0.56], // Vermillion Suzaku
    "mythic-6": ["coil", "lance", 2820, 0], // Azure Ryujin
    "mythic-7": ["swoop", "wave", 2740, 0.37], // Turtle Duck
    "mythic-8": ["palm", "fangs", 2630, -0.13], // Stormgod Raijin
    "mythic-9": ["palm", "wave", 3250, 0], // Worldroot Colossus
    "mythic-10": ["dive", "feathers", 2920, -0.57], // Ash Crown Phoenix
    "mythic-11": ["coil", "drops", 3010, 0], // Moonwell Leviathan
    "mythic-12": ["gore", "crescent", 2830, -0.24], // Skyglass Kirin
    "mythic-13": ["gore", "spines", 2720, 0.22], // Thunderbloom Kirin
    "mythic-14": ["ram", "spines", 3180, -0.03], // Gravepeak Behemoth
    "mythic-15": ["pounce", "claws", 2910, 0.44], // Celestial Lion
    "starter-earth": ["ram", "comet", 2700, 0.1], // Pebble Tortoise
    "starter-earth-r": ["ram", "spines", 2870, 0], // Granite Tortoise
    "starter-earth-l": ["slam", "spines", 3060, -0.04], // Mountain Genbu
    "starter-fire": ["bite", "comet", 2460, -0.29], // Cinder Cub
    "starter-fire-r": ["bite", "brush", 2280, 0.28], // Ember Wolf
    "starter-fire-l": ["bite", "fangs", 2580, -0.22], // Inferno Fenrir
    "starter-lightning": ["bite", "drops", 2390, 0.25], // Spark Pup
    "starter-lightning-r": ["dash", "lance", 2150, -0.21], // Bolt Fang
    "starter-lightning-l": ["bite", "fangs", 2100, 0.06], // Raijin Hound
    "starter-water": ["swim", "drops", 2520, -0.19], // Ripple Seal
    "starter-water-r": ["swim", "wave", 2680, 0.15], // Tidal Selkie
    "starter-water-l": ["coil", "wave", 2900, 0], // Abyssal Leviathan
    "starter-wind": ["swoop", "brush", 2440, 0.29], // Gale Chick
    "starter-wind-r": ["dive", "crescent", 2360, -0.43], // Storm Hawk
    "starter-wind-l": ["dive", "feathers", 2700, 0.53], // Tempest Roc
};

export interface PetArenaStyle {
    strike: ArenaStrike;
    stroke: ArenaStroke;
    durationMs: number;
    approach: number;
    take: PetTechniqueStyle;
    /** Zero is a young starter, one a developed animal, two a guardian, three a mythic. */
    presence: number;
    flight: boolean;
    heavy: boolean;
}

// Cache by template, never by instance or session. The animator, camera,
// emitter and sound director all read the same direction.
const styles = new Map<string, PetArenaStyle>();
export function petArenaStyle(id?: string): PetArenaStyle | undefined {
    if (!id || !Object.hasOwn(directions, id)) return;
    const cached = styles.get(id);
    if (cached) return cached;
    const [strike, stroke, durationMs, approach] = directions[id];
    const flight = strike === "dive" || strike === "swoop";
    const heavy = strike === "slam" || strike === "ram" || strike === "palm";
    const presence = id.startsWith("mythic-") ? 3 : id.startsWith("legendary-") || id.endsWith("-l") ? 2
        : id.startsWith("starter-") && !id.endsWith("-r") ? 0 : 1;
    const take = strike === "pounce" || strike === "lash" ? "sweep" : heavy ? "heavy"
        : flight || strike === "gore" ? "jab" : "lunge";
    const result = { strike, stroke, durationMs, approach, presence, take, flight, heavy } as const;
    styles.set(id, result);
    return result;
}

/** Extra time for a large plant, less stillness after a quick snap. Hold the
 * long painted pieces and their settle time, even on the smallest creature. */
export function arenaActionDuration(style: PetArenaStyle | undefined, normalMs: number,
    delivery: string, weight: string, signature: boolean): number {
    if (!style || signature || normalMs < 2400 || delivery === "self") return normalMs;
    const stride = style.durationMs - 2700;
    if (weight === "heavy") return normalMs + Math.max(0, stride * .55);
    if (delivery === "melee") return style.durationMs + (weight === "light" ? 0 : 120);
    // A narrow bolt reads quickly. A rolling crest needs room for its curl.
    const spread = style.stroke === "wave" || style.stroke === "feathers" ? 230
        : style.stroke === "lance" || style.stroke === "fangs" ? -105 : 0;
    return Math.round(normalMs + stride * .24 + spread);
}
