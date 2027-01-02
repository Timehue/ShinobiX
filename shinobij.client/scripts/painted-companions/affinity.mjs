import { tortoiseDress } from "./carapace-dress.mjs";
// The build also runs without a TS loader. The publisher checks all
// assignments against the playable roster before accepting a mesh.
const families = {
    Fire: [
        "starter-fire", "starter-fire-l", "starter-fire-r", "legendary-4", "legendary-6", "legendary-15",
        "legendary-16", "legendary-17", "mythic-3", "mythic-5", "mythic-10", "rare-0",
        "rare-3", "rare-9", "rare-15", "rare-22", "rare-25", "rare-26",
        "rare-27", "rare-28", "rare-29", "standard-0", "standard-6", "standard-7",
        "standard-14", "standard-15", "standard-25", "standard-26", "standard-27", "standard-28",
        "standard-29",
    ],
    Water: [
        "starter-water", "starter-water-l", "starter-water-r", "legendary-0", "legendary-5", "legendary-7",
        "legendary-12", "legendary-13", "legendary-18", "legendary-19", "legendary-20", "mythic-2",
        "mythic-6", "mythic-11", "rare-1", "rare-4", "rare-12", "rare-17",
        "rare-21", "rare-30", "rare-31", "rare-32", "rare-33", "rare-34",
        "standard-1", "standard-4", "standard-8", "standard-21", "standard-30", "standard-31",
        "standard-32", "standard-33", "standard-37",
    ],
    Wind: [
        "starter-wind", "starter-wind-l", "starter-wind-r", "legendary-2", "legendary-21", "legendary-22",
        "legendary-23", "legendary-25", "mythic-0", "mythic-7", "mythic-12", "mythic-15",
        "rare-7", "rare-8", "rare-14", "rare-24", "rare-35", "rare-36",
        "rare-37", "rare-39", "standard-3", "standard-9", "standard-11", "standard-12",
        "standard-18", "standard-20", "standard-35", "standard-38", "standard-39", "standard-46",
    ],
    Lightning: [
        "starter-lightning", "starter-lightning-l", "starter-lightning-r", "legendary-1", "legendary-8", "legendary-10",
        "legendary-11", "legendary-24", "legendary-26", "mythic-1", "mythic-8", "mythic-13",
        "rare-5", "rare-10", "rare-11", "rare-13", "rare-18", "rare-38",
        "rare-40", "rare-41", "rare-42", "rare-43", "rare-44", "standard-16",
        "standard-17", "standard-22", "standard-24", "standard-34", "standard-40", "standard-41",
        "standard-42", "standard-43", "standard-44",
    ],
    Earth: [
        "starter-earth", "starter-earth-l", "starter-earth-r", "legendary-3", "legendary-9", "legendary-14",
        "legendary-27", "legendary-28", "legendary-29", "mythic-4", "mythic-9", "mythic-14",
        "rare-2", "rare-6", "rare-16", "rare-19", "rare-20", "rare-23",
        "rare-45", "rare-46", "rare-47", "rare-48", "rare-49", "standard-2",
        "standard-5", "standard-10", "standard-13", "standard-19", "standard-23", "standard-36",
        "standard-45", "standard-47", "standard-48", "standard-49",
    ],
};
export const petElements = new Map(Object.entries(families).flatMap(([element, ids]) => ids.map(id => [id, element])));
const nocturnal = new Set(["legendary-10", "rare-18", "rare-11", "rare-42", "mythic-1", "rare-10", "rare-38"]);
const clamp = x => Math.min(1, Math.max(0, x));
const ramp = x => (x = clamp(x), x * x * (3 - 2 * x));
const byte = f => Math.round(255 * clamp(f));
const bare = [0, 0, 0, 0];
const none = () => bare;
export function affinitySlot(id) {
    const element = petElements.get(id);
    if (!element) throw Error("Unknown element for " + id);
    return nocturnal.has(id) ? 5 : Object.keys(families).indexOf(element);
}

