/**
 * Small runtime contract for Hollow Warfront, shared by the UI and the server.
 * Keep simulation code out of this module: the authoritative engine
 * (pet-warfront-rite.ts) is bundled only in the Web Worker. The lane-war
 * simulator these values used to mirror was retired on 2026-10-02, so this
 * module is now their single source; scripts/gen-pet-sim.mjs copies it to
 * api/_pet-sim/ for the server.
 */
export const WARFRONT_TPS = 30;
/** One court definition for movement, sight, cover and both renderers.
 * Planted islands and stone terraces block sight, and no pet stops on one.
 * Islands block movement outright; a terrace's corner walls leave a lane a pet
 * can run straight through along its row, so rows 0, 2 and 4 all cross the board.
 * Mist stays traversable. */
export const WARFRONT_TERRAIN = [
    { kind: "pillar", col: 3, row: 1 }, { kind: "pillar", col: 3, row: 3 },
    { kind: "cover", col: 2, row: 0 }, { kind: "cover", col: 4, row: 4 },
    { kind: "mist", col: 2, row: 2 }, { kind: "mist", col: 4, row: 2 },
] as const;
export const WARFRONT_TERRAIN_SIGNATURE = WARFRONT_TERRAIN.map(cell => `${cell.kind}:${cell.col},${cell.row}`).join(";");
export const warfrontTerrainPoint = (col: number, row: number): readonly [number, number] => [(col - 3) * 3.2, (row - 2) * 3];
export const WF_MAX_SECONDS = 420;
export const WF_PHASE_SKIRMISH = 60;
export const WF_PHASE_WAR = 180;
export const WF_PHASE_SUDDEN = 300;

export type WfStance = "balanced" | "siege" | "jungle" | "headhunt" | "turtle";
export type WfDoctrine = "none" | "vanguard" | "bulwark" | "zealot" | "warden-pact";
export type WfBuyPolicy = "off" | "balanced" | "offense" | "defense";

export const WF_DOCTRINES: ReadonlyArray<{ id: WfDoctrine; icon: string; label: string; desc: string }> = [
    { id: "vanguard", icon: "vanguard", label: "Vanguard", desc: "+8% attack to win the first duel" },
    { id: "bulwark", icon: "guard", label: "Bulwark", desc: "+12% HP to hold a causeway when outnumbered" },
    { id: "zealot", icon: "speed", label: "Zealot", desc: "+10% speed to reach pets and towers sooner" },
    { id: "warden-pact", icon: "", label: "Warden’s Pact", desc: "summon at 85 Favor; Warden lasts longer and sieges harder" },
];

export const WF_STANCES: ReadonlyArray<{ id: WfStance; icon: string; label: string; desc: string }> = [
    { id: "balanced", icon: "", label: "Triune Formation", desc: "No modifier. Go wherever a lane needs help." },
    { id: "siege", icon: "clanHall", label: "Siege Line", desc: "+10% tower damage, −5% pet damage." },
    { id: "jungle", icon: "", label: "Oathseekers", desc: "+20% Warden Favor generation." },
    { id: "headhunt", icon: "attack", label: "Blood Hunt", desc: "+8% pet damage, −10% tower damage." },
    { id: "turtle", icon: "guard", label: "Last Bastion", desc: "Tower-side endurance at the cost of tempo." },
];

export type WfPowerupKind = "strike" | "guard" | "vitality" | "swift" | "mend";
export const WF_POWERUPS: ReadonlyArray<{ kind: WfPowerupKind; label: string; desc: string; icon: string }> = [
    { kind: "strike", label: "Oni Talisman", desc: "+5% attack", icon: "attack" },
    { kind: "guard", label: "Tortoise Ward", desc: "+5% defense", icon: "guard" },
    { kind: "vitality", label: "Vitality Pill", desc: "+7% max HP (and heals it)", icon: "vitality" },
    { kind: "swift", label: "Windstep Charm", desc: "+4% move speed", icon: "elementWind" },
    { kind: "mend", label: "Sage Salve", desc: "+0.4% max HP regen /s", icon: "harvesting" },
];
export const WF_STACK_CAP = 6;

type VerdictSnapshot = { towers: Record<"blue" | "red", Record<"n" | "m" | "s", { alive: boolean }>> };

/** The HUD and timeout verdict intentionally use the exact same score rule. */
export function wfVerdictScore(snapshot: VerdictSnapshot): Record<"blue" | "red", number> {
    const downed = (team: "blue" | "red") => (["n", "m", "s"] as const).filter((lane) => !snapshot.towers[team][lane].alive).length;
    return { blue: downed("red"), red: downed("blue") };
}
