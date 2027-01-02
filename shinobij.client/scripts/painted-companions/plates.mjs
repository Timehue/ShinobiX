import { shoreTiles } from "./shore-dress.mjs";
import { valleyTiles } from "./summit-dress.mjs";
import { reefTiles, spireTiles } from "./reef-dress.mjs";
import { fireTiles, pinionTiles, squallTiles } from "./bird-dress.mjs";
import { estuaryTiles } from "./lagoon-dress.mjs";
import { strataTiles } from "./carapace-dress.mjs";
// Texture coordinates in the sculpt files use pixels on the source paintings.
// Cropping, mip padding and compression happen once, before building the game.
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { petElements } from "./affinity.mjs";
import { trailCloth } from "./trail-cloth.mjs";
import { fabrics, lanternTiles, silkTiles, studies } from "./portrait-ledger.mjs";

const dir = resolve(import.meta.dirname, "../../art-source/painted-companions/plates");
const gap = 12;
export const swatch = 154;
// One solid sample on the dark plum ground of the ivory face plate.
// Both resolutions leave this underpaint clear of the feather inlays.
export const ivoryMouthInk = Object.freeze([.059, .049]);
// Crown and ear backs use a flowing coat study. Projecting the cheeks
// over the occiput stretched the lower lids into horizontal bands.
const napes = [
    ["starter-lightning", "starter-lightning-r", "starter-lightning-l", "standard-29"],
    ["starter-fire", "starter-fire-r", "starter-fire-l", "mythic-4"],
    ["standard-0", "standard-25"],
    ["rare-0", "legendary-15"],
    ["standard-24", "rare-24", "legendary-23"],
    ["legendary-24", "standard-2", "rare-2"],
    ["legendary-0"],
    ["mythic-0"],
    ["rare-25", "rare-26", "rare-29", "legendary-8", "rare-32", "mythic-15"],
    ["legendary-2"],
    ["legendary-4", "legendary-26"],
    ["rare-12", "legendary-12"],
];
export const napeStudy = new Map(napes.flatMap((ids, tile) => ids.map(id => [id, tile])));

// Small species-specific materials share the unused end of the cloth row.
// If this is full, append a row below the charts without moving any paint.
const wildTiles = [
    "moss", "leaf", "petal", "vine", "amber", "night", "steel", "gold",
    "white", "scarlet", "moonstone", "slate", "clay", "frost", "jade", "magma",
];
const lionFaces = ["ivory front", "ivory profile", "fire front", "fire profile"];
const lionTiles = ["wyrm side", "wyrm front", "horn core", "shield scales", "fire locks",
    "ochre coat", "fire fan", "red mane", "ivory locks", "ivory coat", "golden feather",
    "sun horn", "wing covert", "ivory mane", "star", "scarlet scales"];
