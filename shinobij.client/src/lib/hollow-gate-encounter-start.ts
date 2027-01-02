import type { Character, HollowGateShrineRun } from "../types/character";
import type { HollowGateEventModal } from "./hollow-gate-tile";
import { startHollowGateCombat, type HollowGateCombatKind, type HollowGateServerFight } from "./hollow-gate-combat-api";
import { reportHollowGateRunError, isHollowGateRunExpiredMessage } from "./hollow-gate-server";
import { hollowGateCompanion } from "./pet";

type Fight = NonNullable<HollowGateShrineRun["activeCombat"]>;
export type HollowGateBattleOptions = {
    isBoss?: boolean;
    isAmbush?: boolean;
    isBeast?: boolean;
    isElite?: boolean;
    nodeId?: string;
    forceMode?: "pve" | "pet";
    resume?: Fight;
};

type Context = {
    run: HollowGateShrineRun;
    character: Character;
    signal: AbortSignal;
    isCurrent: () => boolean;
    slot: { current: AbortController | null };
    setBusy: (value: boolean) => void;
    setEvent: (event: HollowGateEventModal) => void;
    open: (fight: Fight, session?: HollowGateServerFight["session"]) => void;
    expired: () => void;
    presentation?: () => Promise<typeof import("./hollow-gate-presentation")>;
};

export function sameGateEncounter(a: Fight | undefined, b: Fight | undefined) {
    return a === b || !!a && !!b && a.runId === b.runId && a.nodeId === b.nodeId
        && a.kind === b.kind && a.floor === b.floor && (a.mode ?? "pve") === (b.mode ?? "pve");
}

/** The initial choice, a reconnect and a retry own the same room. A failed
 * load leaves a retry on the shrine since a sealed fight prevents movement. */
export async function openHollowGateEncounter(ctx: Context, opts: HollowGateBattleOptions) {
    const { run, character, slot } = ctx;
    const { floor, runToken: token } = run;
    const active = opts.resume;
    if (!token || slot.current || ctx.signal.aborted || !ctx.isCurrent() || !sameGateEncounter(active, run.activeCombat)) return;
    const kind: HollowGateCombatKind = active?.kind ?? (opts.isBoss ? "boss" : opts.isAmbush ? "ambush" : opts.isBeast ? "beast" : opts.isElite ? "elite" : "battle");
    const nodeId = active?.nodeId ?? opts.nodeId ?? `floor:${floor}:ambush:threat-${run.playerX}-${run.playerY}-${run.tiles.filter(tile => tile.resolved).length}`;
    const controller = slot.current = new AbortController();
    const signal = AbortSignal.any([ctx.signal, controller.signal]);
    const current = () => !signal.aborted && ctx.isCurrent();
    let chosen = false;
    const choose = (next: HollowGateBattleOptions) => {
        if (chosen || slot.current || !current()) return;
        chosen = true;
        ctx.setEvent(null);
        void openHollowGateEncounter(ctx, next);
    };

    ctx.setBusy(true);
    try {
        const lead = !active && !opts.forceMode && !run.wanderers?.some(n => n.nodeId === nodeId)
            ? hollowGateCompanion(character) : null;
        if (lead?.reason === null) {
            const view = await (ctx.presentation?.() ?? import("./hollow-gate-presentation"));
            if (!current()) return;
            const patrol = run.wanderers?.[0];
            const hound = view.hollowGateEncounterPresentation(floor, kind, patrol?.pursuit === "tide", patrol?.device?.region, run.variant?.id);
            ctx.setEvent({
                title: hound.name, image: hound.image,
                body: `${hound.name} blocks the way.\n\nIts spectral chakra gathers into ${hound.signature}.\n\nPet combat is a Pet Colosseum duel led by ${lead.pet.name}: 1v1, 2v2 or 3v3 at random, with partners from your ready carried pets. A pet defeat costs 33% of maximum HP, stopping at 1 HP, and leaves the encounter unresolved.`,
                kind: opts.isBoss ? "boss" : "pet_battle",
                choices: [
                    { label: "Fight as shinobi", tone: "primary", onSelect: () => choose({ ...opts, forceMode: "pve" }) },
                    { label: `Send ${lead.pet.name}`, tone: "safe", onSelect: () => choose({ ...opts, forceMode: "pet" }) },
                ],
            });
            return;
        }
        const mode = active?.mode ?? opts.forceMode ?? "pve";
        const started = await startHollowGateCombat({ playerName: character.name, token, floor, nodeId, kind, mode }, signal);
        if (current()) ctx.open({ runId: started.runId, nodeId, floor, kind, mode }, started.session);
    } catch (error) {
        if (!current()) return;
        const message = error instanceof Error ? error.message : "";
        if (isHollowGateRunExpiredMessage(message)) {
            reportHollowGateRunError(error, message, ctx.expired);
            return;
        }
        ctx.setEvent({
            title: "Encounter interrupted", kind: "battle",
            body: error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError")
                ? "The shrine lost contact. Retry to reopen this encounter."
                : message || "The shrine could not open this encounter.",
            choices: [{ label: "Retry encounter", tone: "primary", onSelect: () => choose(opts) }],
        });
    } finally {
        if (slot.current === controller) {
            slot.current = null;
            ctx.setBusy(false);
        }
    }
}
