import { COMBAT_MAX_ROUNDS } from '../../../shared/combat-limits';
import { hollowGateShinobiRoundLimit } from '../../../shared/hollow-gate-round-limit';
import {
    fetchSoloPveState,
    submitSoloPveActionWithRetry,
    type SoloPveActionInput,
    type SoloPveSession,
} from "./solo-pve-api";
import type {
    ServerArenaAction,
    ServerArenaActionResponse,
    ServerArenaActor,
    ServerArenaBeat,
    ServerArenaHitEvent,
    ServerArenaMovementEvent,
    ServerArenaSession,
    ServerArenaTransport,
    ServerArenaVfxEvent,
} from "./server-arena-runtime";
import { diffCombatVitals } from "./combat-presentation";

const SOLO_ARENA_TURN_MS = 75_000;

function fighterActor(id: "player" | "enemy", session: SoloPveSession): ServerArenaActor {
    const fighter = session[id];
    const isPlayer = id === "player";
    return {
        id,
        side: isPlayer ? "squad" : "enemy",
        name: fighter.name,
        ownerSlug: isPlayer ? session.ownerSlug : null,
        ai: !isPlayer,
        hp: fighter.hp,
        unlimitedHealth: fighter.unlimitedHealth,
        damageReceived: fighter.damageReceived,
        maxHp: fighter.maxHp,
        chakra: fighter.chakra,
        maxChakra: fighter.maxChakra,
        stamina: fighter.stamina,
        maxStamina: fighter.maxStamina,
        shield: fighter.shield,
        statuses: fighter.statuses,
        pos: fighter.pos,
        character: fighter.character,
        ...(isPlayer ? {
            itemCharges: session.itemCharges,
            itemsUsed: session.itemsUsed,
            cooldowns: session.cooldowns.player,
        } : { cooldowns: session.cooldowns.enemy }),
    };
}

function companionActor(session: SoloPveSession, id: "companion" | "enemyCompanion"): ServerArenaActor | null {
    const companion = session[id];
    if (!companion) return null;
    return {
        id,
        side: id === "companion" ? "squad" : "enemy",
        name: companion.name,
        ownerSlug: id === "companion" ? session.ownerSlug : null,
        ai: true,
        hp: companion.hp,
        maxHp: companion.maxHp,
        chakra: companion.chakra,
        maxChakra: companion.maxChakra,
        stamina: companion.stamina,
        maxStamina: companion.maxStamina,
        shield: companion.shield,
        statuses: companion.statuses,
        pos: companion.pos,
        character: {
            ...companion.character,
            companion: true,
            visual: companion.petId,
            companionRoundsLeft: companion.roundsLeft,
        },
        cooldowns: companion.cooldowns,
    };
}

/**
 * Flatten the session's combat events into a flat, seq-tagged VFX stream.
 *
 * A plate's `target` is already an actor id in the projected session ("player" /
 * "enemy" / "companion" — see fighterActor/companionActor above), so the screen
 * can anchor a fighter-targeted plate by looking that actor up directly. Plates
 * that anchor to the board instead carry `tiles`.
 */
export function soloPveVfxStream(session: SoloPveSession): ServerArenaVfxEvent[] {
    return (session.events ?? []).flatMap((event) =>
        (event.vfx ?? []).map((plate) => ({
            seq: event.seq,
            key: plate.key,
            target: plate.target,
            anchor: plate.anchor,
            ...(plate.tiles ? { tiles: plate.tiles } : {}),
            ...(plate.persistent ? { persistent: true } : {}),
        })),
    );
}

/**
 * Preserve each authoritative tile relocation in event order. The final Solo
 * session contains only each fighter's latest position, but one AI turn can
 * contain several adjacent Move actions. The Arena screen replays this trail
 * cosmetically while continuing to use the final snapshot for combat authority.
 */
export function soloPveMovementStream(session: SoloPveSession): ServerArenaMovementEvent[] {
    const roles = ["player", "enemy", "companion", "enemyCompanion"] as const;
    return (session.events ?? []).flatMap((event) => roles.flatMap((role) => {
        const before = event.before?.[role];
        const after = event.after?.[role];
        if (!before || !after || before.pos === after.pos) return [];
        return [{ seq: event.seq, actorId: role, from: before.pos, to: after.pos }];
    }));
}

