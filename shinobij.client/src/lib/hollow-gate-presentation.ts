import {
    HOLLOW_GATE_DEPTH,
    canonicalHollowGateDepth,
    hollowGateHoundName,
    type HollowGateHoundKind,
} from "../../../shared/hollow-gate-contract";

import { deepFoe, deepSignatures, type DeepRegion } from "../../../shared/deep-shrine";
import { riftEnding, riftStory } from './rift-stories';
import { questRift, riftFoe, type RiftId } from '../../../shared/rift-guardians';
import { riftTechniques } from '../../../shared/rift-arena';
import { prisonName } from "../../../shared/drowned-prison";

const closingLines = {
    vault: 'The Appraiser slips the crane into the ledger. The scales come level. In the silence, you hear thirty-one bells below.',
    sound: 'The baton falls. You hear a child laugh, a mother answer, then the splash of a pen in an ink well.',
    abyss: 'You turn the ledger over. The names are still there in the dents in the paper. One by one, thirty-one boats slip out of the archive. A kitchen window shines on the far bank.',
};

/** Read the ending with the floor's other text. The run supplies the exit choices. */
export function victoryStory(floor: number, prison: boolean, deep: boolean, region?: DeepRegion, rift?: RiftId): string {
    if (rift) return riftEnding(rift);
    if (region) return closingLines[region];
    if (prison) return 'The last chain slips from the dock. The Ferryman takes his seat among the passengers. Thirty-one lights cross the river together.';
    if (deep) return `The deep Alpha falls on Floor ${floor}. This seal is broken, and the floor is quiet.`;
    return "The Alpha's howl breaks into a thousand violet sparks. For the first time in generations, clean moonlight reaches the shrine floor.\n\nYou did not destroy its old oath. You released it.";
}

export type HollowGateFloorProfile = {
    floor: number;
    name: string;
    epithet: string;
    atmosphere: string;
    lore: string;
    houndName: string;
    houndEpithet: string;
    signature: string;
    storyTitle: string;
    storyEcho: string;
    shrineTitle: string;
    shrineRite: string;
    petTrace: string;
    accent: string;
    accentSoft: string;
    fog: string;
};

const legacyDepths = Object.freeze([
    {
        floor: 1,
        name: "Broken Threshold",
        epithet: "Where the shrine stopped welcoming shinobi",
        atmosphere: "Ash drifts through a torii split by something that entered from below.",
        lore: "Fresh claw marks cross older shinobi names. Someone opened the first ward on purpose.",
        houndEpithet: "Ashfang, Keeper of the First Ward",
        signature: "Cinder Pounce",
        storyTitle: "The Shinobi Roll",
        storyEcho: "A singed register lists every shinobi who crossed the threshold. The final name was carved from the other side.",
        shrineTitle: "Shrine of the Open Palm",
        shrineRite: "Warm ash rises from the basin and rebuilds the torch flame around your hand.",
        petTrace: "Violet pawprints end at a child-sized academy sandal, untouched by the ash.",
        accent: "#d97745",
        accentSoft: "rgba(217, 119, 69, 0.22)",
        fog: "rgba(91, 42, 27, 0.48)",
    },
    {
        floor: 2,
        name: "Lantern Ossuary",
        epithet: "Each flame burns for a missing name",
        atmosphere: "Blue lanterns ignite one by one, always a room behind your footsteps.",
        lore: "The keeper sealed the dead into lantern glass so the Hollow could not learn their faces.",
        houndEpithet: "Veilrunner, Hunter Between Lanterns",
        signature: "Lantern-Slip Rend",
        storyTitle: "The Memory Lantern",
        storyEcho: "A lantern repeats one keeper's warning: never answer when the dark calls you by a borrowed name.",
        shrineTitle: "Shrine of Remembered Names",
        shrineRite: "The lanterns speak the names the Hollow tried to erase, and the torch answers each one.",
        petTrace: "A spectral Hound moves between the lantern reflections without disturbing a single flame.",
        accent: "#4cc9c0",
        accentSoft: "rgba(76, 201, 192, 0.2)",
        fog: "rgba(15, 75, 81, 0.45)",
    },
    {
        floor: 3,
        name: "Drowned Reliquary",
        epithet: "The old vows sleep beneath black water",
        atmosphere: "Water beads upward from the floor and circles relics that refuse to sink.",
        lore: "Prayer tablets name a guardian hound that carried the shrine's last children to safety.",
        houndEpithet: "Shrineback, Bearer of Broken Vows",
        signature: "Reliquary Breaker",
        storyTitle: "The Sunken Cradle",
        storyEcho: "Beneath the black water rests a woven cradle. Guardian teeth marks score the handle where it was carried to safety.",
        shrineTitle: "Shrine Beneath the Tide",
        shrineRite: "Water climbs the torch instead of drowning it, leaving a steady blue-white flame.",
        petTrace: "Wet pawprints climb the wall and continue across the ceiling toward the reliquary.",
        accent: "#5d8fea",
        accentSoft: "rgba(93, 143, 234, 0.22)",
        fog: "rgba(28, 45, 94, 0.5)",
    },
    {
        floor: 4,
        name: "Moonless Kennels",
        epithet: "The chains are empty; the breathing is not",
        atmosphere: "Iron rings sway without wind. Something large circles beyond the torchlight.",
        lore: "These were guardian kennels before the Miasma turned the hounds hungry.",
        houndEpithet: "Riftmaw, Last of the Bound Pack",
        signature: "Moonless Execution",
        storyTitle: "The Empty Collar Rack",
        storyEcho: "Every collar bears a guardian's name. Riftmaw's chain was broken from inside the kennel.",
        shrineTitle: "Shrine of the Unbroken Leash",
        shrineRite: "The empty collars chime together and the torch flares as if a pack has gathered around it.",
        petTrace: "Several sets of glowing tracks circle you; only one belongs to a creature that is still alive.",
        accent: "#a768e8",
        accentSoft: "rgba(167, 104, 232, 0.22)",
        fog: "rgba(70, 28, 100, 0.52)",
    },
    {
        floor: 5,
        name: "Alpha Sanctum",
        epithet: "The heart of the Gate is awake",
        atmosphere: "Every ward points inward. A second heartbeat answers your own.",
        lore: "The Alpha was once the shrine's protector. The Hollow Gate has kept it here, waiting.",
        houndEpithet: "The Guardian That Outlived Its Shrine",
        signature: "Gate-Eater's Howl",
        storyTitle: "The Last Guardian's Vow",
        storyEcho: "The final tablet names the Alpha as the seal that chose to remain when every keeper fled.",
        shrineTitle: "The Inward-Facing Shrine",
        shrineRite: "Every ward turns toward the sanctum. The torch becomes a small violet sun in your grip.",
        petTrace: "A single immense pawprint pulses like a heartbeat. The Alpha already knows you are here.",
        accent: "#ef476f",
        accentSoft: "rgba(239, 71, 111, 0.22)",
        fog: "rgba(92, 18, 56, 0.56)",
    },
]);

