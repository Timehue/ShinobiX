import { useCallback, useEffect, useRef, useState } from 'react';
import { TACTICS_ITEMS, tacticsSpecies } from '../../../shared/pet-tactics-roster';
import type { TacticsMoveOption, TacticsOrder, TacticsPetSheet, TacticsRound, TacticsView } from '../../../shared/pet-tactics-contract';
import { showdownPartnerLines, type ShowdownCommand, type ShowdownPetView, type ShowdownStateView } from '../../../shared/pet-showdown-contract';
import type { Pet } from '../types/pet';
import type { ShowdownTurnResult } from '../lib/pet-showdown-api';
import { petTacticsRequest, petSparInvitations } from '../lib/pet-tactics-api';
import { visiblePoll } from '../lib/poll';
import { IncomingInvitations, InvitePlayers } from './PlayerInvitations';
import { petScenicPortraitImage as petCardImage } from '../lib/pet-scenic-portrait';
import { PetShowdownBattle } from './LobbyShowdownBattle';
import { prepareShowdown, warmShowdownModels } from '../lib/showdown-entry';
import { petRankedQueue, settleRankedPetMatch } from '../lib/pet-ranked-queue-api';
import type { Character } from '../types/character';
import { useBreedingParentIds } from '../lib/use-breeding-parents';
import { arenaCarriedRoster, arenaPresentationPets, rankedBattlePresentationPets } from '../lib/pet-ranked-roster';
import { ShowdownIcon, type ShowdownIconName } from './icons/ShowdownIcon';
import { elementCrest } from './pet-showdown/presentation-tokens';
import { ELEMENT_ICON } from '../lib/element-icons';
import '../styles/pet-tactics.css';
import '../styles/pet-arena-presentation.css';

function portrait(speciesId: string, images: Record<string, string>): string {
    const pet = tacticsSpecies(speciesId)!;
    return petCardImage({ id: speciesId, templateId: speciesId, name: pet.name, rarity: pet.rarity, element: pet.element, level: 50 } as Pet, images);
}
/** A sealed Coliseum fighter, drawn from what the room shows of it. */
function viewPortrait(pet: ShowdownPetView, images: Record<string, string>): string {
    const id = pet.templateId ?? pet.id.replace(/^[ab]:/, '');
    return petCardImage({ id, templateId: pet.templateId, name: pet.name, rarity: pet.rarity, element: pet.element, level: pet.level } as Pet, images);
}
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'The arena could not answer.';
const SQUAD_SLOTS = ['Lead 1', 'Lead 2', 'Bench 1', 'Bench 2'];

