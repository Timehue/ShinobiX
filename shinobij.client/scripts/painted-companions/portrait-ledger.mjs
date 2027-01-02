import { shoreDress } from "./shore-dress.mjs";
import { summitDress } from "./summit-dress.mjs";
import { reefDress } from "./reef-dress.mjs";
import { birdDress, flightTrim } from "./bird-dress.mjs";
import { lagoonDress } from "./lagoon-dress.mjs";
import { tortoiseDress } from "./carapace-dress.mjs";
import { costumes } from "./companion-builds.mjs";
import { armorTiles } from "./regalia.mjs";
import { garmentTiles } from "./companion-silk.mjs";

// Front and side are separate paintings. Values are registered in the
// uncropped source cells, which also supply the inner-ear paint. Keeping
// the marks in that space makes the skull independent of export size.
const sheets = [
    ["shells",["standard-31","rare-13"],2],
    ["copse",["legendary-29","mythic-9","mythic-8","legendary-20","standard-27","standard-13"]],
    ["alps",["legendary-19","mythic-6","legendary-17","mythic-14",null,"mythic-2"]],
    ["quarry",["legendary-27"],2],
    ["aqua", ["starter-water-l","legendary-18","mythic-11","legendary-11","legendary-25","mythic-1"]],
    ["tarn", ["standard-11","rare-6","rare-11","legendary-7","standard-32","standard-34"]],
    ["sunbird", ["rare-37","rare-38","rare-39","legendary-6","legendary-16","mythic-5","mythic-10"]],
    ["wetlands", ["standard-14","rare-14","legendary-14","standard-17","rare-17","rare-33"]],
    ["eaves", ["standard-43","standard-35","standard-36","standard-37","standard-39","standard-33"]],
    ["nocturne", ["rare-7","legendary-10","standard-38","standard-10","rare-10","standard-44"]],
    ["updraft", ["rare-35","rare-36","rare-44","legendary-1","legendary-21","standard-7"]],
    ["aerie", ["starter-wind","starter-wind-r","starter-wind-l","standard-3","rare-3","rare-27"]],
    ["dusk", ["standard-18","rare-18","starter-water","starter-water-r","rare-31","legendary-28"]],
    ["kawa", ["standard-8","rare-8","standard-19","rare-19","standard-20","rare-20"]],
    ["lagoon", ["mythic-7","standard-6","standard-28","standard-22","standard-30","rare-22"]],
    ["shelter", ["starter-earth","starter-earth-r","starter-earth-l","standard-5","rare-5","standard-45"]],
    ["rider", ["mythic-3","legendary-5","mythic-12","mythic-13","legendary-22"]],
    ["pasture", ["standard-9","rare-9","legendary-9","standard-16","rare-16","legendary-3"]],
    ["pact", ["starter-lightning","starter-fire","starter-lightning-r","starter-fire-r",
        "starter-lightning-l","starter-fire-l"]],
    ["fox", ["standard-0","rare-0","legendary-2","mythic-0","standard-24","rare-24"]],
    ["wolf", ["legendary-0","mythic-4","standard-25","standard-29","rare-25","legendary-24"]],
    ["cat", ["standard-2","rare-12","rare-26","rare-29","legendary-12","rare-32"]],
    ["thrones", ["rare-2","legendary-4","legendary-8","legendary-23","legendary-26","standard-21"]],
    ["delta", ["rare-21","standard-4","rare-4","rare-30","rare-34","standard-12"]],
    ["rush", ["rare-15","rare-40","rare-41","rare-28","rare-43","standard-23"]],
    ["warren", ["rare-23","rare-45","standard-49","rare-49","standard-46","rare-48"]],
    ["tiny", ["standard-15","standard-40","standard-41","standard-42","rare-42","standard-26"]],
    ["dig", ["standard-47","standard-48","rare-47","rare-46","standard-1","rare-1"]],
];

export const studies = new Map(sheets.flatMap(([name, ids, columns=4]) =>
    ids.flatMap((id,index) => id ? [[id, {name,index,columns}]] : [])));

export const silkTiles = [
    "lemon", "honey", "cream lock", "sun lock",
    "velvet", "soot", "fissure", "inferno",
    "indigo", "cobalt", "ruby", "silver",
    "cuirass", "cord", "linen", "sunfire",
];
export const lanternTiles = [
    "fox", "vermilion", "vanilla", "umber",
    "charcoal", "lava vein", "ember vein", "silver fur",
    "midnight", "raiju", "ice fluff", "ghost",
    "iris", "pitch", "lacquer", "shell pink",
];

