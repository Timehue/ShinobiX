import type { TowerActor, TowerSession } from "./towers-api";

const SPIRE_BOSS_MECHANIC_FLAVOR: Record<string, string> = {
    bulwark: "hardens its guard!", regen: "digs in and knits its wounds!",
    summon: "calls reinforcements!", enrage: "swells with fury!",
};

export type TowerPhaseBanner = { key: string; title: string; instruction: string };

export function buildTowerPhaseBanner(session: TowerSession, boss: TowerActor | undefined, spireMechanic?: string, spireName?: string): TowerPhaseBanner | null {
    if (!boss || boss.hp <= 0 || session.status !== "active") return null;
    const mechanic = String(boss.character.mechanic ?? spireMechanic ?? "");
    const name = boss.name || spireName || "Boss";
    const latestGate = session.phaseState.triggeredPhases.at(-1);
    const instructions: string[] = [];
    const livingGuards = session.actors.filter(actor => actor.side === "enemy" && actor.id !== boss.id && actor.hp > 0).length;
    const queued = (session.pendingEnemyWaves ?? []).reduce((sum, wave) =>
        sum + wave.actors.filter(actor => actor.side === "enemy" && actor.id !== boss.id && actor.hp > 0).length, 0);
    const barrier = session.objectiveState.bossUnlocked === false;
    const remaining = session.objectiveState.addsRemaining ?? livingGuards + queued;

    if (barrier) {
        if (!livingGuards && remaining > 0) {
            instructions.push(`${remaining} reinforcement${remaining === 1 ? " is" : "s are"} incoming. The boss barrier stays up until you defeat them.`);
        } else {
            instructions.push(`Defeat ${remaining || "the"} reinforcement${remaining === 1 ? "" : "s"} to break the boss barrier.`);
        }
    } else if (mechanic === "summon") {
        if (livingGuards) instructions.push("Reinforcements have entered the arena. Thin them out before they overwhelm the squad.");
        else if (queued) instructions.push("Reinforcements are on the way. Keep a route open.");
        else instructions.push("No reinforcements remain. Focus on the boss.");
    }
    if (boss.shield > 0) instructions.push(`Break the shield (${Math.round(boss.shield)} shield points) before a heavy attack.`);
    else if (boss.character.aegis) instructions.push("Aegis forms at each health phase. Break each shield before committing burst damage.");
    if (mechanic === "enrage") {
        const group = session.actors.filter(actor => actor.side === "squad" && actor.hp > 0).length > 1;
        instructions.push(group
            ? "Its damage is up. Protect the weakest ally."
            : "Its damage is up. Check your health before risking another hit.");
    }
    if (mechanic === "regen") instructions.push("It keeps regenerating. Focus your attacks to outpace its end-of-round healing.");
    if (mechanic === "bulwark" && !barrier) instructions.push(livingGuards > 0
        ? `Defeat ${livingGuards} guard${livingGuards === 1 ? "" : "s"} to remove Bulwark's damage reduction.`
        : "Bulwark is down. The boss no longer halves incoming damage.");
    if (Number(boss.character.phasePillars ?? 0) > 0) instructions.push("Check for new pillars before choosing your route.");
    if (instructions.length === 0) instructions.push("Reposition and recheck hazards before committing the next action.");

    const guarded = mechanic !== "bulwark" || livingGuards > 0;
    const summoned = mechanic !== "summon" || livingGuards + queued > 0;
    const spireFlavor = spireMechanic && guarded && summoned ? SPIRE_BOSS_MECHANIC_FLAVOR[mechanic] : undefined;
    return {
        key: `${session.runId}:${session.phaseState.triggeredPhases.length}:${latestGate ?? "phase"}`,
        title: spireFlavor ? `${name} ${spireFlavor}` : `${name} changes the fight`,
        instruction: `${latestGate != null ? `${latestGate}% gate · ` : ""}${instructions.slice(0, 3).join(" ")}`,
    };
}
