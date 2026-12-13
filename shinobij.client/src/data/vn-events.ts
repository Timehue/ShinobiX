/*
 * Built-in visual novel events. Three template events that fire from
 * the engine itself (not the creator panel):
 *
 *   • awakeningLv2VnEvent   — opens when the level-2 player first leaves
 *                             the village; delivers the Awakening Stone summons.
 *   • auraSphereLv9VnEvent  — opens a timed level-9 issue seal;
 *                             grants the Aura Sphere.
 *   • hiddenDungeonVnEvent  — the 3-seal hidden dungeon intro shown when
 *                             a Hidden Dungeon Gate tile is uncovered.
 *
 * Plus craftDungeonEvents — the five Elemental Relic Dungeons (clones of
 * hiddenDungeonVnEvent) behind the Crafter's element doors.
 *
 * Pure data. Extracted from App.tsx.
 */

import type { CreatorEvent } from "../App";
import { AWAKENING_VN_ID, AURA_SPHERE_VN_ID, DUNGEON_VN_ID } from "../constants/game";

export const awakeningLv2VnEvent: CreatorEvent = {
    id: AWAKENING_VN_ID,
    name: "The Pull Toward Central",
    biome: "central",
    icon: "attack",
    eventKind: "visualNovel",
    trigger: "firstLeaveVillage",
    levelReq: 2,
            xpReward: 0,
            ryoReward: 0,
            staminaReward: 0,
            currencyRewards: {},
            dialogue: [],
    vnPages: [
        {
            title: "The Pull Toward Central",
            scene: "A summons seal opens across your field record as a hard tug of chakra numbs your fingers.",
            speaker: "Narrator",
            dialogue: [
                "Narrator: The pull comes from Central. Every time you turn away, the feeling tightens along your palm.",
                "Village Elder: This is a recorded summons. Stop a moment and open your hand. The Awakening Stone at Central Hub is calling you.",
                "Village Elder: Visit the Awakening Stone at Central Hub to reveal your first chakra element: Water, Wind, Earth, Lightning, or Fire.",
                "Village Elder: It's only a starting point for your training.",
                "Village Elder: Your first element awakening is free at level 2. You can awaken a second element for free at level 20.",
                "Village Elder: Open Central Hub and visit the Awakening Stone when you are ready.",
                "Narrator: The seal marks Central on your route sheet. You have your next destination.",
            ],
        },
    ],
};

export const auraSphereLv9VnEvent: CreatorEvent = {
    id: AURA_SPHERE_VN_ID,
    name: "The Elder's Aura Sphere",
    biome: "central",
    icon: "training",
    eventKind: "visualNovel",
    trigger: "manual",
    levelReq: 9,
    xpReward: 0,
    ryoReward: 0,
    staminaReward: 0,
    dialogue: [],
    vnPages: [
        {
            title: "A Timed Issue Seal",
            scene: "At level 9, a seal on your field kit opens to reveal an Aura Sphere and a recorded message.",
            speaker: "Village Elder",
            dialogue: [
                "Village Elder: You have reached level 9. Put the kit on something steady before you work the clasp.",
                "Village Elder: This is an Aura Sphere. Upgrade it with Aura Dust to gain combat bonuses.",
                "Village Elder: Equip it and open its upgrade controls to see which bonuses you can improve.",
            ],
        },
        {
            title: "The Sphere Awakens",
            scene: "Mist turns slowly over the opened aura fitting while the issue seal finishes its message.",
            speaker: "Village Elder",
            dialogue: [
                "Village Elder: Open your Profile and equip the Aura Sphere in your aura slot if you do not already have one equipped.",
                "Village Elder: You can equip one Aura Sphere at a time.",
                "Village Elder: Bring it Aura Dust from real service: battles, raids, village war, dangerous hunts, and old field caches.",
                "Village Elder: In your Profile, use Feed Aura Dust to level up the sphere. Check the displayed cost and bonuses first.",
            ],
        },
    ],
};