// Ring position, length, pigment coverage and tile fit in a four-byte
// normalized vertex attribute. All four continue across the UV seams, so
// the arc running down a tail moves with its three bones in either mesh.
export function brushFor(pet, section, end, options) {
    const name = section.replace(/\.[LR]$/, "");
    const slot = affinitySlot(pet.id);
    const inherited = pet.id.startsWith("starter-") && !pet.id.match(/-[rl]$/);
    const strength = inherited ? .83 : pet.id.startsWith("standard-") ? .93 : 1;
    const tile = (u, v, a, inlay = false) =>
        [byte(u), byte(v), byte(a * strength), slot + (inlay ? 7 : 1)];
    const across = v => Math.acos(v.c) / Math.PI;
    if (pet.design?.dragon && !pet.design.massive && (name==="front_upper" || name==="hind_upper")) {
        const level = pet.design.antler ? .267 : .333;
        return v=>tile(.091+.827*v.t/end, .07+.87*across(v),
            level*ramp((v.t/end-.27)*2.8)*ramp((.964-v.t/end)*4.3), true);
    }
    if (pet.design?.upright) {
        if(pet.design.stone&&name==="arm guard")return v=>
            tile(.056+.884*across(v),.04+.93*v.t/end,.713*ramp(v.t-1.5)*ramp(8.4-v.t),true);
        if(name==="mineral"||name==="shard"||name==="crown lock"||name==="leaf")
            return v=>tile(.061+.871*v.t/end,.039+.91*across(v),
                (name==="leaf"||pet.design.treant?.239:.567)*ramp((v.t/end-.22)/.721));
        return none;
    }
    if (pet.design?.massive) {
        if(name==="peak")return v=>tile(.065+.881*v.t/end,.05+.905*across(v),
            (pet.design.lava?.974:.41)*ramp((v.t/end-.316)/.661));
        if(name==="shale"||name==="stone horn")return v=>tile(.083+.871*v.t/end,
            .05+.857*across(v),.224*ramp((v.t/end-.661)/.321));
        return none;
    }
    if (pet.regal) {
        if (name === "primary") return v => tile(.07+.826*v.t/end,.12+.76*across(v),
            .069+.145*Math.sin(v.t*Math.PI/end));
        if (name === "brush" || name === "spirit crest") return v =>
            tile(.1+.826*v.t/end,.126+.749*across(v),.573*ramp(v.t/end));
        if (pet.id==="legendary-15"){
            if(name==="tail")return v=>tile(.08+.83*v.t/end,.066+.86*across(v),.749*ramp((v.t-2.69)/2.18));
            if(name==="dragon crest"||name==="dragon horn")return v=>tile(.065+.821*v.t/end,.092+.8*across(v),.57*ramp((v.t/end-.46)*1.89));
            if(name==="cheek fan")return v=>tile(.07+.861*v.t/end,.081+.819*across(v),.34*ramp((v.t/end-.34)*1.73));
        }
        return none;
    }
    if (pet.character) {
        if (tortoiseDress[pet.id]) {
            if (name==="scute") return v=>tile(.5+.428*v.s*v.radius,.055+.887*v.other[0],
                .914*ramp((v.other[0]-.411)*2.613)*ramp((v.c+.39)*2.64),true);
            if (name==="rock"||name==="keystone"||name==="mineral") return v=>
                tile(.038+.908*v.t/end,.095+.784*across(v),.95*ramp((v.t/end-.164)*1.334));
            if(name==="tail") return v=>tile(.036+.881*v.t/end,.096+.774*across(v),.43*ramp((v.t/end-.6)*2.5));
            return none;
        }
        if(pet.design?.hoof || pet.id==="legendary-9") {
            if(name==="antler" || name==="mantle" || name==="spirit crest" || name==="forelock")
                return v=>tile(.039+.901*v.t/end,.085+.814*across(v),.82*ramp((v.t/end-.51)*2.04));
            if(name==="front_upper" || name==="hind_upper")
                return v=>tile(.065+.846*v.t/end,.088+.824*across(v),
                    .72*ramp((v.t/end-.462)*3)*ramp((1-v.t/end)*9),true);
        }
        if(["standard-47","standard-48","rare-47","rare-46"].includes(pet.id)){
            if(name==="mantle"||name==="tail_scale")
                return v=>tile(.07+.83*v.t/end,.054+.85*across(v),.76*ramp((v.t/end-.39)*2.27),true);
            if(name==="front_upper"||name==="hind_upper")
                return v=>tile(.064+.867*v.t/end,.088+.784*across(v),.63*ramp((v.t/end-.371)*2.04),true);
        }
        if(pet.id==="standard-1"||pet.id==="rare-1") {
            if(name==="ear")return v=>tile(.044+.86*across(v),.06+.83*v.t/end,.73*ramp((v.t/end-.53)*2.47));
            if(name==="hind_upper")return v=>tile(.029+.87*v.t/end,.062+.813*across(v),.7*ramp((v.t/end-.7)*4.5),true);
        }
        if(["standard-15","standard-40","standard-41","standard-42","rare-42","standard-26"].includes(pet.id)){
            if(name==="tail")return v=>tile(.058+.862*v.t/end,.061+.831*across(v),
                (pet.id==="standard-26"?.64:.81)*ramp((v.t/end-.26)*1.847));
            if(name==="ear"&&["rare-42","standard-40","standard-42"].includes(pet.id))
                return v=>tile(.06+.83*across(v),.068+.834*v.t/end,.62*ramp((v.t/end-.467)*2.099),true);
            if(name==="front_upper")return v=>tile(.059+.875*v.t/end,.064+.857*across(v),
                .66*ramp((v.t/end-.54)*4)*ramp((.909-v.t/end)*7),true);
        }
        if(name==="mineral"||name==="quill"||name==="bramble"||name==="leaf")
            return v=>tile(.044+.893*v.t/end,.087+.811*across(v),
                (name==="quill"?.514:.77)*ramp((v.t/end-.239)*1.61),name==="mineral");
        if(["rare-23","rare-45","standard-49","rare-49","standard-46","rare-48"].includes(pet.id)
            &&name==="front_upper")
            return v=>tile(.092+.821*v.t/end,.079+.793*across(v),
                .84*ramp((v.t/end-.31)*4.06)*ramp((.923-v.t/end)*6.54),true);
        if (["standard-4","rare-4","rare-30","rare-34","standard-12","rare-15","rare-40",
            "rare-41","rare-28","rare-43","standard-23","rare-21"].includes(pet.id)){
            const crown=pet.id==="rare-43"||pet.id==="rare-40";
            if(name==="tail")return v=>tile(.063+.897*v.t/end,.086+.82*across(v),.861*ramp((v.t/end-.32)*1.69));
            if(name==="hood"&&crown) return v=>tile(.07+.84*across(v),.086+.82*v.t/end,
                (pet.id==="rare-40"?.779:.374)*ramp((v.t/end-.463)*3.1)*ramp((.865-v.t/end)*11),true);
            if(name==="front_upper"||name==="hind_upper")
                return v=>tile(.09+.782*v.t/end,.063+.843*across(v),
                    .71*ramp((v.t/end-.19)*3.51)*ramp((.87-v.t/end)*4.91),true);
        }
        if (pet.id==="starter-lightning-l" && (name==="shoulder plate"||name==="front_upper"))
            return v=>tile(.13+.77*v.t/end,.056+.84*across(v),name==="shoulder plate"?
                .57*ramp((v.t/end-.24)*2.5):.69*ramp((v.t/end-.21)*4)*ramp((.77-v.t/end)*6),true);
        if (pet.id==="starter-lightning-l" && (name==="brush"||name==="hackles"))
            return v=>tile(.05+.82*v.t/end,.11+.76*across(v),.75*ramp((v.t/end-.39)*1.8));
        if (name==="wing_arm" || name==="primary" || name==="stinger") return v =>
            tile(.06+.88*v.t/end,.11+.71*across(v),.32*ramp((v.t/end-.41)/.59));
        if (name==="tail" && (pet.design?.cat||["standard-2","rare-29","rare-12","rare-32","rare-26"].includes(pet.id))) return v =>
            tile(.041+.897*v.t/end,.06+.85*across(v),.67*ramp((v.t/end-.38)/.54));
        if(name==="front_upper"&&["standard-2","rare-29","rare-12","rare-32","rare-26"].includes(pet.id))
            return v=>{
                const t=v.t/end;
                const strength=ramp((t-.38)*3.5)*ramp((.93-t)*11);
                return tile(.06+.88*t,.07+.81*across(v),.57*strength,true);
            };
        if(name==="hood"&&pet.id==="legendary-4")
            return v=>tile(.074+.839*across(v),.07+.84*v.t/end,
                .36*ramp((v.t/end-.43)*3.4)*ramp((.856-v.t/end)*8.63),true);
        if(name==="cheek fan"&&pet.id==="rare-29")
            return v=>tile(.12+.78*v.t/end,.08+.77*across(v),.48*ramp((v.t/end-.42)*1.7));
        if(name==="plume" && pet.design?.fan) return v=>
            tile(.066+.84*v.t/end,.082+.81*across(v),.31*ramp((v.t/end-.758)*4));
        if (name==="tuft" || name==="sea fan") return v =>
            tile(.07+.83*v.t/end,.07+.83*across(v),.47*ramp(v.t/end));
        if (name==="brush" || name==="plume" || name==="spirit crest" || name==="crown lock") return v =>
            tile(.066+.84*v.t/end,.082+.81*across(v),(.39+.21*Number(name==="spirit crest"))*ramp(v.t/end));
        if (name==="shoulder lock") return v =>
            tile(.026+.92*v.t/end,.057+.83*across(v),.57*ramp((v.t/end-.19)*1.51));
        if (name==="hackles" || name==="brow lock") return v =>
            tile(.06+.83*v.t/end,.17+.663*across(v),.22*ramp(v.t/end));
        return none;
    }
    if (pet.trim && pet.id==="rare-42" && name==="tail") return v =>
        tile(.06+.88*v.t/end,.08+.83*across(v),.096+.61*ramp((v.t/end-.4)*3)*(1-ramp((v.t/end-.72)*6)));
    if (pet.trim && pet.id==="rare-42" && name==="brush") return v =>
        tile(.066+.867*v.t/end,.18+.63*across(v),.36*Math.sin(v.t/end*Math.PI));
    if (pet.design?.polar) {
        if (name === "tail" || name === "ear" || name.endsWith("_upper")) return none;
        if (name === "ice plate") return v => tile(.06+.87*v.j/v.n, .24+.68*v.t/end, .064, true);
        if (name === "ice crystal") return v => tile(.25+.64*across(v), .08+.84*v.t/end, .51, true);
    }
    if (pet.design?.bat && (name==="flight skin" || name==="trailing skin")) return v=>{
        const t=v.t/end;
        const along=name==="flight skin"?.762*across(v):.762+.238*across(v);
        return tile(.06+.89*t,.071+.862*along,.449*ramp((t-.174)*1.561),true);
    };
    if (pet.design?.wood && name === "leaf")
        return v => [byte(.04+.86*v.t/end),byte(.11+.78*across(v)),byte(.89*ramp(v.t/end*1.3)),3];
    if (pet.design?.thorax) {
        if (name==="horn"||name==="antler")
            return v=>tile(.069+.832*v.t/end,.1+.797*across(v),.856*ramp((v.t/end-.37)*1.89));
        if (name==="elytra")
            return v=>tile(.037+.917*v.t/end,.086+.814*across(v),.519*ramp((.87-v.t/end)*1.779),true);
        if (name==="wing_high"||name==="wing_low")
            return v=>tile(.072+.862*v.t/end,.057+.874*across(v),.285*ramp((v.t/end-.61)*2.46));
        if (name==="ribbon"||name==="shell"||name==="spur") return none;
    }
    if (pet.design?.kraken && name === "tendril")
        return v => tile(.08+.87*v.t/end, .19+.61*across(v), .86*ramp((v.t/end-.16)/.56));
    if (pet.design?.upright && (name === "shoulder plate" || name === "brocade" || name === "palm"))
        return v => tile(.08+.88*v.t/end, .12+.76*across(v), .71*ramp(v.t/end*1.67));
    if (pet.design?.ocean && pet.design.claws && name === "antler")
        return v => tile(.071 + .877*v.t/end,.084+.82*across(v),.319*ramp(v.t/end));
    if (pet.design?.flowing && (name === "streamer" || name === "antler"))
        return v => tile(.08 + .86*v.t/end, .071 + .87*across(v), .61*ramp(v.t/end*1.26));
    if (options.streak) return v => {
        const t = v.t / end;
        const [row, intensity, from = .19, to = .99] = options.streak;
        if (name === "shoulder plume") {
            const grain = row + .21*v.c + .058*Math.sin(7*t+row*5);
            return tile(from+(to-from)*t, grain, intensity*(.37+.63*ramp((t-.07)/.56)));
        }
        const coat = pet.id.startsWith("starter-lightning");
        const endWeight = coat && name !== "spirit crest" ? .18 + .82 * ramp((t - .24) / .72) : .43 + .57 * ramp(t * 2);
        return tile(from + (to - from) * t, row + .199 * v.c, intensity * endWeight);
    };
    if (name === "tail" && pet.design?.line) return v => {
        const t = v.t / end;
        return tile(.5 + .44 * Math.cos(t*10), .07 + .86 * across(v), .68 * ramp((.9 - t) * 3));
    };
    if (["fluke", "arm", "pectoral", "glass fin", "dorsal", "wing_high", "wing_low",
        "antenna", "streamer", "brow crest", "peak", "spine", "shale", "fin", "beard", "ribbon"].includes(name)
        && (pet.design?.seal || pet.design?.fish || pet.design?.line || pet.design?.dragon || pet.design?.titan || pet.design?.moth))
        return v => {
            const t = v.t / end;
            const length = name === "dorsal" && pet.design.eel ? v.c * .5 + .5 : t;
            return tile(.067+.91*t, .04 + .92*across(v), .94 * ramp((length-.093)/.803));
        };
    if ((name === "tail" && !pet.design?.plumes) || name === "plume") return v => {
        const t = v.t / end;
        const crest = .57 + .38 * ramp((t - .21) / .47);
        return tile(.07 + .91 * t, .023 + .95 * across(v), crest * ramp(t / .23));
    };
    if(pet.design?.plumes && ["primary","hackle","tail"].includes(name))return v=>{
        const t=v.t/end;
        const weight=name==="tail"?.802: name==="primary"?.679:.523;
        return tile(.037+.936*t,.084+.817*across(v),weight*ramp((t-.48)*2.127));
    };
    if (pet.design?.flight && ["ear feather", "quail plume", "hackle", "crest streamer", "streamer"].includes(name)) {
        return v => {
            const t = v.t / end;
            const intensity = name === "hackle" ? .69 : .96;
            return tile(.18 + .8 * t, .048 + .904 * across(v), intensity * ramp((t - .21) / .72));
        };
    }
    if (name === "hackles" || name === "lion_ruff" || name === "mane") return v => {
        const t = v.t / end;
        return tile(.16 + .81 * t, .065 + .88 * across(v), .74 * ramp(t / .64));
    };
    if (pet.design?.line || pet.design?.dragon || pet.design?.upright || pet.design?.thorax) {
        if (["antler","horn","crest","temple","stone horn","cheek","nape","crown","leaf","pincer","spur"].includes(name))
            return v => tile(.08+.83*v.t/end, .123+.724*across(v), .87*ramp((v.t/end-.12)/.82));
        if (["elytra","palm","shoulder plate","back plate","plate","sucker","wing","shell","scale","tendril"].includes(name))
            return v => tile(.04+.94*v.t/end, .08+.85*across(v), .69*ramp(v.t/end*2), true);
    }
    if (name === "primary" || name === "wing_finger" || name === "wing finger" || name === "sail") return v => {
        const t = v.t / end;
        return tile(.037 + .94 * t, .153 + .7 * across(v), .985 * ramp((t - .19) / .61));
    };
    if (name === "lesser coverts" || name === "coverts") return v =>
        tile(.06 + .912 * v.t / end, .034 + .931 * across(v), .71 * ramp(v.t / end), true);
    if (name === "scute") return v => {
        const u = .5 + .464 * v.s * v.radius;
        const along = v.other[0];
        const heat = ramp((v.c + .18) * 1.8) * ramp(3.5 * along);
        return tile(u, 1.4 - 1.42 * along, heat * .88, true);
    };
    if (name === "rock" || name === "keystone" || name === "shale") return v =>
        tile(.12 + .851 * v.t / end, .1 + .8 * across(v), ramp(v.t / end) * .88);
    if (["cheek", "covert", "crest", "gill", "ridge", "brow", "fin"].includes(name)) return v => {
        const t = v.t / end;
        return tile(.22 + .76 * t, .04 + .902 * across(v), ramp(t * 1.46) * .91);
    };
    if (name === "armour" || name === "skirt" || name === "belt" || name === "shoulder plate") return v =>
        tile(.5 + .48 * v.s, .07 + .89 * v.t / end, .51, true);
    if (pet.trim && pet.id === "standard-46" && name === "quill") {
        return v=>tile(.04+.92*v.t/end,.078+.81*across(v),.37*ramp((v.t/end-.58)/.41));
    }
    if (["horn", "ram", "sabre", "lance", "ivory", "crystal", "antler", "quartz", "quill", "forelock", "tuft"].includes(name)) {
        return v => {
            const t = v.t / end;
            return tile(.04 + .933 * t, .077 + .83 * across(v), .91 * ramp((t - .04) / .8));
        };
    }
    if (name === "ear") return v => {
        const u = 1 - v.t / end;
        return tile(.51 + u * .48, .32 + v.s * .26, .63 * ramp((u - .52) / .48));
    };
    if (name === "mantle") return v => {
        const y = Math.abs(2 * v.j / v.n - 1);
        return tile(1 - v.t / end, (y - .16) * 1.31, .36 * ramp((1 - y) * 8), true);
    };
    if (name === "front_upper" || name === "hind_upper") return v => {
        const t = v.t / end;
        const fox = pet.id.startsWith("starter-lightning");
        if (fox) return tile(.27 + t * .94, .86 - .74 * across(v), .35 * ramp((.72 - t) / .23) * ramp((t - .16) * 4));
        return tile(t * 1.87 - .35, across(v), .42 * ramp((.77 - t) / .23) * ramp((t - .16) * 6), true);
    };
    if (name === "pauldron") return v =>
        tile(.12 + .852 * v.t / end, .85 - .78 * across(v), .46 * ramp((.861 - v.t / end) * 6));
    return none;
}

