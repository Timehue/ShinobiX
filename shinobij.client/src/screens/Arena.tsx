import { getPvpJutsuLoadout } from "../lib/jutsu-loadout";
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/purity */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { requestFullRoster } from "../lib/roster-delta";
import { visiblePoll } from "../lib/poll";
import type { Screen } from "../types/core";
import type { Character, PlayerRecord, VersionedCharacterCommit } from "../types/character";
import type { Jutsu, SavedBloodline } from "../types/combat";
import type { EnhancedClanData } from "../types/clan";
import type { Pet } from "../types/pet";
import type { PetArenaOpponent } from "../data/pet-arena-opponents";
import { BattleArenaLobby } from "../features/arena/components/BattleArenaLobby";
import { ArenaDistrictLobby } from "../features/arena/components/ArenaDistrictLobby";
import type { ArenaDistrictTab, BattleArenaLobbyTab } from "../features/arena/types";
import { hasActiveTeamArenaMatch } from "../lib/screen-guards";
import { readArenaTab, rememberArenaTab } from "../lib/arena-navigation";
import { getBloodlineMultiplier } from "../lib/combat-math";
import { enhanceClanData } from "../lib/clan-math";
import { fetchClanData } from "../lib/clan-api";
import { activeCarriedPets } from "../lib/entitlements";
import { availablePetBattleCount, isPetOnExpedition } from "../lib/pet";
import { publicEligiblePets } from "../lib/public-pet-roster";
import type { PlayerRankedAuthority } from "../lib/player-ranked-authority";
import type { RankedQueueClientSession } from "../lib/ranked-queue-lifecycle";
import type { PvpRecoveryContext } from "../lib/pvp-pending-session";
import { fetchArenaActiveFights, verifyPvpSpectatorBattle } from "../lib/sector-spectate";
import { pvpSessionEnvironment, stringifyPvpSessionPayload } from "../lib/pvp-session";
import { createPvpSessionWithRecovery } from "../lib/pvp-session-create";
import {
    useRankedQueue,
    RANKED_QUEUE_REQUEST_TIMEOUT_MS,
    type RankedQueueMatch,
} from "../features/arena/hooks/use-ranked-queue";
import { publishedPracticeOpponentForLevel } from "../lib/creator-event-practice";
import { requestAiFight } from "../lib/ai-fight-request";
import { makeId } from "../lib/utils";
import {
    loadArenaActiveFights,
    loadArenaTournament,
    loadDojoCircuitEnabled,
    finalizeArenaTournamentWinner,
    saveArenaTournament,
    savePendingClanPetBattle,
    type ArenaSpectatorFight,
    type ArenaTournament,
} from "../lib/world-state";
import {
    type DuelChallenge
} from "../App";
import { isFullAdminAccountName } from "../lib/admin-identity";

type ArenaProps = {
    lobbyMode?: "battleArena" | "arenaDistrict";
    /** Art overrides for the Team Arena board. */
    sharedImages?: Record<string, string>;
    character: Character;
    updateCharacter: (character: Character) => void;
    onVersionedCharacter: VersionedCharacterCommit;
    savedBloodlines: SavedBloodline[];
    creatorJutsus: Jutsu[];
    playerRoster: PlayerRecord[];
    duelChallenges: DuelChallenge[];
    setDuelChallenges: Dispatch<SetStateAction<DuelChallenge[]>>;
    setScreen: (screen: Screen) => void;
    setPvpBattleId?: (id: string) => void;
    setPvpRole?: (role: "p1" | "p2") => void;
    setPvpBattleContext?: (context: PvpRecoveryContext) => void;
    returnToSpectateTab?: boolean;
    onSpectateReturnConsumed?: () => void;
    setPendingPetBattleOpponent?: (opponent: PetArenaOpponent | null) => void;
    onAcceptChallenge: (challenge: DuelChallenge) => void;
    onDeclineChallenge: (challenge: DuelChallenge) => void;
    onAcceptPetChallenge?: (challenge: DuelChallenge) => void;
};

