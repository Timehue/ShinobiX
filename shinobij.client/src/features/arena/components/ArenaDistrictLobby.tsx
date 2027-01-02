import { Suspense, type WheelEvent } from "react";
import { lazyWithRetry } from "../../../lib/lazyWithRetry";
import { GiCrossedSwords, GiLadder, GiPawPrint, GiTrophy, GiEyeball } from "../../../components/icons/LightweightGameIcons";
import type { DuelChallenge } from "../../../App";
import type { Character, VersionedCharacterCommit } from "../../../types/character";
import { openClanBattles } from "../../../lib/arena-handoff";
import type { ArenaSpectatorFight } from "../../../lib/world-state";
import type { ArenaDistrictTab } from "../types";
import { RankedFormatWeaponPicker } from "../../../components/RankedFormatWeaponPicker";
import { CentralDestinationHeader } from "../../../components/CentralDestinationHeader";
import { BannerRewards } from "../../../components/BannerRewards";
import type { Screen } from "../../../types/core";
import { GrowthRewardGuide } from "../../../components/GrowthRewardGuide";
import { TournamentPanel } from "../../tournaments/TournamentPanel";
import { PetRankedModeCards } from "./PetRankedModeCards";
import { rankedLevelEligible, RANKED_LEVEL_WARNING } from "../../../../../shared/ranked-eligibility";

const Ranked2v2Panel = lazyWithRetry(() => import("../../../components/Ranked2v2Panel").then(m => ({ default: m.Ranked2v2Panel })));
const ARENA_ICON = { verticalAlign: "-0.12em", marginRight: "0.3rem" } as const;

function scrollArenaModesWithWheel(event: WheelEvent<HTMLFieldSetElement>) {
    const tabs = event.currentTarget;
    if (tabs.scrollWidth <= tabs.clientWidth) return;
    const delta = event.deltaY || event.deltaX;
    if (!delta) return;
    event.preventDefault();
    tabs.scrollBy({ left: delta, behavior: "auto" });
}

type ArenaDistrictLobbyProps = {
    character: Character; onVersionedCharacter: VersionedCharacterCommit;
    activeTab: ArenaDistrictTab;
    tournamentFightActive: boolean;
    onTournamentFightStateChange: (active: boolean) => void;
    hasAvailablePet: boolean;
    availablePetCount: number;
    incomingClanWarChallenges: DuelChallenge[];
    dojoCircuitEnabled?: boolean;
    playerRankedEnabled: boolean;
    rankedMutationsAvailable: boolean;
    rankedQueueActive: boolean;
    rankedQueueSize: number;
    spectatorFights: ArenaSpectatorFight[];
    boardError: string;
    openingFight: string;
    pendingSpectatorChallenges: DuelChallenge[];
    onBack: () => void;
    navigate: (screen: Screen) => void;
    onTabChange: (tab: ArenaDistrictTab) => void;
    onAcceptDistrictChallenge: (challenge: DuelChallenge) => void;
    onDeclineChallenge: (challenge: DuelChallenge) => void;
    onJoinRankedQueue: () => void;
    onLeaveRankedQueue: () => void;
    onRefreshFights: () => void;
    onSpectateFight: (fight: ArenaSpectatorFight) => void;
    onViewPendingChallenge: () => void;
    onOpenPetLadder: (mode: "coliseum" | "tactical") => void;
    sharedImages?: Record<string, string>;
};

