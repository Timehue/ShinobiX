import { HOLLOW_GATE_DEPTH } from "../../../shared/hollow-gate-contract";
/*
 * Hollow Gate tile resolution — drained verbatim out of App.tsx.
 *
 * This was a 654-line function declared inside the App component, and it alone held
 * App.tsx hard against its line-budget ratchet, blocking unrelated fixes from landing.
 *
 * Everything it used to close over arrives through `ctx`. Tile server calls
 * return their promise so the movement queue can finish a tile before opening a
 * threat ambush on that same step. Changes here affect rewards, hazards and death.
 *
 * Server event routes own all rewards, traps, and run-state consequences.
 */
import { hollowGateFlavorFor } from "../data/hollow-gate-flavor";
import { befriendHollowGatePetServer } from "./hollow-gate-locked-door-api";
import { deepFoe } from "../../../shared/deep-shrine";
import { questRift, riftCast } from '../../../shared/rift-guardians';
import { hollowGateFloorProfile, hollowGateRiftFloorProfile } from "./hollow-gate-presentation";
import { hollowGateAugmentEffects } from "./hollow-gate-server";
import { hollowGateRunSummary } from "./hollow-gate-summary";
import { hollowGateRunMaxFloor } from "./hollow-gate-variant";
import { requireServerSettlement } from "./server-settlement-gate";
import { openHollowGateDescent } from './hollow-gate-descent';
import { activeCarriedPets, maxPets } from "./entitlements";
import { hollowGateRewardLines, resolveHollowGateServerEvent } from "./hollow-gate-event-api";
import { hollowGateWandererFriendly, hollowGateWandererOrigin } from '../../../shared/hollow-gate-wanderers';
import { openHollowGateTraveler, openHollowGateKeeper } from './hollow-gate-wanderer-event';
import type {
    Character,
    HollowGateShrineRun,
    HollowGateTile,
    HollowGateTileKind,
    VersionedCharacterCommit,
} from "../types/character";

/** Modal the shrine raises for a resolved tile. Lived inside App; here so the lib owns it. */
export type HollowGateEventModal = {
    title: string;
    body: string;
    kind: HollowGateTileKind;
    presentation?: "standard" | "boss-victory";
    runSummary?: string;
    image?: string;
    eyebrow?: string;
    pending?: boolean;
    error?: string;
    interactionId?: string;
    onDismiss?: () => void;
    /** `deepStair`: the shrine view opens the deep stair once this modal closes. */
    choices: Array<{ label: string; onSelect: () => void; tone?: "danger" | "safe" | "primary"; deepStair?: boolean }>;
} | null;

/** Hidden-chamber search state for the current run. */
export type HiddenChamberState = {
    searched: boolean;
    relicTaken: boolean;
    nodeId: string;
} | null;

type SetState<T> = (value: T | ((prev: T) => T)) => void;

/**
 * Everything the resolver used to close over as a component. Named to match the
 * identifiers in the moved body exactly, so the body needed no edits.
 */
export interface HollowGateTileCtx {
    /** Nullable: the body's own first line guards `!character` before use. */
    character: Character | null;
    hollowGateRun: HollowGateShrineRun | null;
    setHollowGateRun: SetState<HollowGateShrineRun | null>;
    setHollowGateEvent: SetState<HollowGateEventModal>;
    setHollowGateHiddenChamber: SetState<HiddenChamberState>;
    onVersionedCharacter: VersionedCharacterCommit;

    pushHollowGateLog: (line: string) => void;
    buildHollowGateRunSummary: () => string;
    startHollowGateBattle: (opts: { isBoss?: boolean; isAmbush?: boolean; isBeast?: boolean; isElite?: boolean; nodeId?: string }) => void | Promise<void>;
    leaveHollowGateShrine: (opts?: { death?: boolean }) => void;
    isCurrentRun?: () => boolean;
    onPendingAmbush?: (pending: { nodeId: string; kind: 'battle' | 'ambush' | 'boss' | 'card' }) => void;
}

