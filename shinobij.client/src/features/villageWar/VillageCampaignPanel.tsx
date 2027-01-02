import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import type { CampaignView, CampaignObjective, CampaignFieldMissionView } from '../../../../shared/village-war-campaign';
import { GameArtIcon } from '../../components/GameArtIcon';
import { WarFieldOrders } from './WarFieldOrders';
import { ShrineControlTimes } from './ShrineControlTimes';
import { ShrineSchedule } from './ShrineSchedule';
import { shrineRules } from '../../../../shared/village-war-campaign';
import { campaignRequest, currentVillageCampaign, type CampaignBattle, type CampaignResponse } from '../../lib/village-war-campaign';
import { capturePlayerSession } from '../../authFetch';
import { visiblePoll } from '../../lib/poll';
import { serverNow } from '../../lib/server-clock';
import './village-campaign.css';
const Battle = lazy(() => import('./VillageCampaignBattle'));
const duration = (ms: number) => `${Math.max(0, Math.floor(ms / 3_600_000))}h ${Math.max(0, Math.floor(ms / 60_000) % 60)}m`;
function useCampaignPanel(character: Character, initialWarId?: string) {
    const [warId, setWarId] = useState(initialWarId ?? '');
    const [campaign, setCampaign] = useState<CampaignView | null>(null);
    const [mission, setMission] = useState<CampaignFieldMissionView | null>(null);
    const [defense, setDefense] = useState<CampaignResponse['defense']>(null);
    const [run, setRun] = useState<CampaignBattle | null>(null);
    // A refresh may discover a different war before this fight finishes.
    // Keep reports and replays bound to the original deployment.
    const [battle, setOpened] = useState<{ warId: string; run: CampaignBattle } | null>(null);
    const setBattle = useCallback((run: CampaignBattle | null) => setOpened(run ? { warId, run } : null), [warId]);
    const [error, setError] = useState('');
    const [connection, setConnection] = useState('');
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(() => serverNow());
    const revision = useRef(0);
    const sending = useRef(false);
    const refresh = useCallback(async () => {
        const request = ++revision.current;
        try {
            let id = initialWarId || '';
            const found = id ? { warId: id, response: await campaignRequest(character.name, id, 'view') }
                : await currentVillageCampaign(character.name, character.village);
            if (request !== revision.current) return;
            setConnection('');
            if (!found) { setCampaign(null); setWarId(''); setDefense(null); setRun(null); return; }
            id = found.warId; setWarId(id); setCampaign(found.response.campaign ?? null);
            setMission(found.response.mission ?? null);
            setDefense(found.response.defense); setRun(found.response.run ?? null);
            setNow(serverNow());
        } catch { if (request === revision.current) setConnection('Could not refresh the village war. Reconnecting…'); }
    }, [character.name, character.village, initialWarId]);
    useEffect(() => visiblePoll(() => sending.current ? undefined : refresh(), 10_000, 0.1, { immediate: true }), [refresh]);
    const command = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
        if (sending.current) return;
        const current = capturePlayerSession();
        sending.current = true;
        revision.current++;
        setBusy(true); setError('');
        try {
            const response = await campaignRequest(character.name, warId, action, extra);
            if (current() && response.runId) setBattle(response);
        } catch (reason) { setError(reason instanceof Error ? reason.message : 'War action failed.'); }
        finally {
            // A lost response can still mean a committed defense or battle.
            if (current()) await refresh();
            sending.current = false;
            setBusy(false);
        }
    }, [character.name, warId, refresh, setBattle]);
    return { warId, campaign, mission, defense, run, battle, setBattle, error, connection, busy, now, refresh, command };
}

