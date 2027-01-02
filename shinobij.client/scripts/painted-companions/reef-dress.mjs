// Measured coordinates on the front painting, expressed in the same
// 362-pixel grid as the other profiles. The headband, jaw, fins and
// neck are free to move independently of these eye coordinates.
export const reefTiles = [
    "nectar scales","vanilla throat","dune scales","adder scales",
    "glass scales","ice throat","sapphire scales","silver throat",
    "pond scales","coral fins","eel skin","night scales",
    "lagoon scales","ripple","surf fins","ocean scales",
];

export const spireTiles = [
    "honey web","indigo scale","blue web","amethyst horn",
    "marine scale","purple hide","frost plate","arctic horn",
    "magma stone","obsidian horn","molten flow","cooled stone",
    "spire granite","gravepeak","moss granite","warm sandstone",
];

export const reefDress = {
    "legendary-11": {
        eyes:[184,191,121],skin:"indigo scale",belly:"silver throat",crest:"honey web",
        mane:"marine scale",wing:"honey web",nail:"honey web",chin:"indigo scale",
        band:"indigo",plate:true,emblem:"thunder crest",scale:1.196,
        bracer:["gilt","blue steel"],spar:["gilt","navy braid"],
        extra:["blue steel","navy braid","thunder crest","gilt"],
    },
    "legendary-25": {
        eyes:[190,209,126],skin:"sapphire scales",belly:"ice throat",crest:"blue web",
        mane:"ocean scales",wing:"blue web",nail:"obsidian horn",chin:"sapphire scales",scale:1.246,
        spar:["quicksilver","wind scroll"],
        gorget:{top:1.979,depth:.716,dip:.46,tiles:["wind scroll"],edge:"quicksilver",stone:"cloud crest"},
        extra:["wind scroll","cloud crest"],
    },
    "mythic-1": {
        eyes:[186,199,118],skin:"marine scale",belly:"indigo scale",crest:"amethyst horn",
        mane:"indigo scale",nail:"obsidian horn",chin:"indigo scale",scale:1.243,
        bracer:["arctic horn","amethyst horn"],
        gorget:{top:2.507,depth:.673,dip:.642,tiles:["indigo scale","marine scale"],edge:"arctic horn",storm:true},
        extra:["arctic horn"],
    },
    "legendary-19": {
        eyes:[181,211,128],skin:"glass scales",belly:"silver throat",crest:"arctic horn",
        mane:"frost plate",nail:"indigo scale",chin:"glass scales",scale:1.207,
        bracer:["quicksilver","wave scroll"],
        gorget:{top:2.25,depth:.571,dip:.433,tiles:["frost plate","blue steel"],edge:"quicksilver",stone:"sky crystal"},
        extra:["wave scroll","blue steel","sky crystal"],
    },
    "mythic-6": {
        eyes:[182,197,133],skin:"ocean scales",belly:"silver throat",crest:"blue web",
        mane:"glass scales",nail:"silver throat",chin:"ocean scales",scale:1.241,
        bracer:["gilt","wave scroll"],
        gorget:{top:2.31,depth:.802,dip:.781,tiles:["wave scroll","blue steel"],edge:"gilt",stone:"moonstone"},
        extra:["wave scroll","blue steel","gilt","moonstone"],
    },
    "legendary-17": {
        eyes:[181,179,126],skin:"magma stone",belly:"cooled stone",crest:"obsidian horn",
        mane:"molten flow",nail:"obsidian horn",scale:1.326,
        bracer:["molten flow","flame scroll"],strata:["obsidian horn","molten flow"],
        extra:["flame scroll"],
    },
    "mythic-14": {
        eyes:[181,177,125],skin:"gravepeak",belly:"gravepeak",crest:"spire granite",
        mane:"moss granite",nail:"spire granite",scale:1.429,
        bracer:["warm sandstone","gravepeak"],strata:["moss granite","warm sandstone"],
        extra:["warm sandstone"],
    },
    "starter-water-l": {
        skin:"lagoon scales",belly:"ice throat",crest:"surf fins",mane:"brine",
        band:"cobalt",plate:true,extra:["seal white","ink silk","blue fold","wave scroll","gilt","blue steel","pattern steel","sky crystal"],
    },
    "legendary-18": {
        eyes:[182,186,121],skin:"sapphire scales",belly:"silver throat",
        crest:"silver throat",mane:"glass scales",scale:1.304,
        collar:{plates:["wave scroll","blue steel"],rim:"gilt",stone:"ruby",
            top:14.328,reach:1.046,dip:.677,span:1.967,gem:.313},
        extra:["blue steel","wave scroll","gilt"],
    },
    "mythic-11": {
        eyes:[183,178,123],skin:"ocean scales",belly:"silver throat",
        crest:"silver throat",mane:"ripple",scale:1.281,
        collar:{plates:["wave scroll","ocean scales","blue steel"],rim:"gilt",stone:"moonstone",
            top:14.498,reach:.893,dip:.65,span:1.96,gem:.463},
        crescentRim:"gilt",extra:["wave scroll","blue steel","gilt","moonstone"],
    },
    "standard-11": {
        eyes:[181,211,107], skin:"nectar scales",belly:"vanilla throat",
        band:"cobalt",scarf:"cobalt",crest:"nectar scales",tie:83,scale:1.032,
        extra:["gilt","wind scroll"],
    },
    "rare-6": {
        eyes:[181,174,106],skin:"dune scales",belly:"vanilla throat",
        band:"pitch",crescent:"adder scales",crest:"dune scales",scale:1.098,
        collar:{plates:["stained leather"],rim:"gilt",stone:"topaz",
            top:13.861,reach:.821,dip:.508,span:1.986,gem:.301},
        extra:["gilt","stained leather","topaz"],
    },
    "rare-11": {
        eyes:[181,213,121],skin:"glass scales",belly:"ice throat",
        crest:"surf fins",mane:"sapphire scales",scale:1.103,
        collar:{plates:["amethyst horn","glass scales"],rim:"quicksilver",stone:"thunder crest",
            top:13.81,reach:1.153,dip:.738,span:1.84,gem:.417},
        extra:["amethyst horn","thunder crest"],
    },
    "legendary-7": {
        eyes:[182,211,121],skin:"sapphire scales",belly:"silver throat",
        crest:"silver throat",mane:"night scales",scale:1.156,
        collar:{plates:["blue steel","wave scroll"],rim:"quicksilver",stone:"moonstone",
            top:13.541,reach:1.082,dip:.524,span:1.97,gem:.412},
        crescentRim:"quicksilver",extra:["blue steel","wave scroll","moonstone"],
    },
    "standard-32": {
        eyes:[181,219,108],skin:"pond scales",belly:"silver throat",
        crest:"coral fins",scarf:"indigo",scale:1.329,extra:["wave scroll","gilt"],
    },
    "standard-34": {
        eyes:[182,213,107],skin:"eel skin",belly:"silver throat",
        band:"cobalt",scarf:"indigo",crest:"sapphire scales",tie:102,scale:1.11,
        extra:["gilt","thunder crest","ochre brocade"],
    },
};
