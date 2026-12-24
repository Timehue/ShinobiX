import { gainXp } from "../lib/character-level-projection";
import { useEffect, useRef, useState } from "react";
import type React from "react";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { CreatorAi } from "../types/creator-ai";
import type { CreatorMission } from "../types/missions";
import type { Screen } from "../types/core";
import { HUNTER_RANKUP, HUNTER_RANK_COLORS, HUNTER_RANK_LABELS, HUNT_MATERIAL_NAMES, HUNT_MIN_RANK, type MissionRank } from "../constants/hunter";
import { FIELD_MISSION_STAT_POINTS } from "../constants/game";
import { dailyStatBudgetLine, missionDropChanceText, missionStatPointText } from "../lib/progression-dials";
import { GameArtIcon } from "../components/GameArtIcon";
import { rewardSummary, statPointNote } from "../lib/currency";
import { ClaimImpactNotice } from "../components/ClaimImpactNotice";
import { boostAmount, getMissionRewardBonus } from "../lib/village-upgrades";
import { dailyHuntsCompleted, hasDailyHuntSlot, dailyHuntCap } from "../lib/character-progress";
import { postClaimMission, applyServerMissionReward, claimReasonMessage, claimHttpFailureMessage } from "../lib/claim-mission";
import { missionClaimActionScope } from "../lib/action-deadline-store";
import { useLiveActionDeadline } from "../lib/use-action-deadline";
import { SharedClockLeaf } from "../components/SharedClockLeaf";
import { commitAuthoritativeMissionClaim } from "../lib/versioned-mission-claim";
import { getActiveAuraSphereBonuses } from "../lib/aura-sphere";
import { starterItems } from "../data/starter-items";
import { builtinHuntMissions } from "../data/missions";
import { beastPortrait, huntMaterialIcon, hunterRankBadge, HUNTER_GUILD_BACKDROP, APEX_CONTRACT_BANNER } from "../data/hunter-art";
import { huntTrailSector } from "../lib/hunt-trail";
import { postWorldHunt, type WorldHuntTrailView } from "../lib/world-hunt-api";
import {
    APEX_FATE_SHARDS,
    APEX_RYO,
    APEX_STAT_POINTS,
    apexBeastForWeek,
    apexClaimedThisWeek,
    canTakeApex,
    isoWeekKey,
} from "../lib/apex-contract";
import "./HunterBoard.apex.css";

import { rankUpHunterServer } from "../lib/hunter-rank-api";
import { countItem } from "../lib/inventory";
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { requestAiFight } from "../lib/ai-fight-request";
import { gameConfirm } from "../components/GameAlert";
import { playerSlug } from "../lib/utils";
import { GiDragonHead } from "../components/icons/LightweightGameIcons";
import { CentralDestinationHeader } from "../components/CentralDestinationHeader";