const glazeTiles = [
    "terra", "chestnut", "celadon", "porcelain", "snow vane", "slate vane", "night vane", "flame vane",
    "pearl vane", "bronze vane", "rain vane", "hawk vane", "granite", "basalt", "eclipse", "amber fur",
];
const materials = [
    // This pair shares the bottom half of the front and profile study.
    ["quarry-paint",["temple stone","summit scroll"],2,2],
    ["whorl-paint",shoreTiles],
    ["valley-paint",valleyTiles],
    ["reef-paint",reefTiles],["spire-paint",spireTiles],
    ["volcanic-paint",fireTiles],["pinion-paint",pinionTiles],["squallcoat-paint",squallTiles],
    ["grove-paint",[
        "cinnamon","walnut","peach","oak tufts",
        "lime leaf","bamboo","jade hem","tiger eye",
        "denim","smoky violet","ink silk","mulberry",
        "seal white","seal spots","brine","pack ice",
    ]],
    ["estuary-paint",estuaryTiles],
    ["strata-paint",strataTiles],
    ["meadow-paint",[
        "red bristle","amber bristle","meadow spots","hart horn",
        "azure guard","sky crystal","spirit pelt","indigo horn",
        "lilac curls","lattice","jade curls","solar fur",
        "tide mane","thunder mane","blue flight","gilt cloud",
    ]],
    ["brushwood-paint",[
        "dune","sand","straw","biscuit",
        "moss tip","fir","copper tip","twig",
        "quartz fur","tapir fur","stone","smoke",
        "gilt scale","sand shell","agate","pink leather",
    ]],
    ["loom-paint",[
        "blue fold","navy fold","scarlet fold","green fold",
        "black fold","violet fold","pale fold","ocean fold",
        "navy hem","blue hem","scarlet hem","green hem",
        "navy weave","blue weave","quicksilver","black iron",
    ]],
    ["brooks-paint",[
        "river fur","tide fur","espresso","maple",
        "pearl fur","chalk","fawn","taupe",
        "marine","cerulean","silhouette","piping",
        "citrus","ember pelt","coal","ash coat",
    ]],
    ["rosette-paint",[
        "sky fur","sky spots","snow lock","sapphire",
        "copper","copper spots","russet","teal",
        "buff","buff spots","barred","stripes",
        "panther","royal blue","tawny","sun crystal",
    ]],
    ["wild-paint",wildTiles],["glaze-paint",glazeTiles],["lion-coat",lionTiles],
    ["smith-paint",[
        "blue steel","pattern steel","gilt","lacquer red",
        "thunder crest","cloud crest","sun coin","topaz",
        "stained leather","navy braid","red braid","night satin",
        "flame scroll","wave scroll","wind scroll","ochre brocade",
    ]],
    ["silk-paint",silkTiles],["lantern-paint",lanternTiles],
];
const swatches = new Map();
for (const [name, keys, columns=4, offset=0] of materials) {
    if (offset + keys.length !== columns**2) throw Error(name + " has an incomplete material sheet");
    for (const [index,key] of keys.entries()) {
        if (swatches.has(key)) throw Error("Duplicate paint " + key + " in " + name + " and " + swatches.get(key).name);
        swatches.set(key, { name, index:offset+index, columns });
    }
}
const portraits = {
    ...Object.fromEntries([...studies.keys()].map(id => [id, ["en face", "profile"]])),
    "legendary-15": ["fire front", "fire profile"],
    "mythic-15": ["ivory front", "ivory profile"],
};
export const wildCoats = {
    ...fabrics,
    "legendary-15": ["fire locks","ochre coat","fire fan","red mane","horn core","shield scales",
        "scarlet scales","wyrm side","wyrm front","sunfire","flame scroll","gilt","lacquer red","topaz"],
    "mythic-15": ["ivory locks","ivory coat","golden feather","sun horn","wing covert","ivory mane","star"],
};
export const plateLayout = ([sx, sy, sw, sh], [fx, fy, fw, fh], [hx, hy, hw, hh] = [0, 0, 0, 0], charts = {}, id) => {
    const width = Math.max(sw, hw) + fw + 3 * gap;
    const top = Math.max(sh + (hh ? hh + gap : 0), fh) + 2 * gap;
    const columns = Math.min(9, Math.floor(width / swatch));
    const panels = {};
    let height = top + Math.ceil(9 / columns) * swatch;
    let used = width;
    let rowHeight = 0;
    for (const [key, [w, h]] of Object.entries(charts)) {
        if (w + 8 > width) throw Error("Chart overflow " + key);
        // Charts are bottom-aligned. A taller neighbor would overwrite
        // the preceding row, including source UVs used by the next chart.
        if (used + w + 8 > width || h > rowHeight) {
            used = 0;
            rowHeight = h;
            height += h + 8;
        }
        panels[key] = { x: used + 4, y: height - h - 4, w, h };
        used += w + 8;
    }
    const offset = (slot, t) => slot * swatch + 5 + Math.max(0, Math.min(1, t)) * (swatch - 10);
    const inlays = {};
    const end = Math.ceil(9 / columns) * columns;
    const bottom = height;
    for (const [index, key] of (wildCoats[id] ?? []).entries()) {
        const slot = 9 + index;
        const left = (slot % columns) * swatch;
        const y = (slot < end ? top : bottom) + Math.floor((slot < end ? slot : slot - end) / columns) * swatch;
        inlays[key] = { left, top: y };
        height = Math.max(height, y + swatch);
    }
    if (portraits[id]) {
        const size = Math.min(416, Math.floor(width / portraits[id].length));
        for (const [i,key] of portraits[id].entries()) inlays[key] = { left:i*size, top:height, size };
        height += size;
    }
    return {
        width, height, columns, top, panels, inlays,
        wild(key, u, v) {
            const box = inlays[key];
            if (!box) throw Error(id + " has no " + key + " paint");
            if (box.size) {
                const pixel = f => .5 + (box.size-1) * Math.max(0,Math.min(1,f));
                return [(box.left + pixel(u))/width, (box.top + pixel(v))/height];
            }
            return [(box.left + offset(0, u)) / width, (box.top + offset(0, v)) / height];
        },
        chart(key, u, v) {
            const r = panels[key];
            return [(r.x + .5 + (r.w - 1) * u) / width, (r.y + .5 + (r.h - 1) * v) / height];
        },
        side: (x, y) => [(gap + x - sx) / width, (gap + y - sy) / height],
        front: (x, y) => [(2 * gap + Math.max(sw, hw) + x - fx) / width, (gap + y - fy) / height],
        mask: (x, y) => [(gap + x - hx) / width, (2 * gap + sh + y - hy) / height],
        cloth: (i, u, v) => [offset(i % columns, u) / width, (top + offset(Math.floor(i / columns), v)) / height],
    };
};