export function PetTacticsArena({ playerName, inviteTarget = '', character, sharedImages = {}, onExit, onActiveChange, onFullscreenChange, ranked = false, rankedEligible = true, onVersionedCharacter, journeyRoom, journeyAreaName }: {
    playerName: string; inviteTarget?: string; sharedImages?: Record<string, string>; onExit: () => void; journeyRoom?:string; journeyAreaName?:string;
    onActiveChange?: (active: boolean) => void; onFullscreenChange?: (active: boolean) => void;
    character?: Character; ranked?: boolean; rankedEligible?: boolean; onVersionedCharacter?: (character: Character, version: number) => boolean;
}) {
    // Owner ruling 2026-10-26: ranked and sparring alike fight with the
    // player's own carried companions, sealed by the server from the save.
    const breeding = useBreedingParentIds(character);
    const roster = arenaCarriedRoster(character, breeding);
    // Ranked starts empty, so the companions a rating rides on are always a
    // deliberate choice; sparring starts with the first four ready to go.
    const [picked, setPicked] = useState<string[]>(() => ranked ? [] : roster.filter(entry => !entry.unavailable).slice(0, 4).map(entry => entry.pet.id));
    const squad = picked.filter(id => roster.some(entry => entry.pet.id === id && !entry.unavailable));
    const squadReady = squad.length === 4;
    const squadPartners = showdownPartnerLines(squad.flatMap(id => {
        const pet = roster.find(entry => entry.pet.id === id)?.pet;
        return pet ? [{ name: pet.nickname || pet.name, role: pet.role, element: pet.element }] : [];
    }));
    const [view, setView] = useState<TacticsView | null>(null);
    const [initial, setInitial] = useState<ShowdownStateView | null>(null);
    const [presented, setPresented] = useState(0);
    const [terminalPresented, setTerminalPresented] = useState(false);
    const [target, setTarget] = useState(inviteTarget);
    const [invitations, setInvitations] = useState<Awaited<ReturnType<typeof petSparInvitations>>>([]);
    const [inviteError, setInviteError] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    // Disable immediately, even for two activations in the same render.
    // Keep background polling live while a command awaits confirmation.
    const submitting = useRef(false);
    const [recovering, setRecovering] = useState(true);
    const [queued, setQueued] = useState(false);
    const [settlement, setSettlement] = useState<'pending' | 'failed' | 'recorded'>('pending');
    const settling = useRef(false);
    const [clock, setClock] = useState(Date.now);
    const live = useRef<TacticsView | null>(null);
    const initialRef = useRef<ShowdownStateView | null>(null);
    const rounds = useRef(new Map<number, TacticsRound>());
    const acked = useRef(new Set<string>());
    const presentedRef = useRef(0);
    const alive = useRef(true);
    const [offset, setOffset] = useState(0);
    const applied = useRef({ key: '', offset: 0 });
    const ingest = useCallback((next: TacticsView | null) => {
        if (!alive.current || !next) return;
        if (live.current?.roomId === next.roomId && live.current.revision > next.revision) return;
        // An unchanged poll must not re-render the 3D battle. The clock offset
        // is still corrected once it drifts from the one on screen.
        const receivedAt = Date.now();
        const latest = { key: JSON.stringify({ ...next, serverNow: 0 }), offset: next.serverNow - receivedAt };
        if (live.current && latest.key === applied.current.key && Math.abs(latest.offset - applied.current.offset) < 300) return;
        applied.current = latest;
        if (live.current?.roomId !== next.roomId) {
            rounds.current.clear(); acked.current.clear(); initialRef.current = null;
            setInitial(null); setTerminalPresented(false);
            setSettlement('pending');
        }
        // The clock only advances when the shown second changes (below), so a
        // new deadline/offset must arrive with a fresh clock in the same render.
        live.current = next; setOffset(latest.offset); setClock(receivedAt);
        for (const turn of next.transcript) rounds.current.set(turn.round, turn);
        if (!initialRef.current && next.opponent && ['planning', 'playback', 'finished'].includes(next.phase)) {
            // A Coliseum room's deadline is on the server clock and is handed to
            // the battle separately (turnDeadline), already converted.
            const opening = next.engine ? { ...next.battle, turnDeadline: undefined } : next.battle;
            initialRef.current = opening; presentedRef.current = next.round; setInitial(opening); setPresented(next.round);
        }
        setView(next);
    }, []);
    // A response can outlive the search or room that sent it. Revisions
    // order replies within a room, while this counter also covers leaving it.
    const session = useRef(0);
    const request = useCallback(async (action: string, payload: Record<string, unknown> = {}) => {
        const admission = ['recover', 'queue', 'queue-leave', 'create', 'join'].includes(action);
        if (admission) session.current++;
        const started = session.current;
        const current = () => alive.current && started === session.current;
        const room = live.current;
        if (ranked && ['recover', 'queue', 'queue-leave', 'queue-poll'].includes(action)) {
            const queue = await petRankedQueue(action === 'queue' ? 'join' : action === 'queue-leave' ? 'leave' : 'poll', playerName,
                undefined, payload.petIds as string[] | undefined);
            if (!current()) return null;
            if ((queue.state === 'active' || queue.state === 'completed') && queue.control === 'pet-arena-player-v1' && queue.roomId) {
                const next = await petTacticsRequest('poll', { roomId: queue.roomId }, queue.matchToken);
                if (!current()) return null;
                ingest(next); setQueued(false); return next;
            }
            if (queue.state === 'queued' && action === 'recover') prepareShowdown();
            setQueued(queue.state === 'queued');
            if (queue.state !== 'idle' && queue.state !== 'queued') throw new Error('Finish your retained ranked result in the Pet Ladder before starting another match.');
            // This poll only runs while queued, so an idle response means the
            // queue entry expired or one of the companions became ineligible.
            if (action === 'queue-poll' && queue.state === 'idle') throw new Error('You are no longer in the ranked queue. Your search may have expired or one of your companions may be away. Choose four ready companions and queue again.');
            return null;
        }
        const next = await petTacticsRequest(journeyRoom && action === 'recover' ? 'poll' : action, {
            ...(!admission && room ? { roomId: room.roomId } : {}), ...payload, ...(journeyRoom ? { roomId: journeyRoom } : {}),
        }, admission ? undefined : room?.ranked?.matchToken);
        if (!current()) return null;
        ingest(next); return next;
    }, [ingest, ranked, playerName, journeyRoom]);
    useEffect(() => {
        alive.current = true;
        session.current++;
        const timer = window.setTimeout(() => {
            const recovery = request('recover');
            const started = session.current;
            const current = () => alive.current && session.current === started;
            void recovery.catch(e => { if (current()) setError(errorMessage(e)); }).finally(() => { if (current()) setRecovering(false); });
        }, 0);
        return () => { alive.current = false; window.clearTimeout(timer); };
    }, [request, playerName]);
    useEffect(() => {
        if (!ranked || !queued || view || busy) return;
        let cancelled = false; let timer = 0;
        const poll = async () => {
            try { await request('queue-poll'); if (!cancelled) setError(''); }
            catch (e) { if (!cancelled) setError(errorMessage(e)); }
            if (!cancelled) timer = window.setTimeout(poll, 2500);
        };
        timer = window.setTimeout(poll, 2500);
        return () => { cancelled = true; window.clearTimeout(timer); };
    }, [ranked, queued, view, busy, request]);
    // Display clock for the room/preview/planning countdown. It ticks only while
    // a room is live and not finished, and it commits a new value only when the
    // whole second on screen changes, so the 3D battle re-renders at most 1 Hz.
    const clockDeadline = view?.deadline;
    const clockLive = !!view && view.phase !== 'finished';
    useEffect(() => {
        if (!clockLive || clockDeadline == null) return;
        const shownSeconds = (at: number) => Math.max(0, Math.ceil((clockDeadline - at - offset) / 1000));
        const timer = window.setInterval(() => {
            const at = Date.now();
            setClock(prev => shownSeconds(prev) === shownSeconds(at) ? prev : at);
        }, 500);
        return () => window.clearInterval(timer);
    }, [clockLive, clockDeadline, offset]);
    useEffect(() => {
        if (view?.opponent) void warmShowdownModels(view.battle, []);
        // Warm both sealed squads during preview, before the first attack.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view?.roomId, view?.opponent]);
    const roomId = view?.roomId, finished = view?.phase === 'finished', opponent = view?.opponent;
    const canReceive = !recovering && !journeyRoom && !ranked && (!view || (finished && !view.opponent));
    useEffect(() => {
        if (!canReceive || busy) return;
        let active = true;
        const stop = visiblePoll(async () => {
            try {
                const incoming = await petSparInvitations();
                if (active) { setInvitations(incoming); setInviteError(''); }
            } catch (e) { if (active) setInviteError(errorMessage(e)); }
        }, 4000, .1, { immediate: true });
        return () => { active = false; stop(); };
    }, [canReceive, busy, playerName]);

    async function decline(id: string) {
        if (submitting.current) return;
        submitting.current = true;
        setBusy(true);
        try {
            const incoming = await petSparInvitations(id);
            if (alive.current) { setInvitations(incoming); setInviteError(''); }
        } catch (e) { if (alive.current) setInviteError(errorMessage(e)); }
        finally { submitting.current = false; if (alive.current) setBusy(false); }
    }
    useEffect(() => {
        if (!roomId || finished) return;
        let cancelled = false;
        let timer: number;
        const poll = async () => {
            try { await request('poll', { afterRound: presentedRef.current }); if (!cancelled) setError(''); }
            catch (e) { if (!cancelled) setError(errorMessage(e)); }
            if (!cancelled) timer = window.setTimeout(poll, 1500);
        };
        timer = window.setTimeout(poll, 1500);
        return () => { cancelled = true; window.clearTimeout(timer); };
    }, [roomId, finished, request]);
    useEffect(() => {
        onActiveChange?.(queued || !!opponent && !finished);
        onFullscreenChange?.(!!initial);
        return () => { onActiveChange?.(false); onFullscreenChange?.(false); };
    }, [queued, opponent, finished, initial, onActiveChange, onFullscreenChange]);
    const run = async (action: string, payload: Record<string, unknown> = {}) => {
        if (submitting.current) return;
        submitting.current = true;
        setBusy(true); setError('');
        try {
            if (action === 'queue' || action === 'create' || action === 'join') prepareShowdown();
            const result = await request(action, payload);
            if (alive.current && result?.invited?.length) setTarget('');
        }
        catch (e) { if (alive.current) setError(errorMessage(e)); }
        finally { submitting.current = false; if (alive.current) setBusy(false); }
    };
    const acknowledge = useCallback((round: number) => {
        setPresented(round);
        presentedRef.current = round;
        const current = live.current;
        if (!current || current.phase !== 'playback' || current.round !== round) return;
        const key = `${current.roomId}:${round}`;
        if (acked.current.has(key)) return;
        acked.current.add(key);
        void request('ack', { round }).catch(e => { acked.current.delete(key); if (alive.current) setError(errorMessage(e)); });
    }, [request]);
    // Polling is the authority transport. The renderer receives only a committed round.
    const playback = useCallback(async (_commands: unknown, expectedRound: number): Promise<ShowdownTurnResult> => {
        // Renderer effects can request a round while a poll is being ingested.
        // Hold the transport promise until that sealed script is available;
        // absence of a script is a waiting state, not a refused command batch.
        const room = live.current?.roomId;
        while (alive.current && room && live.current?.roomId === room) {
            const next = rounds.current.get(expectedRound + 1);
            if (next) return { ok: true, events: next.events, state: next.state };
            const current = live.current;
            if (current?.phase === 'finished') return { ok: true, events: [], state: current.battle };
            await new Promise(resolve => window.setTimeout(resolve, 200));
        }
        return { expired: true };
    }, []);
    // Coliseum rooms: the battle's own console builds the commands. Lock them
    // for the planning round, then wait for the round both players resolved.
    const arenaTurn = useCallback(async (commands: ShowdownCommand[], expectedRound: number): Promise<ShowdownTurnResult> => {
        const current = live.current;
        // The battle may ask for the next round one render before this host
        // marks the last one presented (the auto-fetch races acknowledge). No
        // newer round exists and no planning is open, so hand the console back
        // on the state already shown instead of waiting on a round nobody can order.
        if (current && current.phase !== 'finished' && !rounds.current.has(expectedRound + 1)
            && !(current.phase === 'planning' && current.round === expectedRound)) {
            return { ok: true, events: [], state: rounds.current.get(expectedRound)?.state ?? current.battle };
        }
        if (current?.phase === 'planning' && current.round === expectedRound && !current.ready.own) {
            try { await request('orders', { round: expectedRound + 1, orders: commands }); }
            catch (e) {
                // A lapsed clock resolves the round on the server, so the refusal
                // may only mean the round has already been fought. Look before failing.
                try { await request('poll', { afterRound: presentedRef.current }); } catch { /* the wait below retries */ }
                const after = live.current;
                if (!after || after.phase === 'planning' && after.round === expectedRound && !after.ready.own) {
                    if (alive.current) setError(errorMessage(e));
                    return null;
                }
            }
        }
        return playback(commands, expectedRound);
    }, [request, playback]);
    const seconds = view ? Math.max(0, Math.ceil((view.deadline - clock - offset) / 1000)) : 0;
    const recordRanked = useCallback(async () => {
        const current = live.current;
        if (!current?.ranked || current.phase !== 'finished' || settling.current) return;
        const token = current.ranked.matchToken;
        const sameMatch = () => alive.current && live.current?.ranked?.matchToken === token;
        settling.current = true;
        try {
            const snapshot = await settleRankedPetMatch({ playerName, matchToken: current.ranked.matchToken, opponentName: current.opponent!, outcome: current.result! });
            if (!sameMatch()) return;
            if (onVersionedCharacter && !onVersionedCharacter(snapshot.character, snapshot._saveVersion)) throw new Error('The ranked result is recorded, but your newer save must be recovered before leaving. Retry.');
            setSettlement('recorded'); setError('');
        } catch (e) {
            if (sameMatch()) { setSettlement('failed'); setError(errorMessage(e)); }
        } finally { settling.current = false; }
    }, [playerName, onVersionedCharacter]);
    const rankedToken = view?.ranked?.matchToken;
    useEffect(() => {
        if (!rankedToken || !finished || settlement !== 'pending') return;
        const timer = window.setTimeout(() => void recordRanked(), 0);
        return () => window.clearTimeout(timer);
    }, [rankedToken, finished, settlement, recordRanked]);
    const leaveResult = async () => {
        if (settling.current) return;
        if (journeyRoom) { session.current++; onExit(); return; }
        let recover = false;
        if (view?.ranked) {
            if (settlement !== 'recorded') { await recordRanked(); return; }
            settling.current = true;
            try {
                const next = await petRankedQueue('acknowledge', playerName, view.ranked.matchToken);
                if (!alive.current || live.current?.roomId !== view.roomId) return;
                if ((next.state === 'active' || next.state === 'completed') && next.matchToken === view.ranked.matchToken) {
                    throw new Error('Your result is recorded. Try leaving again to close this match.');
                }
                // Another tab may have entered a new match while this one closed.
                recover = next.state !== 'idle';
            } catch (e) {
                if (alive.current && live.current?.roomId === view.roomId) setError(errorMessage(e));
                return;
            } finally { settling.current = false; }
        }
        session.current++;
        live.current = null; initialRef.current = null; rounds.current.clear(); acked.current.clear();
        setView(null); setInitial(null); setError(''); setTerminalPresented(false); setQueued(false);
        if (recover) void run('recover');
    };
    const network = error ? <div className="pta-error" role="alert">{error}<button type="button" disabled={busy} onClick={() => void run(view ? 'poll' : 'recover')}>Reconnect</button></div> : null;
    const resultNote = () => {
        if (!view) return '';
        if (view.ranked && error) return error;
        const label = view.ranked ? settlement === 'recorded' ? 'Pet Elo recorded' : 'Recording Pet Elo' : 'Unrated sparring';
        return `${label} · ${view.reason ?? 'Battle complete'} · ${view.round} rounds`;
    };

    if (initial && view?.engine === 'showdown-v1') {
        // The console opens only while this seat owes orders for the round on
        // screen. Once its orders are locked, a newer round exists or the room
        // has ended, the battle fetches that round with no input (spectator).
        const commandReady = view.phase === 'planning' && view.round === presented && !view.ready.own;
        const fetchRound = view.round > presented || view.phase === 'finished' || view.phase === 'planning' && view.ready.own;
        const waiting = view.phase === 'finished' ? 'Playing the confirmed battle result…'
            : view.phase === 'planning' && view.ready.own ? `Orders locked · waiting for ${view.opponent}`
                : view.round > presented ? 'Round resolving' : `Waiting for ${view.opponent} to finish the round`;
        return <PetShowdownBattle key={view.roomId} spectator={fetchRound} initialState={initial}
            playerPets={arenaPresentationPets(character, view.seat, initial.player)} sharedImages={sharedImages}
            submitTurn={arenaTurn} inputLocked={!commandReady && !fetchRound}
            // A second early, so a draft sent at zero still reaches the server inside the window.
            turnDeadline={commandReady ? view.deadline - offset - 1000 : undefined}
            onRoundPresented={acknowledge} onForfeit={async () => { await run('concede'); }} onExit={leaveResult}
            onFinished={() => setTerminalPresented(true)} onRematch={leaveResult} hideRematch
            exitLabel={view.ranked && settlement !== 'recorded' ? 'Record ranked result' : journeyRoom?'Return to the road':'Back to Pet Arena'}
            journeySpar={!!journeyRoom} eventLabel={journeyRoom ? view.opponent ?? 'Road challenge' : `Pet Arena · ${view.opponent}`}
            resultTitle={() => view.result === 'draw' ? 'DRAW' : view.result === 'win' ? 'VICTORY' : 'DEFEAT'}
            resultNote={resultNote}
            externalControls={terminalPresented && !error || commandReady && !error ? undefined : <div className="pta-console">
                {network}
                {!commandReady && <div className="pta-wait" role="status">{waiting}<small>{view.phase === 'finished' ? 'Both players see the same result.' : `Both players share the same planning clock · ${seconds}s`}</small></div>}
            </div>} />;
    }
    if (initial && view) {
        const commandReady = view.phase === 'planning' && presented === view.round;
        const ownPresentationPets = rankedBattlePresentationPets(character, view.own);
        return <PetShowdownBattle key={view.roomId} spectator initialState={initial} playerPets={ownPresentationPets} sharedImages={sharedImages}
            submitTurn={playback} inputLocked={view.round <= presented && view.phase !== 'finished'}
            onRoundPresented={acknowledge} onForfeit={async () => { await run('concede'); }} onExit={leaveResult}
            onFinished={() => setTerminalPresented(true)} onRematch={leaveResult} hideRematch
            exitLabel={view.ranked && settlement !== 'recorded' ? 'Record ranked result' : 'Back to squad builder'} eventLabel={`Pet Arena · ${view.opponent}`}
            resultTitle={() => view.result === 'draw' ? 'DRAW' : view.result === 'win' ? 'VICTORY' : 'DEFEAT'}
            resultNote={resultNote}
            hidePlayerHud={commandReady} externalControls={!terminalPresented || !!error ? <div className="pta-console">
                {network}
                {commandReady ? <CommandDeck key={`${view.roomId}:${view.round}`} view={view} seconds={seconds} busy={busy} images={sharedImages}
                    onLock={orders => void run('orders', { round: view.round + 1, orders })} />
                    : <div className="pta-wait" role="status">{view.phase === 'finished' ? 'Playing the confirmed battle result…' : presented < view.round ? 'Round resolving' : 'Waiting for both players to finish playback'}<small>Both players share the same planning clock.</small></div>}
            </div> : null} />;
    }
    if(view?.phase==='preview' && view.engine==='showdown-v1')return <section className="pet-tactics pta-muster" aria-label="Opening formation">
        {network}
        <ArenaPreview key={view.roomId} view={view} seconds={seconds} images={sharedImages} busy={busy}
            context={journeyAreaName ? `${journeyAreaName} / Road challenge` : ranked?'Pet Colosseum / Ranked match':'Pet Arena / Sparring'}
            onLock={leads=>void run('leads',{leads})} onConcede={()=>void run('concede')} onBack={!ranked&&!journeyRoom?onExit:undefined}/>
    </section>;
    return <section className="pet-tactics" aria-label="Pet Arena">
        <header className="pta-heading"><div><span className="pta-kicker">{ranked ? 'Ranked Pet Colosseum · player controlled' : 'Live PvP · sparring'}</span><h1>{journeyRoom?'Road challenge':'Pet Arena'}</h1><p>{journeyRoom?'Choose two leads from your traveling party.':'Two players give orders to four companions each.'}</p></div>{!ranked && !journeyRoom && <button type="button" onClick={onExit}>Back to Pet Arena</button>}</header>
        {network}
        {recovering ? <p role="status">Recovering your arena session…</p> : queued && !view ? <div className="pta-invite"><h2>Finding a ranked opponent</h2><p role="status">Your four companions are set for this match. Both players choose their own orders each round.</p><button type="button" disabled={busy} onClick={() => void run('queue-leave')}>Cancel ranked search</button></div> : view?.phase === 'waiting' ? <div className="pta-invite">
            <span className="pta-kicker">Your squad is locked in</span><h2>Challenge a shinobi</h2>
            <p>Your opponent can accept from Live PvP in the Pet Arena.</p>
            <InvitePlayers target={target} change={setTarget} busy={busy} pending={view.invited ?? []} full={!!view.invited?.length}
                send={name => void run('invite', { target: name })} revoke={name => void run('revoke-invite', { target: name })} />
            <p>Room closes in {seconds}s. Your companions and rating are unaffected.</p>
            <button type="button" disabled={busy} onClick={() => void run('concede', { waitingOnly: true })}>Close room</button>
        </div> : view?.phase === 'preview' ? <Preview view={view} seconds={seconds} images={sharedImages} busy={busy} onLock={leads => void run('leads', { leads })} onConcede={() => void run('concede')} />
            : journeyRoom ? <button type="button" onClick={onExit}>Return to the road</button> : <>
                {!ranked && <div className="pta-inbox">
                    <span className="pta-kicker" role="status">
                        {!squadReady && invitations.length > 0 ? 'Choose four to accept' : 'Incoming challenges'}
                    </span>
                    <IncomingInvitations invitations={invitations} busy={busy} canAccept={squadReady}
                        accept={id => void run('join', { inviteId: id, roomId: invitations.find(item => item.id === id)?.room, petIds: squad })}
                        decline={id => void decline(id)} />
                    {inviteError && <p role="alert">{inviteError}</p>}
                </div>}
                <div className="pta-rules"><span>Your own companions</span><span>Real level, gear and trait</span><span>2 active + 2 on the bench</span><span>45s simultaneous orders</span></div>
                <div className="pta-builder-layout"><div>
                    <h2>Choose four companions <small>{squad.length}/4 selected</small></h2>
                    {roster.filter(entry => !entry.unavailable).length < 4 && <p role="status">Carry four available companions to enter the Pet Arena. Manage your companions in the Pet Yard.</p>}
                    <div className="pta-roster">{roster.map(({ pet, unavailable }) => {
                        const index = squad.indexOf(pet.id);
                        return <button type="button" key={pet.id} aria-pressed={index >= 0} disabled={!!unavailable || (index < 0 && squad.length >= 4)}
                            className={`pta-roster-pet element-${pet.element}`} onClick={() => setPicked(index >= 0 ? squad.filter(id => id !== pet.id) : [...squad, pet.id])}>
                            <img src={petCardImage(pet, sharedImages)} alt="" loading="lazy" /><span><strong>{pet.nickname || pet.name}</strong><small>{unavailable ?? `Lv ${pet.level} · ${pet.rarity} · ${pet.element}`}</small></span>{index >= 0 && <b role="img" aria-label={SQUAD_SLOTS[index]}>{index + 1}</b>}
                        </button>;
                    })}</div>
                    <p role="status">{squad.length ? squad.map((id, index) => `${SQUAD_SLOTS[index]}: ${roster.find(entry => entry.pet.id === id)?.pet.nickname || roster.find(entry => entry.pet.id === id)?.pet.name}`).join(' · ') : 'Pick in order: your first two lead, the next two wait on the bench. You choose the opening pair again once you see the other squad.'}</p>
                    {squadPartners.length > 0 && <details className="pta-partners">
                        <summary>Partner bonuses ({squadPartners.length})</summary>
                        <ul>{squadPartners.map((line, index) => <li key={index}>{line}</li>)}</ul>
                    </details>}
                </div><aside className="pta-admission"><span className="pta-kicker">{ranked ? 'Pet Colosseum ranked queue' : 'Challenge room'}</span><h2>Bring your best</h2>
                    <p>Your companions fight as they are: their level, rarity, gear, battle item and trait, with the moves you chose for them in the Coliseum.</p>
                    {ranked ? <><p>Matched by Pet Elo. Player-controlled 2v2 with two on the bench. Pet Elo changes only after the committed battle ends.</p>{!rankedEligible && <p role="alert">Reach the ranked level requirement before joining.</p>}<button className="pta-primary" type="button" disabled={busy || !squadReady || !rankedEligible} onClick={() => void run('queue', { petIds: squad })}>Find ranked match</button></> : <>
                        <InvitePlayers target={target} change={setTarget} busy={busy} pending={[]} full={false} canSend={squadReady}
                            send={name => void run('create', { petIds: squad, target: name })} />
                    </>}
                    <details><summary>How to create an advantage</summary><p>Read the other squad before you choose your opening pair. Switch a benched companion in to change an elemental matchup, Guard to blunt a big hit, and Rest to recover stamina. Save a signature for the right opening.</p><p>{ranked ? 'Ranked changes Pet Elo for both players. Battle items fire their charges but are not used up, and no ryo changes hands.' : 'Sparring is unrated. Battle items fire their charges but are not used up, and no ryo changes hands.'}</p></details>
                </aside></div>
            </>}
    </section>;
}

function TeamSheet({ pets, label, images = {} }: { pets: TacticsPetSheet[]; label: string; images?: Record<string, string> }) {
    return <details className="pta-sheet"><summary>{label} · open team sheet</summary><div className="pta-sheet-grid">{pets.map(p => <article key={p.id}>
        <img src={portrait(p.speciesId, images)} alt="" /><strong>{p.name}</strong><small>{p.element} · {p.role} · {p.slot === null ? 'reserve' : `slot ${p.slot + 1}`}</small>
        <p>{p.trait}</p><p>{TACTICS_ITEMS.find(i => i.id === p.item)?.name}</p>
        <dl>{Object.entries(p.stats).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        {p.moves.filter(m => m.id !== 'basic').map(m => <p key={m.id}><b>{m.name}</b> · {m.cost} STA<br />{m.effect}</p>)}<p><b>{p.signature.name}</b><br />{p.signature.effect}</p>
    </article>)}</div></details>;
}
function Preview({ view, seconds, images, busy, onLock, onConcede }: { view: TacticsView; seconds: number; images: Record<string, string>; busy: boolean; onLock: (leads: number[]) => void; onConcede: () => void }) {
    const [draftLeads, setLeads] = useState<number[]>(() => view.ownLeads ?? [0, 1]);
    const leads = view.ownLeads ?? draftLeads;
    return <div className="pta-preview"><div className="pta-preview-title"><span className="pta-kicker">{view.opponent} has entered</span><h2>Read their squad. Choose your opening.</h2><strong>{seconds}s</strong></div>
        <TeamSheet pets={view.enemy} label={view.opponent ?? 'Challenger'} images={images} />
        <div className="pta-leads">{view.own.map((pet, index) => <button type="button" aria-pressed={leads.includes(index)} disabled={busy || view.ready.own}
            key={pet.id} onClick={() => setLeads(old => old.includes(index) ? old.filter(i => i !== index) : old.length < 2 ? [...old, index] : [old[1], index])}>
            <img src={portrait(pet.speciesId, images)} alt="" /><strong>{pet.name}</strong><small>{pet.element} · {pet.role}</small><b>{leads.includes(index) ? `Lead ${leads.indexOf(index) + 1}` : 'Reserve'}</b>
        </button>)}</div>
        <TeamSheet pets={view.own} label="Your squad" images={images} />
        <p>Lead selections stay private until both sides lock. At the deadline, unlocked selections use the first two squad pets.</p>
        <button className="pta-primary" type="button" disabled={busy || view.ready.own || leads.length !== 2} onClick={() => onLock(leads)}>{view.ready.own ? 'Leads locked · waiting for challenger' : 'Lock opening pair'}</button>
        <button type="button" onClick={onConcede} disabled={busy}>Concede</button>
    </div>;
}

function ArenaPreview({ view, seconds, images, busy, context, onLock, onConcede, onBack }: { view: TacticsView; seconds: number; images: Record<string, string>; busy: boolean; context:string; onLock: (leads: number[]) => void; onConcede: () => void; onBack?:()=>void }) {
    const leadCount=Math.min(2,view.battle.player.length);
    const [draftLeads, setLeads] = useState<number[]>(() => view.ownLeads ?? [0, 1].slice(0,leadCount));
    const leads = view.ownLeads ?? draftLeads;
    const opponent=view.opponent??'Challenger';
    return <div className="muster-board">
        <header className="muster-intro"><div><span className="muster-context">{context}</span>
            <h1>Opening formation</h1><p>{leadCount===1?'Confirm your companion to take the field.':'Choose the two companions who take the field first.'}</p></div>
            <div className={'muster-clock'+(seconds<=10?' is-urgent':'')} role="timer" aria-label={seconds+' seconds remaining'}>
                <strong>{seconds}</strong><small>seconds</small>
            </div></header>
        <div className="muster-lineup">
            <section className="muster-allies" aria-label="Your companions"><div className="muster-section-title"><h2>Your companions</h2><span>{leads.length} / {leadCount} {leadCount===1?'lead':'leads'}</span></div>
                <div className="muster-cards">{view.battle.player.map((pet,index)=>{
                    const slot=leads.indexOf(index);
                    return <button className="muster-card" type="button" key={pet.id} aria-pressed={slot>=0} disabled={busy||view.ready.own}
                        onClick={()=>setLeads(old=>old.includes(index)?old.filter(i=>i!==index):[...old.slice(-1),index])}>
                        <span className="muster-art"><img src={viewPortrait(pet,images)} alt=""/><b className="muster-rank">{slot>=0?'Lead '+(slot+1):'Reserve'}</b></span>
                        <span className="muster-card-copy"><small>Lv {pet.level} · {pet.role}</small><strong>{pet.name}</strong>
                            <span className="muster-element"><ShowdownIcon name={elementCrest(pet.element)} size={17}/>{pet.element}</span></span>
                    </button>;
                })}</div>
            </section>
            <section className="muster-rivals" aria-label={opponent+'’s companions'}>
                <div className="muster-section-title"><h2>Opposing squad</h2></div><p className="muster-opponent">{opponent}</p>
                <ul>{view.battle.enemy.map(p=><li key={p.id}><img src={viewPortrait(p,images)} alt=""/>
                    <div><strong>{p.name}</strong><small>Lv {p.level} · {p.element} · {p.role}</small>
                    <span className="muster-stats">{p.maxHp} HP <i/> {p.speed} Speed</span></div></li>)}</ul>
                <details><summary>Full scouting report</summary>{view.battle.enemy.map(p=><p key={p.id}><strong>{p.name}</strong><br/>{p.rarity}{p.trait?' · '+p.trait:''}{p.gearName?' · '+p.gearName:''}</p>)}</details>
            </section>
        </div>
        <footer className="muster-orders"><div className="muster-selection" role="status"><small>{leadCount===1?'Opening lead':'Opening pair'}</small>
            <strong>{leads.length?leads.map(i=>view.battle.player[i].name).join('  +  '):leadCount===1?'Select your companion':'Select two companions'}</strong></div>
            <div className="muster-buttons">{onBack&&<button type="button" onClick={onBack}>Back to Pet Arena</button>}
                <button type="button" className="muster-concede" onClick={onConcede} disabled={busy}>Concede</button>
                <button type="button" className="muster-lock" disabled={busy||view.ready.own||leads.length!==leadCount} onClick={()=>onLock(leads)}>
                    {view.ready.own?(leadCount===1?'Lead locked · waiting':'Pair locked · waiting'):(leadCount===1?'Lock opening lead':'Lock opening pair')} <span aria-hidden="true">→</span></button></div>
        </footer><p className="muster-rule">{leadCount===1?'Your companion takes the field when time runs out.':'Both pairs stay hidden until locked. If time runs out, your first two companions lead.'}</p>
    </div>;
}

function ArenaGlyph({ name }: { name: string }) {
    const utility: Record<string, ShowdownIconName> = { guard: 'brace', rest: 'breath', switch: 'rotate', signature: 'signature',
        damage: 'strike', heal: 'mend', shield: 'aegis', protect: 'brace', redirect: 'aegis', cleanse: 'steadfast', buff: 'wax', mark: 'mark', stun: 'bind', wound: 'rend', slow: 'drag', weather: 'elem-wind', burn: 'pyre' };
    return <ShowdownIcon name={utility[name] ?? elementCrest(name)} size={24} />;
}

function orderName(order: TacticsOrder | undefined, pet: TacticsPetSheet, squad: TacticsPetSheet[]) {
    if (!order) return 'Choose an action';
    if (order.kind === 'move') return pet.moves.find(m => m.id === order.moveId)?.name ?? 'Move';
    if (order.kind === 'signature') return pet.signature.name;
    if (order.kind === 'switch') return `Switch to ${squad.find(p => p.id === order.reserveId)?.name}`;
    return order.kind === 'basic' ? pet.moves.find(m => m.id === 'basic')?.name ?? 'Basic attack' : order.kind === 'guard' ? 'Guard' : 'Rest';
}

function CommandDeck({ view, seconds, busy, images, onLock }: { view: TacticsView; seconds: number; busy: boolean; images: Record<string, string>; onLock: (orders: TacticsOrder[]) => void }) {
    const [draft, setDraft] = useState<Record<string, TacticsOrder>>({});
    const field = view.own.filter(p => p.slot !== null && !p.ko).sort((a, b) => a.slot! - b.slot!);
    const [actorId, setActorId] = useState(() => field[0]?.id);
    const [category, setCategory] = useState<'moves' | 'tactics' | 'reserves'>('moves');
    const commandScroll = useRef<HTMLDivElement>(null);
    const actionDetail = useRef<HTMLElement>(null);
    const intel = useRef<HTMLDialogElement>(null);
    const single = field.length === 1;
    const locked = view.ready.own;
    const orders = locked ? view.ownOrders ?? [] : field.map(p => draft[p.id]).filter(Boolean);
    const switches = orders.filter(o => o.kind === 'switch');
    const batchError = orders.filter(o => o.kind === 'signature').length > 1 ? 'Choose one signature per team this round.'
        : new Set(switches.map(o => o.reserveId)).size !== switches.length ? 'Each switch needs a different reserve.' : null;
    const pet = field.find(p => p.id === actorId) ?? field[0];
    const order = orders.find(o => o.actorId === pet?.id);
    const selected = !order ? '' : order.kind === 'move' ? order.moveId : order.kind === 'switch' ? `switch:${order.reserveId}` : order.kind;
    useEffect(() => {
        if (selected && window.matchMedia('(max-width: 800px)').matches) actionDetail.current?.scrollIntoView({ block: 'nearest' });
    }, [selected]);
    const move = order?.kind === 'signature' ? pet.signature : order?.kind === 'move' ? pet.moves.find(m => m.id === order.moveId) : order?.kind === 'basic' ? pet.moves.find(m => m.id === 'basic') : undefined;
    const targets = move?.target === 'foe' ? view.enemy : view.own;
    const aim = order && 'targetSlot' in order ? order.targetSlot : pet?.slot ?? 0;
    const range = move?.ranges.find(r => r.slot === aim);
    const update = (next: TacticsOrder) => setDraft(old => ({ ...old, [next.actorId]: next }));
    const chooseMove = (chosen: TacticsMoveOption, signature = false) => {
        const eligible = (chosen.target === 'foe' ? view.enemy : view.own).filter(p => p.slot !== null && !p.ko);
        const targetSlot = chosen.target === 'self' || chosen.target === 'team' ? pet.slot! : eligible.find(p => p.slot === aim)?.slot ?? eligible[0]?.slot ?? 0;
        update(signature ? { kind: 'signature', actorId: pet.id, targetSlot } : chosen.id === 'basic' ? { kind: 'basic', actorId: pet.id, targetSlot } : { kind: 'move', actorId: pet.id, moveId: chosen.id, targetSlot });
    };
    if (!pet) return <div className="pta-wait" role="status">Waiting for your next pair…</div>;
    const moveCard = (option: TacticsMoveOption, signature = false) => {
        const active = selected === (signature ? 'signature' : option.id);
        return <button type="button" key={option.id} data-action={signature ? 'signature' : option.id}
            className={`pta-move-card element-${option.element} ${signature ? 'is-signature' : ''}`}
            style={{ '--move-art': ELEMENT_ICON[option.element] ? `url(${ELEMENT_ICON[option.element]})` : 'none' } as React.CSSProperties}
            aria-label={`${option.name}, ${option.cost} stamina${option.reason ? `, ${option.reason}` : ''}`}
            aria-pressed={active} disabled={busy || locked || !option.available} onClick={() => chooseMove(option, signature)}
            title={`${option.effect}${option.reason ? ` · ${option.reason}` : ''}`}>
            <span className="pta-move-glyph"><ArenaGlyph name={signature ? 'signature' : option.element === 'None' ? option.kind : option.element} /></span>
            <span className="pta-move-copy"><strong>{option.name}</strong><small>{option.reason ?? (signature ? 'Signature · once per battle' : `${option.element === 'None' ? 'Neutral' : option.element} · ${option.cls === 'status' ? 'Support' : option.cls}`)}</small></span>
            <span className="pta-move-cost"><b>{option.cost}</b><small>STA</small></span>
            {active && <span className="pta-selected-mark" aria-hidden="true">✓</span>}
        </button>;
    };
    return <div className={`pta-orders ${locked ? 'is-locked' : ''}`}>
        <header className="pta-orders-heading">
            <div><span className="pta-kicker">Pet Arena · Round {view.round + 1}</span><strong>{locked ? (single ? 'Order locked in' : 'Orders locked in') : 'Plan your next play'}</strong></div>
            <span className={`pta-opponent-state ${view.ready.opponent ? 'is-ready' : ''}`}><i />{view.ready.opponent ? 'Opponent ready' : 'Opponent planning'}</span>
            <span className={`pta-clock ${seconds <= 10 ? 'urgent' : ''}`} role="timer" aria-label={`${seconds} seconds remaining`}><b>{seconds}</b><small>SEC</small></span>
        </header>
        <div className="pta-command-layout" ref={commandScroll}>
            <nav className="pta-actor-rail" aria-label="Choose a pet to command">
                {field.map(p => { const picked = orders.find(o => o.actorId === p.id); return <button type="button" key={p.id}
                    className={`pta-actor element-${p.element}`} aria-label={`Command ${p.name}`} aria-pressed={p.id === pet.id}
                    onClick={() => { setActorId(p.id); commandScroll.current?.scrollTo({ top: 0 }); }}>
                    <img src={portrait(p.speciesId, images)} alt="" /><span><strong>{p.name}</strong><small>{orderName(picked, p, view.own)}</small>
                        {([['HP', p.hp, p.maxHp], ['Energy', p.stamina, 100]] as const).map(([label, value, max]) => <span className="pta-vital" key={label}><small>{label}<b>{value}/{max}</b></small><progress aria-label={`${p.name} ${label}`} value={value} max={max} /></span>)}
                    </span><b role="img" aria-label={picked ? 'Order chosen' : 'Order needed'}>{picked ? '✓' : p.slot! + 1}</b>
                </button>; })}
            </nav>
            <section className={`pta-action-panel element-${pet.element}`} aria-label={`Orders for ${pet.name}`}>
                <div className="pta-pet-resources"><span><ArenaGlyph name={pet.element} /><strong>{pet.name}</strong></span>
                    <div><small>Meter <b>{pet.meter}%</b></small></div>
                </div>
                {pet.conditions.length > 0 && <small className="pta-conditions">{pet.conditions.join(' · ')}</small>}
                <nav className="pta-action-tabs" aria-label="Action categories">
                    {(['moves', 'tactics', 'reserves'] as const).map(c => <button type="button" key={c} aria-pressed={category === c} onClick={() => { setCategory(c); commandScroll.current?.scrollTo({ top: 0 }); }}><ArenaGlyph name={c === 'moves' ? 'damage' : c === 'tactics' ? 'guard' : 'switch'} />{c === 'moves' ? 'Moves' : c === 'tactics' ? 'Guard / Rest' : 'Switch'}</button>)}
                </nav>
                <div className="pta-action-grid">
                    {category === 'moves' ? <>{pet.moves.map(m => moveCard(m))}{moveCard(pet.signature, true)}</> : category === 'tactics' ? <>
                        <button type="button" className="pta-utility-card" data-action="guard" aria-pressed={selected === 'guard'} disabled={busy || locked || pet.stamina < pet.guardCost} onClick={() => update({ kind: 'guard', actorId: pet.id })}>
                            <ArenaGlyph name="guard" /><strong>Guard</strong><small>{pet.guardCost} STA · {pet.guardReduction}% block</small>{pet.stamina < pet.guardCost && <small>Not enough stamina</small>}
                        </button>
                        <button type="button" className="pta-utility-card" data-action="rest" aria-pressed={selected === 'rest'} disabled={busy || locked} onClick={() => update({ kind: 'rest', actorId: pet.id })}>
                            <ArenaGlyph name="rest" /><strong>Rest</strong><small>Recover 30 STA + passive recovery</small>
                        </button>
                    </> : view.own.filter(p => p.slot === null && !p.ko).map(p => <button type="button" key={p.id} data-action={`switch:${p.id}`} className={`pta-reserve-card element-${p.element}`} aria-pressed={selected === `switch:${p.id}`} disabled={busy || locked} onClick={() => update({ kind: 'switch', actorId: pet.id, reserveId: p.id })}>
                        <img src={portrait(p.speciesId, images)} alt="" /><span><strong>{p.name}</strong><small>{p.hp}/{p.maxHp} HP · {p.stamina} STA</small></span><ArenaGlyph name="switch" />
                    </button>)}
                    {category === 'reserves' && !view.own.some(p => p.slot === null && !p.ko) && <p className="pta-empty">No reserves available.</p>}
                </div>
            </section>
            <aside className={`pta-action-detail ${!order ? 'is-empty' : ''}`} aria-label="Selected action" ref={actionDetail}>
                {!order && <img className="pta-detail-art" src={portrait(pet.speciesId, images)} alt="" />}
                <span className="pta-kicker">{order ? 'Your play' : 'Choose your play'}</span>
                <strong>{orderName(order, pet, view.own)}</strong>
                <p className="pta-order-effect">{move?.effect ?? (order?.kind === 'switch' ? 'Switch before attacks. Your incoming pet takes aimed hits and uses this action.' : order?.kind === 'guard' ? `Block ${pet.guardReduction}% damage before attacks. Repeated Guard costs more and blocks less.` : order?.kind === 'rest' ? 'Recover stamina without healing. Cover your partner while they recharge.' : 'Choose a move, cover your partner, or rotate a reserve into a better matchup.')}</p>
                {move && ['foe', 'ally'].includes(move.target) && <div className="pta-targets" role="group" aria-label={`Target for ${pet.name}`}>
                    <span>{move.target === 'foe' ? 'Aim at opponent' : 'Choose an ally'}</span>
                    <div>{targets.filter(p => p.slot !== null && !p.ko).map(p => <button type="button" key={p.id} data-target-slot={p.slot!} aria-label={`Target ${p.name}`} aria-pressed={p.slot === aim} disabled={busy || locked} className={`element-${p.element}`} onClick={() => order && 'targetSlot' in order && update({ ...order, targetSlot: p.slot! })}>
                        <img src={portrait(p.speciesId, images)} alt="" /><span><strong>{p.name}</strong><small>{Math.ceil(p.hp / p.maxHp * 100)}% HP</small></span>
                    </button>)}</div>
                </div>}
                {move?.target === 'self' && <small className="pta-target-label">Targets {pet.name}</small>}
                {move?.target === 'team' && <small className="pta-target-label">Targets your active pair</small>}
                {range && range.max > 0 && <small className="pta-range"><b>{range.min}–{range.max}</b> estimated damage<small>Before Guard, protection or a switch</small></small>}
            </aside>
        </div>
        <footer className="pta-review">
            <div className="pta-order-progress"><b>{orders.length}<span>/{field.length}</span></b><span>{single ? (locked ? 'Order locked' : 'Order chosen') : (locked ? 'Orders locked' : 'Orders chosen')}<small>{batchError ?? (locked ? 'Waiting for your opponent' : single ? 'Review your order before committing' : 'Review both pets before committing')}</small></span></div>
            <button className="pta-primary" type="button" disabled={busy || locked || !!batchError || orders.length !== field.length || seconds === 0} onClick={() => onLock(orders)}>{single ? (locked ? 'Order locked ✓' : busy ? 'Locking order…' : 'Lock order') : (locked ? 'Orders locked ✓' : busy ? 'Locking orders…' : 'Lock both orders')}<span aria-hidden="true">→</span></button>
        </footer>
        {batchError && <p className="pta-batch-error" role="alert">{batchError}</p>}
        <div className="pta-reference"><button type="button" onClick={() => intel.current?.showModal()}>Battle intel <span>Team sheets · last round</span></button></div>
        <dialog ref={intel} className="pta-intel" aria-label="Battle intel">
            <header><div><span className="pta-kicker">Round {view.round + 1} · {seconds}s remaining</span><h2>Battle intel</h2></div><button type="button" onClick={() => intel.current?.close()}>Close ×</button></header>
            <TeamSheet pets={view.enemy} label={view.opponent ?? 'Challenger'} images={images} /><TeamSheet pets={view.own} label="Your squad" images={images} />
            <small>Miss a round: Guard / Rest. Three consecutive misses concede.</small>
            {view.transcript.at(-1)?.notes.length ? <div className="pta-notes">{view.transcript.at(-1)!.notes.map((note, i) => <p key={i}>{note}</p>)}</div> : null}
        </dialog>
    </div>;
}
