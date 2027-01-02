/* eslint-disable react-hooks/set-state-in-effect, react-hooks/purity -- polling a server-owned operation projection; Date.now drives display-only countdowns. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClanBossPartyEnvelope } from "../../../shared/clan-boss-operation";
import type { Character, BattleHistoryEntry, VersionedCharacterCommit } from "../types/character";
import {
    fetchMyRun,
    fetchTowerState,
    submitTowerActionWithLostResponseRetry,
    type TowerActionInput,
    type TowerHostLoadout,
    type TowerSession,
} from "../lib/towers-api";
import { visiblePoll } from "../lib/poll";
import { playerSlug as accountSlug } from "../lib/utils";
import {
    applyClanBossPoll,
    isClanBossRun,
    fetchClanBoss,
    fetchClanBossParty,
    mutateClanBossParty,
    settleClanBossAssault,
    startClanBossAssault,
    type ClanBossView,
} from "../lib/clan-boss-api";
import { ClanBossPartyLobby, type ClanBossPartyAction } from "../components/ClanBossPartyLobby";
import { ClanBossOperationComms } from "../components/ClanBossOperationComms";
import "../styles/index/36-clan-boss-operation.css";
import { GameArtIcon } from "../components/GameArtIcon";
import { BattleTowerFight } from "./BattleTowerFight";
import {
    useCapabilityMutationAvailability,
    useCapabilityViewAvailability,
    useLiveCapabilities,
} from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed } from "../lib/live-capability-admission";
import oniPortrait from "../assets/clan-boss/clan-boss-oni.webp";
import leviathanPortrait from "../assets/clan-boss/clan-boss-leviathan.webp";
import kagePortrait from "../assets/clan-boss/clan-boss-kage.webp";
import golemPortrait from "../assets/clan-boss/clan-boss-golem.webp";
import { TAILED_BEAST_IDS, tailedBeastArtFor } from "../../../shared/tailed-beast-art";

const BOSS_PORTRAITS: Record<string, string> = {
    "oni-warlord": oniPortrait,
    "abyss-leviathan": leviathanPortrait,
    "fallen-kage": kagePortrait,
    "stone-golem": golemPortrait,
    ...Object.fromEntries(TAILED_BEAST_IDS.map((id) => [id, tailedBeastArtFor(id).portrait])),
};

function requestId(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID().replace(/-/g, "");
    return `cb${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
}

export function ClanBoss({ character, clanmates, hostLoadout, sharedImages, onRecordBattle, onVersionedCharacter }: {
    character: Character;
    clanmates: string[];
    hostLoadout?: TowerHostLoadout;
    sharedImages?: Record<string, string>;
    onRecordBattle?: (entry: BattleHistoryEntry) => void;
    onVersionedCharacter: VersionedCharacterCommit;
}) {
    const clanBossViewAvailability = useCapabilityViewAvailability("clanBoss");
    const partiesViewAvailability = useCapabilityViewAvailability("clanBossParties");
    const clanBossMutationAvailability = useCapabilityMutationAvailability("clanBoss");
    const partiesMutationAvailability = useCapabilityMutationAvailability("clanBossParties");
    const { mutationAvailability, viewAvailability } = useLiveCapabilities();
    const clanBossAvailable = capabilityAdmissionAllowed(clanBossViewAvailability);
    const partiesAvailable = capabilityAdmissionAllowed(partiesViewAvailability);
    const clanBossActionsAvailable = capabilityAdmissionAllowed(clanBossMutationAvailability);
    const partyActionsAvailable = capabilityAdmissionAllowed(partiesMutationAvailability);
    const [view, setView] = useState<ClanBossView | null>(null);
    const [partyState, setPartyState] = useState<ClanBossPartyEnvelope | null>(null);
    const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
    const [fight, setFight] = useState<{ runId: string; session: TowerSession } | null>(null);
    const [pendingRun, setPendingRun] = useState<{ runId: string; session: TowerSession } | null>(null);
    const [busy, setBusy] = useState(false);
    const [flash, setFlash] = useState("");
    const actionBusyRef = useRef(false);
    const revisions = useRef({ load: 0, roster: 0 });
    const startRequestRef = useRef<{ key: string; id: string; loadout?: TowerHostLoadout } | null>(null);
    const playerSlug = accountSlug(character.name);
    const partyServerDisabled = partyState?.errorCode === "parties-disabled";
    const partiesUsable = partiesAvailable && !partyServerDisabled;
    const partyActionsUsable = partiesUsable && partyActionsAvailable;

    const load = useCallback(async () => {
        if (!clanBossAvailable) return;
        const seq = ++revisions.current.load;
        const epoch = revisions.current.roster;
        const [nextView, nextParty] = await Promise.all([
            fetchClanBoss(character.name),
            partiesAvailable ? fetchClanBossParty(character.name) : Promise.resolve(null),
        ]);
        if (seq !== revisions.current.load) return;
        if (!nextView) {
            setLoadState("error");
            return;
        }
        setView(nextView);
        if (epoch === revisions.current.roster) {
            setPartyState(current => partiesAvailable ? applyClanBossPoll(current, nextParty) : null);
        }
        setLoadState("ready");
    }, [character.name, clanBossAvailable, partiesAvailable]);

    useEffect(() => {
        if (!clanBossAvailable) return;
        const pending = revisions.current;
        void load();
        return () => { pending.load++; pending.roster++; };
    }, [clanBossAvailable, load]);
    useEffect(() => {
        if (!clanBossAvailable || !partiesUsable) return;
        let alive = true;
        const poll = async () => {
            if (actionBusyRef.current) return;
            const epoch = revisions.current.roster;
            const next = await fetchClanBossParty(character.name);
            if (alive && epoch === revisions.current.roster) setPartyState(current => applyClanBossPoll(current, next));
        };
        const stop = visiblePoll(poll, 4_000);
        return () => { alive = false; stop(); };
    }, [character.name, clanBossAvailable, partiesUsable]);

    useEffect(() => {
        if (!clanBossAvailable || fight) return;
        let alive = true;
        const check = () => fetchMyRun(character.name)
            .then((run) => { if (alive) setPendingRun(isClanBossRun(run, character.name) ? run : null); })
            .catch(() => undefined);
        const stop = visiblePoll(check, 4_000, 0.1, { immediate: true });
        return () => { alive = false; stop(); };
    }, [character.name, clanBossAvailable, fight]);

    const act: ClanBossPartyAction = useCallback((action, extras = {}) => {
        if (!clanBossActionsAvailable || !partyActionsUsable
            || !capabilityAdmissionAllowed(mutationAvailability("clanBoss"))
            || !capabilityAdmissionAllowed(mutationAvailability("clanBossParties"))) {
            setFlash("Clan Boss party changes are paused. Existing party and operation state remain recoverable.");
            return;
        }
        if (actionBusyRef.current || !partyState) return;
        const candidateId = (action === "join" || action === "decline") && !partyState.party ? extras.target : undefined;
        const candidate = candidateId
            ? [...partyState.invitations, ...partyState.publicParties].find((entry) => entry.id === candidateId)
            : undefined;
        const party = partyState.party ?? candidate;
        if (action !== "create" && !party) return;
        // Ignore reads already in flight, including an old party after leaving.
        revisions.current.roster++;
        actionBusyRef.current = true;
        setBusy(true);
        setFlash("");
        void mutateClanBossParty({
            playerName: character.name,
            action,
            partyId: party?.id,
            expectedVersion: party?.version,
            target: candidateId ? undefined : extras.target,
            visibility: extras.visibility,
            ping: extras.ping,
            requestId: requestId(),
        }).then((next) => {
            if (!next.ok) {
                setFlash(next.error ?? "The party changed. Refresh and try again.");
                const conflict = next.party;
                if (conflict) setPartyState(current => current?.party?.id === conflict.id && conflict.version >= current.party.version
                    ? { ...current, party: conflict } : current);
                return;
            }
            setPartyState(next);
        }).finally(() => {
            actionBusyRef.current = false;
            setBusy(false);
        });
    }, [character.name, clanBossActionsAvailable, mutationAvailability, partyActionsUsable, partyState]);

    const start = useCallback(() => {
        if (!clanBossActionsAvailable || !capabilityAdmissionAllowed(mutationAvailability("clanBoss"))) {
            setFlash("New Clan Boss assaults are paused. Any accepted operation remains recoverable.");
            return;
        }
        const party = partiesUsable ? partyState?.party : undefined;
        const soloCompatibility = !partiesUsable;
        if (party && (!partyActionsUsable || !capabilityAdmissionAllowed(mutationAvailability("clanBossParties")))) {
            setFlash("New party assaults are temporarily paused. Your party remains together.");
            return;
        }
        if (actionBusyRef.current || (!party && !soloCompatibility) || (party && (party.leaderSlug !== playerSlug || !party.canStart))) return;
        actionBusyRef.current = true;
        revisions.current.roster++;
        setBusy(true);
        setFlash("");
        // A retry must identify the original reservation and sealed supplies.
        const key = JSON.stringify([playerSlug, view?.weekId, party?.id, party?.version]);
        if (startRequestRef.current?.key !== key) {
            startRequestRef.current = { key, id: requestId(), loadout: hostLoadout };
        }
        void startClanBossAssault(character.name, party?.id, party?.version, startRequestRef.current.id, startRequestRef.current.loadout)
            .then((result) => {
                if ("error" in result) {
                    setFlash(result.error);
                    if (result.status && result.status < 500 && result.status !== 408 && result.status !== 429) startRequestRef.current = null;
                    void load();
                    return;
                }
                startRequestRef.current = null;
                setPendingRun(null);
                setFight({ runId: result.runId, session: result.session });
            })
            .finally(() => {
                actionBusyRef.current = false;
                setBusy(false);
            });
    }, [character.name, clanBossActionsAvailable, hostLoadout, load, mutationAvailability, partiesUsable, partyActionsUsable, partyState?.party, playerSlug, view?.weekId]);

    const fetchAcceptedOperationState = useCallback((runId: string, playerName: string, signal?: AbortSignal) => {
        if (!capabilityAdmissionAllowed(viewAvailability("clanBoss"))) {
            return Promise.reject(new Error("Clan Boss recovery status is temporarily unavailable."));
        }
        return fetchTowerState(runId, playerName, signal);
    }, [viewAvailability]);
    const submitAcceptedOperationAction = useCallback((runId: string, playerName: string, action: TowerActionInput, expectedVersion?: number) => {
        if (!capabilityAdmissionAllowed(mutationAvailability("clanBoss"))) {
            return Promise.reject(new Error("Clan Boss combat actions are temporarily paused."));
        }
        return submitTowerActionWithLostResponseRetry(runId, playerName, action, expectedVersion);
    }, [mutationAvailability]);
    const settleAcceptedOperation = useCallback((runId: string, playerName: string) => {
        if (!capabilityAdmissionAllowed(mutationAvailability("clanBoss"))) {
            return Promise.reject(new Error("Saving Clan Boss results is paused. Keep this operation open and try again when live actions return."));
        }
        return settleClanBossAssault(runId, playerName);
    }, [mutationAvailability]);

    if (!clanBossAvailable) return null;

    if (fight && !clanBossActionsAvailable) {
        return (
            <div className="summary-box clan-boss-operation-fight" role="status">
                <h3>Clan Boss operation paused</h3>
                <p>Clan Boss battles are temporarily paused. Your active run is saved and can resume here when battles reopen.</p>
                <button type="button" onClick={() => setFight(null)}>Return to operation status</button>
            </div>
        );
    }

    if (fight) {
        return (
            <div className="clan-boss-operation-fight">
                <ClanBossOperationComms party={partiesUsable ? partyState?.party ?? null : null} onAction={act} />
                <BattleTowerFight
                    character={character}
                    sharedImages={sharedImages}
                    hostLoadout={hostLoadout}
                    runId={fight.runId}
                    initialSession={fight.session}
                    variant="clan-boss"
                    stateFn={fetchAcceptedOperationState}
                    actionRetryFn={submitAcceptedOperationAction}
                    onRecordBattle={onRecordBattle}
                    settleFn={settleAcceptedOperation}
                    onVersionedCharacter={onVersionedCharacter}
                    settleOnAnyDone
                    onExit={() => {
                        setFight(null);
                        setFlash("");
                        void load();
                    }}
                />
            </div>
        );
    }

    if (loadState === "loading") return <div className="summary-box operation-loading" aria-busy="true"><p className="hint">Scouting the weekly threat and party service…</p></div>;
    if (loadState === "error" || !view) return <div className="summary-box operation-error" role="status"><h3>Weekly Clan Boss</h3><p>The Clan Boss could not be loaded. Your progress and any active party are still saved.</p><button type="button" onClick={() => void load()}>Retry</button></div>;
    if (!view.active) return <div className="summary-box"><h3>Weekly Clan Boss</h3><p className="hint">No Clan Boss operation is active right now. A fresh threat appears at the weekly reset.</p></div>;
    if (!view.inClan || !view.myClan) return <div className="summary-box"><h3>Weekly Clan Boss</h3><p className="hint">Join a clan to form a real 1–4 player operation party.</p></div>;

    const clan = view.myClan;
    const boss = view.boss;
    const portrait = boss ? BOSS_PORTRAITS[boss.id] : undefined;
    const hpPct = Math.max(0, Math.min(100, (clan.pool / clan.poolMax) * 100));
    const daysLeft = view.endsAt ? Math.max(0, Math.ceil((view.endsAt - Date.now()) / 86_400_000)) : 0;
    const soloCompatibility = !partiesUsable;

    return (
        <div className="summary-box clan-raid clan-boss-operation">
            <div className="clan-raid-boss">
                {portrait ? <img className="clan-boss-portrait" src={portrait} alt={boss?.name ?? "Clan boss"} /> : <span className="clan-raid-boss-icon"><GameArtIcon kind="attack" size={38} title={boss?.name ?? "Clan boss"} /></span>}
                <div>
                    <h3>{boss?.name ?? "Weekly Clan Boss"}</h3>
                    <p className="hint">{boss?.flavor}</p>
                    <p className="hint">Week ends in ~{daysLeft} day{daysLeft === 1 ? "" : "s"} · clan rank {clan.rank ?? "—"}</p>
                </div>
            </div>

            <div className="operation-world-context">
                <div><span>Operation Sector</span><strong>{view.sectorState?.sectorName ?? `Sector ${boss?.sectorId ?? "—"}`}</strong><small>{view.sectorState?.regionName}</small></div>
                <div><span>World Pressure</span><strong>{view.sectorState?.pressure ?? 100}%</strong><small>Boss assaults help your clan pressure its sector but do not transfer ownership.</small></div>
            </div>

            <div className="clan-raid-hp"
                role="meter" aria-label={clan.killed ? "Boss defeated" : "Clan boss health"}
                aria-valuenow={clan.pool} aria-valuemax={clan.poolMax}
                aria-valuetext={`${clan.pool} of ${clan.poolMax}`}
            >
                <div className="bar enemy-bar"><span className={clan.killed ? "is-defeated" : ""} style={{ width: `${hpPct}%` }} /></div>
                <div className="clan-raid-hp-label"><span>{clan.killed ? "Boss defeated" : "Boss HP · your clan"}</span><span>{clan.pool.toLocaleString()} / {clan.poolMax.toLocaleString()}</span></div>
            </div>

            {flash ? <p className="clan-raid-flash" role="status">{flash}</p> : null}
            {clan.attemptPolicy === 'each-participant' ? <p className="hint">Each participant spends one of five weekly attempts when the assault is reserved. Leaving or losing an accepted assault does not refund it. Retrying the same start or result spends no additional attempt.</p> : null}
            {pendingRun ? <button type="button" className="operation-rejoin" onClick={() => { setFight(pendingRun); setPendingRun(null); }}>{pendingRun.session.status === "done" ? "Finish assault results" : "Rejoin your accepted operation"}</button> : null}
            {!clanBossActionsAvailable ? <p className="clan-raid-flash" role="status">New assaults and party changes are paused. Status and accepted-operation recovery remain available.</p> : null}

            {!clan.killed && partyState && partiesUsable ? <ClanBossPartyLobby envelope={partyState} playerSlug={playerSlug} clanmates={clanmates} busy={busy || !clanBossActionsAvailable || !partyActionsAvailable} onAction={act} onStart={start} /> : null}
            {!clan.killed && soloCompatibility ? <section className="operation-lobby"><h4>Solo Compatibility</h4><p>Party operations are temporarily disabled. You can still challenge the weekly boss alone.</p><button type="button" className="operation-start" disabled={busy || !clanBossActionsAvailable || clan.myAttemptsLeft <= 0} onClick={start}>{busy ? "Starting…" : !clanBossActionsAvailable ? "Assaults paused" : clan.myAttemptsLeft > 0 ? `Start solo assault (${clan.myAttemptsLeft} left)` : "No assaults left this week"}</button></section> : null}
            {!partyState && partiesUsable ? <div className="operation-error" role="status"><p>Party matchmaking is offline. You can resume an existing battle, but cannot change the party right now.</p><button type="button" onClick={() => void load()}>Retry party service</button></div> : null}

            <div className="operation-preparation">
                <h4>Preparation Loop</h4>
                <p>Gather materials from hunts and craft pills, smoke bombs, and potions before joining. Equip the supplies you want to use; used supplies are consumed. Damage, healing, shielding, cleanses, objectives, and survival all count toward contribution.</p>
            </div>

            <p className="hint operation-score-note">Your clan has removed <strong>{clan.damageDealt.toLocaleString()}</strong> HP with <strong>{clan.participants}</strong> participating member{clan.participants === 1 ? "" : "s"}. This authored boss uses <strong>{boss?.mechanic}</strong> mechanics. Bring three players for serious damage; solo assaults can bank little or none; active support and objective play qualify for threshold rewards without competing against damage dealers.</p>
            {(clan.strengthBonusPct ?? 0) > 0 && <p className="hint operation-score-note">Your clan faces a stronger beast, so its score counts <strong>{clan.strengthBonusPct}% more</strong> on the standings.</p>}
            <p className="hint operation-score-note">Each assault applies profession XP, clan points, and sector pressure immediately. Qualified personal Ryo and Fate Shards are paid once by the weekly payout after the campaign ends. Each active contributor also has a 5% chance of an upgrade gear piece from every assault, paid immediately.</p>

            <h4>Clan Standings</h4>
            {!view.standings?.length ? <p className="hint">No clan has struck yet.</p> : <div className="operation-standings">{view.standings.map((standing) => <div key={standing.clanName} className={standing.clanName === clan.clanName ? "is-mine" : ""}><span>#{standing.rank}</span><strong>{standing.clanName}{standing.killed ? " · cleared" : ""}</strong><span>{standing.score.toLocaleString()} pts{(standing.strengthBonusPct ?? 0) > 0 ? ` (+${standing.strengthBonusPct}% beast)` : ""}</span></div>)}</div>}
        </div>
    );
}