const headParts = new Set(["skull", "nose", "ear", "forelock", "cheek fan", "crown lock", "brow lock", "whisker",
    "sabre", "fang band", "ram", "brow_scale", "tuft", "horn", "ivory", "trunk", "snout", "antler",
    "lion_ruff", "spirit crest", "diadem", "lodestar", "coronet", "calyx", "petal"]);
const birdHead = new Set(["skull", "bill", "mandible", "quail plume", "hackle", "ear feather", "cap",
    "streamer", "crest streamer", "hood", "crown vane"]);

// Keep the embedded root of each tuft or horn in place. The outer
// rings carry the silhouette, so taper the extension in from the base.
const ornaments = new Set(["horn", "stone horn", "foamy fin", "brow crest", "streamer",
    "spine", "crest", "crown vane", "crown lock", "shard", "peak", "leaf", "plume", "beard"]);
function extendOrnaments(positions, sections, rank) {
    for (const { name, first, rings, stride, n } of sections) {
        if (!ornaments.has(name) || rings < 2) continue;
        const origin = [0, 0, 0];
        for (let j = 0; j < n; j++) for (let axis = 0; axis < 3; axis++) {
            origin[axis] += positions[(first + j) * 3 + axis] / n;
        }
        for (let i = 1; i <= rings; i++) {
            const gain = (.13 + rank * .065) * ramp(i / rings);
            for (let j = 0; j < stride; j++) for (let axis = 0; axis < 3; axis++) {
                const k = (first + i * stride + j) * 3 + axis;
                positions[k] += (positions[k] - origin[axis]) * gain;
            }
        }
    }
}

