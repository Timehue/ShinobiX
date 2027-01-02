import { rememberPetLadderMode } from "../lib/pet-ladder-mode";
import { getPvpJutsuLoadout } from "../lib/jutsu-loadout";
/* eslint-disable react-hooks/set-state-in-effect */
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { requestFullRoster } from "../lib/roster-delta";
import { visiblePoll } from "../lib/poll";
import type { Screen } from "../types/core";
import type { BeginWalletReceipt, Character, PlayerRecord, VersionedCharacterCommit } from "../types/character";
import type { Jutsu, SavedBloodline } from "../types/combat";
import type { Pet } from "../types/pet";
import { BattleArenaLobby } from "../features/arena/components/BattleArenaLobby";
import { ArenaDistrictLobby } from "../features/arena/components/ArenaDistrictLobby";
import type { ArenaDistrictTab, BattleArenaLobbyTab } from "../features/arena/types";
import { hasActiveTeamArenaMatch } from "../lib/screen-guards";
import { ARENA_TOURNAMENT_REQUEST, readArenaTab, rememberArenaTab } from "../lib/arena-navigation";
import { getBloodlineMultiplier } from "../lib/combat-math";
import { openPetSpar } from "../lib/arena-handoff";
import { activeCarriedPets } from "../lib/entitlements";
import { useBreedingParentIds } from "../lib/use-breeding-parents";
import { arenaCarriedRoster } from "../lib/pet-ranked-roster";
import type { PlayerRankedAuthority } from "../lib/player-ranked-authority";
import type { RankedQueueClientSession } from "../lib/ranked-queue-lifecycle";
import type { PvpRecoveryContext } from "../lib/pvp-pending-session";
import { fetchArenaActiveFights, verifyPvpSpectatorBattle } from "../lib/sector-spectate";
import { pvpSessionEnvironment, stringifyPvpSessionPayload } from "../lib/pvp-session";
import { createPvpSessionWithRecovery } from "../lib/pvp-session-create";
import {
    useRankedQueue,
    type RankedQueueMatch,
} from "../features/arena/hooks/use-ranked-queue";
import { publishedPracticeOpponentForLevel } from "../lib/creator-event-practice";
import { requestAiFight } from "../lib/ai-fight-request";
import { createDuelSender } from "../lib/duel-challenge";
import {
    loadArenaActiveFights,
    loadDojoCircuitEnabled,
    type ArenaSpectatorFight,
} from "../lib/world-state";
import {
    type DuelChallenge
} from "../App";