// Extend the painted edge under the UV border. Leaving transparent pixels in
// the mip chain would give dark seams on the far side of a moving limb.
async function floodMargin(path, [left, top, width, height]) {
    const pixels = await sharp(path).extract({ left, top, width, height }).ensureAlpha().raw().toBuffer();
    const queue = new Uint32Array(width * height);
    let size = 0;
    for (let i = 0; i < width * height; i++) {
        if (pixels[i * 4 + 3] > 205) queue[size++] = i;
        else pixels[i * 4 + 3] = 0;
    }
    if (!size) throw new Error("Missing paint on " + path);
    for (let q = 0; q < size; q++) {
        const i = queue[q];
        for (const j of [i - 1, i + 1, i - width, i + width]) {
            if (j < 0 || j >= width * height || pixels[j * 4 + 3]) continue;
            if ((j === i - 1 && i % width === 0) || (j === i + 1 && j % width === 0)) continue;
            pixels.writeUInt32LE(pixels.readUInt32LE(i * 4), j * 4);
            queue[size++] = j;
        }
    }
    return sharp(pixels, { raw: { width, height, channels: 4 } }).removeAlpha()
        .extend({ top: gap, left: gap, bottom: gap, right: gap, extendWith: "copy" }).png().toBuffer();
}

// One UV island per material, with a small inset so the next feather
// or scale can never bleed into the tips in a mipmapped battle view.
export async function elementalInlays(pet) {
    const bird = pet.flightPaint;
    const snake = pet.charts?.scales || (pet.design?.dragon && !pet.design.massive);
    if (!bird && !snake) return [];
    const { columns, top } = plateLayout(pet.side, pet.front, pet.mask, pet.charts);
    const pigment = ["Wind", "Lightning", "Fire", "Water", "Earth"].indexOf(petElements.get(pet.id));
    if (pigment < 0) throw Error("Missing color on " + pet.id);
    const tile = async (i, slot) => {
        if (pet.coat?.[i]) throw Error("Overlapping paint on " + pet.id);
        const input = await sharp(resolve(dir, bird ? "../vane-paint.webp" : "../scale-paint.webp"))
            .extract({ left: 512*(slot%3)+6, top: 512*Math.floor(slot/3)+6, width: 500, height: 500 })
            .resize(swatch).png().toBuffer();
        return { input, top: top + swatch * Math.floor(i / columns), left: swatch * (i % columns) };
    };
    return bird ? [await tile(4, pigment)] : [await tile(5, pigment), await tile(7, 5)];
}