export const celestialLionChinLift = .147;

// Alter the bind-pose proportions after the portrait projection, around
// the hinge of the neck. All landmarks retain their original weights.
export function sculptExpression(pet, positions, sections, joints, unit) {
    if (pet.character || pet.design?.seal || pet.design?.plumes) return;
    if (pet.regal) {
        // Carry the celestial lion's head high, with the eye on the
        // horizon. Roll the ears with the skull around the same atlas.
        if (pet.id === "legendary-15") {
            // The dragon watches the other flank. Turn about the skull,
            // including both horn banks, before attaching the lower mane.
            const pivot = joints.get("flow_watch_L_0_2_0").point;
            const c = Math.cos(.77), s = -Math.sin(.77);
            for (const {name, first, count} of sections) {
                if (name !== "dragon face" && name !== "dragon horn" && name !== "dragon crest") continue;
                for (let i=3*first;i<3*(first+count);i+=3) {
                    const x=positions[i]-pivot.x, z=positions[i+2]-pivot.z;
                    positions[i]=pivot.x+c*x-s*z;
                    positions[i+2]=pivot.z+s*x+c*z;
                }
            }
            return;
        }
        const root = joints.get("head").point;
        const a = celestialLionChinLift, c = Math.cos(a), s = Math.sin(a);
        for (const { name, first, count } of sections) {
            if (!headParts.has(name.replace(/\.[LR]$/, "")) || name === "lion_ruff" || name === "lodestar") continue;
            for (let i=3*first;i<3*(first+count);i+=3) {
                const y=positions[i+1]-root.y, z=positions[i+2]-root.z;
                positions[i+1]=root.y+c*y+s*z;
                positions[i+2]=root.z+c*z-s*y;
            }
        }
        for (const key of ["ear.L","ear.R"]) {
            const p=joints.get(key).point, y=p.y-root.y, z=p.z-root.z;
            p.y=root.y+c*y+s*z;
            p.z=root.z+c*z-s*y;
        }
        return;
    }
    const rank = !pet.trim ? 0 : pet.id.startsWith("mythic-") ? 2
        : pet.id.startsWith("legendary-") || pet.id.endsWith("-l") ? 1 : 0;
    if (rank) extendOrnaments(positions, sections, rank);
    if (pet.design?.flight && pet.design.skull) {
        const pivot = joints.get("head").point;
        const scale = (pet.design.ears || pet.design.hood ? 1.054 : pet.design.crane ? 1.098 : 1.137) + .066 * rank;
        const hinge = joints.get("lower_bill");
        if (hinge) hinge.point.sub(pivot).multiplyScalar(scale).add(pivot);
        for (const { name, first, count } of sections) {
            if (!birdHead.has(name)) continue;
            for (let i = first * 3; i < (first + count) * 3; i += 3) {
                positions[i] *= scale;
                positions[i + 1] = pivot.y + (positions[i + 1] - pivot.y) * scale;
                positions[i + 2] = pivot.z + (positions[i + 2] - pivot.z) * scale;
            }
        }
        return;
    }
    if (!pet.portrait || !pet.head?.eye || !joints.has("head")) return;
    const pivot = joints.get("head").point;
    const lightning = pet.id.startsWith("starter-lightning");
    const long = pet.design?.muzzle || pet.design?.hoof;
    const stocky = pet.design?.broad || pet.design?.seal || pet.design?.river;
    const adult = rank && lightning;
    const size = pet.design?.polar ? 1 : adult ? 1.38 : (stocky ? 1.073 : long ? 1.106 : pet.pace === "pup" ? 1.116 : pet.pace === "guardian" ? 1.113 : 1.08) + .062 * rank;
    const shorten = pet.design?.polar ? 0 : adult ? -.12 : long || stocky || pet.design?.cat ? .064 : lightning ? .24 : .217;
    const eye = (pet.head.eye[0] - pet.origin[0]) * unit;
    const span = pet.portrait[8] * unit;
    for (const { name, first, count } of sections) {
        if (!headParts.has(name.replace(/\.[LR]$/, ""))) continue;
        for (let i = first * 3; i < (first + count) * 3; i += 3) {
            const x = positions[i], y = positions[i + 1] - pivot.y, z = positions[i + 2];
            const beyond = Math.max(0, z - eye);
            const tip = name.startsWith("ear") ? ramp(y / (75 * span)) * (stocky || long ? .237 : 1) : 0;
            positions[i] = x * size * (1 + (adult ? .49 : .26) * tip);
            positions[i + 1] = pivot.y + y * size * (1 + (adult ? -.098 : .093) * tip);
            positions[i + 2] = pivot.z + (z - pivot.z - beyond * shorten - tip * (adult ? 19 : 9) * span) * size;
        }
    }
}
