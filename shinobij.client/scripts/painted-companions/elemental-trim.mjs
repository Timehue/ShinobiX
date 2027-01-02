// Surface, accent count, extension and sweep in local coordinates.
export const trimProfiles = {
    // hound
    "starter-lightning": ["ear", 2, 0.18, 0.18], // Spark Pup
    "starter-lightning-r": ["tail", 3, 0.237, 0.46], // Bolt Fang
    "starter-lightning-l": ["brush", 5, 0.294, 0.72], // Raijin Hound
    "starter-fire": ["brush", 2, 0.381, 0.32], // Cinder Cub
    "starter-fire-r": ["brush", 3, 0.18, 0.36], // Ember Wolf
    "starter-fire-l": ["brush", 6, 0.21, 0.86], // Inferno Fenrir
    "standard-0": ["tail", 2, 0.267, 0.26], // Red Fox
    "rare-0": ["brush", 3, 0.324, 0.18], // Crimson Fox
    "legendary-2": ["ear", 3, 0.431, 0.46], // Umbra Fox
    "mythic-0": ["plume", 5, 0.488, 0.72], // Eclipse Kitsune
    "standard-24": ["ear", 1, 0.18, 0.32], // Tiny Wolf
    "rare-24": ["brush", 4, 0.317, 0.58], // Young Direwolf
    "legendary-0": ["brush", 4, 0.274, 0.86], // Glacier Wolf
    "mythic-4": ["horn", 3, 0.291, 0.26], // Abyssal Oni Hound
    "standard-25": ["brush", 3, 0.231, 0.34], // Flint Jackal
    "standard-29": ["brush", 2, 0.21, 0.46], // Magma Pup
    "rare-25": ["hackles", 3, 0.267, 0.72], // Magma Hyena
    "legendary-24": ["hackles", 4, 0.294, 0.32], // Thunder Raiju
    "rare-2": ["tail", 3, 0.291, 0.58], // Night Panther
    "legendary-4": ["sabre", 2, 0.124, 0.28], // Ironfang Tiger
    "legendary-12": ["tuft", 3, 0.16, 0.26], // Frost Lynx
    "legendary-8": ["crown lock", 5, 0.237, 0.18], // Storm Lion
    "rare-32": ["tail", 5, 0.274, 0.46], // Coral Serval
    "legendary-15": ["spirit crest", 5, 0.381, 0.72], // Inferno Chimera
    "legendary-23": ["wing_arm", 3, 0.488, 0.32], // Cyclone Sphinx
    "legendary-26": ["wing_arm", 2, 0.18, 0.58], // Galvanic Manticore
    "standard-16": ["antler", 4, 0.269, 0.52], // Meadow Deer
    "rare-16": ["antler", 3, 0.234, 0.26], // Thorn Stag
    "legendary-3": ["antler", 4, 0.291, 0.18], // Spirit Deer
    "mythic-3": ["antler", 6, 0.438, 0.46], // Solar Stag
    "mythic-15": ["wing_arm", 5, 0.26, 0.72], // Celestial Lion
    "legendary-5": ["antler", 5, 0.217, 0.32], // Azure Kirin
    "mythic-12": ["antler", 2, 0.374, 0.58], // Skyglass Kirin
    "mythic-13": ["antler", 7, 0.351, 0.86], // Thunderbloom Kirin
    "standard-9": ["mantle", 4, 0.488, 0.26], // Wild Boar
    "rare-9": ["spirit crest", 5, 0.21, 0.18], // Bristle Boar
    "rare-46": ["mantle", 6, 0.177, 0.46], // Stoneback Tapir
    "legendary-22": ["wing_arm", 4, 0.374, 0.72], // Tempest Pegasus
    "standard-21": ["brush", 2, 0.331, 0.32], // Frost Cub
    "rare-21": ["ear", 3, 0.388, 0.58], // Frostbite Cub
    "legendary-9": ["ice crystal", 4, 0.12, 0.86], // Crystal Bear
    "legendary-13": ["ice crystal", 6, 0.2, 0.23], // Armored Polar Bear
    "rare-45": ["mineral", 3, 0.234, 0.18], // Granite Wombat
    "standard-49": ["brush", 3, 0.291, 0.46], // Loam Marmot
    "rare-49": ["bramble", 1, 0.388, 0.72], // Bramble Capybara
    "rare-47": ["mantle", 2, 0.12, 0.32], // Quartz Aardvark
    "standard-46": ["quill", 6, 0.317, 0.58], // Moss Hedgehog
    "rare-48": ["quill", 8, 0.234, 0.86], // Terra Porcupine
    "standard-47": ["mantle", 4, 0.291, 0.26], // Dune Armadillo
    "standard-48": ["tail_scale", 5, 0.348, 0.18], // Gravel Pangolin
    "standard-15": ["tail", 2, 0.21, 0.46], // Cinder Rat
    "standard-40": ["ear", 3, 0.237, 0.72], // Spark Shrew
    "standard-41": ["tail", 3, 0.294, 0.32], // Bolt Mouse
    "standard-42": ["ear", 2, 0.351, 0.58], // Arc Vole
    "standard-1": ["ear", 4, 0.388, 0.86], // Snow Rabbit
    "rare-1": ["ear", 2, 0.26, 0.26], // Frost Hare
    "rare-42": ["brush", 3, 0.261, 0.36], // Thunder Jerboa
    "standard-26": ["brush", 3, 0.324, 0.46], // Ember Mole
    // tortoise
    "standard-5": ["scute", 2, 0.12, 0.18], // Stone Turtle
    "rare-5": ["keystone", 3, 0.237, 0.46], // Ironback Turtle
    "standard-45": ["scute", 4, 0.274, 0.72], // Clay Tortoise
    "starter-earth": ["scute", 1, 0.291, 0.32], // Pebble Tortoise
    "starter-earth-r": ["scute", 5, 0.348, 0.58], // Granite Tortoise
    "starter-earth-l": ["keystone", 6, 0.12, 0.86], // Mountain Genbu
    // waterfowl
    "mythic-7": ["primary", 4, 0.26, 0.18], // Turtle Duck
    // crawl
    "standard-6": ["ridge", 2, 0.21, 0.18], // Desert Lizard
    "standard-28": ["ember quill", 4, 0.267, 0.46], // Scorch Skink
    "standard-22": ["cuff", 2, 0.294, 0.72], // Temple Gecko
    "standard-30": ["shoulder plume", 3, 0.331, 0.32], // Brook Newt
    "rare-22": ["gill", 5, 0.438, 0.58], // Shrine Salamander
    // toad
    "standard-8": ["brow wake", 2, 0.16, 0.18], // Blue Frog
    "rare-8": ["brow wake", 2, 0.317, 0.46], // Azure Toad
    "standard-19": ["mineral", 3, 0.234, 0.72], // Mud Toad
    "rare-19": ["brow wake", 4, 0.291, 0.32], // Mossback Toad
    // avian
    "standard-3": ["primary", 3, 0.26, 0.18], // Forest Hawk
    "rare-3": ["primary", 4, 0.267, 0.46], // Sky Falcon
    "rare-27": ["tail", 3, 0.324, 0.72], // Pyre Kestrel
    "rare-35": ["primary", 6, 0.431, 0.32], // Cyclone Harrier
    "rare-36": ["primary", 5, 0.488, 0.58], // Zephyr Osprey
    "rare-44": ["tail", 4, 0.18, 0.86], // Arc Buzzard
    "legendary-1": ["primary", 7, 0.237, 0.26], // Tempest Hawk
    "legendary-21": ["primary", 9, 0.374, 0.18], // Storm Roc
    "starter-wind": ["tail", 2, 0.431, 0.46], // Gale Chick
    "starter-wind-r": ["primary", 4, 0.488, 0.72], // Storm Hawk
    "starter-wind-l": ["primary", 8, 0.26, 0.32], // Tempest Roc
    "standard-7": ["tail", 3, 0.267, 0.58], // Ashen Crow
    "rare-7": ["primary", 3, 0.374, 0.86], // Ashwing Raven
    "legendary-10": ["tail", 6, 0.351, 0.26], // Void Raven
    "standard-38": ["tail", 5, 0.488, 0.18], // Kite Magpie
    "standard-10": ["primary", 2, 0.12, 0.46], // Pine Owl
    "rare-10": ["primary", 4, 0.237, 0.72], // Silver Owl
    "standard-44": ["tail", 2, 0.294, 0.32], // Zap Quail
    "standard-43": ["primary", 3, 0.351, 0.58], // Storm Shrike
    "standard-35": ["tail", 1, 0.488, 0.86], // Breeze Finch
    "standard-36": ["primary", 2, 0.12, 0.26], // Dust Swift
    "standard-37": ["tail", 4, 0.217, 0.18], // Cliff Swallow
    "standard-39": ["primary", 3, 0.374, 0.46], // Glide Sparrow
    "standard-14": ["primary", 2, 0.381, 0.72], // White Crane
    "rare-14": ["tail", 3, 0.488, 0.32], // Pearl Crane
    "legendary-14": ["primary", 6, 0.12, 0.58], // Ancient Crane
    "standard-33": ["primary", 4, 0.217, 0.86], // Reed Heron
    "standard-17": ["tail", 3, 0.294, 0.26], // Storm Gull
    "rare-17": ["primary", 5, 0.331, 0.18], // Stormfin Gull
    "rare-33": ["tail", 4, 0.388, 0.46], // Brine Cormorant
    "rare-37": ["primary", 6, 0.26, 0.72], // Gust Tern
    "rare-38": ["tail", 2, 0.237, 0.32], // Squall Plover
    "rare-39": ["primary", 8, 0.274, 0.58], // Drift Albatross
    "legendary-6": ["tail", 5, 0.381, 0.86], // Ember Phoenix
    "legendary-16": ["primary", 7, 0.348, 0.26], // Ash Garuda
    "mythic-5": ["tail", 7, 0.21, 0.18], // Vermillion Suzaku
    "mythic-10": ["primary", 10, 0.267, 0.46], // Ash Crown Phoenix
    // serpent
    "standard-11": ["ribbon", 2, 0.26, 0.18], // Sand Snake
    "rare-6": ["horn", 2, 0.177, 0.46], // Dune Viper
    "rare-11": ["glass fin", 4, 0.294, 0.72], // Glass Serpent
    "legendary-7": ["hood", 3, 0.381, 0.32], // Moon Serpent
    "starter-water-l": ["keel scale", 5, 0.388, 0.58], // Abyssal Leviathan
    "legendary-18": ["keel scale", 7, 0.16, 0.86], // Tidelord Leviathan
    "mythic-11": ["keel scale", 9, 0.217, 0.26], // Moonwell Leviathan
    // fish
    "standard-32": ["dorsal", 2, 0.16, 0.18], // Tide Minnow
    "standard-34": ["ribbon", 3, 0.237, 0.46], // Marsh Eel
    // wyrm
    "legendary-11": ["spine", 4, 0.18, 0.18], // Thunder Drake
    "legendary-25": ["crest", 4, 0.317, 0.46], // Storm Wyvern
    "mythic-1": ["spine", 7, 0.294, 0.72], // Worldstorm Dragon
    "legendary-19": ["crest", 5, 0.331, 0.32], // Frost Wyrm
    "mythic-6": ["spine", 6, 0.388, 0.58], // Azure Ryujin
    // crag
    "legendary-17": ["peak", 4, 0.21, 0.18], // Magma Behemoth
    "mythic-14": ["shale", 6, 0.177, 0.46], // Gravepeak Behemoth
    // primate
    "standard-20": ["hackle", 2, 0.26, 0.18], // Leaf Monkey
    "rare-20": ["cheek fan", 3, 0.177, 0.46], // Bamboo Ape
    // bat
    "standard-18": ["wing finger", 3, 0.26, 0.18], // Shadow Bat
    "rare-18": ["wing finger", 4, 0.237, 0.46], // Duskwings Bat
    // titan
    "legendary-27": ["mineral", 6, 0.203, 0.18], // Titan Golem
    "mythic-2": ["crown lock", 7, 0.206, 0.46], // Ancient Frost Titan
    "legendary-29": ["palm", 3, 0.234, 0.72], // Verdant Treant
    "mythic-9": ["fibre", 8, 0.174, 0.32], // Worldroot Colossus
    // sentinel
    "legendary-28": ["horn", 3, 0.26, 0.18], // Granite Gargoyle
    "mythic-8": ["cheek fan", 4, 0.237, 0.46], // Stormgod Raijin
    // kraken
    "legendary-20": ["tendril", 8, 0.16, 0.18], // Abyss Kraken
    // beetle
    "standard-13": ["elytra", 2, 0.12, 0.18], // Iron Beetle
    "rare-13": ["horn", 3, 0.237, 0.46], // Steel Beetle
    "standard-27": ["wing_high", 2, 0.324, 0.72], // Cinder Moth
    "standard-31": ["pincer", 2, 0.331, 0.32], // Pebble Crab
};

