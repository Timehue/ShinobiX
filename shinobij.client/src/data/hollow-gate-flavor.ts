import type { GameArtIconKind } from "../components/GameArtIcon";
/*
 * Hollow Gate Shrine flavor pool, intro VN pages, and the pure
 * helpers that pick a flavor string + fallback label from a tile kind.
 *
 * The flavor pool is the per-tile-kind "you stepped on this" prose
 * shown when the player reveals a tile. The intro pages run once
 * the first time a character enters the shrine. The icon helper
 * returns a short label when no atlas sprite is assigned.
 *
 * Pure data + two pure helpers. Extracted from App.tsx.
 */

import type { HollowGateTileKind, HollowGateVariant } from "../types/character";

export const hollowGateFlavorPool: Record<HollowGateTileKind, string[]> = {
    empty: [
        "Dust hangs in one shaft of light. Floor seals show where the Sunken Court's maintenance crews once stood.",
        "Broken shrine stones line the passage. A fresh claw mark crosses the oldest carving.",
        "Chakra mist reaches your ankles and closes over your footprints as soon as you lift your feet.",
        "Water knocks inside a pipe behind the wall. The next knock comes from farther down.",
    ],
    battle: [
        "A Hollow Hound steps out of the mist, head low and blue chakra leaking between its teeth.",
        "Mist gathers around a set of running pawprints. The hound reaches you a moment after its tracks do.",
        "Glowing pawprints stop here. From the dark, a Hollow Hound lowers itself to spring.",
    ],
    elite: [
        "An armored Hollow Hound blocks the path. Broken shrine seals still burn across its hide.",
        "Claw-script circles the chamber floor. The alpha that carved it watches from the only open doorway.",
    ],
    trap: [
        "A floor seal flashes under your heel. Paper-thin runes ignite in a line toward you.",
        "The door drops behind you. Green chakra mist spills from holes cut at shin height.",
        "A pressure plate clicks. Shuriken fly from a broken shrine stone.",
    ],
    chest: [
        "A shrine offering box rests in the dust. One seal is intact; the other two were cut from the inside.",
        "Pawprints circle a lacquered field chest, then continue down the hall. Whatever found it could not work the latch.",
    ],
    pet_event: [
        "Glowing pawprints lead to a sleeping sector beast caught behind a fallen screen. Your companion's ears lift.",
        "Your companion catches a familiar scent and pulls you toward a side passage before you see the tracks.",
    ],
    pet_battle: [
        "A Hollow Hound prowls the corridor, blue chakra leaking from its eyes and claws scoring the stone.",
        "Glowing pawprints harden into crystal. A hound tears itself free from the last print and snarls at your companion.",
        "A lean Gate beast lunges from the dark. Your companion meets it before it reaches your throat.",
    ],
    tile_game: [
        "An old tile seal cracks under your hand, and a Hollow Hound steps through the gap.",
        "The shrine's old game table collapses into mist, leaving fresh claw marks across the stone.",
        "Ancient tile sigils gutter out. A spirit hound answers in their place.",
    ],
    shard_vein: [
        "A seam of violet Hollow Shards runs through the shrine stone. Half the vein is exposed.",
        "Hollow Shards crust a cracked pillar. The loose pieces are cold enough to numb your fingertips.",
        "Old chakra has crystallized in the wall. A kunai fits cleanly behind the largest shard.",
    ],
    shrine: [
        "A broken shrine stone weeps cold chakra. Beyond it, a Hidden Chamber lies open.",
        "A violet ritual circle marks a side chamber. Someone wiped one footprint away and missed the second.",
    ],
    story: [
        "Stone tablets list the Sunken Court workers who ran this floor. Later hands added the names of shinobi who never returned.",
        "A damaged mural shows workers closing the Hollow Gate from inside the control hall. The final panel was cut away.",
    ],
    boss: [
        "The corridor opens into a vast chamber. The Hollow Hound Alpha waits at its center.",
    ],
    exit: [
        "A broken torii leans across the threshold, its chakra chains slack. Pale daylight marks the way out.",
        "The seal on this threshold has frayed. Step through and the Hollow Gate releases you onto the surface road.",
    ],
    locked: [
        "Chakra chains bind this door shut. It won't open without a Shrine Key.",
    ],
    npc: [
        "A hooded Shrine Keeper stirs the coals in a brazier with a kunai and looks up when your boots scrape stone.",
        "An old shinobi in a Shrine Keeper's hood waits beside a chakra brazier and bows to you.",
        "The Shrine Keeper looks up from a worn scroll. \"Choose carefully, traveler.\"",
    ],
    descend: [
        "A spiral stair drops to the next floor. Fresh hound tracks overlap your own at the first turn.",
        "The lower-floor seal has opened. Cold air climbs the stairs and gutters your torch.",
    ],
    wall: [
        "Solid shrine stone. The wall is sealed by old chakra and will not move.",
    ],
};