export function VillageCampaignPanel({ character, warId: initialWarId, sharedImages = {}, onVersionedCharacter,
    defenseOnly = false, sector, onExit }: {
    character: Character; warId?: string; sharedImages?: Record<string, string>; onVersionedCharacter: VersionedCharacterCommit;
    defenseOnly?: boolean; sector?: number; onExit?: () => void;
}) {
    const { warId, campaign, mission, defense, run, battle, setBattle, error, connection, busy, now, refresh, command }
        = useCampaignPanel(character, initialWarId);
    if (battle) return <Suspense fallback={<p>Loading the battle…</p>}><Battle key={battle.run.runId} character={character}
        warId={battle.warId} run={battle.run} sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter}
        onBack={() => { setBattle(null); void refresh(); }} /></Suspense>;
    if (!campaign) return defenseOnly && !connection ? null : <div className="summary-box"><p>{connection || error || (warId ? 'Loading village war objectives…' : 'No active village campaign. Field orders become available during a village war.')}</p>
        {onExit && <button type="button" onClick={onExit}>Leave stronghold</button>}</div>;
    const live = now >= campaign.startsAt && now < campaign.endsAt;
    const ended = now >= campaign.endsAt;
    const currentShrine = campaign.shrine.find(o => now < o.closesAt);
    const rules = shrineRules(campaign);
    function objectiveCard(objective: CampaignObjective) {
        const own = objective.village === character.village;
        const locked = now < objective.opensAt;
        const closed = now >= objective.closesAt || (!!objective.village && objective.bouts >= objective.limit);
        if (!objective.village) return <article className='village-campaign-objective' key={objective.id} aria-label='War shrine overview'>
            <div className='village-campaign-shrine-layout'>
                <div>
                    <span className='village-campaign-mode'>Shinobi PvP</span>
                    <h4>War Shrine · Sector {objective.sector}</h4>
                    <p>{closed ? 'Scoring complete' : locked ? `Locked · opens in ${duration(objective.opensAt - now)}` : `Open · closes in ${duration(objective.closesAt - now)}`}</p>
                    <small>Travel to Sector {objective.sector} and enter its golden shrine from the sector map. Town Hall shows the shrine's status only.</small>
                </div>
                <img className='village-campaign-art village-campaign-shrine-art' src='/ui/village-war/war-shrine-landmark-gold-v1.webp'
                    width={512} height={384} alt='Golden war shrine' loading='lazy' decoding='async' />
                <div className='village-campaign-shrine-stats'>
                    <p>{objective.bouts}/{objective.limit} {campaign!.version === 3 ? 'extra-point victories' : 'scored live battles'}</p>
                    <small>{rules.winPoints} {campaign!.version === 3 ? 'extra points' : 'points'} per win · First {objective.limit} shared wins</small>
                    {campaign!.version === 3 && <small>Normal role victory points and enemy score deductions continue after the extra-point cap.</small>}
                    <h5>Uncontested control time</h5>
                    <ShrineControlTimes objective={objective} villages={Object.keys(campaign!.scores)} />
                    <small>{rules.controlBonus.toLocaleString()} points for the most uncontested time at closing. Tied or zero totals award no bonus.</small>
                </div>
            </div>
        </article>;
        const queued = defense?.objectiveId === objective.id;
        const inside = sector === objective.sector;
        return <article className='village-campaign-objective' key={objective.id}>
            <img className='village-campaign-art' src={`/ui/village-war/stronghold-${objective.mode}-v1.webp`}
                width={640} height={360} alt='' loading='lazy' decoding='async' />
            <div className='village-campaign-post-details'>
                <span className='village-campaign-mode'>
                    {inside && <GameArtIcon kind={objective.mode === 'pet' ? 'petTamer' : objective.mode === 'card' ? 'cardHall' : 'attack'} size={34} />}
                    {objective.mode === 'combat' ? 'Shinobi PvP' : objective.mode === 'pet' ? 'Pet battles only' : 'Card battles only'}</span>
                <h4>{own ? 'Our' : 'Enemy'} stronghold · Sector {objective.sector}</h4>
                <p>{closed ? 'Scoring complete' : locked ? `Locked · opens in ${duration(objective.opensAt - now)}` : `Open · closes in ${duration(objective.closesAt - now)}`}</p>
                <p>{objective.bouts}/{objective.limit} scored live battles</p>
                {own && <button disabled={busy || ended || closed || locked || !live}
                    onClick={() => void command(queued ? 'dequeue' : 'defend', { objectiveId: objective.id, seenAt: queued ? defense?.seenAt : undefined })}>
                    {queued ? 'Leave defense queue' : 'Queue to defend'}</button>}
                {!defenseOnly && !own && inside && <button type="button" className="facility-primary-action"
                    disabled={busy || closed || locked || !live || (!!run && run.status !== 'done')}
                    onClick={() => void command('start', { objectiveId: objective.id })}>{busy ? 'Starting…' : 'Attack'}</button>}
                {!own && <small>{!inside && `Travel to Sector ${objective.sector} and enter its stronghold. `}
                    A queued defender answers first. If no one is available, the village’s Anbu or Kage defends.</small>}
            </div>
        </article>;
    }
    const feedback = <>
        {connection && <p role="status" className="village-campaign-error">{connection}</p>}
        {error && <p role='alert' className='village-campaign-error'>{error}</p>}
        {run && <div className='village-campaign-resume'><span>{run.status === 'done' ? 'Previous battle' : 'Battle assigned'} · {run.mode}</span>
            {run.status === 'prepared' && run.defending ? <span>Waiting for dispatch…</span> :
                <button type="button" disabled={busy} onClick={() => {
                    if (run.status === 'prepared' || (run.status === 'active' && run.mode === 'combat' && !run.npc)) {
                        void command('start', { runId: run.runId });
                    } else setBattle(run);
                }}>{run.status === 'done' ? 'View battle' : run.status === 'prepared' ? 'Retry battle' : 'Enter battle'}</button>}</div>}
    </>;
    if (sector !== undefined) {
        const post = campaign.strongholds.find(o => o.sector === sector);
        return <section className="village-campaign village-campaign-post" aria-label="Village war campaign">
            <div className="village-campaign-post-body">
                <header><h3>Village War</h3>{onExit && <button type="button" disabled={busy} onClick={onExit}>Leave stronghold</button>}</header>
                {feedback}
                {post ? objectiveCard(post) : <p role="status">This stronghold is no longer available.</p>}
                <footer>{Object.entries(campaign.scores).map(([village, score]) =>
                    <div key={village}><span>{village}</span><b>{score.total.toLocaleString()} War Points</b></div>)}</footer>
            </div>
        </section>;
    }
    return <section className='village-campaign' aria-label='Village war campaign'>
        <h3>{defenseOnly ? 'Village War Defense' : 'Five-day Village War'}</h3>
        {defenseOnly && <p>Choose a post to defend for up to 24 hours. Stay online and available. The battle opens automatically when you are assigned.</p>}
        <p>{ended ? 'War finished. Final results are being settled.' : live ? `War ends in ${duration(campaign.endsAt - now)}` : `War starts in ${duration(campaign.startsAt - now)}`}</p>
        {feedback}
        {!defenseOnly && <>
            <div className='village-campaign-scores'>{Object.entries(campaign.scores).map(([village, score]) => <article key={village}>
                <strong>{village}</strong><b>{score.total.toLocaleString()} War Points</b><small>{score.pvp} PvP + {score.pve} PvE ({score.rawPve} earned)</small>
            </article>)}</div>
            <p>Enemy player victories anywhere in the world count. Spars and ranked matches are excluded. PvE can provide up to 20% of your total score.</p>
        </>}
        {currentShrine && <><h4>The central War Shrine</h4>{objectiveCard(currentShrine)}
            {!defenseOnly && <p>Five daily windows · First {currentShrine.limit} wins award {rules.winPoints} {campaign.version === 3 ? 'extra points' : 'points'} each · Combat continues until closing · {rules.controlBonus.toLocaleString()} points for the village with the most uncontested time.</p>}</>}
        {!defenseOnly && <ShrineSchedule windows={campaign.shrine} />}
        <h4>{defenseOnly ? 'Choose a stronghold to defend' : 'Sector strongholds'}</h4>
        <div className='village-campaign-grid'>{campaign.strongholds.filter(o => !defenseOnly || o.village === character.village).map(objectiveCard)}</div>
        {!defenseOnly && <>
            <WarFieldOrders campaign={campaign} mission={mission} name={character.name} busy={busy} live={live} command={command} />
        </>}
        {onExit && <button onClick={onExit}>Leave stronghold</button>}
    </section>;
}