/**
 * Project each resolved event into a presentation beat: who acted, on whom,
 * what every fighter's vitals did (from the event's own before/after snapshots,
 * so a hit and the enemy's reply stay separate numbers), who went down, and
 * where everyone stood afterwards. The screen sequences these on one timeline.
 * Cosmetic only — the final session snapshot remains the sole authority.
 */
export function soloPveBeatStream(session: SoloPveSession): ServerArenaBeat[] {
    const roles = ["player", "enemy", "companion", "enemyCompanion"] as const;
    return (session.events ?? []).map((event) => {
        const positions: Record<string, number> = {};
        const maxHp: Record<string, number> = {};
        const hits: ServerArenaHitEvent[] = [];
        const downed: string[] = [];
        for (const role of roles) {
            const before = event.before?.[role];
            const after = event.after?.[role];
            if (after && typeof after.pos === "number") positions[role] = after.pos;
            if (after && typeof after.maxHp === "number") maxHp[role] = after.maxHp;
            hits.push(...diffCombatVitals(role, before, after));
            if (before && after && Number(before.hp) > 0 && Number(after.hp) <= 0) downed.push(role);
        }
        // A killing blow's HP delta is clamped at the remaining HP. The engine's
        // own floating-number feed (session.fx, the numbers the log prints)
        // carries the true amount for the newest action, so the final blow reads
        // "−1075", not the "−435" that happened to be left. Only that one case
        // is taken from the feed: it is replaced wholesale per action, so an
        // older action's numbers could still be sitting on the session.
        if (event.kind !== 'system' && event.seq === session.eventSeq) {
            for (const hit of hits) {
                if (hit.kind !== "damage" || !downed.includes(hit.target)) continue;
                const true_ = (session.fx ?? [])
                    .filter((fx) => fx.target === hit.target && fx.kind === "damage")
                    .reduce((sum, fx) => sum + Math.max(0, Math.round(Number(fx.amount) || 0)), 0);
                if (true_ > hit.amount) hit.amount = true_;
            }
        }
        const target = event.target === "player" || event.target === "enemy" || event.target === "companion" || event.target === "enemyCompanion" ? event.target : null;
        return {
            seq: event.seq,
            actorId: event.actor,
            targetId: target,
            action: String(event.action),
            movement: event.action === "move" || event.action === "companionMove",
            positions,
            maxHp,
            hits,
            downed,
        };
    });
}