// Hollow Gate intro VN — 3 pages shown the first time a character enters the
// shrine. Image keys map to admin-generated art (shrine:intro-1/2/3).
export const hollowGateIntroPages: Array<{ title: string; imageKey: string; lines: string[] }> = [
    {
        title: "The Broken Torii",
        imageKey: "shrine:intro-1",
        lines: [
            "The Hollow Gate Key in your hand grows cold.",
            "Ahead, a broken torii is chained shut with chakra rope. The Sunken Court built the Gate to keep its city warm and fed. It ran on people, and it has gone on taking from them long after the Court fell.",
            "The key releases the chain one link at a time, and the Gate opens.",
        ],
    },
    {
        title: "The First Step",
        imageKey: "shrine:intro-2",
        lines: [
            "Glowing pawprints cross the first corridor and vanish beneath a closed screen.",
            "Behind you, the entrance seal knots itself shut. The key lets you in, but it won't let you back out this way.",
            "The Warden's field note is blunt: find a marked exit, clear the final seal, or use Emergency Forfeit if the Gate stops answering.",
        ],
    },
    {
        title: "What Waits Below",
        imageKey: "shrine:intro-3",
        lines: [
            "There are five floors below you, and a deep stair goes further down for those who beat the Alpha. Search each floor for keys, field relics, and the next stair, but keep track of the route back to a marked exit.",
            "Your Torch of Reiki burns while you walk, not while you fight. Rekindle it at chests and shrines before the light reaches the last mark.",
            "Hollow Shards buy field relics during the run or lasting attunements at the entrance. If you fall, the Gate keeps half your haul unless a Second Wind gets you out.",
            "The Hollow Hound Alpha holds the seal on the fifth floor. Fight it yourself or send your active companion into the tactical ring.",
        ],
    },
];

/** Run-specific first-entry copy. Rift variants are free, short assignments and
 * never inherit the keyed five-floor shrine or Alpha biography. */
export function hollowGateIntroPagesFor(variant?: HollowGateVariant, prison = false): typeof hollowGateIntroPages {
    if (prison && !variant) return [
        { ...hollowGateIntroPages[0]!, title: 'The Drowned Prison', lines: [
            'Your key turns. River water pours through the broken torii and a small wooden ferry bumps against the steps.',
            'There are thirty places to sit. The ledger on the bow lists thirty-one prisoners.',
        ] },
        { ...hollowGateIntroPages[1]!, title: 'The Sluice Wheels', lines: [
            'Escaped spirits haunt the cells. Patrols chase faster at high water.',
            'Step on a brass wheel to drive nearby patrols back. Each gate opens once for the whole party. Contact can still start a fight.',
            'Find a marked exit to leave. Use Emergency Forfeit if the Gate stops answering.',
        ] },
        { ...hollowGateIntroPages[2]!, title: 'The Last Crossing', lines: [
            'Follow the stairs through five floors. The Ferryman guards the passage to the deeper shrine. Fight him yourself or send a ready companion.',
            ...hollowGateIntroPages[2]!.lines.slice(1, 3),
        ] },
    ];
    if (!variant?.id.startsWith("rift-")) return hollowGateIntroPages;
    const depth = Math.max(1, Math.floor(variant.maxFloor ?? 1));
    const boss = variant.bossName || "the rift's controlling form";
    return [
        {
            title: "The Assigned Breach",
            imageKey: "shrine:intro-1",
            lines: [
                `The giver's seal opens this rift without consuming a Hollow Gate Key. The assignment runs ${depth} floor${depth === 1 ? "" : "s"}.`,
                "This opening bypasses the village's ordinary thirty-day access seal. It remains bound to the accepted rift and its marked target.",
            ],
        },
        {
            title: `Find ${boss}`,
            imageKey: "shrine:intro-2",
            lines: [
                `This rift's final seal belongs to ${boss}. Follow the marked stairs until floor ${depth}.`,
                "Your Torch of Reiki burns while you walk. A marked exit or Emergency Forfeit can still return you to the surface, and resuming this same run spends no key.",
            ],
        },
    ];
}

/**
 * Pick a random flavor line for the given tile kind. Stateless — each
 * call produces a fresh roll. Persist the chosen flavor on the tile so
 * the same cell shows consistent prose across re-renders.
 */
export function hollowGateFlavorFor(kind: HollowGateTileKind): string {
    const pool = hollowGateFlavorPool[kind];
    return pool[Math.floor(Math.random() * pool.length)];
}

/** Painted fallback for an unassigned atlas tile. */
export const HOLLOW_GATE_TILE_ART: Partial<Record<HollowGateTileKind, GameArtIconKind>> = {
    battle: "attack", elite: "roleAssassin", trap: "warning", chest: "reward",
    pet_event: "petTamer", pet_battle: "petTamer", tile_game: "dice", shard_vein: "fateShard",
    shrine: "gate", story: "scroll", boss: "attack", exit: "worldMap", locked: "key",
    npc: "healer", descend: "worldMap",
};
