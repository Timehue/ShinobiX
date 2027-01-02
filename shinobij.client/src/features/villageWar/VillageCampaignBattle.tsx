import { useCallback, useMemo } from 'react';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import { readableBattle, type SoloPveSession } from '../../lib/solo-pve-api';
import { MissionArenaFight } from '../../screens/MissionArenaFight';
import { soloPveSessionForArena, soloPveArenaTransport } from '../../lib/solo-pve-arena-adapter';
import { CardClashDuelScreen, type CardClashDuelConfig } from '../../screens/ClanWarTileCardDuel';
import { PetDuelReplayScreen } from '../../components/PetDuelReplayScreen';
import { activeCarriedPets } from '../../lib/entitlements';
import { useEmbeddedCombat } from '../../lib/use-embedded-combat';
import type { ShowdownReplayScript } from '../../../../shared/pet-showdown-contract';
import { campaignRequest, confirmedWarScore, type CampaignBattle, type CampaignPetSession } from '../../lib/village-war-campaign';

export default function VillageCampaignBattle({ character, warId, run, sharedImages = {}, onVersionedCharacter, onBack }: {
    character: Character; warId: string; run: CampaignBattle; sharedImages?: Record<string, string>;
    onVersionedCharacter: VersionedCharacterCommit; onBack: () => void;
}) {
    useEmbeddedCombat(character.name, run.mode === 'card' || run.mode === 'pet');
    const request = useCallback((action: string, signal?: AbortSignal) => campaignRequest(character.name, warId, action, { runId: run.runId }, signal), [character.name, warId, run.runId]);
    const settle = useCallback(async (_run: string, _name: string, signal?: AbortSignal) => {
        const response = await request('resolve', signal);
        signal?.throwIfAborted();
        if (response.character) onVersionedCharacter(response.character, response._saveVersion);
        return response;
    }, [request, onVersionedCharacter]);
    const petState = async () => {
        const reply = await request('state');
        if (reply.mode !== 'pet') throw new Error('This is not the requested pet battle.');
        return reply.session as CampaignPetSession;
    };
    const cardConfig = useMemo<CardClashDuelConfig>(() => ({ stashKey: 'villageCampaignCard.v1', endpoint: '/api/village/war-campaign',
        title: 'Village War · Card Stronghold', backScreen: 'villageWar', backLabel: 'Back to war',
        emptyTitle: 'Battle unavailable', emptyNote: 'Return to the war objectives.', emptyBackLabel: 'Back',
        awaitingNote: 'Preparing the stronghold defense.', forfeitConfirm: 'Forfeit this stronghold battle?',
        doneNote: () => 'The server recorded this battle. Return to the war to see the score.', autoJoin: true }), []);
    const cardContext = useMemo(() => ({ name: character.name, warId, runId: run.runId }), [character.name, warId, run.runId]);
    if (run.mode === 'card') return <CardClashDuelScreen character={character} setScreen={onBack} config={cardConfig} sharedImages={sharedImages} context={cardContext}
        onVersionedCharacter={onVersionedCharacter} />;
    if (run.mode === 'pet') return <PetDuelReplayScreen<CampaignPetSession> sharedImages={sharedImages} pets={activeCarriedPets(character)} config={{
        title: 'Village War · Pet Stronghold', intro: 'Your sealed pet team fights the stronghold defense.',
        missingText: 'No pet battle selected.', backLabel: 'Back to war', onBack, ready: true, pickerless: { loading: 'Loading the sealed battle…', missing: 'This battle could not be loaded.' },
        submitLabel: 'Watch battle', submitErrorText: 'Could not load the pet battle.', submit: async () => ({ session: await petState() }),
        fetchState: petState,
        resolved: session => session.status === 'done', watch: async () => {
            const response = await request('watch') as unknown as { script?: ShowdownReplayScript };
            return response.script ?? null;
        }, banner: session => `${session.winner === 'p1' ? session.p1.name : session.p2.name} won the battle.`,
        waiting: () => null }} />;
    const session = run.session as SoloPveSession | undefined;
    if (run.npc && readableBattle(session, run.runId, character.name, false)
        && session.encounter.bindingId === run.runId && session.encounter.kind.startsWith('village-war-')) {
        return <MissionArenaFight character={character} sharedImages={sharedImages} runId={run.runId}
            initialSession={soloPveSessionForArena(session)} transport={soloPveArenaTransport}
            onExit={onBack} eventLabel='Village War Operation' recordMode='Village War' settleFn={settle} settleOnAnyDone
            renderResult={({ settleState, settleResult, retry }) => {
                const result = (settleResult as CampaignBattle | undefined)?.warResult;
                return <div className='battle-ended-overlay'><div className='card battle-ended-card' role="dialog" aria-label="War operation complete">
                    <h2>War operation complete</h2>
                    {settleState === 'failed' ? <>
                        <p role="alert">The report is unconfirmed. Retry to check the score.</p>
                        <button type="button" onClick={retry}>Retry report</button>
                    </> : <p role="status">{settleState === 'settled' && confirmedWarScore(result)
                        ? `${result.points} supporting War Points recorded.` : 'Reporting the battle…'}</p>}
                    <button type="button" onClick={onBack}>Back to war</button>
                </div></div>;
            }} />;
    }
    if (run.status === 'done') return <div className='summary-box'><h3>Combat complete</h3>
        <p>{confirmedWarScore(run.warResult) ? `${run.warResult.points} War Points recorded for this battle.` : 'The battle has ended. Check the war score for the result.'}</p>
        <button type="button" onClick={onBack}>Back to war</button></div>;
    if (run.npc || run.status === 'prepared') return <div className='summary-box'><h3>Battle unavailable</h3>
        <p role="status">Reopen the war orders to check this deployment.</p>
        <button type="button" onClick={onBack}>Back to war</button></div>;
    return <div className='summary-box'><h3>Live combat defense</h3><p>Your battle is being opened in the PvP arena.</p><button onClick={onBack}>Back to war</button></div>;
}
