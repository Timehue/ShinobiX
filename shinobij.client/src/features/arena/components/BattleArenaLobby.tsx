import { Suspense } from "react";
import { SparRequests } from "./SparRequests";
import { lazyWithRetry } from "../../../lib/lazyWithRetry";
import { GameLettering } from "../../../components/GameLettering";
import { GiBoxingGlove, GiColiseum, GiCrossedSwords, GiPawPrint, GiRollingDices, GiTwoCoins } from "../../../components/icons/LightweightGameIcons";
import { BackToVillageButton } from "../../../components/BackToVillageButton";
import { GrowthRewardGuide } from "../../../components/GrowthRewardGuide";
import { BountyBoardPanel } from "../../../components/BountyBoardPanel";
import { MAX_LEVEL } from "../../../constants/game";
import type { DuelChallenge } from "../../../App";
import type { BeginWalletReceipt, Character, PlayerRecord, VersionedCharacterCommit } from "../../../types/character";
import type { BattleArenaLobbyTab } from "../types";
const TeamArenaSection = lazyWithRetry(() => import("../../../components/TeamArenaSection").then(m => ({ default: m.TeamArenaSection })));
const ARENA_ICON = { verticalAlign: "-0.12em", marginRight: "0.3rem" } as const;

type BattleArenaLobbyProps = {
    character: Character;
    onVersionedCharacter: VersionedCharacterCommit;
    beginWalletReceipt: BeginWalletReceipt;
    playerRoster: PlayerRecord[];
    activeTab: BattleArenaLobbyTab;
    aiLevel: number;
    sparSearch: string;
    sparOpponents: PlayerRecord[];
    incomingSpars: DuelChallenge[];
    incomingPetSpars: DuelChallenge[];
    availablePetCount: number;
    onBack: () => void;
    onTabChange: (tab: BattleArenaLobbyTab) => void;
    onAiLevelChange: (level: number) => void;
    onBeginAiBattle: () => void;
    onSparSearchChange: (search: string) => void;
    onSendDirectSpar: (name: string) => void;
    onInvitePetSpar: (name: string) => void;
    challengeBusy?: boolean; // a challenge is being sent; the challenge buttons wait
    onAcceptChallenge: (challenge: DuelChallenge) => void;
    onDeclineChallenge: (challenge: DuelChallenge) => void;
    onAcceptPetChallenge?: (challenge: DuelChallenge) => void;
    onOpenPetArena: () => void;
    onOpenCardHall: () => void;
    sharedImages?: Record<string, string>;
};