/** The painted depth (1–5) a floor wears. The deep floors past 5 loop the
 *  five palettes, so each boss floor (10, 15, 20) is a Sanctum again. */
export function hollowGateThemeDepth(floorRaw: unknown): number {
    const n = Math.floor(Number(floorRaw));
    return n > HOLLOW_GATE_DEPTH ? ((n - 1) % HOLLOW_GATE_DEPTH) + 1 : canonicalHollowGateDepth(floorRaw);
}

const prisonDepths = [
    ['The Intake', 'Thirty cells, thirty-one names', 'An iron ring knocks under the surface. A broken chain drags up the steps.', 'The intake ledger lists a prisoner who arrived after the prison sank.', 'Broken Chains', 'Prisoner Thirty-One', 'The last name is still wet. Someone has written yours in the margin.', 'A brass wheel turns slowly in the wall. The water falls just far enough to uncover a burning wick.'],
    ['Lantern Row', 'A light for each empty cell', 'Paper lanterns drift along the bars. One moves against the current.', 'Each prisoner carried a lantern to the ferry. The thief kept the last one alight.', 'Borrowed Light', 'A Stolen Wick', 'A scrap of paper circles the wick. “Keep it lit. He counts us by the lights.”', 'A dozen little flames lean toward your torch and merge.'],
    ['The Spillway', 'Where the river runs uphill', 'The walls are slick with river weeds above your head.', 'The keepers opened both sluices to bury the intake records. The prisoners made a raft from the door.', 'Undertow', 'Marks on the Wall', 'Thirty short cuts climb the stone. A long groove leads back down to the landing.', 'Clear water spills through the grate and leaves a blue flame dancing on the stones.'],
    ['The Chain Court', 'A sentence without a seal', 'Heavy links cross the courtroom in place of benches.', 'The bailiff tied the raft to his own wrist. The chain runs all the way to the dock.', 'Iron Tether', 'A Vacated Order', 'The court seal has washed away. One order survives on the back. “Take them all across.”', 'Rust flakes from a set of empty shackles and the torch catches the sparks.'],
    ['The Last Landing', 'One passenger still waits', 'A single lantern swings over a skiff chained to the landing.', 'The Ferryman took thirty souls across. He bound himself to the dock to wait for the last. His own name is on the ledger.', 'First Toll', 'The Return Fare', 'Under the last bench lies a coin wrapped in the Ferryman’s release order. He never opened it.', 'Your torch catches the reflection of a lantern on the far bank.'],
] as const;