export function soloPveSessionForArena(session: SoloPveSession): ServerArenaSession {
    const companion=companionActor(session,'companion'),enemyCompanion=companionActor(session,'enemyCompanion');
    const roundLimit = hollowGateShinobiRoundLimit(session);
    const soloRoundLimit = session.encounter.kind === 'weekly-boss' ? undefined : roundLimit ?? COMBAT_MAX_ROUNDS;
    // The engine advances its counter before settling a timeout. Old logs
    // also contain a heading for that unplayed round.
    const timedOut = session.status === 'done' && session.terminalReason === 'round-limit'
        && soloRoundLimit !== undefined && session.round > soloRoundLimit;
    const locationLabel = session.encounter.metadata?.locationLabel;
    return {
        sessionId: session.sessionId,
        ...(typeof locationLabel === "string" && locationLabel ? { locationLabel } : {}),
        hollowGateTelegraph: session.hollowGateTelegraph,
        hollowGateRoundLimit: roundLimit,
        soloRoundLimit,
        ...(session.bossForms ? { bossForms: session.bossForms } : {}),
        ...(session.bossHold ? { bossHold: session.bossHold } : {}),
        ...(session.expedition ? { expedition: session.expedition } : {}),
        terminalReason: session.terminalReason,
        runtimeVersion: session.version,
        map: { width: 12, height: 10, biome: session.environment.biome, blockedTiles: session.environment.blockedTiles },
        actors: [fighterActor("player", session), ...(companion?[companion]:[]), fighterActor("enemy", session), ...(enemyCompanion?[enemyCompanion]:[])],
        turnQueue: [session.activeSide],
        activeIndex: 0,
        round: timedOut ? soloRoundLimit : session.round,
        activeAp: session.ap[session.activeSide],
        actionsThisTurn: session.actionsThisTurn,
        status: session.status,
        winner: session.winner === "player" ? "squad" : session.winner,
        log: timedOut ? session.log.filter(line => line !== `--- Round ${session.round} ---`) : session.log,
        // The diagnostic runtime is loaded with the combat screen, not boot.
        debugSource: { sessionId: session.sessionId, eventSeq: session.eventSeq, events: session.events, status: session.status, outcome: session.outcome, terminalReason: session.terminalReason, hollowGateRoundLimit: roundLimit,
            player: { name: session.player.name }, enemy: { name: session.enemy.name, character: { level: session.enemy.character.level } } },
        groundEffects: session.groundEffects.map((effect) => ({ ...effect, owner: effect.owner })),
        weather: {
            positiveElement: session.environment.weatherPositiveElement,
            negativeElement: session.environment.weatherNegativeElement,
        },
        companionUsed: !!session.companionUsage,
        // The engine authors a VFX plate per combat event. Carry the session's
        // rolling event window through, each plate tagged with its event's seq,
        // so the screen can play exactly the ones it has not shown yet — a single
        // submitted action commonly yields several events (the player's action,
        // then the enemy's whole multi-action turn).
        vfx: soloPveVfxStream(session),
        vfxSeq: session.eventSeq,
        movements: soloPveMovementStream(session),
        movementSeq: session.eventSeq,
        beats: soloPveBeatStream(session),
        beatSeq: session.eventSeq,
        ...(session.pendingCompanion ? {
            pendingCompanion: {
                petId: session.pendingCompanion.petId,
                name: session.pendingCompanion.name,
                hp: session.pendingCompanion.hp,
                damage: session.pendingCompanion.damage,
                summonApCost: session.pendingCompanion.summonApCost,
            },
        } : {}),
    };
}

function soloAction(action: ServerArenaAction): SoloPveActionInput {
    switch (action.type) {
        case "attack": return action.targetId==='enemyCompanion'?{type:'basicAttack',target:'enemyCompanion'}:{type:'basicAttack'};
        case "heal": return { type: "basicHeal" };
        case "move": return action;
        case "jutsu": return { type: "jutsu", jutsuId: action.jutsuId, ...(action.tile !== undefined ? { tile: action.tile } : {}) };
        case "weapon": return { type: "weapon", itemId: action.itemId ?? "" };
        case "item": return { type: "item", itemId: action.itemId ?? "" };
        case "clear": return { type: "clear" };
        case "cleanse": return action;
        case "summon": return action;
        case "flee": return action;
        case "wait": return action;
    }
}

async function submitWithStableRetry(params: {
    sessionId: string;
    playerName: string;
    current: ServerArenaSession;
    action: SoloPveActionInput;
}): Promise<ServerArenaActionResponse> {
    const moveToken = crypto.randomUUID();
    const response = await submitSoloPveActionWithRetry({
        sessionId: params.sessionId,
        playerName: params.playerName,
        expectedVersion: Number(params.current.runtimeVersion ?? 0),
        moveToken,
        action: params.action,
    });
    if (!response.session) throw new Error(response.error ?? response.reason ?? "The combat server returned no session state.");
    return {
        applied: response.applied === true,
        reason: response.reason ?? response.error,
        session: soloPveSessionForArena(response.session),
    };
}

export const soloPveArenaTransport: ServerArenaTransport = {
    turnTimeoutMs: SOLO_ARENA_TURN_MS,
    fetchState: async (sessionId, playerName) => soloPveSessionForArena(await fetchSoloPveState(sessionId, playerName)),
    submitAction: (sessionId, playerName, current, action) => submitWithStableRetry({ sessionId, playerName, current, action: soloAction(action) }),
};