type ArenaProps = {
    lobbyMode?: "battleArena" | "arenaDistrict";
    /** Art overrides for the Team Arena board. */
    sharedImages?: Record<string, string>;
    character: Character;
    beginWalletReceipt: BeginWalletReceipt;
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
    onAcceptChallenge: (challenge: DuelChallenge) => void;
    onDeclineChallenge: (challenge: DuelChallenge) => void;
    onAcceptPetChallenge: (challenge: DuelChallenge) => void;
};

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
    beginWalletReceipt,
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
    useEffect(() => {
        const openBracket = (event: Event) => {
            if (!tournamentFightActive && (event as CustomEvent<string>).detail === character.name) setActiveArenaTab("tournaments");
        };
        window.addEventListener(ARENA_TOURNAMENT_REQUEST, openBracket);
        return () => window.removeEventListener(ARENA_TOURNAMENT_REQUEST, openBracket);
    }, [character.name, tournamentFightActive]);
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
    const [dojoCircuitEnabled, setDojoCircuitEnabled] = useState(() => loadDojoCircuitEnabled());
    // One lobby challenge at a time: a double tap must not send it twice.
    const [sendDuel] = useState(createDuelSender);
    const challengeInFlight = useRef(false);
    const lobbyVisit = useRef(0);
    useLayoutEffect(() => () => { lobbyVisit.current++; }, [character.name]);
    const [challengeBusy, setChallengeBusy] = useState(false);
    const [spectatorFights, setSpectatorFights] = useState<ArenaSpectatorFight[]>(() => loadArenaActiveFights());
    const boardRead = useRef<AbortController | null>(null);
    const watchRead = useRef<AbortController | null>(null);
    const [boardError, setBoardError] = useState("");
    const [openingFight, setOpeningFight] = useState("");
    useLayoutEffect(() => {
        setOpeningFight("");
        setBoardError("");
        return () => {
            boardRead.current?.abort();
            watchRead.current?.abort();
        };
    }, [activeArenaTab, lobbyMode, character.name]);
    async function refreshSpectatorFights() {
        boardRead.current?.abort();
        const visit = new AbortController();
        boardRead.current = visit;
        try {
            const fights = await fetchArenaActiveFights(fetch, AbortSignal.any([visit.signal, AbortSignal.timeout(10_000)]));
            if (visit.signal.aborted) return;
            setSpectatorFights(fights);
            setBoardError("");
        } catch {
            if (!visit.signal.aborted) setBoardError("The live board could not refresh. Try again in a moment.");
        }
    }
    const breedingParents = useBreedingParentIds(character);

    const combatEligiblePets = activeCarriedPets<Pet>(character);
    const incomingChallenges = duelChallenges.filter((challenge) =>
        !challenge.accepted &&
        !challenge.declined &&
        challenge.toName.toLowerCase() === character.name.toLowerCase()
    );

    useEffect(() => {
        const refreshArenaState = () => {
            const enabled = loadDojoCircuitEnabled();
            setDojoCircuitEnabled(enabled);
            if (!enabled) setActiveArenaTab((tab) => tab === "dojoCircuit" ? "ranked" : tab);
        };
        refreshArenaState();
        return visiblePoll(refreshArenaState, 5000);
    }, []);

    useEffect(() => {
        if (lobbyMode !== "arenaDistrict" || activeArenaTab !== "spectate") return;
        return visiblePoll(refreshSpectatorFights, 10_000, 0, { immediate: true });
    }, [lobbyMode, activeArenaTab, character.name]);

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

    async function challengePlayer(toName: string) {
        const visit = lobbyVisit.current;
        const delivery = await sendDuel({ fromName: character.name, toName, mode: "standard" });
        if (lobbyVisit.current !== visit) return;
        if (delivery.outcome !== "sent") {
            alert(delivery.error);
            return;
        }

        // The lobby needs a local preview, but the server reads its own save.
        const challenge: DuelChallenge = {
            ...delivery.challenge,
            challenger: { ...character, pets: combatEligiblePets },
            challengerJutsus: getPvpJutsuLoadout(savedBloodlines, creatorJutsus, character),
            challengerBloodlineMult: getBloodlineMultiplier(character, savedBloodlines),
            createdAt: delivery.createdAt,
        };
        setDuelChallenges((current) => [
            ...current.filter((candidate) => !(
                candidate.fromName === character.name &&
                !candidate.accepted &&
                !candidate.declined &&
                !candidate.battleId
            )),
            challenge,
        ]);
        alert(`Challenge sent to ${toName}.`);
    }

    /** The lobby buttons' entry point: ignores taps while a challenge is still being sent. */
    function sendLobbyChallenge(name: string) {
        const opponent = name.trim();
        if (challengeInFlight.current || !opponent || opponent.toLowerCase() === character.name.trim().toLowerCase()) return;
        challengeInFlight.current = true;
        setChallengeBusy(true);
        void challengePlayer(opponent).finally(() => {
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
        const created = await createPvpSessionWithRecovery(fetch, character.name, createBody, {
            isCurrent: () => isRankedSessionCurrent(rankedSession),
        }).catch(error => {
            if (!isRankedSessionCurrent(rankedSession)) return null;
            throw error;
        });
        // The session may have committed while its UI owner changed. Preserve
        // that authoritative admission, but never route a stale account into it.
        if (!created || !isRankedSessionCurrent(rankedSession)) return "started";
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

    const availablePetCount = arenaCarriedRoster(character, breedingParents).filter(entry => !entry.unavailable).length;
    const sparOpponents = sparSearch.trim()
        ? playerRoster.filter((player) =>
            player.name.toLowerCase() !== character.name.toLowerCase() &&
            player.name.toLowerCase().includes(sparSearch.trim().toLowerCase())
        )
        : [];

    if (lobbyMode === "battleArena") {
        const incomingSpars = incomingChallenges.filter((challenge) =>
            !challenge.clanWarPoints && !challenge.kageChallengeId &&
            challenge.mode !== "ranked" &&
            challenge.mode !== "clanWarPet" &&
            !challenge.sectorAttack
        );
        const incomingPetSpars = incomingChallenges.filter((challenge) =>
            challenge.mode === "clanWarPet"
        );
        return (
            <BattleArenaLobby
                character={character}
                onVersionedCharacter={onVersionedCharacter}
                beginWalletReceipt={beginWalletReceipt}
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
                onSendDirectSpar={sendLobbyChallenge}
                onInvitePetSpar={(name) => openPetSpar(character.name, name, setScreen)}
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

    const incomingClanWarChallenges = incomingChallenges.filter((challenge) => Boolean(challenge.clanWarPoints));
    const activeSpectatorFights = spectatorFights.filter((fight) => fight.battleId);
    const pendingSpectatorChallenges = duelChallenges.filter((challenge) =>
        !challenge.accepted &&
        !challenge.declined &&
        (Boolean(challenge.clanWarPoints) || challenge.mode === "ranked")
    );

    const acceptDistrictChallenge = (challenge: DuelChallenge) => {
        if (challenge.mode !== "clanWarPet") {
            onAcceptChallenge(challenge);
            return;
        }
        onAcceptPetChallenge(challenge);
    };

    const spectateFight = async (fight: ArenaSpectatorFight) => {
        if (!fight.battleId || !setPvpBattleId || !setPvpRole) {
            alert("Spectating is currently unavailable.");
            return;
        }
        watchRead.current?.abort();
        const visit = new AbortController();
        watchRead.current = visit;
        setOpeningFight(fight.battleId);
        try {
            await verifyPvpSpectatorBattle(fight.battleId, character.name, fight.fighters, fetch,
                AbortSignal.any([visit.signal, AbortSignal.timeout(10_000)]));
        } catch (error) {
            if (!visit.signal.aborted) alert(error instanceof Error ? error.message : "Could not open this fight. Try again.");
            return;
        } finally {
            if (!visit.signal.aborted) setOpeningFight("");
        }
        if (visit.signal.aborted) return;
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
            hasAvailablePet={availablePetCount > 0}
            availablePetCount={availablePetCount}
            incomingClanWarChallenges={incomingClanWarChallenges}
            dojoCircuitEnabled={dojoCircuitEnabled}
            playerRankedEnabled={playerRankedEnabled}
            rankedMutationsAvailable={rankedMutationsAvailable}
            rankedQueueActive={rankedQueueActive}
            rankedQueueSize={rankedQueueSize}
            spectatorFights={activeSpectatorFights}
            boardError={boardError}
            openingFight={openingFight}
            pendingSpectatorChallenges={pendingSpectatorChallenges}
            onBack={() => setScreen("centralHub")}
            onTabChange={(tab) => tab === 'dojoCircuit' ? setScreen('dojoCircuit') : setActiveArenaTab(tab)}
            onAcceptDistrictChallenge={acceptDistrictChallenge}
            onDeclineChallenge={onDeclineChallenge}
            onJoinRankedQueue={joinRankedQueue}
            onLeaveRankedQueue={leaveRankedQueue}
            onRefreshFights={() => { void refreshSpectatorFights(); }}
            onSpectateFight={spectateFight}
            onViewPendingChallenge={() => alert("This fight has not started yet.")}
            onOpenPetLadder={(mode) => {
                rememberPetLadderMode(mode);
                setScreen("petLadder");
            }}
        />
    );
}