export async function wildInlays(pet) {
    const { inlays } = plateLayout(pet.side, pet.front, pet.mask, pet.charts, pet.id);
    return Promise.all(Object.entries(inlays).map(async ([key, box]) => {
        if (box.size) {
            if (studies.has(pet.id)) {
                const {name,index,columns} = studies.get(pet.id);
                const path = resolve(dir,"../"+name+"-paint.webp");
                const src = sharp(path);
                const { width, height } = await src.metadata();
                const cell = Math.floor(width/columns);
                const i = index * 2 + Number(key==="profile");
                if ((columns!==4 || cell*3 !== height) && !(width===height&&width===1254)) throw Error("Bad portrait layout for "+pet.id);
                const input = await src.extract({ left: Math.round(i%columns*width/columns), top: Math.round(Math.floor(i/columns)*width/columns),
                    width:cell, height:cell }).resize(box.size).png().toBuffer();
                return { input, left:box.left, top:box.top };
            }
            const i = lionFaces.indexOf(key);
            if (i < 0) throw Error("Missing beast profile " + key);
            const input = await sharp(resolve(dir, "../lion-paint.webp"))
                .extract({ left: i%2*627, top: Math.floor(i/2)*627, width:627, height:627 })
                .resize(box.size).png().toBuffer();
            return { input, left:box.left, top:box.top };
        }
        const material=swatches.get(key);
        if (!material) throw Error("Missing wild material " + key);
        const { name, index, columns }=material;
        const size=1254/columns, span=Math.floor(size)-16;
        const input = await sharp(resolve(dir, "../"+name+".webp"))
            .extract({ left: Math.round(index%columns*size)+8, top: Math.round(Math.floor(index/columns)*size)+8,
                width: span, height: span })
            .resize(swatch).png().toBuffer();
        return { input, ...box };
    }));
}

export async function packPlates(pet, sideFile, frontFile, headFile, model) {
    const { id, side, front, mask } = pet;
    const { width, height, columns, top, panels } = plateLayout(side, front, mask, pet.charts, id);
    if (pet.paintedParts) {
        const parts = await wildInlays(pet);
        return finishPlate(id, width, height, parts, panels, model(pet, false).charts, 95);
    }
    const [a, b] = await Promise.all([floodMargin(sideFile, side), floodMargin(frontFile, front)]);
    const parts = [{ input: a, top: 0, left: 0 }, { input: b, top: 0, left: width - front[2] - 2 * gap }];
    if (mask) parts.push({ input: await floodMargin(headFile, mask), top: side[3] + gap, left: 0 });
    const details = trailCloth(id);
    const digits = pet.charts?.foretoe && [5, 7, 5, 6, 6, 6, 4][details.toes];
    for (const i of [5, 7]) {
        const slot = pet.pawStudy ?? (i === 5 ? digits : details?.binding);
        if (slot == null) continue;
        const x = [222, 667, 1111, 1556][slot % 4];
        const y = slot < 4 ? 0 : 443;
        const rect = i === 5 ? [x - 191, y + 211, 382, 224] : [x - 113, y + 54, 226, 154];
        const src = await floodMargin(resolve(dir, "../paw-paint.webp"), rect);
        const input = await sharp(src).resize(swatch, swatch, { fit: "fill" }).png().toBuffer();
        parts.push({ input, top: top + swatch * Math.floor(i / columns), left: swatch * (i % columns) });
    }
    const plainToe = pet.pawStudy == null && digits == null;
    const fabric = details && { 1: details.nail, 3: details.scarf, 5: plainToe ? details.toes : null, 8: details.coat };
    for (let i = 0; i < 9; i++) {
        if ((i === 4 && pet.flightPaint) || ((i === 5 || i === 7) && pet.charts?.scales))
            continue;
        const material = pet.design?.materials?.[i];
        if(material!=null){
            const input=await sharp(resolve(dir, "../guardian-paint.webp"))
                .extract({left:Math.round(material%4*313.5)+6,top:Math.round(Math.floor(material/4)*313.5)+6,
                    width:301,height:301}).resize(swatch).png().toBuffer();
            parts.push({input,top:top+swatch*Math.floor(i/columns),left:swatch*(i%columns)});
            continue;
        }
        const slotIndex = pet.flightPaint ? [8, 3, 5, 7].indexOf(i) : -1;
        if (fabric?.[i] != null || slotIndex >= 0 || (i === 8 && napeStudy.has(id))) {
            const slot = fabric?.[i] ?? (slotIndex >= 0 ? pet.flightPaint[slotIndex] : napeStudy.get(id));
            const tile = fabric?.[i] != null ? i === 3 ? "scarf" : "velvet"
                : slotIndex < 0 ? "nape" : slotIndex < 2 ? "flight" : "plumage";
            const input = await sharp(resolve(dir, "../" + tile + "-paint.webp"))
                .extract({ left: 362 * (slot % 4) + 6, top: 362 * Math.floor(slot / 4) + 6, width: 350, height: 350 })
                .resize(swatch).png().toBuffer();
            parts.push({ input, top: top + swatch * Math.floor(i / columns), left: swatch * (i % columns) });
            continue;
        }
        if (pet.coat?.[i] || (pet.coat && ![0, 1, 2, 3, 4, 6, 8].includes(i)
            && !(i === 7 && pet.design?.titan))) continue;
        const input = await sharp(resolve(dir, "../travel-paint.webp"))
            .extract({ left: 288 * (i % 3) + 4, top: 288 * Math.floor(i / 3) + 4, width: 280, height: 280 })
            .resize(swatch).png().toBuffer();
        parts.push({ input, top: top + swatch * Math.floor(i / columns), left: swatch * (i % columns) });
    }
    parts.push(...await elementalInlays(pet));
    parts.push(...await wildInlays(pet));
    const charts = Object.keys(panels).length ? model(pet, false).charts : {};
    return finishPlate(id, width, height, parts, panels, charts, 90);
}