export const fabrics = {
    "starter-water":["seal white","brine","ink silk","blue fold","blue hem","quicksilver","black iron","wave scroll","moonstone"],
    "starter-water-r":["seal white","seal spots","brine","ink silk","blue fold","blue hem","quicksilver","black iron",
        "blue steel","wave scroll","sky crystal","gilt"],
    "rare-31":["seal white","brine","ink silk","pack ice","frost","moonstone","quicksilver","pattern steel","sky crystal"],
    "standard-18":["denim","ink silk","scarlet fold","wind scroll","blue steel","quicksilver","night satin"],
    "rare-18":["smoky violet","mulberry","peach","chalk","black fold","navy fold","quicksilver","black iron",
        "gilt","thunder crest","cloud crest","pattern steel"],
    "standard-20":["cinnamon","peach","lime leaf","blue weave","blue fold","navy fold","indigo","espresso","gold","leaf","silver","wind scroll","blue steel","gilt"],
    "rare-20":["walnut","peach","oak tufts","bamboo","jade hem","tiger eye","black fold","quicksilver","black iron","scarlet fold","gold","ochre brocade","gilt","sun coin","stained leather"],
    "standard-9":["red bristle","citrus","espresso","indigo","cream lock","shell pink","umber","chalk","ruby","gold"],
    "rare-9":["amber bristle","straw","espresso","cobalt","cream lock","shell pink","charcoal","chalk","gold","amber"],
    "legendary-9":["azure guard","sky crystal","royal blue","midnight","sapphire","ruby","ice fluff","indigo horn","chalk"],
    "standard-16":["meadow spots","citrus","fawn","hart horn","chalk","biscuit","indigo","cuirass","gold","espresso"],
    "rare-16":["thunder mane","night","indigo horn","hart horn","charcoal","pitch","velvet","amber","lacquer"],
    "legendary-3":["spirit pelt","sky crystal","ghost","ice fluff","jade curls","indigo horn","indigo","sky fur"],
    "mythic-3":["solar fur","amber","chalk","cream lock","sun crystal","espresso","indigo","gold","gilt cloud"],
    "legendary-5":["azure guard","tide mane","sky crystal","jade curls","ice fluff","indigo horn","cerulean","sapphire"],
    "mythic-12":["snow lock","jade curls","ice fluff","sky crystal","steel","moonstone","frost","teal","quicksilver","ghost"],
    "mythic-13":["lilac curls","lattice","iris","petal","gold","gilt cloud","leaf","night","sapphire"],
    "legendary-22":["azure guard","royal blue","sky crystal","tide mane","thunder mane","blue flight","indigo horn","ghost","ice fluff"],
    "starter-lightning": ["lemon","cream lock","ruby","indigo","silver","cuirass","sun lock"],
    "starter-lightning-r": ["honey","lemon","cream lock","ruby","indigo","silver","cuirass","sun lock"],
    "starter-lightning-l": ["honey","lemon","cream lock","cuirass","cord","linen","silver","sun lock","indigo","gold","velvet"],
    "starter-fire": ["velvet","soot","sunfire","cobalt","indigo","gold"],
    "starter-fire-r": ["soot","velvet","sunfire","ember vein","cobalt","indigo","gold"],
    "starter-fire-l": ["soot","velvet","sunfire","lava vein","cobalt","indigo","gold"],
    "standard-0": ["fox","vanilla","umber","shell pink","cobalt","cuirass","silver"],
    "rare-0": ["vermilion","vanilla","iris","shell pink","soot"],
    "legendary-2": ["midnight","charcoal","pitch","ghost","lacquer"],
    "mythic-0": ["midnight","charcoal","ghost","shell pink","ice fluff"],
    "standard-24": ["silver fur","vanilla","indigo","cobalt","charcoal"],
    "rare-24": ["charcoal","vanilla","ruby","silver fur","cobalt"],
    "legendary-0": ["ice fluff","indigo","vanilla","ghost","snow lock"],
    "mythic-4": ["charcoal","soot","midnight","lacquer","cobalt","steel"],
    "standard-25": ["fox","vanilla","umber","pitch"],
    "standard-29": ["soot","lava vein","sunfire","pitch","fox","velvet"],
    "rare-25": ["soot","ember vein","velvet","sunfire","pitch","steel"],
    "legendary-24": ["raiju","vanilla","ghost","steel","ice fluff"],
    "standard-2": ["velvet","soot","charcoal","shell pink","cobalt","silver fur","pitch"],
    "rare-12": ["sky fur","sky spots","snow lock","sapphire","cobalt","vanilla"],
    "rare-26": ["copper","copper spots","vanilla","indigo","linen","umber"],
    "rare-29": ["russet","vanilla","teal","soot","silver fur","umber"],
    "legendary-12": ["snow lock","ice fluff","sapphire","ghost","indigo","steel","vanilla","sky fur"],
    "rare-32": ["buff","buff spots","vanilla","indigo","charcoal","umber","midnight","silver"],
    "rare-2": ["panther","midnight","silver fur","ruby","cobalt","linen","charcoal","gold","cuirass"],
    "legendary-4": ["barred","stripes","honey","vanilla","indigo","steel","soot","gold","ruby","umber"],
    "legendary-8": ["buff","tawny","snow lock","vanilla","indigo","soot","umber","ruby","steel"],
    "legendary-23": ["honey","cream lock","sun crystal","charcoal","velvet","soot","gold","ivory locks","tawny"],
    "legendary-26": ["royal blue","midnight","sun crystal","steel","gold","night","charcoal","lacquer"],
    "standard-21": ["ice fluff","sky fur","snow lock","vanilla","indigo","cobalt","sapphire"],
    "rare-21":["pearl fur","snow lock","shell pink","indigo","ghost","sapphire","sky fur"],
    "standard-4":["river fur","chalk","espresso","marine","indigo","cuirass","gold","charcoal","sky fur"],
    "rare-4":["tide fur","chalk","espresso","marine","pitch","silver","cerulean","cuirass","sky fur"],
    "rare-30":["maple","river fur","espresso","pearl fur","cerulean","linen","sky fur"],
    "rare-34":["pearl fur","snow lock","shell pink","marine","sky fur","ghost"],
    "standard-12":["pearl fur","shell pink","espresso","teal","silver","cuirass","pitch","ghost","linen"],
    "rare-15":["ember pelt","espresso","chalk","pitch","soot","sunfire","shell pink","indigo"],
    "rare-40":["ash coat","chalk","marine","silhouette","pitch","steel","ghost"],
    "rare-41":["citrus","espresso","indigo","marine","chalk","cobalt","shell pink","honey"],
    "rare-28":["citrus","ember pelt","coal","indigo","snow lock","cuirass","silver","sunfire"],
    "rare-43":["fawn","chalk","espresso","silhouette","ruby","pitch","honey","coal"],
    "standard-23":["taupe","pearl fur","coal","indigo","cuirass","gold","charcoal","amber"],
    "rare-23":["ash coat","pearl fur","coal","indigo","cuirass","gold","charcoal","chalk","steel"],
    "rare-45":["dune","sand","espresso","pitch","coal","iris","shell pink","steel","stone"],
    "standard-49":["maple","citrus","chalk","espresso","marine","coal","clay","steel"],
    "rare-49":["straw","maple","honey","twig","cobalt","espresso","charcoal","leaf","vine","vanilla"],
    "standard-46":["biscuit","chalk","moss tip","fir","sand","espresso","cobalt","pitch","marine","leaf"],
    "rare-48":["maple","copper tip","espresso","coal","chalk","ruby","indigo","pitch","honey","steel"],
    "standard-15":["espresso","river fur","shell pink","pink leather","silver fur","chalk","linen",
        "teal","sunfire","copper","gold","cuirass","charcoal"],
    "standard-40":["fawn","pink leather","chalk","shell pink","indigo","cuirass","gold","charcoal"],
    "standard-41":["sand","dune","shell pink","pink leather","cobalt","marine","honey"],
    "standard-42":["maple","espresso","leather trim","blue fold","smoke","taupe","shell pink","pink leather","chalk","marine","cobalt","steel","silver"],
    "rare-42":["straw","honey","shell pink","indigo","cream lock","chalk","sun lock","espresso"],
    "standard-26":["coal","charcoal","scarlet","ruby","indigo","velvet","pink leather","chalk","snow lock","sunfire"],
    "standard-47":["sand shell","gilt scale","maple","copper","cream lock","gold","espresso","marine","teal","chalk"],
    "standard-48":["agate","gilt scale","espresso","biscuit","sand","honey","pitch","indigo","cuirass","umber"],
    "rare-47":["quartz fur","pearl fur","iris","pitch","ash coat","shell pink","frost","chalk","steel","coal"],
    "rare-46":["tapir fur","coal","ash coat","chalk","pearl fur","espresso","steel","stone","cobalt","snow lock"],
    "standard-1":["espresso","snow lock","shell pink","chalk","indigo","marine","ice fluff","sapphire","pearl fur"],
    "rare-1":["blue fold","pearl fur","snow lock","shell pink","cobalt","sapphire","honey","cuirass","gold","charcoal","ice fluff"],
};

