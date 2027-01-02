import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import type { CardClashDuelConfig } from '../../screens/ClanWarTileCardDuel';
import type { Pet } from '../../types/pet';
import type { ShowdownReplayScript } from '../../../../shared/pet-showdown-contract';
import { TOURNAMENT_LABELS, tournamentRules, tournamentEntryReady } from '../../../../shared/tournaments';
import { activeCarriedPets } from '../../lib/entitlements';
import { activeClientBreedingParentIds, colosseumBlocker } from '../../lib/pet';
import { playerSlug } from '../../lib/utils';
import { COAST_FACTION_NAMES, type CoastFaction } from '../../../../shared/coast-factions';
import { fetchTowerPvpSession, submitTowerPvpActionWithLostResponseRetry, type TowerPvpMatch } from '../../lib/tower-pvp-api';
import { setTowerPvpMatchId, setScreenFightActive } from '../../lib/screen-guards';
import { tournamentFightRequest, type TournamentRound } from './client';
import { useTournament, tournamentCountdown } from './useTournament';
import './tournaments.css';
const BattleTowerFight = lazy(() => import('../../screens/BattleTowerFight').then(m => ({ default: m.BattleTowerFight })));
const CardClashDuelScreen = lazy(() => import('../../screens/ClanWarTileCardDuel').then(m => ({ default: m.CardClashDuelScreen })));
const TOURNAMENT_CARD_CONFIG: CardClashDuelConfig = {
    stashKey: 'tournamentCardDuel.v1', endpoint: '/api/card-clash/match', title: 'Tournament · Tile-Card Duel', eventLabel: 'TOURNAMENT',
    backScreen: 'arenaDistrict' as const, backLabel: 'Back to tournament', emptyTitle: 'No tournament duel', emptyNote: 'The duel could not be found. Return to the tournament board.',
    emptyBackLabel: 'Back to tournament', awaitingNote: 'Waiting for your opponent to open the duel.', forfeitConfirm: 'Forfeit this round? Your opponent advances.',
    doneNote: (won: boolean, draw: boolean) => draw ? 'A drawn duel. The bracket seed decides who advances.' : won ? 'You advance. The board updates in a moment.' : 'You are out of this bracket.',
    waitingEnded: wait => wait.status === 'done',
    waitingEndedTitle: () => 'Round closed',
    waitingNote: wait => wait.status === 'done' ? 'Return to the tournament board for the result.' : 'Waiting for your opponent to open the duel.',
    autoJoin: true,
};
const PetShowdownReplay = lazy(() => import('../../components/PetShowdownReplay').then(m => ({ default: m.PetShowdownReplay })));
export function TournamentPanel({ character, sharedImages, onVersionedCharacter, onFightStateChange }: {
    character: Character; sharedImages?: Record<string, string>; onVersionedCharacter: VersionedCharacterCommit; onFightStateChange?: (active: boolean) => void;
}) {
    const [battle, setBattle] = useState<{ match: TowerPvpMatch; round: TournamentRound } | null>(null);
    const [script, setScript] = useState<ShowdownReplayScript | null>(null);
    const [cardDuel, setCardDuel] = useState<string | null>(null);
    // The board poll and countdown pause while a battle or replay covers the
    // board; the hook refreshes the board the moment it is back.
    const { data, error, busy, now, act, refresh } = useTournament(undefined, !battle && !script && !cardDuel);
    const [draft, setDraft] = useState<{ scope: string; partner: string; petIds: string[] }>();
    const [opening, setOpening] = useState(false), [battleError, setBattleError] = useState('');
    const event = data?.event;
    const me = data?.playerId ?? '';
    const entry = event?.entries.find(e => e.members.some(m => m.id === me));
    const mine = entry?.members.find(m => m.id === me);
    const myMatch = event?.status === 'live' && entry
        ? event.matches.find(m => m.status !== 'done' && (m.a === entry.id || m.b === entry.id)) : undefined;
    const pets = activeCarriedPets<Pet>(character);
    const parents = activeClientBreedingParentIds(character, now);
    const choices = pets.map(pet => ({ pet, reason: colosseumBlocker(pet, parents, now) }));
    const required = event?.petFormat === '2v2' ? 2 : 1;
    const scope = JSON.stringify([character.name, me, event?.id]);
    const partner = draft?.scope === scope ? draft.partner : '';
    const partnerId = playerSlug(partner);
    const partnerUnavailable = !!partner.trim() && (!partnerId || partnerId === me
        || event?.entries.some(team => team.members.some(member => member.id === partnerId)));
    const petIds = draft?.scope === scope
        ? draft.petIds.filter(id => choices.some(({ pet, reason }) => pet.id === id && !reason)) : [];
    const fighting = battle !== null || cardDuel !== null;
    useEffect(() => {
        setScreenFightActive('arenaDistrict', fighting);
        onFightStateChange?.(fighting);
        return () => { setScreenFightActive('arenaDistrict', false); onFightStateChange?.(false); };
    }, [fighting, onFightStateChange]);
    useEffect(() => {
        if (!battle) return;
        setTowerPvpMatchId(battle.match.matchId);
        try { sessionStorage.setItem('tournament-resume', battle.round.eventId); } catch { /* recovery also uses the server lease */ }
    }, [battle]);
    useEffect(() => {
        if (!data || battle || myMatch?.status === 'active') return;
        try {
            if (sessionStorage.getItem('tournament-resume')) {
                sessionStorage.removeItem('tournament-resume');
                setTowerPvpMatchId(null);
            }
        } catch { /* server state remains authoritative */ }
    }, [data, battle, myMatch?.status]);
    const settle = useCallback(async () => {
        if (!battle) throw new Error('No tournament match selected.');
        return tournamentFightRequest('settle', battle.round);
    }, [battle]);
    const openBattle = async (matchId: string) => {
        const selected = event?.matches.find(m => m.id === matchId);
        if (!event || opening || !selected || !me) return;
        const round = { eventId: event.id, matchId, battleId: selected.battleId, playerId: me, mode: event.mode };
        setOpening(true); setBattleError('');
        try {
            const result = await tournamentFightRequest('battle', round);
            if (result.script) setScript(result.script);
            else if (result.match) setBattle({ match: result.match, round });
        } catch (e) { setBattleError(e instanceof Error ? e.message : 'Unable to open match.'); }
        finally { setOpening(false); }
    };
    const exit = () => {
        setBattle(null); setScript(null); setTowerPvpMatchId(null);
        try { sessionStorage.removeItem('tournament-resume'); } catch { /* optional breadcrumb */ }
        // No refresh here: clearing battle/script re-activates useTournament,
        // whose board poll restarts with an immediate refresh.
    };
    if (cardDuel) return <Suspense fallback={<p>Loading the tile-card duel…</p>}><CardClashDuelScreen character={character} sharedImages={sharedImages}
        config={TOURNAMENT_CARD_CONFIG} context={{ matchId: cardDuel }} setScreen={() => setCardDuel(null)}
        onVersionedCharacter={(next, version) => onVersionedCharacter(next, version)} /></Suspense>;
    if (script) return <Suspense fallback={<p>Loading Colosseum replay…</p>}><PetShowdownReplay script={script} playerPets={pets} sharedImages={sharedImages} onExit={exit} exitLabel="Back to tournament" /></Suspense>;
    if (battle) return <Suspense fallback={<p>Loading tournament battle…</p>}><BattleTowerFight character={character} sharedImages={sharedImages}
        runId={battle.match.matchId} initialSession={battle.match.combat} stateFn={fetchTowerPvpSession}
        actionRetryFn={submitTowerPvpActionWithLostResponseRetry} settleFn={settle} settleOnAnyDone variant="team-pvp" pvpContextLabel="Tournament"
        onVersionedCharacter={onVersionedCharacter} onExit={exit} /></Suspense>;
    const label = (id: string | null) => event?.entries.find(e => e.id === id)?.members.map(m => COAST_FACTION_NAMES[m.faction as CoastFaction] ? `${m.name} (${COAST_FACTION_NAMES[m.faction as CoastFaction]})` : m.name).join(' + ') ?? 'Bye';
    return <section className="tournament-panel summary-box" aria-label="Tournaments">
        <header><span className="tournament-eyebrow">THE ARENA CHAMPIONSHIP</span><h3>{event?.name ?? 'Tournaments'}</h3><p>Sign up, get a random opponent, and fight your way through the bracket.</p></header>
        {(error || battleError) && <p role="alert">{error || battleError} <button onClick={() => { setBattleError(''); void refresh(); }}>Refresh</button></p>}
        {!data && !error && <p>Loading tournament board…</p>}
        {data && !event && <p>No tournament is open yet. An administrator can start one from Admin → World Events → Tournaments.</p>}
        {event && <>
            <div className="tournament-countdown"><div><strong>{TOURNAMENT_LABELS[event.mode]}</strong><p>{event.status === 'signup' ? 'Signup closes in' : event.status === 'live' ? 'Tournament window remaining' : event.status === 'complete' ? 'Tournament complete' : 'Tournament cancelled'}</p></div>
                {(event.status === 'signup' || event.status === 'live') && <strong className="tournament-clock" role="timer" aria-label="Time remaining">{tournamentCountdown((event.status === 'signup' ? event.signupEndsAt : event.endsAt) - now)}</strong>}
            </div>
            <details><summary>Tournament rules</summary><p>{tournamentRules(event)}</p>{(event.mode === 'ranked' || event.mode === '2v2') && <p>Level 11 or higher required.</p>}{event.notes && <p style={{ whiteSpace: 'pre-wrap' }}>{event.notes}</p>}</details>
            {event.status === 'signup' && <div className="tournament-entry">
                <p><strong>{event.entries.filter(e => tournamentEntryReady(e, event.mode)).length} confirmed {event.mode === '2v2' ? 'pairs' : 'players'}</strong> · {event.entries.length}/{event.maxEntries} slots reserved</p>
                {!entry && event.mode === '2v2' && <>
                    <label>Partner’s player name<input maxLength={40} value={partner} onChange={e => setDraft({ scope, partner: e.target.value, petIds: [] })} placeholder="Your partner must accept before signup closes" /></label>
                    {partnerUnavailable && <p role="status">Choose another player who is not already entered or invited.</p>}
                </>}
                {!entry && event.mode === 'pet' && <>
                    <p>Select {required === 2 ? 'two carried pets' : 'one carried pet'} to lock in for this tournament.</p>
                    <div className="tournament-pets">{choices.map(({ pet, reason }) => {
                        const checked = petIds.includes(pet.id);
                        return <label key={pet.id}>
                            <input type="checkbox" checked={checked} disabled={busy || !!reason || (!checked && petIds.length >= required)}
                                onChange={() => setDraft({ scope, partner: '', petIds: checked ? petIds.filter(id => id !== pet.id) : [...petIds, pet.id] })} />
                            {pet.name}{reason ? ` · ${reason}` : ''}
                        </label>;
                    })}</div>
                    {choices.filter(choice => !choice.reason).length < required && <p role="status">Bring {required === 2 ? 'two available pets' : 'one available pet'} from the Pet Yard.</p>}
                </>}
                {entry && <p>{entry.members.map(m => `${m.name}${m.accepted ? ' ✓' : ' (invited)'}`).join(' + ')}</p>}
                <div className="menu">
                    {!entry && <button disabled={busy || now >= event.signupEndsAt || event.entries.length >= event.maxEntries || !me || (event.mode === '2v2' && (!partner.trim() || !!partnerUnavailable)) || (event.mode === 'pet' && petIds.length !== required)} onClick={() => void act({ action: 'join', eventId: event.id, partner, petIds })}>{event.mode === '2v2' ? 'Sign up and invite partner' : 'Sign up'}</button>}
                    {mine && !mine.accepted && <button disabled={busy || now >= event.signupEndsAt} onClick={() => void act({ action: 'accept', eventId: event.id })}>Accept pair invitation</button>}
                    {entry && <button disabled={busy || now >= event.signupEndsAt} onClick={() => void act({ action: 'leave', eventId: event.id })}>{mine?.accepted ? 'Withdraw entry' : 'Decline invitation'}</button>}
                </div><p className="hint">Signup closes {new Date(event.signupEndsAt).toLocaleString()}. Stay on the board when the bracket opens. Incomplete pairs are excluded.</p>
            </div>}
            {myMatch && <div className="tournament-entry"><strong>Your round {myMatch.round}: {label(myMatch.a)} vs {label(myMatch.b)}</strong>
                <p>{myMatch.status === 'waiting' ? `Ready check: ${tournamentCountdown(myMatch.readyEndsAt - now)}` : `Round ends in ${tournamentCountdown(myMatch.endsAt - now)}`}</p>
                {myMatch.status === 'waiting' && <><p>{myMatch.ready.length}/{event.mode === '2v2' ? 4 : 2} players ready. Finish other battles before readying.</p><button disabled={busy || now >= myMatch.readyEndsAt || myMatch.ready.includes(me)} onClick={() => void act({ action: 'ready', eventId: event.id, matchId: myMatch.id })}>{myMatch.ready.includes(me) ? 'Ready, waiting for opponents' : 'Ready for this round'}</button></>}
                {myMatch.status === 'active' && (event.mode === 'card'
                    ? myMatch.cardMatchId && <button disabled={now >= myMatch.endsAt} onClick={() => setCardDuel(myMatch.cardMatchId!)}>Open the tile-card duel</button>
                    : <button disabled={opening || now >= myMatch.endsAt} onClick={() => void openBattle(myMatch.id)}>Enter tournament match</button>)}
            </div>}
            {event.champion && <p className="tournament-winner">Champion · {label(event.champion)}</p>}
            {event.message && <p role="status">{event.message}</p>}
            {event.matches.length > 0 && <div className="tournament-bracket" role="group" aria-label="Tournament bracket">{Array.from({ length: event.rounds }, (_, r) => <section className="tournament-round" key={r}><h4>{r + 1 === event.rounds ? 'Final' : `Round ${r + 1}`}</h4>
                {event.matches.filter(m => m.round === r + 1).map(m => <div className="tournament-match" data-mine={m.a === entry?.id || m.b === entry?.id} key={m.id}>
                    <p className={m.winner === m.a && m.a ? 'tournament-winner' : ''}>{label(m.a)}</p><small>vs</small><p className={m.winner === m.b && m.b ? 'tournament-winner' : ''}>{label(m.b)}</p>
                    <small>{m.reason ?? (m.status === 'active' ? 'In battle' : 'Ready check')}</small>
                    {event.mode === 'pet' && m.reason === 'Colosseum result' && (m.a === entry?.id || m.b === entry?.id) && <p><button disabled={opening} onClick={() => void openBattle(m.id)}>Watch Colosseum match</button></p>}
                </div>)}{r + 1 > event.round && <p className="hint">Awaiting advancing players</p>}
            </section>)}</div>}
            {!event.matches.length && event.entries.length > 0 && <details><summary>Entrants</summary>{event.entries.map(e => <p key={e.id}>{label(e.id)} · {tournamentEntryReady(e, event.mode) ? 'Confirmed' : 'Awaiting partner'}</p>)}</details>}
        </>}
    </section>;
}
