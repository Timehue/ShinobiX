import type { HomeSkill, HomeTarget } from "../../../shared/residence";
import { BASE_RESIDENCE } from "../../../shared/residence";
import { resourceSkillLevel, RESOURCE_SKILL_XP, readResourceGathering } from "../../../shared/resource-gathering";
import type { Character } from "../types/character";
import type { ActiveJutsuTraining, Jutsu, SavedBloodline } from "../types/combat";
import { activeTrainingPetIds } from "./entitlements";
import { getAllJutsus } from "./jutsu-loadout";
import { canEquipElementJutsu } from "./bloodline";
import { getProfessionRankForXp, professionThresholds } from "./profession-bonuses";
import { jutsuLevelCapForLevel } from "../constants/game";

export const skillNames: Record<HomeSkill, string> = {
    pet: "Pet Training", petTamer: "Pet Tamer", healer: "Healer", vanguard: "Vanguard",
    fishing: "Fishing", mining: "Mining", harvesting: "Harvesting", hunter: "Hunter", jutsu: "Jutsu Training",
};
export const poses: Record<HomeSkill, number> = {
    fishing: 0, mining: 1, harvesting: 2, vanguard: 3, healer: 4, jutsu: 5, hunter: 6, pet: 7, petTamer: 8,
};
export type Station = {
    name: string; icon: string; pin: [number, number]; foot: [number, number]; path: [number, number];
    skills: HomeSkill[]; social?: "Chat" | "Spectate";
};
export const stations: Station[] = [
    { name: "Bell pavilion", icon: "/residence/bell.svg", pin: [11, 12.5], foot: [22, 34], path: [26, 41], skills: [], social: "Spectate" },
    { name: "Study", icon: "/ui/icon-96/scroll.webp", pin: [40, 12.5], foot: [47, 34], path: [46, 42], skills: ["jutsu", "hunter"] },
    { name: "Apothecary", icon: "/ui/icon-96/healer.webp", pin: [67, 16], foot: [62, 42], path: [60, 46], skills: ["healer"] },
    { name: "Companion pen", icon: "/ui/icon-96/petTamer.webp", pin: [89, 16], foot: [75, 40], path: [70, 42], skills: ["pet", "petTamer"] },
    { name: "Training yard", icon: "/ui/icon-96/training.webp", pin: [10, 41], foot: [22, 48], path: [30, 49], skills: ["vanguard"] },
    { name: "Ore outcrop", icon: "/ui/icon-96/mining.webp", pin: [89, 44], foot: [73, 51], path: [65, 51], skills: ["mining"] },
    { name: "Koi pond", icon: "/ui/icon-96/fishing.webp", pin: [12, 71], foot: [25, 69], path: [33, 63], skills: ["fishing"] },
    { name: "Herb garden", icon: "/residence/herbs.svg", pin: [83, 72], foot: [65, 70], path: [61, 64], skills: ["harvesting"] },
    { name: "Tea table", icon: "/residence/tea.svg", pin: [52, 76], foot: [42, 77], path: [44, 69], skills: [], social: "Chat" },
];
export const stationFor = (skill: HomeSkill) => stations.find(s => s.skills.includes(skill))!;
export const paths = "/residence/";
export function sceneFor(village: string, residence: {
    style: string; stationTiers: Readonly<Record<string,string>>; furniture: readonly string[];
} = BASE_RESIDENCE) {
    const file = village === "Moonshadow Village" ? "moonshadow" : village === "Frostfang Village" ? "frostfang"
        : village === "Stormveil Village" ? "stormveil" : "court";
    return { file, style: residence.style, background: paths + file + ".webp",
        layers: [...Object.values(residence.stationTiers), ...residence.furniture] };
}
export const timeText = (ms: number) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(v => String(v).padStart(2, "0")).join(":");
};
export type Choice = HomeTarget & {
    label: string; level: number; xp: number; needed: number; blocked?: string; element?: string;
};
export function residenceChoices(c: Character, bloodlines: SavedBloodline[], jutsus: Jutsu[], lesson: ActiveJutsuTraining | null): Choice[] {
    const home = c.residence;
    const squad = activeTrainingPetIds(c);
    const rally = c.sunscarRally?.current;
    const caravan = c.sunscarCaravan?.current;
    const breeding = c.petBreeding;
    const assigned = (id: string) =>
        (breeding?.state === "breeding" && Date.now() < breeding.readyAt && breeding.parentIds.includes(id))
        || (rally && ["racing", "between"].includes(rally.status) && rally.pet?.id === id)
        || (caravan && !caravan.result && caravan.selectedPetId === id);
    const choices: Choice[] = c.pets.filter(p => squad.includes(p.id)).map(p => ({
        skill: "pet", id: p.id, label: p.nickname || p.name, level: p.level, xp: p.xp, needed: p.level * 100,
        blocked: p.level >= p.maxLevel ? "Max level" : p.training || p.expedition || assigned(p.id) ? "Companion is busy" : undefined,
    }));
    for (const skill of ["vanguard", "healer", "petTamer"] as const) {
        const current = c.profession === skill;
        const value = current ? c.professionXp ?? 0 : 0;
        const level = getProfessionRankForXp(skill, value);
        const thresholds = professionThresholds(skill);
        choices.push({ skill, id: "", label: skillNames[skill], level, xp: value - thresholds[level - 1], needed: thresholds[level] - thresholds[level - 1],
            blocked: !current ? "Requires " + skillNames[skill] + " as your profession" : level >= 10 ? "Max rank" : undefined });
    }
    const resources = readResourceGathering(c.resourceGathering);
    for (const skill of ["fishing", "mining", "harvesting", "hunter"] as const) {
        const value = skill === "hunter" ? home?.guide ?? 0 : resources[`${skill}Xp`];
        const level = resourceSkillLevel(value);
        const floor = RESOURCE_SKILL_XP[level - 1];
        choices.push({ skill, id: "", label: skillNames[skill], level, xp: value - floor, needed: (RESOURCE_SKILL_XP[level] ?? floor) - floor,
            blocked: level >= 10 ? "Max level" : resources.active ? "Finish gathering first" : undefined });
    }
    const catalog = new Map(getAllJutsus(bloodlines, jutsus, c).map(j => [j.id, j]));
    for (const row of c.jutsuMastery ?? []) {
        const j = catalog.get(row.jutsuId);
        if (!j || !row.level || row.jutsuId.startsWith("legacy-") || !canEquipElementJutsu(c, j, bloodlines)) continue;
        choices.push({ skill: "jutsu", id: row.jutsuId, label: j.name, level: row.level, xp: row.xp,
            needed: row.level * 50, element: j.element, blocked: row.level >= Math.min(30, jutsuLevelCapForLevel(c.level))
                ? "Home level limit" : lesson?.jutsuId === row.jutsuId || lesson?.next?.jutsuId === row.jutsuId ? "Lesson in progress or queued" : undefined });
    }
    return choices;
}