fabrics["mythic-7"]=["lemon down","gold down","mandarin","tide shell","ivory down","blue fold",
    "blue hem","espresso","chalk","teal shell","gilt","wind scroll","blue steel"];

Object.assign(fabrics,shoreDress);

for (const [id, look] of Object.entries(summitDress)) {
    fabrics[id]=[...new Set([look.skin,look.shade,look.edge,...(look.extras??[]),...garmentTiles(look)])];
}

for (const [id, look] of Object.entries(reefDress)) {
    fabrics[id]=[...new Set([look.skin,look.belly,look.crest,look.mane,look.crescent,look.wing,look.nail,look.chin,
        "coral fins","soot","ruby","silver throat","quicksilver","black iron",...(look.extra??[]),
        ...garmentTiles({...look,tie:look.band})].filter(Boolean))];
}

for (const [id, look] of Object.entries(birdDress)){
    fabrics[id]=[...new Set([look.head,look.front,look.wing,look.far,look.tail,look.cover,
        look.tippet,look.blaze,look.train,look.pinion,look.trouser,look.heel,look.claw,look.beak,look.cere,look.cap,look.hood,look.neck,look.side,look.crest,
        "yellow scale","pitch",(look.straps||look.belt)&&"leather trim",look.blade&&"gold",look.blade&&"indigo",look.sash&&"scarlet fold",
        ...(look.knife?["blue steel","gilt","night satin","pattern steel","stained leather"]:[]),
        ...(look.stole?["navy braid","wave scroll","quicksilver"]:[]),
        look.straps&&"gilt",look.straps&&"wave scroll",...flightTrim(id),...garmentTiles({...look,tie:look.ribbon})].filter(Boolean))];
}