export const hiddenDungeonVnEvent: CreatorEvent = {
    id: DUNGEON_VN_ID,
    name: "Hidden Dungeon Gate",
    biome: "shadow",
    icon: "gate",
    eventKind: "visualNovel",
    trigger: "manual",
    vnTitle: "Hidden Dungeon Gate",
    vnScene: "A sealed stairwell opens beneath the tile you explored.",
    vnSpeaker: "Narrator",
    levelReq: 50,
    xpReward: 0,
    ryoReward: 0,
    staminaReward: 0,
    // Mirrors the server's DUNGEON_CLEAR_REWARD (api/dungeon/_run.ts); pinned by
    // scripts/dungeon-reward-parity.test.ts. The clear alert in App.tsx reads it.
    currencyRewards: { boneCharms: 10, auraStones: 5, fateShards: 2 },
    dialogue: [
        "Narrator: The ground exhales old chakra.",
        "Narrator: Three seals burn in the dark: combat, strategy, and companionship.",
    ],
    vnPages: [
        {
            title: "First Seal: The Warden",
            scene: "A masked shinobi steps from a hall of old torii gates.",
            speaker: "Dungeon Warden",
            dialogue: [
                "Dungeon Warden: You must be level 50 or higher to enter this dungeon.",
                "Dungeon Warden: The first seal is mine. Defeat the guardian and I open the inner hall. Lose, and I drag you back to these steps once.",
                "Player: Once?",
                "Dungeon Warden: One rescue rope, one pair of shoulders, and a whole night before the next shift. Show me you can stop when the floor turns bad.",
            ],
            leftName: "Player",
            rightName: "Dungeon Warden",
        },
        {
            title: "Second Seal: The Chronicle Table",
            scene: "Stone cards grind across a square altar. Five slots wait for your deck.",
            speaker: "Dungeon Warden",
            dialogue: [
                "Dungeon Warden: Put your fists away. This seal is won with cards.",
                "Dungeon Warden: Bring a full, legal Chronicle deck. Win the Shinobi Chronicle Showdown at this table to open the second seal. Come back with your cards if you haven't brought them.",
            ],
            leftName: "Player",
            rightName: "Dungeon Warden",
        },
        {
            title: "Third Seal: The Companion",
            scene: "A rare sector beast circles the final chamber, watching both you and your companion.",
            speaker: "Dungeon Warden",
            dialogue: [
                "Dungeon Warden: The third seal opens when you win the companion battle. Bring a companion that is available to fight.",
                "Dungeon Warden: Win that battle to open the treasury. If you lose, the treasury stays locked.",
            ],
            leftName: "Player",
            rightName: "Dungeon Warden",
        },
    ],
};

/*
 * An Elemental Relic Dungeon is fought in a different order from the old vault:
 * the Card guardian, then the beast guardian, then the Warden in the Sanctum,
 * whose fight pauses into a Card Hold and a Beast Hold
 * (shinobij.client/src/lib/dungeon-stage.ts dungeonStagePage).
 */
const elementalDungeonPages: NonNullable<CreatorEvent["vnPages"]> = [
    {
        title: "First Room: The Card Guardian",
        scene: "A stone table fills the first room. A guardian sits behind it with a deck already cut.",
        speaker: "Dungeon Warden",
        dialogue: [
            "Dungeon Warden: You must be level 50 or higher to enter this dungeon.",
            "Dungeon Warden: Three rooms stand between you and the relic. The guardian in this one plays cards.",
            "Dungeon Warden: Bring a full, legal Chronicle deck and win the duel at that table. Then the next door opens.",
        ],
        leftName: "Player",
        rightName: "Dungeon Warden",
    },
    {
        title: "Second Room: The Beast Guardian",
        scene: "Claw marks cover the walls of the second room. Something large is pacing in the dark.",
        speaker: "Dungeon Warden",
        dialogue: [
            "Dungeon Warden: The second guardian is a beast. Bring a companion that is free to fight.",
            "Dungeon Warden: Win the beast battle and the Sanctum opens.",
        ],
        leftName: "Player",
        rightName: "Dungeon Warden",
    },
    {
        title: "The Sanctum: The Warden",
        scene: "The relic burns on an altar at the back of the Sanctum. The Warden stands in front of it.",
        speaker: "Dungeon Warden",
        dialogue: [
            "Dungeon Warden: You beat both of my guardians. Now you fight me.",
            "Dungeon Warden: When you wear me down, I will raise a Card Hold. Win a card duel to break it, and the fight goes on.",
            "Dungeon Warden: Wear me down again, and I will raise a Beast Hold. Win the beast duel to break that one too.",
            "Dungeon Warden: Our fight waits while you duel. Break both Holds, then finish me.",
        ],
        leftName: "Player",
        rightName: "Dungeon Warden",
    },
];