import { surfaceSample } from "./surface.mjs";

// Anchor raised edges to the painted skin, even on independently folding wings.
export function elementalTrim(profile, element, sections, at, weights, uv, filament, low) {
    const [name, requested, reach, sweep] = profile;
    const parts = sections.filter(p => p.name.replace(/\.[LR]$/, "") === name);
    if (!parts.length) throw Error("No surface for " + name);
    const wing = name === "primary";
    const web = name === "wing_finger";
    const pairs = wing || web || ["ear", "wing_high", "wing finger", "pincer", "shoulder", "palm"].includes(name);
    const banks = pairs && parts.length % 2 === 0 ? 2 : 1;
    const size = parts.length / banks;
    const broad = ["mantle", "carapace", "elytra", "armour", "hood"].includes(name);
    // Keep a matched pair on the heaviest flight rigs at battle distance.
    const count = low && wing ? Math.min(requested, requested >= 7 ? 1 : 3) : requested;
    // The end of an arm can turn through a full circle in three joints.
    const curl = name === "tendril";
    const moth = name === "wing_high";
    // A long, single tail can sweep through several crescents. A chord
    // between sparse samples would separate the glow from its surface
    // in profile, especially when the tip swings away from the camera.
    const tail = name === "tail" && parts.length === 1;
    const steps = tail ? (low ? 16 : 32)
        : moth ? (low ? 7 : 24) : curl ? (low ? 6 : 32) : web ? (low ? 10 : 19) : low ? 4 : 12;
    for (let bank = 0; bank < banks; bank++) for (let stripe = 0; stripe < count; stripe++) {
        const fraction = (stripe + .5) / count;
        const part = parts[bank * size + Math.floor(size * fraction)];
        const { first, stride, rings, n } = part;
        const open = stride !== n;
        const knots = [];
        const length = at(first).distanceTo(at(first + rings * stride));
        const radius = Math.min(moth ? .003 : curl ? .009 : .022, Math.max(.004, length * (web ? .012 : wing ? .026 : .043)));
        const wave = bank === 0 ? 1 : -1;
        for (let k = 0; k <= steps; k++) {
            const u = k / steps;
            const crest = Math.sin(Math.PI * u);
            const turn = element === "Lightning" ? [0, .11, -.07, .08, -.1, .06, 0][Math.round(u * 6)]
                : element === "Fire" ? Math.sin(u * 8 + fraction * 3) * .13
                : element === "Earth" ? .02 : Math.sin(u * Math.PI * 2) * .1;
            const angle = moth ? .204+.057*stripe+.026*Math.sin(u*5+fraction) : (web ? wave*.25 : broad || size === 1 ? fraction : .1 + .18 * (stripe % 2)) + wave * turn * sweep;
            const t = curl ? .387 + u*.514 : .13 + .18 * sweep + u * (.83 - .18 * sweep);
            const { p, mid: middle, skin, sample } = surfaceSample(part, t,
                open ? Math.max(.04, Math.min(.96, angle)) : angle, at, weights, uv);
            if (open) middle.y -= radius;
            const width = tail ? Math.min(radius, p.distanceTo(middle) * .513) : radius;
            const out = p.clone().sub(middle).normalize();
            const lift = element === "Earth" ? Math.pow(crest, 3) : crest * (.55 + .4 * u);
            p.addScaledVector(out, width * reach * lift);
            const taper = element === "Fire" ? 1.28 - u * .64 : 1;
            knots.push({ p, r: width * (.04 + crest * taper),
                light: .35 + .65 * Math.sin(u * Math.PI * .72), edge: element === "Earth" ? 1.3 : .75,
                skin, sample });
        }
        filament(knots, .28 + .4 * fraction);
    }
}