export function ArenaDistrictLobby({
    character, onVersionedCharacter,
    sharedImages,
    activeTab, tournamentFightActive, onTournamentFightStateChange,
    hasAvailablePet,
    availablePetCount,
    incomingClanWarChallenges,
    dojoCircuitEnabled = true,
    playerRankedEnabled,
    rankedMutationsAvailable,
    rankedQueueActive,
    rankedQueueSize,
    spectatorFights, boardError, openingFight,
    pendingSpectatorChallenges,
    onBack,
    navigate,
    onTabChange,
    onAcceptDistrictChallenge,
    onDeclineChallenge,
    onJoinRankedQueue,
    onLeaveRankedQueue,
    onRefreshFights,
    onSpectateFight,
    onViewPendingChallenge,
    onOpenPetLadder,
}: ArenaDistrictLobbyProps) {

    return (
        <div className="card arena-lobby" data-central-district="true">
            <CentralDestinationHeader
                art="/arena-backdrop.webp"
                backLabel="Central"
                eyebrow="The Thousand Gates · Competitive Command"
                icon={<GiCrossedSwords />}
                backDisabled={tournamentFightActive}
                onBack={() => { if (!tournamentFightActive) onBack(); }}
                statusLabel="District access"
                statusValue="Open"
                subtitle="Ranked combat, clan-war challenges, live tournaments, spectator boards, and companion competition."
                title="Arena District"
                tone="crimson"
            />

            <fieldset disabled={tournamentFightActive} className="clan-tabs expanded-tabs" aria-label="Arena activities" onWheel={scrollArenaModesWithWheel} style={{ margin: '0 0 12px', minWidth: 0 }}>
                <button className={activeTab === "clanWar" ? "active" : ""} onClick={() => onTabChange("clanWar")}><GiCrossedSwords style={ARENA_ICON} />Clan War</button>
                <button className={activeTab === "tournaments" ? "active" : ""} onClick={() => onTabChange("tournaments")}><GiTrophy style={ARENA_ICON} />Tournaments</button>
                {dojoCircuitEnabled && <button onClick={() => onTabChange("dojoCircuit")}><GiTrophy style={ARENA_ICON} />Dojo Circuit</button>}
                <button className={activeTab === "ranked" ? "active" : ""} onClick={() => onTabChange("ranked")}><GiLadder style={ARENA_ICON} />Ranked</button>
                <button className={activeTab === "spectate" ? "active" : ""} onClick={() => onTabChange("spectate")}><GiEyeball style={ARENA_ICON} />Spectate</button>
                <button
                    className={activeTab === "petBattles" ? "active" : ""}
                    title={!hasAvailablePet ? "View standings while your pets are unavailable" : undefined}
                    onClick={() => onTabChange("petBattles")}
                ><GiPawPrint style={ARENA_ICON} />Ranked pet battles</button>
            </fieldset>
            <p className="arena-mode-scroll-hint" aria-hidden="true">Swipe to explore arena modes <span>→</span></p>

            {activeTab === "clanWar" && (
                <>
                    <section className="summary-box">
                        <h3>Clan Battles</h3>
                        {character.clan ? <>
                            <p className="hint">See {character.clan}’s campaign, answer challenges and join scored fights at the Shinobi Council.</p>
                            <button onClick={() => openClanBattles(character.name, navigate)}>Open Clan Battles</button>
                        </> : <>
                            <p className="hint">Join a clan to take part in clan battles.</p>
                            <button onClick={() => navigate("clan")}>Open Clan Hall</button>
                        </>}
                    </section>

                    {incomingClanWarChallenges.length > 0 && <section className="summary-box">
                        <h3>Direct invitations</h3>
                        <p className="hint">These invitations do not award clan points.</p>
                        {incomingClanWarChallenges.map((challenge) => (
                            <div className="summary-box" key={challenge.id}>
                                <strong>{challenge.fromName}</strong>
                                <p>{challenge.mode !== "clanWarPet" ? "Direct duel" : challenge.arenaMatch ? "Warfront" : "Retired pet invitation"}</p>
                                <div className="menu">
                                    {(challenge.mode !== "clanWarPet" || challenge.arenaMatch) && <button onClick={() => onAcceptDistrictChallenge(challenge)}>{challenge.mode === "clanWarPet" ? "Choose Warfront team" : "Accept duel"}</button>}
                                    <button className="danger-button" onClick={() => onDeclineChallenge(challenge)}>Decline</button>
                                </div>
                            </div>
                        ))}
                    </section>}
                </>
            )}

            {activeTab === "tournaments" && <TournamentPanel character={character} sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter} onFightStateChange={onTournamentFightStateChange} />}
            {activeTab === "ranked" && <GrowthRewardGuide />}
            {activeTab === "ranked" && <BannerRewards ids={["steel", "crown"]} character={character} navigate={navigate} />}
            {activeTab === "ranked" && (
                <Suspense fallback={<p role="status">Loading Ranked 2v2…</p>}>
                    <Ranked2v2Panel key={character.name} character={character} sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter} />
                </Suspense>
            )}

            {activeTab === "ranked" && (
                <section className="summary-box">
                    <h3>Ranked Battles (Solo 1v1)</h3>
                    <p>Rating: <strong>{character.rankedRating ?? 1000}</strong> Elo | Wins {character.rankedWins ?? 0} | Losses {character.rankedLosses ?? 0}</p>
                    <p className="hint">Ranked fights use neutral ground and the Ranked Format: maxed stats and equipped jutsu, maximum HP/chakra/stamina, and identical neutral legendary gear. Your loadout keeps 14 regular techniques, or 15 with active Shinobi Supporter, plus your separate Legacy signature slot. Your weapon and bloodline/jutsu choices are yours. Opponents can be any eligible level; the queue prefers the closest rating. Your weapon choice is shared with Ranked 2v2.</p>
                    <RankedFormatWeaponPicker character={character} onVersionedCharacter={onVersionedCharacter} />
                    <p>Players matchmaking: <strong>{rankedQueueSize}</strong></p>
                    <div style={{ display: "flex", gap: "8px", margin: "8px 0" }}>
                        {rankedQueueActive ? (
                            <button className="danger-button" onClick={onLeaveRankedQueue}>Leave queue</button>
                        ) : (
                            <button disabled={!playerRankedEnabled || !rankedMutationsAvailable || !rankedLevelEligible(character.level)} onClick={onJoinRankedQueue}>
                                {!playerRankedEnabled ? "Ranked season closed" : !rankedMutationsAvailable ? "Ranked queue paused" : "Queue up for ranked"}
                            </button>
                        )}
                    </div>
                    {playerRankedEnabled && !rankedMutationsAvailable && <p className="hint" role="status">Ranked matchmaking is unavailable while progress-changing actions are paused.</p>}
                    {!playerRankedEnabled && <p className="hint">Ranked matchmaking opens when an administrator starts the current season.</p>}
                    {!rankedLevelEligible(character.level) && <p className="hint" role="alert">{RANKED_LEVEL_WARNING}</p>}
                    {rankedQueueActive && <p className="hint">Searching for opponent... Leaving is free while you search. Leaving after a match is found makes you wait before you can queue again.</p>}
                    <hr style={{ border: "none", borderTop: "1px solid rgba(148,163,184,.25)", margin: "16px 0" }} />
                    <p className="hint"><GiPawPrint style={ARENA_ICON} />Ranked pet battles live in the <strong>Pet Battles</strong> tab. Queue for <strong>Pet Colosseum</strong> (2v2 with two reserves) or challenge offline <strong>Beastbound Warfront</strong> defenses (4v4).</p>
                </section>
            )}

            {activeTab === "spectate" && (
                <section className="summary-box">
                    <h3>Spectator Board</h3>
                    <button onClick={onRefreshFights}>Refresh fights</button>
                    {boardError && <p role="status">{boardError}</p>}
                    {!boardError && spectatorFights.length === 0 && pendingSpectatorChallenges.length === 0 ? <p className="hint">No active fights or open district challenges detected right now.</p> : (
                        <div className="jutsu-list">
                            {spectatorFights.map((fight) => <div className="summary-box" key={fight.id}><strong>{fight.title}</strong><p>{fight.mode}{fight.biome ? ` | ${fight.biome}` : ""} | Started {new Date(fight.startedAt).toLocaleTimeString()}</p><button
                                disabled={openingFight === fight.battleId} onClick={() => onSpectateFight(fight)}>
                                {openingFight === fight.battleId ? "Opening…" : "Spectate"}
                            </button></div>)}
                            {pendingSpectatorChallenges.map((challenge) => <div className="summary-box" key={`spectate-${challenge.id}`}><strong>{challenge.fromName} vs {challenge.toName}</strong><p>{challenge.mode ?? "standard"} challenge pending</p><button onClick={onViewPendingChallenge}>View challenge</button></div>)}
                        </div>
                    )}
                </section>
            )}

            {activeTab === "petBattles" && (
                <section className="summary-box">
                    <h3><GiPawPrint style={ARENA_ICON} />Ranked Pet Battles</h3>
                    <p className="hint">Queue for Pet Colosseum to earn Elo, or set a Warfront defense and challenge nearby ranks. Casual pet sparring lives in the Village Battle Arena.</p>
                    {!hasAvailablePet && <p className="hint">You can view standings now. Bring available pets to compete.</p>}
                    <PetRankedModeCards availablePetCount={availablePetCount} onOpenPetLadder={onOpenPetLadder} />
                </section>
            )}
        </div>
    );
}