function craftDungeonEvent(
    patch: Pick<CreatorEvent, "id" | "name" | "biome" | "icon" | "vnTitle" | "vnScene">,
    boss: { name: string; slug: string },
): CreatorEvent {
    // The guide is the hooded Dungeon Warden; in the Sanctum the element's own
    // Warden speaks, with its painted portrait (scripts/gen-elemental-dungeon-art.mjs).
    const sanctum = (page: (typeof elementalDungeonPages)[number]) => ({
        ...page,
        speaker: boss.name,
        rightName: boss.name,
        rightImage: `/portraits/cinematic/relic/${boss.name.toLowerCase().replace(/ /g, "-")}.webp`,
        dialogue: page.dialogue.map((line) => line.replace(/^Dungeon Warden:/, `${boss.name}:`)),
    });
    return {
        ...hiddenDungeonVnEvent,
        ...patch,
        vnPages: elementalDungeonPages.map((page, index) => index === 0
            ? { ...page, scene: patch.vnScene ?? page.scene }
            : index === 2 ? sanctum(page) : { ...page }),
    };
}

/*
 * The five Elemental Relic Dungeons (shared/elemental-dungeons.ts), listed in
 * the shared element order: Fire, Water, Wind, Earth, Lightning. Each keeps the
 * `craft-dungeon-<biome>` id of the biome vault it grew out of, so its painted
 * scenes and admin art slots carry over until the elemental room art replaces
 * them (docs/elemental-relic-dungeons-plan.md, phase 6).
 */
export const craftDungeonEvents: CreatorEvent[] = [
    craftDungeonEvent({ id: "craft-dungeon-volcano", name: "Fire Relic Dungeon", biome: "volcano", icon: "elementFire", vnTitle: "Fire Relic Dungeon", vnScene: "Heat leaks around a basalt door. The Ember Key glows red in the lock." }, { name: "Cinder Warden", slug: "fire" }),
    craftDungeonEvent({ id: "craft-dungeon-snow", name: "Water Relic Dungeon", biome: "snow", icon: "elementWater", vnTitle: "Water Relic Dungeon", vnScene: "Meltwater runs down a stair cut into the glacier. The Tide Key drips in the lock." }, { name: "Drowned Warden", slug: "water" }),
    craftDungeonEvent({ id: "craft-dungeon-forest", name: "Wind Relic Dungeon", biome: "forest", icon: "elementWind", vnTitle: "Wind Relic Dungeon", vnScene: "A cold draft pours out of a gate in the roots. The Gale Key hums in the lock." }, { name: "Howling Warden", slug: "wind" }),
    craftDungeonEvent({ id: "craft-dungeon-central", name: "Earth Relic Dungeon", biome: "central", icon: "elementEarth", vnTitle: "Earth Relic Dungeon", vnScene: "Cracked pillars hold up an old gate beneath Central. The Stone Key grinds in the lock." }, { name: "Bedrock Warden", slug: "earth" }),
    craftDungeonEvent({ id: "craft-dungeon-shadow", name: "Lightning Relic Dungeon", biome: "shadow", icon: "elementLightning", vnTitle: "Lightning Relic Dungeon", vnScene: "Copper rods crackle above a black shrine door. The Storm Key sparks in the lock." }, { name: "Thunder Warden", slug: "lightning" }),
];
// Every export of this module is read as a scene list by scripts/narrative-corpus.mts.
// The element-to-event lookup lives in ./elemental-dungeon-events.