async function finishPlate(id, width, height, parts, panels, charts, quality) {
    await mkdir(dir, { recursive: true });
    const pixels = await sharp({ create: { width, height, channels: 3, background: "#342535" } })
        .composite(parts).removeAlpha().raw().toBuffer();
    for (const [key, box] of Object.entries(panels)) {
        bakeChart(pixels, width, height, box, charts[key]);
    }
    const sheet = sharp(pixels, { raw: { width, height, channels: 3 } });
    await sheet.clone().resize(Math.round(width * .62)).webp({ quality: 80, effort: 5 })
        .toFile(resolve(dir, id + ".lod.webp"));
    return sheet.webp({ quality, effort: 6, smartSubsample: true }).toFile(resolve(dir, id + ".webp"));
}

// Unwrap one half of a symmetric form. Sample both paintings in bind
// space and blend their overlapping margins once. There is no projection
// or per-frame texture work in the game, even on a turning character.
export function bakeChart(pixels, width, height, { x, y, w, h }, { data, rows, cols, stencil, tone }) {
    function sample(u, v, channel) {
        const sx = Math.min(width - 2, Math.max(0, u * width - .5));
        const sy = Math.min(height - 2, Math.max(0, v * height - .5));
        const offset = (Math.floor(sx) + Math.floor(sy) * width) * 3 + channel;
        const a = sx % 1, b = sy % 1, next = offset + width * 3;
        return (pixels[offset] * (1 - a) + pixels[offset + 3] * a) * (1 - b)
            + (pixels[next] * (1 - a) + pixels[next + 3] * a) * b;
    }
    const stride = cols + 1;
    for (let j = -4; j < h + 4; j++) for (let i = -4; i < w + 4; i++) {
        const u = Math.min(cols, Math.max(0, i * cols / (w - 1)));
        const v = Math.min(rows, Math.max(0, j * rows / (h - 1)));
        const col = Math.min(cols - 1, Math.floor(u)), row = Math.min(rows - 1, Math.floor(v));
        const index = row * stride + col, a = u - col, b = v - row;
        function at(k) {
            return (data[index][k] * (1 - a) + data[index + 1][k] * a) * (1 - b)
                + (data[index + stride][k] * (1 - a) + data[index + stride + 1][k] * a) * b;
        }
        const u0 = at(0), v0 = at(1), u1 = at(2), v1 = at(3), t = at(4);
        // Sharp coat markings must keep the same curve in both meshes.
        // Sample the stencil at the texel, including on the padded rim.
        const weight = stencil ? stencil(u / cols, v / rows) : data[index].length > 5 ? at(7) : 0;
        const shade = tone ? tone(u / cols, v / rows) : 1;
        const u2 = weight ? at(5) : 0, v2 = weight ? at(6) : 0;
        const off = ((y + j) * width + x + i) * 3;
        for (let channel = 0; channel < 3; channel++) {
            const base = (1 - t) * sample(u0, v0, channel) + t * sample(u1, v1, channel);
            pixels[off + channel] = Math.round(shade * (weight ? base * (1 - weight) + sample(u2, v2, channel) * weight : base));
        }
    }
}

export const readPlates = (id, low = false) => readFile(resolve(dir, id + (low ? ".lod.webp" : ".webp")));