// The ledger reaches the far bank before its passengers do. Each tablet
// adds a detail, while the chamber itself carries the thread for a player
// who takes a short route or misses a tablet.
const deepFloors = [
    ['The Customs House', 'A tax on every crossing', 'A queue of empty sandals runs from the water to the scales.', 'The ferryman paid for thirty-one crossings. The receipt covers bodies only.', 'The Small Print', 'On the back, in a different hand, someone has added a fee for the return of each name.'],
    ['Hall of Measures', 'What a name weighs', 'A clerk has left an ink brush balanced on the tip of a needle.', 'A prisoner could buy back a name by finding something of equal weight.', 'A Child’s Bid', 'Someone tried a pebble, three teeth and a folded paper crane. The crane came closest.'],
    ['The Jade Menagerie', 'Keepers with stone hearts', 'Jade dust lies in the deep paw prints between the coffers.', 'Each lion carries a witness to a crossing in its chest.', 'The Mason’s Tracing', 'Beneath the ribs lies a cavity just wide enough to hold a rolled-up confession.'],
    ['The Unclaimed Stacks', 'Thirty-one bundles of letters', 'String cuts into paper so old it has the color of bone.', 'Every letter is addressed to the far bank. Each is signed with a thumbprint.', 'Postage Due', 'A mother has drawn the bend in a river, a plum tree and a kitchen window in place of an address.'],
    ['The Weighing Court', 'One last account to settle', 'One pan holds the ferry ledger. The other holds a paper crane.', 'The Last Appraiser bought the prisoners’ names. Someone below has already collected their voices.', 'The Appraiser’s Seal', 'The clerk who set the price crossed out his own name first. His thumbprint matches the bird’s wing.'],
    ['The Bell Foundry', 'Voices cast in bronze', 'The molds are still warm. A thin note follows your breath.', 'The foundry took one voice from each name in the open ledger.', 'A Casting Flaw', 'Inside the smallest mold, a word has survived the heat. “Home.”'],
    ['Choir Loft', 'The singers face the wall', 'Music rests stand in rows, each turned away from the conductor.', 'The singers learned to keep one breath in reserve. They passed it down the line after curfew.', 'Breath Marks', 'The rests in the score form a path from the loft to a door behind the organ.'],
    ['The Moth Gallery', 'A wingbeat between bells', 'Pale wings fan the dust off a row of tiny clappers.', 'The moths carry whispers between chambers. One has been circling a cracked bell for years.', 'Silk and Bronze', 'A strand of silk joins two bells. Touch one and the other sings a child’s answer.'],
    ['The Listening Cells', 'A line goes quiet', 'Earthen pipes climb from the cells into the ceiling.', 'The prisoners heard the rehearsal through those pipes. They taught themselves the last verse backward.', 'A Borrowed Chorus', 'Read backward, the verse asks the singers to hold the last note until the tide turns.'],
    ['The Unfinished Coda', 'A song without an ending', 'The baton hangs in the air. Thirty-one bells quiver overhead.', 'The Hushed Conductor has kept the last note alive to keep the voices out of the water below.', 'A Rest in the Score', 'The conductor’s thumb covers a single rest. The ink beside it has run like a tear.'],
    ['The Ink Well', 'Where the last note fell', 'Black drops strike the water in time with the bells above.', 'The voices have reached the deep archive. Every word sinks as a line of ink.', 'An Unfinished Stroke', 'The same character begins thirty-one times. On the ebb, you can just make out the word for a boat.'],
    ['The Reverse River', 'A stair beneath the tide', 'A current runs up the steps in three quick breaths.', 'The scribes cut tide marks into the walls so their apprentices could cross with dry paper.', 'The Apprentice’s Rule', '“Three to watch. Three to write. Never lift the stone while the water rises.”'],
    ['The Night Chart', 'A sky under stone', 'Stars on the floor go out one at a time as you approach.', 'Each star marks a name spoken by someone still living. The archivists have been blotting them out.', 'A Window Left Lit', 'One star sits at a bend in a river, beside a plum tree. Someone there is still waiting.'],
    ['The Paper Harbor', 'A fleet waiting for the ebb', 'Small paper boats crowd the edge of an ink-black pool.', 'The prisoners folded their letters into boats. One has a crane at its prow.', 'The Blank Sail', 'A thumbprint stains each sail. There is just enough space beside it for a single name.'],
    ['The Starless Archive', 'The final line of the ledger', 'The Starless Abbot dips his brush into a sea of ink.', 'He has spent a lifetime erasing the names of the dead to spare the living their grief. Only the ferry page remains.', 'The Keeper’s Hand', 'Beneath a hundred layers of black is the first word he tried to forget. “Mother.”'],
] as const;

