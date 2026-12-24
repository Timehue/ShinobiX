import type { BloodlinePresentation, CreatorStep, StarterAvatar, VillageTheme } from "./characterCreatorTypes";

export const CREATOR_STEPS: { id: CreatorStep; label: string }[] = [
    { id: "welcome", label: "Gate" },
    { id: "village", label: "Village" },
    { id: "bloodline", label: "Bloodline" },
    { id: "avatar", label: "Avatar" },
    { id: "preview", label: "Preview" },
    { id: "identity", label: "Account" },
];

export const STARTER_AVATARS: StarterAvatar[] = [
    {
        id: "avatar-one",
        label: "Navy Coat",
        stance: "Dark blue and gold",
        image: "/starter-avatar-one.webp?v=3",
        alt: "Masked male shinobi warrior in dark armor",
        hook: "Spiky hair, a steel headband and a high-collared navy coat with plated shoulders. This is how you look in the world and in fights.",
    },
    {
        id: "avatar-two",
        label: "Crimson Armor",
        stance: "Black and red",
        image: "/starter-avatar-two.webp?v=3",
        alt: "Masked female shinobi warrior in crimson armor",
        hook: "A long ponytail, a steel headband and red lacquered armor over black. This is how you look in the world and in fights.",
    },
];

const FALLBACK_VILLAGE_THEME: VillageTheme = {
    tone: "Village Record",
    record: "Starting home and story origin",
    summary: "Your village anchors your first save, story context, and public village identity.",
};

const VILLAGE_THEMES: Record<string, VillageTheme> = {
    "Stormveil Village": {
        tone: "Stormveil Record",
        record: "Starting home and story village",
        summary: "A highland village of storm towers, wet rooftops, and border roads. The rain hardly stops, and the people there are as stubborn as the weather.",
    },
    "Ashen Leaf Village": {
        tone: "Ashen Leaf Record",
        record: "Starting home and story village",
        summary: "A firelit village of old groves, ash roads, and clan traditions. The old families still run things, and they remember every name.",
    },
    "Frostfang Village": {
        tone: "Frostfang Record",
        record: "Starting home and story village",
        summary: "A northern village of snow gates, stone holds, and cold ridgelines. Winters are long out there, so everyone learns to look after each other.",
    },
    "Moonshadow Village": {
        tone: "Moonshadow Record",
        record: "Starting home and story village",
        summary: "A night village of lantern paths, hidden courts, and quiet roads. Most of its business happens after dark, and people there keep their secrets close.",
    },
};

export function getVillageTheme(village: string): VillageTheme {
    return VILLAGE_THEMES[village] ?? FALLBACK_VILLAGE_THEME;
}

export const BLOODLINE_PRESENTATION: Record<string, BloodlinePresentation> = {
    "Ashen Eyes": {
        image: "/bloodline-ashen-eyes.webp",
        alt: "Crimson ocular chakra sigil in a dark shrine",
        tagline: "Genjutsu pressure through Blood element illusions.",
        flavor: "A cursed eye bloodline that slows the target's every move and drinks the fight: its hits and its veil heal you while the target falls behind.",
    },
    "Inferno Cataclysm": {
        image: "/bloodline-inferno-cataclysm.webp",
        alt: "Molten lava chakra eruption across an obsidian battlefield",
        tagline: "Ninjutsu pressure through Lava element damage.",
        flavor: "A fire-and-earth lineage that marks the target, heats up, then finishes with a lava lance that pierces armor and shields.",
    },
    "Shadow Lotus": {
        image: "/bloodline-shadow-lotus-v2.webp",
        alt: "Masked Shadow Lotus shinobi crouched before luminous violet chakra petals",
        tagline: "Bukijutsu pressure through Shadow element weapon arts.",
        flavor: "A weapon bloodline that poisons the target and outlasts it, healing off its own strikes and turning blows against it into healing.",
    },
    "Iron Fang": {
        image: "/bloodline-iron-fang.webp",
        alt: "Iron chakra impact with armored fist and fang-shaped blades",
        tagline: "Taijutsu pressure through Iron element strikes.",
        flavor: "A close-combat bloodline that shuts the target down: it cannot buff up, nothing sticks to you, and iron plating keeps you standing.",
    },
};