export function BattleArenaLobby({
    character, onVersionedCharacter, beginWalletReceipt, playerRoster,
    activeTab,
    aiLevel,
    sparSearch, sparOpponents,
    incomingSpars, incomingPetSpars,
    availablePetCount,
    onBack,
    onTabChange,
    onAiLevelChange,
    onBeginAiBattle,
    onSparSearchChange,
    onSendDirectSpar,
    onInvitePetSpar, challengeBusy = false,
    onAcceptChallenge,
    onDeclineChallenge,
    onAcceptPetChallenge,
    onOpenPetArena, onOpenCardHall,
    sharedImages,
}: BattleArenaLobbyProps) {
    return (
        <div className="card arena-lobby">
            <BackToVillageButton onClick={onBack} />
            <h2><GameLettering text="Battle Arena" /></h2>
            <GrowthRewardGuide />
            <p>Casual sparring for combat, pets and cards, plus the bounty board.</p>

            <div className="clan-tabs expanded-tabs" style={{ marginBottom: 12 }}>
                <button className={activeTab === "spar" ? "active" : ""} onClick={() => onTabChange("spar")}><GiBoxingGlove style={ARENA_ICON} />Spar &amp; challenges</button>
                <button className={activeTab === "teamArena" ? "active" : ""} onClick={() => onTabChange("teamArena")}><GiColiseum style={ARENA_ICON} />Team Arena 2v2</button>
                <button className={activeTab === "bounty" ? "active" : ""} onClick={() => onTabChange("bounty")}><GiTwoCoins style={ARENA_ICON} />Bounty Board</button>
            </div>

            {activeTab === "teamArena" && (
                <Suspense fallback={<p role="status">Loading Team Arena…</p>}>
                    <TeamArenaSection key={character.name} character={character} sharedImages={sharedImages}
                        onVersionedCharacter={onVersionedCharacter} />
                </Suspense>
            )}

            {activeTab === "spar" && (
                <>
                    <section className="summary-box">
                        <h3><GiCrossedSwords style={ARENA_ICON} />Combat Spar — Fight AI</h3>
                        <p className="hint">Pick an AI level (1–{MAX_LEVEL}) and start a practice battle. This stays separate from ranked, clan war, and tournament play.</p>
                        <label htmlFor="spar-ai-level">AI Level</label>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, width: "min(100%, 284px)" }}>
                            <input id="spar-ai-level"
                                style={{ width: 96, minHeight: 48 }}
                                type="number"
                                min={1}
                                max={MAX_LEVEL}
                                value={aiLevel}
                                onChange={(event) => onAiLevelChange(Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(event.target.value)))))}
                            />
                            <button className="arena-begin" style={{ flexGrow: 1 }} onClick={onBeginAiBattle}>Start AI battle</button>
                        </div>
                    </section>

                    <section className="summary-box">
                        <h3><GiBoxingGlove style={ARENA_ICON} />Challenge a Player</h3>
                        <p className="hint">Send a casual spar or pick four companions for a live pet spar. Confirm your squad in Pet Arena to send the invitation.</p>
                        {availablePetCount < 4 && <p className="hint">Pet spar · {availablePetCount}/4 carried companions ready. Collect expedition results and wait for Hatchery parents to return.</p>}
                        <label htmlFor="spar-player">Search Player Name</label>
                        <input id="spar-player" value={sparSearch} onChange={(event) => onSparSearchChange(event.target.value)} placeholder="Type a player name to challenge..." />
                        {sparSearch.trim() && (
                            <div className="jutsu-list">
                                {sparSearch.trim().toLowerCase() === character.name.trim().toLowerCase() ? (
                                    <p className="hint">Choose another player to spar.</p>
                                ) : sparOpponents.length === 0 ? (
                                    <>
                                        <p className="hint">No roster match. Use the full player name.</p>
                                        <button disabled={challengeBusy} onClick={() => onSendDirectSpar(sparSearch.trim())}>Send spar challenge to "{sparSearch.trim()}"</button>
                                        <button disabled={availablePetCount < 4 || challengeBusy} onClick={() => onInvitePetSpar(sparSearch.trim())}>Invite to pet spar</button>
                                    </>
                                ) : sparOpponents.map((player) => (
                                    <div className="summary-box" key={`spar-${player.name}`}>
                                        <strong>{player.name}</strong>
                                        <p>Level {player.level} | {player.village} | {player.character.equippedDiscipline ?? player.specialty}</p>
                                        <div className="menu">
                                            <button disabled={challengeBusy} onClick={() => onSendDirectSpar(player.name)}><GiBoxingGlove aria-hidden="true" /> Spar challenge</button>
                                            <button
                                                disabled={availablePetCount < 4 || challengeBusy}
                                                onClick={() => onInvitePetSpar(player.name)}
                                            ><GiPawPrint aria-hidden="true" /> Invite to pet spar</button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    <section className="summary-box">
                        <h3>Incoming Spar Requests</h3>
                        {incomingSpars.length === 0 && <p className="hint">No incoming spar requests.</p>}
                        <SparRequests requests={incomingSpars} onAccept={onAcceptChallenge} onDecline={onDeclineChallenge} />
                    </section>

                    <section className="summary-box">
                        <h3><GiPawPrint style={ARENA_ICON} />Pet Spar</h3>
                        <p className="hint">Practice against AI with one companion, or bring four for a live spar with a player. Your ladder rating stays the same.</p>
                        <button
                            disabled={availablePetCount < 1}
                            title={availablePetCount < 1 ? "You need one available carried companion" : undefined}
                            onClick={onOpenPetArena}
                        ><GiColiseum style={ARENA_ICON} />Open Casual Pet Colosseum</button>
                        {availablePetCount < 1 && <p className="hint" style={{ color: "var(--gold-2)" }}>Bring an available companion from the Pet Yard.</p>}
                        <SparRequests pet requests={incomingPetSpars} onAccept={onAcceptPetChallenge} onDecline={onDeclineChallenge} />
                    </section>

                    <section className="summary-box">
                        <h3><GiRollingDices style={ARENA_ICON} />Card Battle Spar</h3>
                        <p className="hint">Play Shinobi Chronicle Showdown against the AI or a live free-play opponent at the Card Hall.</p>
                        <button onClick={onOpenCardHall}><GiRollingDices style={ARENA_ICON} />Open Card Hall</button>
                    </section>
                </>
            )}

            {activeTab === "bounty" && (
                <BountyBoardPanel key={character.name} character={character} beginWalletReceipt={beginWalletReceipt} playerRoster={playerRoster} />
            )}
        </div>
    );
}
