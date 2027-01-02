import { trimProfiles } from "./elemental-trim.mjs";
import { registerPaint } from "./portrait-ledger.mjs";
import { assemble } from "./assemble.mjs";
import { lightning } from "./lightning.mjs";
import { tideline } from "./tideline.mjs";
import { carapace } from "./carapace.mjs";
import { beetle } from "./beetle.mjs";
import { skitter } from "./skitter.mjs";
import { deepwatch, kraken, undertow } from "./deepwatch.mjs";
import { skyGuard, sentinel } from "./sky-guard.mjs";
import { grove } from "./grove.mjs";
import { sentries } from "./sentries.mjs";
import { titan } from "./titan.mjs";
import { bat, flight, nightwatch } from "./nightwatch.mjs";
import { bamboo, primate, scramble } from "./bamboo.mjs";
import { behemoths } from "./behemoths.mjs";
import { crag } from "./crag.mjs";
import { glaciers } from "./glaciers.mjs";
import { skywyrms } from "./skywyrms.mjs";
import { wyrm } from "./wyrm.mjs";
import { stalk } from "./stalk.mjs";
import { oceans } from "./oceans.mjs";
import { estuary } from "./estuary.mjs";
import { fish } from "./fins.mjs";
import { swim } from "./shoal-swim.mjs";
import { serpents } from "./serpents.mjs";
import { serpent } from "./coil.mjs";
import { glide } from "./glide.mjs";
import { seals } from "./seals.mjs";
import { seal } from "./strand.mjs";
import { haul } from "./haul.mjs";
import { firebirds } from "./firebirds.mjs";
import { shoals } from "./shoals.mjs";
import { surf } from "./surf.mjs";
import { waders } from "./waders.mjs";
import { canopy } from "./canopy.mjs";
import { owls } from "./owls.mjs";
import { ravens } from "./ravens.mjs";
import { gusts } from "./gusts.mjs";
import { squall } from "./squall.mjs";
import { thermals } from "./thermals.mjs";
import { marsh } from "./marsh.mjs";
import { lotus } from "./lotus.mjs";
import { dunes } from "./dunes.mjs";
import { genbu } from "./genbu.mjs";
import { turtleDuck, waterfowl, waddle } from "./riverwing.mjs";
import { chelonia } from "./chelonia.mjs";
import { leapers } from "./leapers.mjs";
import { scurry } from "./scurry.mjs";
import { spines } from "./spines.mjs";
import { burrow } from "./burrow.mjs";
import { badgers } from "./badgers.mjs";
import { ferrets } from "./ferrets.mjs";
import { river } from "./river.mjs";
import { bears } from "./bears.mjs";
import { polarBear } from "./polar-bear.mjs";
import { bristle } from "./bristle.mjs";
import { imperial } from "./imperial.mjs";
import { deer } from "./deer.mjs";
import { coastcats } from "./coastcats.mjs";
import { bigcats } from "./bigcats.mjs";
import { smallcats } from "./smallcats.mjs";
import { jackals } from "./jackals.mjs";
import { wolves } from "./wolves.mjs";
import { foxes } from "./foxes.mjs";
import { ember } from "./ember.mjs";
import { hound } from "./hound.mjs";
import { readPlates } from "./plates.mjs";
import { fourPaws } from "./performance.mjs";
import { bounds } from "./spring.mjs";
import { tortoise } from "./tortoise.mjs";
import { amble } from "./stride.mjs";
import { crawl } from "./lizard.mjs";
import { scuttle } from "./scuttle.mjs";
import { toad } from "./frog.mjs";
import { leap } from "./leap.mjs";
import { avian } from "./avian.mjs";
import { fledge } from "./fledge.mjs";

const catalog = new Map([...lightning, ...ember].map(p => [p.id, { pet: p, sculpt: hound, moves: fourPaws }]));