export function HunterBoard({
    character,
    updateCharacter,
    onVersionedCharacter,
    onServerVersion,
    creatorAis,
    acceptedMissionIds,
    setAcceptedMissionIds,
    missionProgress,
    setMissionProgress,
    setScreen,
}: {
    character: Character;
    updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>;
    onVersionedCharacter: VersionedCharacterCommit;
    onServerVersion: (version: unknown) => boolean;
    creatorAis: CreatorAi[];
    acceptedMissionIds: string[];
    setAcceptedMissionIds: React.Dispatch<React.SetStateAction<string[]>>;
    missionProgress: Record<string, number>;
    setMissionProgress: React.Dispatch<React.SetStateAction<Record<string, number>>>;
    setScreen: (s: Screen) => void;
}) {
    const hunterRank = Math.max(0, Math.min(5, Math.floor(character.hunterRank ?? 0)));
    const huntCap = dailyHuntCap(character);
    const missionRewardBonus = getMissionRewardBonus(character) + getActiveAuraSphereBonuses(character).missionRewardPercent;
    const [authoritativeHuntStates, setAuthoritativeHuntStates] = useState<Record<string, WorldHuntTrailView>>({});
    const huntClaimInFlight = useRef(false);
    const [claimingHuntId, setClaimingHuntId] = useState<string | null>(null);
    // Live only while a claim cooldown runs. The board's other render-time clock
    // reads (the UTC day behind the hunt counter, the Apex ISO week) sit in
    // SharedClockLeaf, so they still update on every one-second tick.
    const claimCooldownMs = useLiveActionDeadline(missionClaimActionScope(character.name));
    const [lastClaim, setLastClaim] = useState<{ title: string; reward: string } | null>(null);
    // One Guild request at a time (rank up, accept, give up, purse). The button
    // that started it says what it is doing and the others wait, so a double
    // tap cannot send the same contract request twice.
    const guildActionRef = useRef<string | null>(null);
    const [guildAction, setGuildAction] = useState<string | null>(null);
    const guildBusy = guildAction !== null || claimingHuntId !== null;
    const acceptedHuntKey = builtinHuntMissions
        .filter((mission) => acceptedMissionIds.includes(mission.id))
        .map((mission) => mission.id)
        .sort()
        .join("|");

    // The Guild can be opened directly after a refresh, including while a pack
    // is pending at the sign's decision sector. Reconcile the same durable state
    // the World Map uses so the displayed lead and Claim never depend on a stale
    // local progress hash.
    // App passes fresh onVersionedCharacter/onServerVersion functions every
    // render; read them through a ref so a re-render doesn't re-sync every
    // accepted hunt (spending the rate limit) and cancel the sync in flight.
    const commitRef = useRef({ onVersionedCharacter, onServerVersion });
    useEffect(() => { commitRef.current = { onVersionedCharacter, onServerVersion }; }, [onVersionedCharacter, onServerVersion]);
    useEffect(() => {
        let cancelled = false;
        const missionIds = acceptedHuntKey ? acceptedHuntKey.split("|") : [];
        void (async () => {
            const next: Record<string, WorldHuntTrailView> = {};
            for (const missionId of missionIds) {
                const result = await postWorldHunt({ playerName: character.name, action: "state", missionId });
                if (cancelled || !result.ok) continue;
                if (result.character) {
                    if (!commitRef.current.onVersionedCharacter(result.character, result._saveVersion)) continue;
                } else if (!commitRef.current.onServerVersion(result._saveVersion)) {
                    continue;
                }
                if (result.acceptedMissionIds) setAcceptedMissionIds(result.acceptedMissionIds);
                if (result.state) next[missionId] = result.state;
                setMissionProgress((current) => {
                    const progress = result.missionProgress ? { ...result.missionProgress } : { ...current };
                    const mission = builtinHuntMissions.find((entry) => entry.id === missionId);
                    if (mission && (result.state?.claimable || result.state?.targetDefeated)) {
                        progress[missionId] = mission.exploreCount;
                    }
                    return progress;
                });
            }
            if (!cancelled) setAuthoritativeHuntStates(next);
        })();
        return () => { cancelled = true; };
    }, [acceptedHuntKey, character.name, setAcceptedMissionIds, setMissionProgress]);

    function invCount(itemId: string) {
        return countItem(character, itemId);
    }

    /** Runs one Guild request; resolves null without sending while another is in flight. */
    async function guildRequest<T>(key: string, request: () => Promise<T>): Promise<T | null> {
        if (guildActionRef.current !== null || huntClaimInFlight.current) return null;
        guildActionRef.current = key;
        setGuildAction(key);
        try {
            return await request();
        } finally {
            guildActionRef.current = null;
            setGuildAction(null);
        }
    }

    async function rankUp() {
        if (!requireServerSettlement("fieldHuntMissions")) return;
        if (hunterRank >= HUNTER_RANKUP.length) return alert("You have reached the highest Hunter Rank.");
        const req = HUNTER_RANKUP[hunterRank];
        if (invCount(req.itemId) < req.qty) {
            return alert(`You need ${req.qty}x ${HUNT_MATERIAL_NAMES[req.itemId]} to advance your Hunter Rank.`);
        }
        try {
            const result = await guildRequest("rank", () => rankUpHunterServer(character.name));
            if (!result) return;
            if (!onVersionedCharacter(result.character, result._saveVersion)) return;
            alert(`Hunter Rank advanced! You are now a ${HUNTER_RANK_LABELS[hunterRank + 1]}.`);
        } catch (error) {
            alert(error instanceof Error ? error.message : "Hunter Rank advancement failed.");
        }
    }

    async function acceptHunt(mission: CreatorMission) {
        if (!requireServerSettlement("fieldHuntMissions")) return;
        if (character.level < mission.levelReq) return alert(`Requires level ${mission.levelReq}.`);
        if ((HUNT_MIN_RANK[mission.rank] ?? 0) > hunterRank) return alert(`Requires Hunter Rank: ${HUNTER_RANK_LABELS[HUNT_MIN_RANK[mission.rank] ?? 0]}.`);
        // Idempotent on the server. Calling accept for an already-visible legacy
        // contract lets rollout migration materialize its authoritative trail.
        const result = await guildRequest(`accept:${mission.id}`, () => postWorldHunt({ playerName: character.name, action: "accept", missionId: mission.id }));
        if (!result) return;
        if (!result.ok) {
            // Claimed-today/stale cross-device cards return a cleaned snapshot
            // even with a conflict status. Adopt it before explaining why this
            // exact contract cannot be reaccepted.
            if (result.character) {
                if (!onVersionedCharacter(result.character, result._saveVersion)) return;
            } else if (result._saveVersion !== undefined && !onServerVersion(result._saveVersion)) return;
            if (result.acceptedMissionIds) setAcceptedMissionIds(result.acceptedMissionIds);
            if (result.missionProgress) setMissionProgress(result.missionProgress);
            setAuthoritativeHuntStates((current) => {
                const next = { ...current };
                if (result.state) next[mission.id] = result.state;
                else delete next[mission.id];
                return next;
            });
            return alert(result.error ?? "The Guild could not seal this contract. Try again.");
        }
        if (result.character) {
            if (!onVersionedCharacter(result.character, result._saveVersion)) return;
        } else if (!onServerVersion(result._saveVersion)) return;
        setAcceptedMissionIds(result.acceptedMissionIds ?? ((prev) => prev.includes(mission.id) ? prev : [...prev, mission.id]));
        setMissionProgress(result.missionProgress ?? ((prev) => ({ ...prev, [mission.id]: result.progress ?? 0 })));
        if (result.reason === "already-claimed-today") {
            setAuthoritativeHuntStates((current) => {
                const next = { ...current };
                delete next[mission.id];
                return next;
            });
            return alert("That hunt was already claimed today. The Guild refreshed your ledger instead of accepting it again.");
        }
        if (!result.state) return alert("The Guild did not issue an active trail. Reopen the board before hunting this target.");
        setAuthoritativeHuntStates((current) => ({ ...current, [mission.id]: result.state! }));
        // First lead sits where the world-map paw marker starts (the trail roams
        // inward toward targetSector), so point the player there, not at the beast's
        // final ground.
        const firstLead = result.state?.sector ?? result.nextSector ?? huntTrailSector(mission, result.progress ?? result.state?.progress ?? 0, playerSlug(character.name));
        alert(`${mission.name} accepted. Your first lead is in Sector ${firstLead}. Head there and use Hunt to pick up the trail, then follow the paw marker to the beast.`);
    }

    function materialNames(itemIds: string[]): string[] {
        return itemIds.map((id) => starterItems.find((i) => i.id === id)?.name ?? id);
    }

    // Paid once the server applied it, even when this commit is refused as stale
    // (see Missions.tsx), so every caller finishes its step after this.
    function applySuccessfulMissionClaim(result: Extract<NonNullable<Awaited<ReturnType<typeof postClaimMission>>>, { applied: true }>): void {
        if (commitAuthoritativeMissionClaim(result, onVersionedCharacter) !== null) return;
        if (!onServerVersion(result._saveVersion)) return;
        updateCharacter((prev) => (prev ? applyServerMissionReward(prev, result, gainXp) : prev));
    }

    async function claimHunt(mission: CreatorMission) {
        if (huntClaimInFlight.current || guildActionRef.current !== null) return;
        huntClaimInFlight.current = true;
        setClaimingHuntId(mission.id);
        try {
            await claimHuntOnce(mission);
        } finally {
            huntClaimInFlight.current = false;
            setClaimingHuntId(null);
        }
    }

    async function claimHuntOnce(mission: CreatorMission) {
        if (claimCooldownMs > 0) return;
        if (!requireServerSettlement("fieldHuntMissions")) return;
        let progress = missionProgress[mission.id] ?? 0;
        let liveLead: number | undefined;
        // A target WIN receipt may have committed just before a refresh while
        // the local presentation mirror was still required-1. Probe the durable
        // trail before refusing the normal explicit turn-in.
        if (progress < mission.exploreCount) {
            const trail = await postWorldHunt({ playerName: character.name, action: "state", missionId: mission.id });
            if (trail.ok) {
                if (trail.character) {
                    if (!onVersionedCharacter(trail.character, trail._saveVersion)) return;
                } else if (!onServerVersion(trail._saveVersion)) {
                    return;
                }
                if (trail.acceptedMissionIds) setAcceptedMissionIds(trail.acceptedMissionIds);
                if (trail.state) setAuthoritativeHuntStates((current) => ({ ...current, [mission.id]: trail.state! }));
                liveLead = trail.state?.sector;
                progress = trail.state?.claimable || trail.state?.targetDefeated
                    ? mission.exploreCount
                    : trail.missionProgress?.[mission.id] ?? trail.state?.progress ?? progress;
                setMissionProgress((current) => ({
                    ...(trail.missionProgress ?? current),
                    [mission.id]: progress,
                }));
            }
        }
        if (progress < mission.exploreCount) return alert(`Hunt the beast ${mission.exploreCount - progress} more time(s). Your current lead is in Sector ${liveLead ?? huntTrailSector(mission, progress, playerSlug(character.name))}.`);
        if (!hasDailyHuntSlot(character)) return alert(`Daily hunt limit reached (${huntCap}/${huntCap}). Resets at midnight UTC.`);

        // Server-authoritative for built-in hunts (audit M-1): the server resolves
        // the reward from its trusted catalog, enforces the daily hunt cap, and
        // grants the material drops so none of it can be minted client-side.
        // Unknown/creator-authored hunt ids are rejected instead of paid locally.
        const result = await postClaimMission(character.name, "hunt", mission.id);
        if (result === null) return alert("Could not reach the server. Try again.");
        if (result.ok === false) return alert(claimHttpFailureMessage(result));
        if (result.applied === true) {
            applySuccessfulMissionClaim(result);
            setAcceptedMissionIds((prev) => prev.filter((id) => id !== mission.id));
            setMissionProgress((prev) => ({ ...prev, [mission.id]: 0 }));
            setLastClaim({ title: mission.name, reward: `${statPointNote(result.reward.statPoints)}${rewardSummary(result.reward.ryo, result.reward.stamina, result.reward.currency, character, { items: materialNames(result.reward.items ?? []) })}${result.statBudget ? ` · Stat points today: ${result.statBudget.spent} / ${result.statBudget.cap}` : ""}` });
            return;
        }
        if (result.applied === false) {
            if (result.reason === "already-claimed-today" || result.reason === "already-claimed") {
                // Server already paid this hunt today — reconcile the local board so a
                // desynced client stops showing a dead Claim button on a done contract.
                const trail = await postWorldHunt({ playerName: character.name, action: "state", missionId: mission.id });
                if (!trail.ok) {
                    return alert("The reward is paid, but the Guild is still updating your board. Press Claim again to finish.");
                }
                if (trail.character) {
                    if (!onVersionedCharacter(trail.character, trail._saveVersion)) return;
                } else if (!onServerVersion(trail._saveVersion)) {
                    return;
                }
                if (trail.acceptedMissionIds) setAcceptedMissionIds(trail.acceptedMissionIds);
                if (trail.missionProgress) setMissionProgress(trail.missionProgress);
                setAuthoritativeHuntStates((current) => {
                    const next = { ...current };
                    if (trail.state) next[mission.id] = trail.state;
                    else delete next[mission.id];
                    return next;
                });
                return alert(claimReasonMessage(result.reason, result));
            }
            if (
                result.reason === "missing-hunt-kill-receipt" ||
                result.reason === "missing-progress-receipt" ||
                result.reason === "missing-server-evidence"
            ) {
                // Self-heal the stale-claim trap. The hunt reward is gated on the
                // server-verified kill (report-ai-fight). If that receipt never
                // landed — the fight token 409'd, or its POST was dropped — local
                // progress still hit `required`, so activeHuntTrails dropped the
                // trail and the Claim button stayed dead forever. Rolling back to
                // required-1 relights the trail on the beast's ground so the player
                // can re-fight it and re-earn the kill receipt. (missing-server-
                // evidence can no longer fire for hunts on a current server, but a
                // rolling deploy might still return it, so we heal it here too.)
                setMissionProgress((prev) => ({
                    ...prev,
                    [mission.id]: Math.max(0, (mission.exploreCount ?? 1) - 1),
                }));
                return alert("The Guild hasn't logged your kill for this contract yet. The trail is fresh again. Go back to the beast's ground and bring it down once more to claim the reward.");
            }
            return alert(claimReasonMessage(result.reason, result));
        }
    }

    /** Drop an accepted contract through the authoritative trail ledger. */
    // gameConfirm, not the bare global confirm(): the native dialog renders raw browser
    // chrome over the game and skips the focus trap / scroll lock the themed one has.
    // Marked danger — abandoning discards tracking progress.
    async function abandonHunt(mission: CreatorMission) {
        if (!await gameConfirm(`Abandon "${mission.name}"? You'll lose your tracking progress on this contract.`, { title: "Abandon contract", confirmLabel: "Abandon", danger: true })) return;
        const result = await guildRequest(`abandon:${mission.id}`, () => postWorldHunt({ playerName: character.name, action: "abandon", missionId: mission.id }));
        if (!result) return;
        if (!result.ok) return alert(result.error ?? "The Guild could not release this contract. Try again.");
        if (result.character) {
            if (!onVersionedCharacter(result.character, result._saveVersion)) return;
        } else if (!onServerVersion(result._saveVersion)) return;
        setAcceptedMissionIds(result.acceptedMissionIds ?? ((prev) => prev.filter((id) => id !== mission.id)));
        setMissionProgress(result.missionProgress ?? ((prev) => ({ ...prev, [mission.id]: result.progress ?? 0 })));
    }

    // ── Apex Contract ───────────────────────────────────────────────────────
    // The ISO week is read in the Apex card's SharedClockLeaf, which hands the
    // week it rendered to this handler.

    /** Straight to the fight: the Apex is already found, there is no trail. */
    function faceApex(apexWeek: string) {
        if (!requireServerSettlement("fieldHuntMissions")) return;
        if (!canTakeApex(character)) return;
        // apex-ai-* profiles are real builtins (lib/combat-ai.ts), so both the
        // Arena and the server's profile catalog resolve them by id with no
        // registration step — and, unlike a tracked hunt, the Apex has no trail,
        // so nothing about the encounter is modified client-side. That makes it
        // safe to seal.
        //
        // `raidAi` is sealed before combat so report-ai-fight can write the Apex
        // kill receipt. The board never stages a local Arena fallback.
        const apexAiId = apexBeastForWeek(apexWeek).apexAiId;
        requestAiFight({
            opponentId: apexAiId,
            opponentLevel: character.level,
            battleKind: "raidAi",
            opponentName: apexBeastForWeek(apexWeek).name,
        });
    }

    /**
     * The purse is claimed separately from the kill. The server holds the kill
     * receipt (written by report-ai-fight on a verified win), so the client
     * never has to track whether the beast is down — it asks, and a friendly
     * reason comes back if it isn't.
     */
    async function claimApex() {
        if (!requireServerSettlement("fieldHuntMissions")) return;
        // Checked here so the null below can only mean the claim never reached the server.
        if (claimCooldownMs > 0 || guildActionRef.current !== null || huntClaimInFlight.current) return;
        const result = await guildRequest("apex", () => postClaimMission(character.name, "apex", "apex-weekly"));
        if (result === null) return alert("Could not reach the server. Try again.");
        if (result.ok === false) return alert(claimHttpFailureMessage(result));
        if (result.applied === true) {
            applySuccessfulMissionClaim(result);
            alert(`Apex Contract complete! ${statPointNote(result.reward.statPoints)}${rewardSummary(result.reward.ryo, result.reward.stamina, result.reward.currency, character, { items: materialNames(result.reward.items ?? []) })}.`);
            return;
        }
        if (result.applied === false) alert(claimReasonMessage(result.reason, result));
    }

    const missionRanks: MissionRank[] = ["D Rank", "C Rank", "B Rank", "A Rank", "S Rank"];

    return (
        <div className="hunter-board" style={{
            backgroundImage: `linear-gradient(rgba(10,12,20,.86), rgba(10,12,20,.95)), url(${HUNTER_GUILD_BACKDROP})`,
            backgroundSize: "cover",
            backgroundPosition: "center top",
            backgroundAttachment: "fixed",
        }}>
            <SharedClockLeaf>{() => (
                <CentralDestinationHeader
                    art={HUNTER_GUILD_BACKDROP}
                    backLabel="Central"
                    eyebrow="The Thousand Gates · Tracker Command"
                    icon={<GiDragonHead />}
                    onBack={() => setScreen("centralHub")}
                    statusLabel="Daily hunt rewards"
                    statusValue={`${dailyHuntsCompleted(character)} / ${huntCap}`}
                    subtitle="Read the trail, prepare the right loadout, and turn dangerous quarry into guild standing."
                    title="Hunting"
                    tone="azure"
                />
            )}</SharedClockLeaf>
            <SharedClockLeaf>{() => !hasDailyHuntSlot(character) && <p role="status">Rewards reset at midnight UTC. You can still accept and track eligible contracts.</p>}</SharedClockLeaf>
            <SharedClockLeaf>{() => dailyStatBudgetLine(character.name) && <p className="hunt-stat-budget">{dailyStatBudgetLine(character.name)}. Hunts, field jobs and fight wins share this budget; it resets at midnight UTC. Training is separate and does not count toward it.</p>}</SharedClockLeaf>
            {lastClaim && <ClaimImpactNotice {...lastClaim} onClose={() => setLastClaim(null)} />}

            <div className="hunter-rank-banner">
                <img src={hunterRankBadge(hunterRank)} alt={HUNTER_RANK_LABELS[hunterRank]} className="hunter-rank-emblem" style={{ width: 64, height: 64, flexShrink: 0, filter: "drop-shadow(0 2px 6px rgba(0,0,0,.45))" }} />
                <div className="hunter-rank-info">
                    <span className="hunter-rank-badge" style={{ background: HUNTER_RANK_COLORS[hunterRank] }}>
                        {HUNTER_RANK_LABELS[hunterRank]}
                    </span>
                    <span className="hunter-rank-sub" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        {hunterRank < HUNTER_RANKUP.length
                            ? <>
                                {huntMaterialIcon(HUNTER_RANKUP[hunterRank].itemId) && <img src={huntMaterialIcon(HUNTER_RANKUP[hunterRank].itemId)} alt="" style={{ width: 22, height: 22, flexShrink: 0 }} />}
                                <span>{`Rank Up: Turn in ${HUNTER_RANKUP[hunterRank].qty}× ${HUNT_MATERIAL_NAMES[HUNTER_RANKUP[hunterRank].itemId]} (you have ${invCount(HUNTER_RANKUP[hunterRank].itemId)})`}</span>
                            </>
                            : "Maximum Hunter Rank achieved."}
                    </span>
                </div>
                {hunterRank < HUNTER_RANKUP.length && (
                    <button
                        className="rank-up-btn"
                        disabled={invCount(HUNTER_RANKUP[hunterRank].itemId) < HUNTER_RANKUP[hunterRank].qty || guildBusy}
                        aria-busy={guildAction === "rank"}
                        onClick={rankUp}
                    >
                        {guildAction === "rank" ? "Ranking up…" : <>Rank up → {HUNTER_RANK_LABELS[Math.min(hunterRank + 1, HUNTER_RANK_LABELS.length - 1)]}</>}
                    </button>
                )}
            </div>

            {/* Apex Contract — the Rank 5 capstone. Hidden entirely below max
                rank so it reads as something to climb toward, not a locked row. */}
            {canTakeApex(character) && <SharedClockLeaf>{() => {
                const apexWeek = isoWeekKey(new Date());
                const beast = apexBeastForWeek(apexWeek);
                const claimed = apexClaimedThisWeek(character, apexWeek);
                const portrait = beastPortrait(beast.apexAiId);
                return (
                    <div
                        className={`apex-contract${claimed ? " is-claimed" : ""}`}
                        style={{ backgroundImage: `linear-gradient(100deg, rgba(20,10,4,.90) 0%, rgba(20,10,4,.62) 45%, rgba(10,12,20,.90) 100%), url(${APEX_CONTRACT_BANNER})` }}
                    >
                        {portrait && <img src={portrait} alt="" className="apex-portrait" />}
                        <div className="apex-body">
                            <span className="apex-kicker">Apex Contract · {apexWeek}</span>
                            <h3 className="apex-name">{beast.name}</h3>
                            <p className="apex-sub">
                                Level {beast.level}. One hunter, one beast, once a week. The Guild
                                pays the purse to whoever walks back.
                            </p>
                            <span className="apex-purse">
                                {APEX_RYO.toLocaleString()} ryo · {APEX_FATE_SHARDS} Fate Shards · +{APEX_STAT_POINTS} Stat Pts
                            </span>
                        </div>
                        <div className="apex-actions">
                            {claimed
                                ? <span className="apex-done">Claimed this week</span>
                                : <>
                                    <button type="button" className="apex-fight" onClick={() => faceApex(apexWeek)}>
                                        Face the Apex
                                    </button>
                                    <button type="button" className="apex-claim" disabled={claimCooldownMs > 0 || guildBusy} aria-busy={guildAction === "apex"} onClick={claimApex}>
                                        {guildAction === "apex" ? "Claiming…" : claimCooldownMs > 0 ? `Retry in ${Math.max(1, Math.ceil(claimCooldownMs / 1000))}s` : "Claim purse"}
                                    </button>
                                </>}
                        </div>
                    </div>
                );
            }}</SharedClockLeaf>}

            {missionRanks.map((rank) => {
                const minRank = HUNT_MIN_RANK[rank] ?? 0;
                const missions = builtinHuntMissions.filter((m) => m.rank === rank);
                const locked = hunterRank < minRank;
                return (
                    <section key={rank} className={`hunt-rank-section ${locked ? "hunt-rank-locked" : ""}`}>
                        <h3 className="hunt-rank-heading">
                            <span className="hunter-rank-badge" style={{ background: HUNTER_RANK_COLORS[minRank] }}>{rank}</span>
                            {locked && <span className="hunt-lock-label"><GameArtIcon kind="key" size={14} /> Requires {HUNTER_RANK_LABELS[minRank]}</span>}
                        </h3>
                        {!locked && (
                            <div className="hunt-contract-grid">
                                {missions.map((mission) => {
                                    const accepted = acceptedMissionIds.includes(mission.id);
                                    const authoritative = authoritativeHuntStates[mission.id];
                                    const progress = authoritative?.claimable || authoritative?.targetDefeated
                                        ? mission.exploreCount
                                        : authoritative?.progress ?? missionProgress[mission.id] ?? 0;
                                    const complete = authoritative?.claimable === true
                                        || authoritative?.targetDefeated === true
                                        || progress >= mission.exploreCount;
                                    // The trail roams inward toward the beast, so the current lead is
                                    // NOT the final targetSector until the last track. Direct the
                                    // player to the current lead shown by the world-map paw marker,
                                    // not the final destination where the trail is not yet active.
                                    const leadSector = authoritative?.sector ?? huntTrailSector(mission, progress, playerSlug(character.name));
                                    const beastAi = creatorAis.find((a) => a.id === mission.aiProfileId);
                                    return (
                                        <div key={mission.id} className="hunt-contract-card">
                                            <div className="hunt-contract-top">
                                                {beastPortrait(mission.aiProfileId)
                                                    ? <img className="hunt-beast-portrait" src={beastPortrait(mission.aiProfileId)} alt={beastAi?.name ?? mission.name} style={{ width: 76, height: 76, objectFit: "contain", borderRadius: 10, flexShrink: 0, boxShadow: "0 2px 8px rgba(0,0,0,.4)" }} />
                                                    : <span className="hunt-beast-icon"><GameArtIcon kind="petTamer" size={30} /></span>}
                                                <div className="hunt-contract-info">
                                                    <strong>{mission.name}</strong>
                                                    <small>Beast's territory: Sector {mission.targetSector} · Lvl {mission.levelReq}+</small>
                                                    <small>{missionStatPointText(character.name, FIELD_MISSION_STAT_POINTS)} / {rewardSummary(boostAmount(mission.ryoReward, missionRewardBonus), boostAmount(mission.staminaReward, missionRewardBonus), mission.currencyRewards, character)}{missionDropChanceText(character.level, "hunt") ? ` · ${missionDropChanceText(character.level, "hunt")}` : ""}</small>
                                                    {mission.itemRewards && (
                                                        <div className="hunt-drops" style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap", marginTop: 2 }}>
                                                            <span style={{ opacity: .7, fontSize: 11 }}>Drops:</span>
                                                            {[...new Set(mission.itemRewards)].map((id) => {
                                                                const name = starterItems.find((i) => i.id === id)?.name ?? id;
                                                                const icon = huntMaterialIcon(id);
                                                                return icon
                                                                    ? <img key={id} src={icon} alt={name} title={name} style={{ width: 24, height: 24 }} />
                                                                    : <span key={id} style={{ fontSize: 11 }}>{name}</span>;
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <p className="hunt-description">{mission.description}</p>
                                            {accepted && (
                                                <>
                                                    <div className="hunt-progress-bar">
                                                        <div className="hunt-progress-fill" style={{ width: `${Math.min(100, (progress / mission.exploreCount) * 100)}%` }} />
                                                    </div>
                                                    <span className="hunt-progress-label">Hunted {progress}/{mission.exploreCount}</span>
                                                    {!complete && <p className="hunt-sector-guidance">World Map → Sector {leadSector} → Hunt Trail marker.</p>}
                                                </>
                                            )}
                                            <div className="menu">
                                                {!accepted
                                                    ? <button disabled={character.level < mission.levelReq || guildBusy} aria-busy={guildAction === `accept:${mission.id}`} onClick={() => { void acceptHunt(mission); }}>{character.level < mission.levelReq ? `Requires level ${mission.levelReq}` : guildAction === `accept:${mission.id}` ? "Accepting…" : "Accept hunt"}</button>
                                                    : <>
                                                        {complete
                                                            ? <button aria-busy={claimingHuntId === mission.id} disabled={guildBusy || claimCooldownMs > 0} onClick={() => { void claimHunt(mission); }}>{claimingHuntId === mission.id ? "Claiming…" : claimCooldownMs > 0 ? `Retry in ${Math.max(1, Math.ceil(claimCooldownMs / 1000))}s` : "Claim reward"}</button>
                                                            : null
                                                        }
                                                        <button className="danger-button" disabled={guildBusy} aria-busy={guildAction === `abandon:${mission.id}`} onClick={() => void abandonHunt(mission)}>{guildAction === `abandon:${mission.id}` ? "Giving up…" : "Give up"}</button>
                                                    </>
                                                }
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                );
            })}
        </div>
    );
}