const rites = {
    vault: ['#9bdfc4', 'Offering plate', 'The scales tip. A coal rolls into your torch.', 'Something small nudges a coin beneath the coffer.'],
    sound: ['#c4b2f5', 'Choir lamp', 'A low note lifts a blue flame from the bowl.', 'A small voice answers from the hollow of a bell.'],
    abyss: ['#9ac8ff', 'Star basin', 'A point of light rises from the ink and catches on the wick.', 'A tiny wake runs against the tide.'],
} as const;

export function hollowGateFloorProfile(floorRaw: unknown, prison = false, region?: DeepRegion): HollowGateFloorProfile {
    const depth = Math.floor(Number(floorRaw));
    const entry = region && deepFloors[depth - 6];
    if (entry && region) {
        const [name, epithet, atmosphere, lore, storyTitle, storyEcho] = entry;
        const [accent, shrineTitle, shrineRite, petTrace] = rites[region];
        const houndName = deepFoe(region, depth % 5 === 0 ? 'boss' : 'battle').name;
        return { floor: depth, name, epithet, atmosphere, lore, storyTitle, storyEcho, houndName, houndEpithet: houndName,
            signature: deepSignatures[region][0], shrineTitle, shrineRite, petTrace, accent, accentSoft: accent + '33', fog: '#040914bf' };
    }
    if (prison) {
        const floor = canonicalHollowGateDepth(floorRaw);
        const [name, epithet, atmosphere, lore, signature, storyTitle, storyEcho, shrineRite] = prisonDepths[floor - 1]!;
        const guardian = prisonName(floor, floor === 5 ? 'boss' : 'battle');
        return { floor, name, epithet, atmosphere, lore, signature, storyTitle, storyEcho, shrineRite,
            houndName: guardian, houndEpithet: guardian, shrineTitle: 'Votive basin',
            petTrace: 'Your reflection stays still as a second shape slips beneath the bars.',
            accent: '#7debd9', accentSoft: 'rgba(65, 204, 188, .22)', fog: 'rgba(4, 27, 34, .84)' };
    }
    const floor = hollowGateThemeDepth(floorRaw);
    return { ...legacyDepths[floor - 1]!, houndName: hollowGateHoundName(floor, floor === 5 ? 'boss' : 'battle') };
}

/** Short quest rifts descend around a breached seal, rather than borrowing
 * the main shrine's five-floor Hound story for every unrelated guardian. */
export function hollowGateRiftFloorProfile(floor: number, maxFloor: number, bossName: string, rift?: RiftId): HollowGateFloorProfile {
    const base = hollowGateFloorProfile(floor);
    if (rift) return { ...base, ...riftStory(rift, floor) };
    const source = maxFloor <= 1 || floor >= maxFloor;
    return {
        ...base,
        name: maxFloor <= 1 ? 'The Ancient Breach' : source ? 'The Source Chamber' : floor === 1 ? 'The Fractured Seal' : 'The Buried Wards',
        epithet: source ? 'Something below still answers the broken seal' : 'These wards were built to keep something buried',
        atmosphere: 'Pale power rises from a black shaft. Worn inscriptions catch its light, then fade back into the stone.',
        lore: 'The chamber was built around the opening. Its broken wards still turn inward, holding back a power older than their makers.',
        houndEpithet: `Guardian of the final depth · ${maxFloor}`,
        signature: bossName,
    };
}

export function hollowGateEncounterPresentation(floor: unknown, kind: HollowGateHoundKind, prison = false, region?: DeepRegion, variantId?: string) {
    const rift = questRift(variantId);
    if (rift) {
        const actor = riftFoe(rift, kind);
        return { name: actor.name, image: actor.avatarImage, epithet: riftStory(rift, Number(floor)).epithet,
            signature: riftTechniques[rift][0] };
    }
    const profile = hollowGateFloorProfile(floor, prison, region);
    const actor = region && deepFoe(region, kind);
    return {
        image: actor?.avatarImage,
        name: actor?.name ?? (prison ? prisonName(Number(floor), kind) : hollowGateHoundName(floor, kind)),
        epithet: kind === "boss" ? profile.houndEpithet : profile.houndEpithet.split(",")[0],
        signature: profile.signature,
    };
}