for (const pet of foxes) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of wolves) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of jackals) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of smallcats) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of bigcats) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of coastcats) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of deer) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of imperial) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of bristle) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of bears) catalog.set(pet.id, { pet, sculpt: pet.design.polar ? polarBear : hound, moves: fourPaws });
for (const pet of river) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of ferrets) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of badgers) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of burrow) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of spines) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of scurry) catalog.set(pet.id, { pet, sculpt: hound, moves: fourPaws });
for (const pet of leapers) catalog.set(pet.id, { pet, sculpt: hound, moves: pet.design.spring ? bounds : fourPaws });
for (const pet of chelonia) catalog.set(pet.id, { pet, sculpt: tortoise, moves: amble });
catalog.set(turtleDuck.id, {pet:turtleDuck, sculpt:waterfowl, moves:waddle});
for (const pet of genbu) catalog.set(pet.id, { pet, sculpt: tortoise, moves: amble });
for (const pet of dunes) catalog.set(pet.id, { pet, sculpt: crawl, moves: scuttle });
for (const pet of lotus) catalog.set(pet.id, { pet, sculpt: crawl, moves: scuttle });
for (const pet of marsh) catalog.set(pet.id, { pet, sculpt: toad, moves: leap });
for (const pet of thermals) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of squall) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of gusts) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of ravens) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of owls) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of canopy) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of waders) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of surf) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of shoals) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of firebirds) catalog.set(pet.id, { pet, sculpt: avian, moves: fledge });
for (const pet of seals) catalog.set(pet.id, { pet, sculpt: seal, moves: haul });
for (const pet of serpents) catalog.set(pet.id, { pet, sculpt: serpent, moves: glide });
for (const pet of estuary) catalog.set(pet.id, { pet, sculpt: fish, moves: swim });
for (const pet of oceans) catalog.set(pet.id, { pet, sculpt: serpent, moves: glide });
for (const pet of [...skywyrms, ...glaciers]) catalog.set(pet.id, { pet, sculpt: wyrm, moves: pet.design.biped ? stalk : fourPaws });
for (const pet of behemoths) catalog.set(pet.id, { pet, sculpt: crag, moves: pet.design.biped ? stalk : fourPaws });
for (const pet of bamboo) catalog.set(pet.id, { pet, sculpt: primate, moves: scramble });
for (const pet of nightwatch) catalog.set(pet.id, { pet, sculpt: bat, moves: flight });
for (const pet of [sentries[0], skyGuard[0], sentries[1], ...grove, skyGuard[1]]) {
    const statue = pet.design.upright;
    catalog.set(pet.id, { pet, sculpt: statue ? titan : sentinel, moves: statue ? stalk : fourPaws });
}
for (const pet of deepwatch) catalog.set(pet.id, { pet, sculpt: kraken, moves: undertow });
for (const pet of carapace) catalog.set(pet.id, { pet, sculpt: beetle, moves: skitter });
for (const pet of tideline) catalog.set(pet.id, { pet, sculpt: beetle, moves: skitter });
for (const entry of catalog.values()) entry.pet = registerPaint(entry.pet);
export const paintedStudies = [...catalog.keys()];
export const studyById = id => catalog.get(id);

// At battle distance keep every joint and all longitudinal landmarks.
// Reduce ring tessellation and the density of fine strands together, using
// four-sided cross sections on the smallest quills and feathers only as a
// last resort. Keep the full-size mesh entirely independent of this budget.
const distanceProfiles = [
    { sides: .51, density: .35 },
    { sides: .47, density: .31 },
    { sides: .43, density: .28 },
    { sides: .41, density: .25 },
    { sides: .48, density: .31, minimum: 4 },
    { sides: .43, density: .28, minimum: 4 },
    { sides: .41, density: .25, minimum: 4 },
    { sides: .41, density: .22, minimum: 4 },
    { sides: .38, density: .22, minimum: 4 },
];

// The torso profile uses the eleven landmark runner or the seal's
// separate flipper support. Never apply it to an unrelated skeleton.
export const contourStudies = [...smallcats, ...river, ...badgers, ...ferrets, ...seals].map(p => p.id);

export function companionSculpt(id, low = false, contour = true) {
    const entry = catalog.get(id);
    if (!entry) throw Error("No painted sculpture for " + id);
    const { sculpt } = entry;
    const pet = !contour ? entry.pet : contourStudies.includes(id)
        ? { ...entry.pet, contour: true }
        : { ...entry.pet, trim: trimProfiles[id] };
    let geometry = sculpt(pet, low);
    if (low) {
        // Closely overlapping scales need a tighter ceiling to meet the
        // 60% reduction target even on animals with small base meshes.
        const limit = pet.design?.scales?.tile && !pet.design.scales.banded ? 14_000 : 15_000;
        for (const profile of distanceProfiles) {
            if (geometry.index.length <= 3 * limit) break;
            geometry = sculpt(pet, profile);
        }
        if (geometry.index.length > 3 * limit) throw Error(id + ": battle mesh over budget");
    }
    return { pet, geometry };
}

export async function companionDelivery(source, id, yaw, low = false, inspect, contour = true) {
    const sculpture = companionSculpt(id, low, contour);
    inspect?.(sculpture);
    const { pet, geometry } = sculpture;
    const paint = await readPlates(id, low);
    const { moves } = catalog.get(id);
    return assemble(source, geometry, paint, pet, yaw, moves(pet, geometry));
}