type PlayerChallengeOutcome = "sent" | "rejected" | "unknown" | "retired";

type PlayerChallengeResult = Readonly<{
    outcome: PlayerChallengeOutcome;
    challengeId?: string;
}>;

/**
 * Battle Arena and Arena District are lobby surfaces only.
 *
 * Solo combat is admitted by requestAiFight and rendered by AiFightHost's
 * server-owned MissionArenaFight. Player combat is admitted by App's canonical
 * challenge handler and rendered by PvpBattleScreen. This component must never
 * grow a local HP/AP/turn reducer or restore a retired browser battle snapshot.
 */
export function Arena({
    lobbyMode = "battleArena",
    sharedImages,
    character,
    updateCharacter,
    onVersionedCharacter,
    savedBloodlines,
    creatorJutsus,
    playerRoster,
    duelChallenges,
    setDuelChallenges,
    setScreen,
    setPvpBattleId,
    setPvpRole,
    setPvpBattleContext,
    returnToSpectateTab = false,
    onSpectateReturnConsumed,
    setPendingPetBattleOpponent,
    onAcceptChallenge,
    onDeclineChallenge,
    onAcceptPetChallenge,
}: ArenaProps) {
    const {
        playerRankedEnabled,
        rankedQueueActive,
        rankedQueueSize,
        rankedMutationsAvailable,
        joinRankedQueue,
        leaveRankedQueue,
        isRankedSessionCurrent,
    } = useRankedQueue({ character, launchRankedMatch });
    const [tournamentFightActive, setTournamentFightActive] = useState(false);
    const [aiLevel, setAiLevel] = useState(character.level);
    const [sparSearch, setSparSearch] = useState("");
    const [activeArenaTab, setActiveArenaTab] = useState<ArenaDistrictTab>(() => {
        try { if (sessionStorage.getItem('tournament-resume')) return 'tournaments'; } catch { /* optional recovery marker */ }
        return returnToSpectateTab ? 'spectate' : readArenaTab(character.name, 'district');
    });
    // Lists every account, not just those active this week (lib/roster-delta.ts).
    useEffect(requestFullRoster, []);
    useEffect(() => {
        if (!returnToSpectateTab) return;
        setActiveArenaTab("spectate");
        onSpectateReturnConsumed?.();
    }, [returnToSpectateTab, onSpectateReturnConsumed]);
    // Open on Team Arena when a live 2v2 breadcrumb is present, so a refresh
    // mid-fight lands back on the board instead of the default Spar tab. The
    // match itself is re-entered from authoritative presence, not this key —
    // the key only decides which tab to show first.
    const [battleArenaTab, setBattleArenaTab] = useState<BattleArenaLobbyTab>(
        () => (hasActiveTeamArenaMatch() ? "teamArena" : readArenaTab(character.name, 'battle')),
    );
    useEffect(() => { rememberArenaTab(character.name, 'district', activeArenaTab); }, [character.name, activeArenaTab]);
    useEffect(() => { rememberArenaTab(character.name, 'battle', battleArenaTab); }, [character.name, battleArenaTab]);
    const [arenaTournament, setArenaTournament] = useState<ArenaTournament | null>(() => loadArenaTournament());
    const [dojoCircuitEnabled, setDojoCircuitEnabled] = useState(() => loadDojoCircuitEnabled());
    const [tournamentWinnerBusy, setTournamentWinnerBusy] = useState(false);
    // One lobby challenge at a time: a double tap must not send it twice.
    const challengeInFlight = useRef(false);
    const [challengeBusy, setChallengeBusy] = useState(false);
    const [spectatorFights, setSpectatorFights] = useState<ArenaSpectatorFight[]>(() => loadArenaActiveFights());
    async function refreshSpectatorFights() {
        try {
            setSpectatorFights(await fetchArenaActiveFights());
        } catch {
            // Keep the last known board; the next poll or manual refresh retries.
        }
    }
    const [opponentClanData, setOpponentClanData] = useState<EnhancedClanData | null>(null);

    const combatEligiblePets = activeCarriedPets<Pet>(character);
    const incomingChallenges = duelChallenges.filter((challenge) =>
        !challenge.accepted &&
        !challenge.declined &&
        challenge.toName.toLowerCase() === character.name.toLowerCase()
    );

    useEffect(() => {
        const refreshArenaState = () => {
            setArenaTournament(loadArenaTournament());
            const enabled = loadDojoCircuitEnabled();
            setDojoCircuitEnabled(enabled);
            if (!enabled) setActiveArenaTab((tab) => tab === "dojoCircuit" ? "ranked" : tab);
        };
        refreshArenaState();
        return visiblePoll(refreshArenaState, 5000);
    }, []);

    useEffect(() => {
        if (lobbyMode !== "arenaDistrict" || activeArenaTab !== "spectate") return;
        void refreshSpectatorFights();
        return visiblePoll(() => { void refreshSpectatorFights(); }, 10_000);
    }, [lobbyMode, activeArenaTab]);

    useEffect(() => {
        let active = true;
        if (!character.clan) {
            setOpponentClanData(null);
            return () => { active = false; };
        }
        fetchClanData(character.clan)
            .then(async (data) => {
                const activeWar = data ? enhanceClanData(data).activeWar : undefined;
                if (!activeWar?.opponentClan) return null;
                return fetchClanData(activeWar.opponentClan);
            })
            .then((data) => {
                if (active) setOpponentClanData(data ? enhanceClanData(data) : null);
            })
            .catch(() => {
                if (active) setOpponentClanData(null);
            });
        return () => { active = false; };
    }, [character.clan]);

    function beginAiBattle() {
        if (!requestAiFight({
            opponentId: publishedPracticeOpponentForLevel(aiLevel),
            opponentLevel: aiLevel,
            practiceLevel: aiLevel,
            battleKind: "practice",
            returnScreen: "arena",
        })) {
            alert("The practice battle could not open. No fight was started.");
        }
    }

    async function challengePlayer(
        opponent: PlayerRecord,
        mode: DuelChallenge["mode"] = "standard",
        clanWarPoints = 0,
        party = false,
        rankedAuthority?: PlayerRankedAuthority,
        rankedSession?: RankedQueueClientSession,
    ): Promise<PlayerChallengeResult> {
        if (mode === "ranked" && !rankedAuthority) {
            alert("This ranked match could not be verified. Rejoin the ranked queue.");
            return { outcome: "rejected" };
        }
        const rankedChallengeCurrent = () => mode !== "ranked" || Boolean(
            rankedSession && isRankedSessionCurrent(rankedSession),
        );
        if (!rankedChallengeCurrent()) {
            alert("That ranked queue session is no longer current. Rejoin the queue.");
            return { outcome: "retired" };
        }
        const isPetMode = mode === "clanWarPet" || mode === "rankedPet";
        const availablePetCount = availablePetBattleCount(combatEligiblePets);
        if (isPetMode && availablePetCount < 1) {
            alert("You need a pet that is not on an expedition before sending a pet battle challenge.");
            return { outcome: "rejected" };
        }
        if (party && availablePetCount < 2) {
            alert("A 2v2 pet battle needs two pets not away on an expedition.");
            return { outcome: "rejected" };
        }
        const knownPetTarget = isPetMode
            ? playerRoster.find((player) => player.name.toLowerCase() === opponent.name.toLowerCase())
            : undefined;
        if (knownPetTarget && availablePetBattleCount(publicEligiblePets(knownPetTarget)) < (party ? 2 : 1)) {
            alert(`${opponent.name} does not have a pet available for battle.`);
            return { outcome: "rejected" };
        }

        const challengePet = isPetMode
            ? combatEligiblePets.find((pet) => pet.id === character.activePetId && !isPetOnExpedition(pet))
                ?? combatEligiblePets.find((pet) => !isPetOnExpedition(pet))
            : undefined;
        const petBattleSeed = isPetMode ? Date.now() + Math.floor(Math.random() * 100000) : undefined;
        const partyPetIds: [string, string] | null = party && challengePet
            ? (() => {
                const reserve = combatEligiblePets
                    .filter((pet) => !isPetOnExpedition(pet) && pet.id !== challengePet.id)
                    .sort((left, right) => (right.level ?? 0) - (left.level ?? 0))[0];
                return reserve ? [challengePet.id, reserve.id] : null;
            })()
            : null;
        let petRankedToken: string | undefined;
        if (mode === "rankedPet") {
            try {
                const response = await fetch("/api/pet/ranked-start", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ opponentName: opponent.name, petId: challengePet?.id, seed: petBattleSeed }),
                });
                if (response.ok) {
                    petRankedToken = ((await response.json()) as { matchToken?: string }).matchToken;
                }
            } catch { /* The existing local rating estimate remains the display fallback. */ }
        }

        const challenge: DuelChallenge = {
            id: makeId(),
            fromName: character.name,
            toName: opponent.name,
            challenger: { ...character, pets: combatEligiblePets },
            challengerJutsus: getPvpJutsuLoadout(savedBloodlines, creatorJutsus, character),
            challengerBloodlineMult: getBloodlineMultiplier(character, savedBloodlines),
            challengerPetId: challengePet?.id,
            petBattleSeed,
            challengerPetRating: mode === "rankedPet" ? (character.petRankedRating ?? 1000) : undefined,
            petRankedToken,
            createdAt: Date.now(),
            mode,
            ...(mode === "ranked" ? rankedAuthority : {}),
            clanWarPoints,
            ...(partyPetIds ? { petParty: true, challengerPetIds: partyPetIds } : {}),
        };
        const result = (outcome: PlayerChallengeOutcome): PlayerChallengeResult => ({
            outcome,
            challengeId: challenge.id,
        });
        try {
            if (!rankedChallengeCurrent()) return result("retired");
            const response = await fetch("/api/player/challenge", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ targetName: opponent.name, challenge }),
                ...(mode === "ranked" ? { signal: AbortSignal.timeout(RANKED_QUEUE_REQUEST_TIMEOUT_MS) } : {}),
            });
            if (!rankedChallengeCurrent()) return result("retired");
            if (!response.ok) {
                const data = await response.json().catch(() => ({} as { error?: string }));
                if (!rankedChallengeCurrent()) return result("retired");
                // The API may persist the authoritative record before a later
                // enqueue/kick failure produces 5xx. Only an application-level
                // 4xx proves this challenge was rejected before its commit.
                const definitiveRejection = response.status >= 400 && response.status < 500;
                if (mode === "ranked" && !definitiveRejection) {
                    alert("Ranked challenge delivery could not be confirmed. It may still arrive; matchmaking will unlock when it settles or expires.");
                } else {
                    alert(data?.error ?? `${opponent.name} is not reachable live right now. Challenge was not sent.`);
                }
                return result(definitiveRejection ? "rejected" : "unknown");
            }
            setDuelChallenges((current) => [
                ...current.filter((candidate) => !(
                    candidate.fromName === character.name &&
                    !candidate.accepted &&
                    !candidate.declined &&
                    !candidate.battleId
                )),
                challenge,
            ]);
            alert(`${mode === "ranked" ? "Ranked challenge" : mode === "rankedPet" ? "Ranked pet challenge" : mode === "clanWarPet" ? (partyPetIds ? "2v2 pet challenge" : "Pet challenge") : "Challenge"} sent to ${opponent.name}.`);
            return result("sent");
        } catch {
            if (!rankedChallengeCurrent()) return result("retired");
            if (mode === "ranked") {
                alert("Ranked challenge delivery could not be confirmed. It may still arrive; matchmaking will unlock when it settles or expires.");
            } else {
                alert(`${opponent.name} is not reachable live right now. Challenge was not sent.`);
            }
            return result("unknown");
        }
    }

    /** The lobby buttons' entry point: ignores taps while a challenge is still being sent. */
    function sendLobbyChallenge(...args: Parameters<typeof challengePlayer>) {
        if (challengeInFlight.current) return;
        challengeInFlight.current = true;
        setChallengeBusy(true);
        void challengePlayer(...args).finally(() => {
            challengeInFlight.current = false;
            setChallengeBusy(false);
        });
    }

    async function launchRankedMatch(
        match: RankedQueueMatch,
        rankedAuthority: PlayerRankedAuthority,
        rankedSession: RankedQueueClientSession,
    ): Promise<"started" | "rejected"> {
        if (!isRankedSessionCurrent(rankedSession)) return "rejected";
        if (!setPvpBattleId || !setPvpRole || !setPvpBattleContext) {
            alert("Ranked combat is unavailable until the battle screen is ready.");
            return "rejected";
        }
        if (match.battleId) {
            setPvpBattleId(match.battleId);
            setPvpRole(match.initiator ? "p1" : "p2");
            setPvpBattleContext({ mode: "ranked" });
            setScreen("pvpBattle");
            return "started";
        }
        if (!match.initiator) return "rejected";

        const createBody = stringifyPvpSessionPayload({
            p1Character: { name: character.name },
            p2Character: { name: match.opponent },
            ranked: true,
            rankedKind: "player",
            ...rankedAuthority,
            ...pvpSessionEnvironment(true, "central", undefined, undefined),
        });
        const created = await createPvpSessionWithRecovery(fetch, character.name, createBody);
        // The session may have committed while its UI owner changed. Preserve
        // that authoritative admission, but never route a stale account into it.
        if (!isRankedSessionCurrent(rankedSession)) return "started";
        if (created.kind === "rejected") {
            alert(created.error);
            return "rejected";
        }
        const battleId = created.kind === "recovered" ? created.pending.battleId : created.battleId;
        setPvpBattleId(battleId);
        setPvpRole(created.kind === "recovered" ? created.pending.role : "p1");
        setPvpBattleContext(created.kind === "recovered" ? created.pending.context : { mode: "ranked" });
        setScreen("pvpBattle");
        return "started";
    }

    function startTournament() {
        const participants = [character.name, ...playerRoster.map((player) => player.name)]
            .filter((name, index, names) => names.indexOf(name) === index);
        const tournament: ArenaTournament = {
            id: `tourney-${Date.now()}`,
            name: "Dojo Circuit",
            createdBy: character.name,
            startsAt: Date.now(),
            endsAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
            matchDeadline: Date.now() + 24 * 60 * 60 * 1000,
            participants,
            advancedPlayers: [],
        };
        saveArenaTournament(tournament);
        setArenaTournament(tournament);
    }

    function advanceTournamentPlayer(playerName: string) {
        if (!arenaTournament) return;
        const next = {
            ...arenaTournament,
            advancedPlayers: [...arenaTournament.advancedPlayers, playerName]
                .filter((name, index, names) => names.indexOf(name) === index),
        };
        saveArenaTournament(next);
        setArenaTournament(next);
    }

    function clearTournament() {
        saveArenaTournament(null);
        setArenaTournament(null);
    }

    async function declareTournamentWinner(playerName: string) {
        if (!arenaTournament || tournamentWinnerBusy) return;
        setTournamentWinnerBusy(true);
        try {
            const settled = await finalizeArenaTournamentWinner(arenaTournament.id, playerName);
            if (!settled) {
                alert("Tournament finalization could not be confirmed. Advance the winner first, then try again.");
                return;
            }
            setArenaTournament(settled.tournament);
            alert(`${settled.tournament.winnerName ?? playerName} is the official tournament champion. Their win and achievements were credited.`);
        } finally {
            setTournamentWinnerBusy(false);
        }
    }

    const availablePetCount = availablePetBattleCount(combatEligiblePets);
    const sparOpponents = sparSearch.trim()
        ? playerRoster.filter((player) =>
            player.name !== character.name &&
            player.name.toLowerCase().includes(sparSearch.trim().toLowerCase())
        )
        : [];

    if (lobbyMode === "battleArena") {
        const incomingSpars = incomingChallenges.filter((challenge) =>
            !challenge.clanWarPoints &&
            challenge.mode !== "ranked" &&
            challenge.mode !== "clanWarPet" &&
            !challenge.sectorAttack
        );
        const incomingPetSpars = incomingChallenges.filter((challenge) =>
            challenge.mode === "clanWarPet" && !challenge.clanWarPoints
        );
        return (
            <BattleArenaLobby
                character={character}
                updateCharacter={updateCharacter}
                playerRoster={playerRoster}
                activeTab={battleArenaTab}
                aiLevel={aiLevel}
                sparSearch={sparSearch}
                sparOpponents={sparOpponents}
                incomingSpars={incomingSpars}
                incomingPetSpars={incomingPetSpars}
                availablePetCount={availablePetCount}
                onBack={() => setScreen("village")}
                onTabChange={setBattleArenaTab}
                onAiLevelChange={setAiLevel}
                onBeginAiBattle={beginAiBattle}
                onSparSearchChange={setSparSearch}
                onSendDirectSpar={(name) => {
                    if (!name || name === character.name) return;
                    const stub = {
                        name,
                        level: 1,
                        village: "",
                        specialty: "Ninjutsu",
                        character: { ...character, name } as Character,
                        currentSector: 0,
                        lastSeenAt: Date.now(),
                    } as PlayerRecord;
                    sendLobbyChallenge(stub);
                }}
                onChallengePlayer={sendLobbyChallenge}
                challengeBusy={challengeBusy}
                onAcceptChallenge={onAcceptChallenge}
                onDeclineChallenge={onDeclineChallenge}
                onAcceptPetChallenge={onAcceptPetChallenge}
                onOpenPetArena={() => setScreen("petArena")}
                onOpenCardHall={() => setScreen("shinobiTiles")}
                sharedImages={sharedImages}
            />
        );
    }

    const clanWarOpponents = opponentClanData
        ? opponentClanData.members
            .map((member) => playerRoster.find((player) => player.name === member.name))
            .filter((player): player is PlayerRecord => Boolean(player))
        : [];
    const incomingClanWarChallenges = incomingChallenges.filter((challenge) => Boolean(challenge.clanWarPoints));
    const activeSpectatorFights = spectatorFights.filter((fight) => fight.battleId);
    const pendingSpectatorChallenges = duelChallenges.filter((challenge) =>
        !challenge.accepted &&
        !challenge.declined &&
        (Boolean(challenge.clanWarPoints) || challenge.mode === "ranked")
    );
    const tournamentRemaining = arenaTournament ? Math.max(0, arenaTournament.endsAt - Date.now()) : 0;
    const matchRemaining = arenaTournament ? Math.max(0, arenaTournament.matchDeadline - Date.now()) : 0;

    const acceptDistrictChallenge = (challenge: DuelChallenge) => {
        if (challenge.mode !== "clanWarPet") {
            onAcceptChallenge(challenge);
            return;
        }
        const challengerPet = challenge.challenger.pets.find((pet) =>
            pet.id === challenge.challengerPetId && !isPetOnExpedition(pet)
        ) ?? challenge.challenger.pets.find((pet) => !isPetOnExpedition(pet));
        const responderPet = combatEligiblePets.find((pet) =>
            pet.id === character.activePetId && !isPetOnExpedition(pet)
        ) ?? combatEligiblePets.find((pet) => !isPetOnExpedition(pet));
        if (!challengerPet || !responderPet) {
            alert("Both players need a pet before this pet battle can start.");
            return;
        }
        savePendingClanPetBattle({
            clanName: character.clan,
            points: challenge.clanWarPoints ?? 25,
            opponentName: challenge.fromName,
            createdAt: Date.now(),
        });
        setDuelChallenges((current) => current.filter((candidate) => candidate.id !== challenge.id));
        fetch("/api/player/challenge", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                targetName: challenge.toName,
                fromName: challenge.fromName,
                challengeId: challenge.id,
            }),
        }).catch(() => {});
        fetch("/api/player/challenge", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                targetName: challenge.fromName,
                challenge: {
                    ...challenge,
                    accepted: true,
                    fromName: character.name,
                    toName: challenge.fromName,
                    responderPetId: responderPet.id,
                    responderPet,
                },
            }),
        }).catch(() => {});
        setPendingPetBattleOpponent?.({
            owner: challenge.fromName,
            pet: challengerPet,
            battleSeed: challenge.petBattleSeed,
        });
        setScreen("petArena");
    };

    const spectateFight = async (fight: ArenaSpectatorFight) => {
        if (!fight.battleId || !setPvpBattleId || !setPvpRole) {
            alert("Spectating is currently unavailable.");
            return;
        }
        try {
            await verifyPvpSpectatorBattle(fight.battleId, character.name);
        } catch (error) {
            alert(error instanceof Error ? error.message : "Could not open this fight. Try again.");
            return;
        }
        setPvpBattleContext?.({ spectatingFromScreen: lobbyMode });
        setPvpBattleId(fight.battleId);
        setPvpRole("p1");
        setScreen("pvpBattle");
    };

    return (
        <ArenaDistrictLobby
            navigate={setScreen}
            sharedImages={sharedImages}
            character={character}
            onVersionedCharacter={onVersionedCharacter}
            activeTab={activeArenaTab}
            tournamentFightActive={tournamentFightActive} onTournamentFightStateChange={setTournamentFightActive}
            hasAvailablePet={combatEligiblePets.some((pet) => !isPetOnExpedition(pet))}
            availablePetCount={availablePetCount}
            opponentClanData={opponentClanData}
            clanWarOpponents={clanWarOpponents}
            incomingClanWarChallenges={incomingClanWarChallenges}
            arenaTournament={arenaTournament}
            dojoCircuitEnabled={dojoCircuitEnabled}
            tournamentRemaining={tournamentRemaining}
            matchRemaining={matchRemaining}
            isAdminTournamentManager={isFullAdminAccountName(character.name)}
            playerRankedEnabled={playerRankedEnabled && rankedMutationsAvailable}
            rankedQueueActive={rankedQueueActive}
            rankedQueueSize={rankedQueueSize}
            spectatorFights={activeSpectatorFights}
            pendingSpectatorChallenges={pendingSpectatorChallenges}
            onBack={() => setScreen("centralHub")}
            onTabChange={(tab) => tab === 'dojoCircuit' ? setScreen('dojoCircuit') : setActiveArenaTab(tab)}
            onChallengePlayer={sendLobbyChallenge}
            challengeBusy={challengeBusy}
            onAcceptDistrictChallenge={acceptDistrictChallenge}
            onDeclineChallenge={onDeclineChallenge}
            onAdvanceTournamentPlayer={advanceTournamentPlayer}
            onDeclareTournamentWinner={declareTournamentWinner}
            tournamentWinnerBusy={tournamentWinnerBusy}
            onClearTournament={clearTournament}
            onStartTournament={startTournament}
            onJoinRankedQueue={joinRankedQueue}
            onLeaveRankedQueue={leaveRankedQueue}
            onRefreshFights={() => { void refreshSpectatorFights(); }}
            onSpectateFight={spectateFight}
            onViewPendingChallenge={() => alert("This fight has not started yet.")}
            onOpenPetLadder={(mode) => {
                sessionStorage.setItem("petLadder.mode", mode);
                setScreen("petLadder");
            }}
        />
    );
}
