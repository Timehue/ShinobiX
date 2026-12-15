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
    function adoptServerEvent(result: Awaited<ReturnType<typeof resolveHollowGateServerEvent>>): void {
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
                const damage = Math.max(0, Math.floor(result.damage ?? 0));
                if (result.revived) {
                    pushHollowGateLog(`${flavor} The trap's killing blow lands, and then Second Wind restores half your HP.`);
                    setHollowGateEvent({ title: "Second Wind", body: "The stored Hollow Shards burst into violet flame and restore half your HP.", kind: "trap", choices: [{ label: "Press on", tone: "primary", onSelect: () => setHollowGateEvent(null) }] });
                } else if (result.ended) {
                    pushHollowGateLog(`${flavor} The seals tear ${damage} HP from you. You collapse, ending the run.`);
                    setHollowGateEvent({
                        title: "You Have Fallen",
                        body: `${flavor}\n\nThe trap defeats you, ending your run. You are taken to the village hospital.\n\nRUN SUMMARY\n${buildHollowGateRunSummary()}`,
                        kind: "trap",
                        choices: [{ label: "Leave shrine", tone: "danger", onSelect: () => { setHollowGateEvent(null); leaveHollowGateShrine({ death: true }); } }],
                    });
                } else {
                    pushHollowGateLog(`${flavor} The seals tear ${damage} HP from you (33% of max).`);
                    setHollowGateEvent({ title: "Ancient Seal Trap", body: `${flavor}\n\nYou take ${damage} HP damage (33% of max).`, kind: "trap", choices: [{ label: "Press on", onSelect: () => setHollowGateEvent(null), tone: "primary" }] });
                }
            });
        }
        case "chest": {
            if (!hollowGateRun.runToken) return;
            return resolveHollowGateServerEvent({ playerName: character.name, token: hollowGateRun.runToken, nodeId: `floor:${hollowGateRun.floor}:tile:${idx}`, action: "chest" }).then((result) => {
                if (!result.ok) return pushHollowGateLog(result.error || "The chest seal did not resolve.");
                adoptServerEvent(result);
                const lines = hollowGateRewardLines(result.reward);
                const gainedKey = (result.runState?.keys ?? hollowGateRun.keys) > hollowGateRun.keys;
                pushHollowGateLog(`Chest opened. ${lines.join(", ")}${gainedKey ? ", +1 Shrine Key" : ""}, +2 Torch.`);
                setHollowGateEvent({
                    title: "Shrine Offering Chest",
                    body: `${flavor}\n\n${lines.join("\n")}${gainedKey ? "\n+1 Shrine Key" : ""}`,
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
            // Only the standard shrine consumes another key on re-entry.
            pushHollowGateLog(flavor);
            // Berserker's Gamble ("no retreat") seals the Leave tile for the run (HG-only).
            const noRetreat = hollowGateAugmentEffects(hollowGateRun).noRetreat;
            setHollowGateEvent({
                title: noRetreat ? "The Gate Holds You" : rift ? "Leave the Rift" : "Leave the Hollow Gate",
                body: noRetreat
                    ? `${flavor}\n\nBerserker's Gamble binds you, so the torii will not let you back out. Clear the Hollow Gate or fall.`
                    : `${flavor}\n\nThe broken torii on this tile opens back to the world map.\n\nRUN SUMMARY\n${buildHollowGateRunSummary()}\n\nLeaving ends this run. ${rift ? "Your progress on this dive will be lost. Quest entry uses no Hollow Gate Key." : "You lose your progress, and you'll need another Hollow Gate Key to return."}`,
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
                pushHollowGateLog(`${flavor} You spend a Shrine Key to open it.`);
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
                    if (result.outcome === "chest") {
                        const lines = hollowGateRewardLines(eventResult.reward);
                        pushHollowGateLog(`Ancient Chest opened. ${lines.join(", ")}.`);
                        setHollowGateEvent({ title: "Ancient Chest", body: `Behind the chains, an ancient chest creaks open.\n\n${lines.join("\n")}`, kind: "chest", choices: [{ label: "Continue", onSelect: () => setHollowGateEvent(null), tone: "primary" }] });
                        return;
                    }
                    if (result.outcome === "trap") {
                        const damage = Math.max(0, Math.floor(eventResult.damage ?? 0));
                        pushHollowGateLog(`Trap behind the door! You take ${damage} HP damage.`);
                        setHollowGateEvent({ title: eventResult.ended ? "Cursed Trap Door" : eventResult.revived ? "Second Wind" : "Trap Door", body: eventResult.ended ? "The trap drains the last of your HP, ending your run. You are taken to the village hospital." : eventResult.revived ? "The cursed seal lands a killing blow, but Second Wind restores half your HP." : `Behind the chains, a cursed seal lashes out.\n\nYou take ${damage} HP damage.`, kind: "trap", choices: [{ label: eventResult.ended ? "Leave shrine" : "Press on", tone: "danger", onSelect: () => { setHollowGateEvent(null); if (eventResult.ended) leaveHollowGateShrine({ death: true }); } }] });
                        return;
                    }
                    const encounter = result.pet;
                    const petToken = result.petToken;
                    if (!encounter || !petToken) {
                        setHollowGateEvent({ title: "Empty Chamber", body: "A presence stirs, then fades away.", kind: "locked", choices: [{ label: "Continue", onSelect: () => setHollowGateEvent(null), tone: "primary" }] });
                        return;
                    }
                    const rarity = result.rarity ?? encounter.rarity;
                    pushHollowGateLog(`A ${rarity} pet emerges from behind the sealed door: ${encounter.name}.`);
                    setHollowGateEvent({
                        title: `${String(rarity).charAt(0).toUpperCase() + String(rarity).slice(1)} Pet Encounter`,
                        body: `Behind the chains, a ${rarity} spirit-bound creature studies you.\n\n${encounter.name}, Lv. ${encounter.level}\nHP ${encounter.hp} | ATK ${encounter.attack} | DEF ${encounter.defense} | SPD ${encounter.speed}\n\nBefriend it? (Carried ${activeCarriedPets(character).length}/${maxPets(character)}; overflow rests in the Sanctuary)`,
                        kind: "pet_event",
                        choices: [{ label: `Befriend ${encounter.name}`, tone: "primary", onSelect: () => {
                            if (!requireServerSettlement("hollowGatePetBefriend")) return;
                            void befriendHollowGatePetServer(character.name, petToken).then((befriended) => {
                                if (!befriended.character) return alert(befriended.error || "The pet recruitment could not be confirmed. Check your roster before trying again.");
                                // Befriended even if refused as stale (the coordinator
                                // then reads the stored save back); close the encounter.
                                onVersionedCharacter(befriended.character, befriended.saveVersion);
                                pushHollowGateLog(`${encounter.name} joined you!${befriended.trait ? ` Trait: ${befriended.trait}.` : ""}${befriended.destination === "sanctuary" ? " Your carried roster was full, so the companion is resting in the Sanctuary." : ""}`); setHollowGateEvent(null);
                            });
                        } }, { label: "Leave it", onSelect: () => setHollowGateEvent(null) }],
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