/** Painted crypt prefab for each room of a crypt floor (public/underground,
 *  provenance in shinobij.client/art-source/hollow-gate-cavern-chambers.json). Each depth has
 *  its own palette: two chamber paintings (alternated) and a hall. The final
 *  floor's stair hall is always the Sanctum, because that is where the boss
 *  waits. Undefined for BSP floors, which have no prefabs. */
/**
 * A painted room set for the crypt board: which paintings each depth uses.
 * Every dungeon drawn on the board names its own (the Hollow Gate here, the
 * Catacombs in lib/catacombs-floor.ts), so the terrain renderer is told what
 * to draw and holds no room map of its own. Files are
 * `/underground/<set>-<palette>-<piece>-v1.webp`, the pieces being `room-a`,
 * `room-b`, `small`, `hall` and `passage`.
 */
export type CryptArtTheme = {
    set: string;
    /** One palette per depth, shallowest first. Deeper floors reuse the last. */
    depths: readonly string[];
    /** The painting of the deepest floor's stair hall, when it has its own. */
    finalHall?: string;
};
export const HOLLOW_GATE_ART_THEME: CryptArtTheme = {
    set: "crypt", depths: ["threshold", "ossuary", "reliquary", "kennels", "sanctum"], finalHall: "sanctum-arena",
};
const RIFT_ART_THEME: CryptArtTheme = { set: "crypt", depths: ["rift"] };
const cryptPalette = (theme: CryptArtTheme, depth: number) => theme.depths[Math.min(depth, theme.depths.length) - 1];

/** Each room's painting, by roomId, for one depth of a theme. */
export function cryptRoomArt(theme: CryptArtTheme, depth: number, finalFloor: boolean, roomPrefabs: Readonly<Record<number, string>> | undefined): Record<number, string> | undefined {
    if (!roomPrefabs) return undefined;
    const palette = cryptPalette(theme, depth);
    const art: Record<number, string> = {};
    for (const [id, prefab] of Object.entries(roomPrefabs)) {
        const piece = prefab === "stair" && finalFloor && theme.finalHall ? theme.finalHall
            : prefab === "room" ? (Number(id) % 2 === 0 ? `${palette}-room-a` : `${palette}-room-b`)
            : prefab === "small" ? `${palette}-small` : `${palette}-hall`;
        art[Number(id)] = `/underground/${theme.set}-${piece}-v1.webp`;
    }
    return art;
}
/** The painted passage cell between a depth's rooms, in its palette. */
export const cryptPassageArt = (theme: CryptArtTheme, depth: number) => `/underground/${theme.set}-${cryptPalette(theme, depth)}-passage-v1.webp`;

// Quest rifts share one rift-breach palette on every depth; their stair
// hall stays the rift hall, since each rift has its own guardian.
export function hollowGateRoomArt(floor: unknown, finalFloor: boolean, roomPrefabs: Readonly<Record<number, string>> | undefined, rift = false): Record<number, string> | undefined {
    return cryptRoomArt(rift ? RIFT_ART_THEME : HOLLOW_GATE_ART_THEME, hollowGateThemeDepth(floor), finalFloor, roomPrefabs);
}

/**
 * A floor generated before the crypt board (a run sealed on the old 25x17
 * board) has no prefab record. Its rooms still get paintings: each picks the
 * prefab nearest its shape (a long room is a hall, a small one a cave).
 */
export function hollowGateLegacyRoomPrefabs(tiles: ReadonlyArray<{ roomId?: number | null; kind: string }>, width: number): Record<number, string> {
    const box = new Map<number, [number, number, number, number]>();
    tiles.forEach((tile, i) => {
        if (tile.roomId == null || tile.kind === "wall") return;
        const x = i % width, y = (i - x) / width, b = box.get(tile.roomId);
        box.set(tile.roomId, b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y]);
    });
    const prefabs: Record<number, string> = {};
    for (const [id, [l, t, r, b]] of box) {
        const w = r - l + 1, h = b - t + 1;
        prefabs[id] = w >= 2 * h ? "hall" : w <= 5 && h <= 5 ? "small" : "room";
    }
    return prefabs;
}

/** The painted passage cell between a crypt depth's rooms, in its palette. */
export function hollowGatePassageArt(floor: unknown, rift = false): string {
    return cryptPassageArt(rift ? RIFT_ART_THEME : HOLLOW_GATE_ART_THEME, hollowGateThemeDepth(floor));
}

export { HOLLOW_GATE_HOUND_COMBAT, HOLLOW_GATE_ALPHA_CINEMATIC, hollowGateHoundCombatImage, hollowGateAlphaCinematicImage } from "./hollow-gate-portraits";