for (const [id, look] of Object.entries(lagoonDress)) {
    fabrics[id]=[...new Set([look.skin,look.belly,look.nail,look.vest,look.crest,look.wrap,
        look.fastener,look.gild,look.edge,look.stamp,look.gorget,look.badge,look.brow,look.brow&&"blue steel",
        look.brow&&"gilt",...(look.scutes??[]),look.blade,look.sash,look.belt,look.spike,look.moss&&"reed",look.hood&&"blue fold","gold","sunfire","indigo","espresso","chalk",...garmentTiles(look)].filter(Boolean))];
}

for (const [id, look] of Object.entries(tortoiseDress)) {
    fabrics[id]=[...new Set([look.skin,look.shell,look.rock,look.rim,look.belly,look.claw,
        look.wrap,look.blade,look.sash,"gold","leaf","chalk",...(look.inlays??[]),look.peak&&"cedar",...garmentTiles(look)].filter(Boolean))];
}

for (const [id, look] of Object.entries(costumes)) {
    fabrics[id] = [...new Set([...fabrics[id], ...garmentTiles(look), ...armorTiles(id)])];
}

// Face and coat materials are painted separately for these rigs. Nothing
// on the underside borrows pixels from the far shoulder of a side view.
export function registerPaint(pet) {
    const lion = pet.id === "legendary-15" || pet.id === "mythic-15";
    if (!lion && !studies.has(pet.id)) return pet;
    return {
        ...pet, paintedParts: true,
        side: [0,pet.side[1],500,0], front: [0,0,496,0], mask: undefined,
        charts: shoreDress[pet.id] || summitDress[pet.id] ? pet.charts : reefDress[pet.id] ? {...pet.charts,skull:[522,416]} : birdDress[pet.id] ? {skull:[558,398],throat:[313,226],breast:[487,314]} :
            pet.design?.duck || pet.design?.monkey || pet.design?.ape || pet.design?.bat || pet.design?.seal ? pet.charts : lagoonDress[pet.id] ? {skull:[600,424],throat:[287,208],chest:[448,236]} :
            tortoiseDress[pet.id] ? {skull:[600,424],throat:[287,208],shell:[461,288]} : lion ? { skull:[600,424] } : { skull:[600,424],
            ...(costumes[pet.id]?.tailless?{}:{brush:[384,410]}),
            coat:[381,254], fore:[294,252], hind:[294,252] },
    };
}