export function resolveHollowGateTile(
    tile: HollowGateTile,
    x: number,
    y: number,
    ctx: HollowGateTileCtx,
): void | Promise<void> {
    const {
        character, hollowGateRun,
        setHollowGateRun, setHollowGateEvent, setHollowGateHiddenChamber,
        onVersionedCharacter,
        pushHollowGateLog, buildHollowGateRunSummary, startHollowGateBattle,
        leaveHollowGateShrine,
    } = ctx;
    if (!hollowGateRun || !character) return;
    const idx = y * hollowGateRun.width + x;
    const traveler = hollowGateRun.wanderers?.find(n => !n.spent && n.tile === idx && hollowGateWandererFriendly(n));
    if (traveler) { openHollowGateTraveler(traveler, ctx); return; }
    if (hollowGateWandererOrigin(hollowGateRun.wanderers, idx)) return;
    const prison = hollowGateRun.wanderers?.[0]?.pursuit === 'tide';
    const region = hollowGateRun.wanderers?.[0]?.device?.region;
    const rift = questRift(hollowGateRun.variant?.id);
    const floorProfile = rift ? hollowGateRiftFloorProfile(hollowGateRun.floor, hollowGateRunMaxFloor(hollowGateRun), riftCast[rift][3], rift)
        : hollowGateFloorProfile(hollowGateRun.floor, prison, region);
    const flavor = (rift && ({
        battle: floorProfile.houndName + ' blocks the way.', elite: 'Elite ' + floorProfile.houndName + ' turns to face you.',
        boss: riftCast[rift][3] + ' guards the source.', pet_event: floorProfile.petTrace, empty: floorProfile.atmosphere,
        story: floorProfile.storyTitle, pet_battle: 'Your companion spots a sentry.', tile_game: 'A sentry steps out of the seal.',
        descend: 'The breach narrows to a passage below.', chest: 'The latch slips open.', shrine: floorProfile.shrineTitle,
    } as Partial<Record<typeof tile.kind, string>>)[tile.kind]) || (region && ({
        battle: deepFoe(region, 'battle').name + ' blocks the passage.',
        elite: deepFoe(region, 'elite').name + ' turns toward you.',
        boss: floorProfile.houndName + ' stands between you and the ledger.',
        tile_game: 'A mark appears in the dust.', pet_battle: 'Your companion senses a sentry ahead.',
        empty: floorProfile.atmosphere, story: floorProfile.storyTitle, pet_event: floorProfile.petTrace,
        chest: 'A latch lifts with a soft click.', descend: 'An ink trail leads down the steps.',
    } as Partial<Record<typeof tile.kind, string>>)[tile.kind]) || (prison && ({
        battle: 'A broken manacle breaks the surface. An escaped spirit follows.',
        elite: 'A masked spirit tears the bars apart and steps into the passage.',
        boss: 'The Ferryman lowers his oar across the landing.',
        pet_battle: 'A spirit surges up through the grating.',
        tile_game: 'A spirit slips through the broken seal.',
        empty: floorProfile.atmosphere, story: floorProfile.storyTitle,
        chest: 'A lacquered box floats against the bars.', pet_event: floorProfile.petTrace,
        descend: 'Water pours down the stairs. A lantern burns below.',
    } as Partial<Record<typeof tile.kind, string>>)[tile.kind]) || hollowGateFlavorFor(tile.kind);
    // Mark resolved immediately so re-entering the tile doesn't fire it again.
    // CRITICAL: this MUST use the functional setHollowGateRun(prev => ...) form
    // and apply only the patch fields you actually want to change. The earlier
    // version of this helper accepted a full HollowGateShrineRun and spread it,
    // which silently overwrote the player's CURRENT position with whatever
    // position was in the closure at the time the deferred resolver ran. That
    // produced the "WASD teleports back" bug — the move took, then a stale
    // setTimeout fired markResolved with closure.hollowGateRun, snapping the
    // player back. Patches now only touch resolved/keys/torch.
    function markResolved(patch?: { keysDelta?: number; setKeys?: number; torchDelta?: number; setTorch?: number; setThreat?: number; secondWindArmed?: boolean }) {
        setHollowGateRun(prev => {
            if (!prev) return prev;
            const tiles = prev.tiles.slice();
            if (tiles[idx]) tiles[idx] = { ...tiles[idx], resolved: true };
            const keys = patch?.setKeys != null
                ? patch.setKeys
                : prev.keys + (patch?.keysDelta ?? 0);
            const torchRaw = patch?.setTorch != null
                ? patch.setTorch
                : prev.torch + (patch?.torchDelta ?? 0);
            return {
                ...prev,
                keys,
                torch: Math.max(0, Math.min(10, torchRaw)),
                ...(patch?.setThreat != null ? { threat: patch.setThreat } : {}),
                ...(patch?.secondWindArmed != null ? { secondWindArmed: patch.secondWindArmed } : {}),
                tiles,
            };
        });
    }
    // The event is resolved even when a newer save was adopted first and this
    // commit is refused as stale (the coordinator then reads the stored save
    // back), so the tile is always marked resolved: returning left it live to
    // fire again. A refused reply's run counters can be older than ones a later
    // tile event already set (each reply carries the whole stored run state),
    // so only an accepted reply sets them.
    function adoptServerEvent(result: Awaited<ReturnType<typeof resolveHollowGateServerEvent>>): boolean {
        const current = !result.character || onVersionedCharacter(result.character, result._saveVersion);
        if (current && result.runState) {
            markResolved({
                setKeys: result.runState.keys,
                setTorch: result.runState.torch,
                setThreat: result.runState.threat,
                secondWindArmed: result.runState.secondWindArmed,
            });
        } else {
            markResolved();
        }
        return current;
    }
    function showTrap(result: Awaited<ReturnType<typeof resolveHollowGateServerEvent>>, locked = false) {
        const lead = locked ? "A cursed seal lashes out from behind the door." : flavor;
        const title = result.ended ? (locked ? "Cursed Trap Door" : "You Have Fallen")
            : result.revived ? "Second Wind" : locked ? "Trap Door" : "Ancient Seal Trap";
        const message = result.ended ? "The trap defeats you, ending your run. You are taken to the village hospital."
            : result.revived ? "Second Wind restores half your HP after the killing blow."
            : result.alreadyReported ? "This trap has already been triggered."
            : `You take ${result.damage} HP damage (33% of max).`;
        pushHollowGateLog(`${lead} ${message}`);
        const report = result.ended ? "\n\nFLOOR SUMMARY\n" + hollowGateRunSummary(character, hollowGateRun, idx) : "";
        setHollowGateEvent({
            title, kind: "trap", body: `${lead}\n\n${message}${report}`,
            choices: [{
                label: result.ended ? "Leave shrine" : "Press on", tone: result.ended ? "danger" : "primary",
                onSelect: () => {
                    setHollowGateEvent(null);
                    if (result.ended) leaveHollowGateShrine({ death: true });
                },
            }],
        });
    }
    switch (tile.kind) {
        case "empty": {
            pushHollowGateLog(flavor);
            markResolved();
            return;
        }
        case "battle": {
            pushHollowGateLog(flavor);
            void startHollowGateBattle({ nodeId: `floor:${hollowGateRun.floor}:tile:${idx}` });
            return;
        }
        case "elite": {
            pushHollowGateLog(`[Elite] ${flavor}`);
            void startHollowGateBattle({ isElite: true, nodeId: `floor:${hollowGateRun.floor}:tile:${idx}` });
            return;
        }
        case "tile_game": {
            // Compatibility migration for runs saved before Tile Showdown was
            // retired. Do not resolve the old tile up front: convert it into the
            // same sealed Hollow Hound choice as every current combat node.
            pushHollowGateLog(flavor);
            void startHollowGateBattle({ nodeId: `floor:${hollowGateRun.floor}:tile:${idx}` });
            return;
        }
        case "pet_battle": {
            pushHollowGateLog(flavor);
            void startHollowGateBattle({ isBeast: true, nodeId: `floor:${hollowGateRun.floor}:tile:${idx}` });
            return;
        }
        case "trap": {
            if (!hollowGateRun.runToken) return;
            return resolveHollowGateServerEvent({
                playerName: character.name,
                token: hollowGateRun.runToken,
                nodeId: `floor:${hollowGateRun.floor}:tile:${idx}`,
                action: "trap",
            }).then((result) => {
                if (!result.ok) return pushHollowGateLog(result.error || "The trap seal did not resolve.");
                adoptServerEvent(result);
                showTrap(result);
            });
        }
        case "chest": {
            if (!hollowGateRun.runToken) return;
            return resolveHollowGateServerEvent({ playerName: character.name, token: hollowGateRun.runToken, nodeId: `floor:${hollowGateRun.floor}:tile:${idx}`, action: "chest" }).then((result) => {
                if (!result.ok) return pushHollowGateLog(result.error || "The chest seal did not resolve.");
                const current = adoptServerEvent(result);
                const lines = hollowGateRewardLines(result.reward);
                if (current && !result.alreadyReported && result.runState) {
                    if (result.runState.keys === hollowGateRun.keys + 1) lines.push("+1 Shrine Key");
                    const torch = Math.min(2, result.runState.torch - hollowGateRun.torch);
                    if (torch > 0) lines.push(`+${torch} Torch`);
                }
                const status = result.alreadyReported ? "Chest already opened" : "Chest opened";
                pushHollowGateLog(`${status}. ${lines.join(", ")}`);
                setHollowGateEvent({
                    title: "Shrine Offering Chest",
                    body: `${flavor}\n\n${result.alreadyReported ? "Previously received\n" : ""}${lines.join("\n")}`,
                    kind: "chest",
                    choices: [{ label: "Continue", onSelect: () => setHollowGateEvent(null), tone: "primary" }],
                });
            });
        }
        case "shard_vein": {
            if (!hollowGateRun.runToken) return;
            return resolveHollowGateServerEvent({ playerName: character.name, token: hollowGateRun.runToken, nodeId: `floor:${hollowGateRun.floor}:tile:${idx}`, action: "shard-vein" }).then((result) => {
                if (!result.ok) return pushHollowGateLog(result.error || "The shard vein did not resolve.");
                adoptServerEvent(result);
                const gain = Math.max(0, Math.floor(result.reward?.currencies?.hollowShards ?? 0));
                pushHollowGateLog(`${flavor} You pry ${gain} Hollow Shards loose.`);
            });
        }
        case "pet_event": {
            // Flavor only — pet pawprints are atmosphere, not a reward source.
            // Real pet encounters are gated behind sealed doors (the "secret room"
            // reward path) where the rare/legendary/mythic rolls live.
            const pet = character.pets.find(p => p.id === character.activePetId);
            pushHollowGateLog(flavor);
            setHollowGateEvent({
                title: "Glowing Pawprints",
                body: pet
                    ? `${floorProfile.petTrace}\n\n${pet.name} sniffs the air, then the trail fades into the dark.`
                    : `${floorProfile.petTrace}\n\nThe trail fades into the dark.`,
                kind: "pet_event",
                choices: [{ label: "Onward", onSelect: () => setHollowGateEvent(null), tone: "primary" }],
            });
            markResolved();
            return;
        }
        case "shrine": {
            const nodeId = `floor:${hollowGateRun.floor}:tile:${idx}`;
            if (!hollowGateRun.runToken) return;
            return resolveHollowGateServerEvent({
                playerName: character.name,
                token: hollowGateRun.runToken,
                nodeId,
                action: "shrine",
            }).then((result) => {
                if (!result.ok) return pushHollowGateLog(result.error || "The shrine seal did not answer.");
                adoptServerEvent(result);
                pushHollowGateLog(`${floorProfile.shrineTitle}: ${floorProfile.shrineRite} The Torch of Reiki flares to full.`);
                setHollowGateHiddenChamber({ searched: false, relicTaken: false, nodeId });
            });
        }
        case "story": {
            // Flavor only — story tiles teach you about the shrine. No rewards
            // (rewards come from chests, secret doors, and the Alpha Hound).
            pushHollowGateLog(flavor);
            setHollowGateEvent({
                title: floorProfile.storyTitle,
                body: rift ? floorProfile.storyEcho : `${floorProfile.storyEcho}\n\nYou study the engraving. The shrine watches.`,
                kind: "story",
                choices: [{ label: "Move on", onSelect: () => setHollowGateEvent(null), tone: "primary" }],
            });
            markResolved();
            return;
        }
        case "boss": {
            pushHollowGateLog(flavor);
            void startHollowGateBattle({ isBoss: true, nodeId: `floor:${hollowGateRun.floor}:tile:${idx}` });
            // Do NOT mark resolved here — boss tile is resolved on victory by the battle complete handler.
            return;
        }
        case "descend": {
            pushHollowGateLog(flavor);
            if (hollowGateRun.floor >= hollowGateRunMaxFloor(hollowGateRun)) markResolved();
            openHollowGateDescent(ctx, flavor);
            return;
        }
        case "npc": {
            pushHollowGateLog(flavor);
            openHollowGateKeeper(idx, flavor, ctx);
            return;
        }
        case "exit": {
            // The Exit tile is the LEAVE tile — the only voluntary way out of
            // the shrine. Stepping on it ends the run and returns to worldMap.
            // The run carries the event shape. Its next price comes from the current listing.
            pushHollowGateLog(flavor);
            const { variant } = hollowGateRun;
            const entryCost = variant && typeof variant === "object" && "keyCost" in variant ? variant.keyCost : undefined;
            const terms = entryCost === 0 ? "Your entry listing said this event uses no Hollow Gate Key. "
                : entryCost === 1 ? "At the same price, you’ll need another Hollow Gate Key to return. " : "";
            const reentry = rift ? "Quest entry uses no Hollow Gate Key."
                : !variant ? "You'll need another Hollow Gate Key to return."
                : terms + "Check the event listing for the current entry cost.";
            // The stair below floor five requires a sealed guardian victory.
            // That victory still counts once the new floor replaces the old board.
            const descended = !hollowGateRun.variant && hollowGateRun.floor > HOLLOW_GATE_DEPTH
                && (hollowGateRun.depthCap ?? 0) >= hollowGateRun.floor;
            const noRetreat = hollowGateAugmentEffects(hollowGateRun).noRetreat && !descended
                && !hollowGateRun.completed && !hollowGateRun.tiles.some(t => t.kind === "boss" && t.resolved);
            setHollowGateEvent({
                title: noRetreat ? "The Gate Holds You" : rift ? "Leave the Rift" : "Leave the Hollow Gate",
                body: noRetreat
                    ? `${flavor}\n\nBerserker's Gamble seals this exit until you defeat a guardian.`
                    : `${flavor}\n\nThe broken torii on this tile opens back to the world map.\n\nFLOOR SUMMARY\n${buildHollowGateRunSummary()}\n\nLeaving ends this run. ${reentry}`,
                kind: "exit",
                choices: noRetreat
                    ? [{ label: "Press on", tone: "primary", onSelect: () => setHollowGateEvent(null) }]
                    : [
                        {
                            label: rift ? "Leave the Rift" : "Leave shrine",
                            tone: "danger",
                            onSelect: () => {
                                setHollowGateEvent(null);
                                leaveHollowGateShrine();
                            },
                        },
                        { label: "Step back", onSelect: () => setHollowGateEvent(null) },
                    ],
            });
            // Don't mark resolved — players can step back and approach later
            // (the tile still works on re-entry).
            return;
        }
        case "locked": {
            if (hollowGateRun.keys > 0) {
                const serverRunToken = hollowGateRun.runToken;
                if (!serverRunToken) {
                    pushHollowGateLog("This legacy run has no server seal. Leave and begin a new run before opening locked doors.");
                    return;
                }
                return (async () => {
                    const eventResult = await resolveHollowGateServerEvent({
                        playerName: character.name,
                        token: serverRunToken,
                        nodeId: `floor:${hollowGateRun.floor}:tile:${idx}`,
                        action: "locked-door",
                    });
                    const result = eventResult.lockedResult;
                    if (!eventResult.ok || !result) {
                        pushHollowGateLog("The door result could not be confirmed. Check your remaining Shrine Keys before trying again.");
                        return;
                    }
                    adoptServerEvent(eventResult);
                    pushHollowGateLog(eventResult.alreadyReported ? "The door was already opened." : `${flavor} You spend a Shrine Key to open it.`);
                    if (result.outcome === "chest") {
                        const lines = hollowGateRewardLines(eventResult.reward);
                        pushHollowGateLog(`Ancient Chest opened. ${lines.join(", ")}.`);
                        setHollowGateEvent({ title: "Ancient Chest", body: `Behind the chains, an ancient chest creaks open.\n\n${lines.join("\n")}`, kind: "chest", choices: [{ label: "Continue", onSelect: () => setHollowGateEvent(null), tone: "primary" }] });
                        return;
                    }
                    if (result.outcome === "trap") return showTrap(eventResult, true);
                    const encounter = result.pet;
                    const petToken = result.petToken;
                    // Current doors award a chest or a trap. Old receipts can
                    // still include a pet token that cannot be claimed again.
                    if (eventResult.alreadyReported || !encounter || !petToken) {
                        setHollowGateEvent({ title: "Empty Chamber", body: "A presence stirs, then fades away.", kind: "locked", choices: [{ label: "Continue", onSelect: () => setHollowGateEvent(null), tone: "primary" }] });
                        return;
                    }
                    const rarity = result.rarity ?? encounter.rarity;
                    pushHollowGateLog(`A ${rarity} pet emerges from behind the sealed door: ${encounter.name}.`);
                    const interactionId = `companion:${petToken}`;
                    let pending = false;
                    const current = () => ctx.isCurrentRun?.() !== false;
                    const leave = () => {
                        if (pending || !current()) return;
                        setHollowGateEvent(previous => previous?.interactionId === interactionId ? null : previous);
                    };
                    const befriend = async () => {
                        if (pending || !current() || !requireServerSettlement("hollowGatePetBefriend")) return;
                        pending = true;
                        setHollowGateEvent(previous => previous?.interactionId === interactionId
                            ? { ...previous, pending: true, error: undefined } : previous);
                        const befriended = await befriendHollowGatePetServer(character.name, petToken);
                        pending = false;
                        if (!current()) return;
                        if (!befriended.character) {
                            setHollowGateEvent(previous => previous?.interactionId === interactionId
                                ? { ...previous, pending: false, error: befriended.error } : previous);
                            return;
                        }
                        // A newer local save can already include this grant.
                        onVersionedCharacter(befriended.character, befriended.saveVersion);
                        pushHollowGateLog(befriended.destination === null ? `You already befriended ${encounter.name}.`
                            : `${encounter.name} joined you!${befriended.trait ? ` Trait: ${befriended.trait}.` : ""}${befriended.destination === "sanctuary" ? " Your carried roster was full, so the companion is resting in the Sanctuary." : ""}`);
                        leave();
                    };
                    setHollowGateEvent({
                        interactionId,
                        onDismiss: leave,
                        title: `${String(rarity).charAt(0).toUpperCase() + String(rarity).slice(1)} Pet Encounter`,
                        body: `Behind the chains, a ${rarity} spirit-bound creature studies you.\n\n${encounter.name}, Lv. ${encounter.level}\nHP ${encounter.hp} | ATK ${encounter.attack} | DEF ${encounter.defense} | SPD ${encounter.speed}\n\nBefriend it? (Carried ${activeCarriedPets(character).length}/${maxPets(character)}; overflow rests in the Sanctuary)`,
                        kind: "pet_event",
                        choices: [{ label: `Befriend ${encounter.name}`, tone: "primary", onSelect: befriend },
                            { label: "Leave it", onSelect: leave }],
                    });
                })();
            } else {
                pushHollowGateLog(`${flavor} Without a Shrine Key, the door will not open.`);
                setHollowGateEvent({
                    title: "Sealed Door",
                    body: `${flavor}\n\nYou need a Shrine Key to open this door.`,
                    kind: "locked",
                    choices: [{ label: "Step back", onSelect: () => setHollowGateEvent(null) }],
                });
                // Don't mark resolved — player can try again with a key later.
            }
            return;
        }
    }
}
