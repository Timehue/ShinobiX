import { useCallback, useEffect, useRef, useState } from 'react';
import type { Character, PlayerRecord, VersionedCharacterCommit } from '../types/character';
import { HARVEST_NODES, RESOURCE_NODES, TIMBER_NODES, WORLD_BOSS_CRYSTAL_NODES, harvestNodeAs, harvestNodeAt, resourceNode, resourceNodeAtLevel, resourceNodeOffer, type ResourceNode } from '../../../shared/resource-nodes';
import { readResourceGathering, resourceSkillLevel, resourceSuccessRate, resourceAttemptsToday, DAILY_SECTOR_EXPLORE_LIMIT, DAILY_RESOURCE_ATTEMPT_LIMIT, RESOURCE_ACTIVITY_INFO, RESOURCE_GRADES, TIMBER_WOODS, type ResourceReceipt } from '../../../shared/resource-gathering';
import { GATHER_NAMES } from '../../../shared/gathering-materials';
import { useSharedResourceNodes } from '../lib/use-shared-resource-nodes';
import { ResourceNodeContest } from './ResourceNodeContest';
import { playerSlug } from '../lib/utils';
import { resourceRequest, type ResourceResponse } from '../lib/resource-api';
import { recoverResourceStatus } from '../lib/resource-recovery';
import { Modal } from './ui/Modal';
import { ResourceMinigame } from './ResourceMinigames';
import { GatheringResult } from './GatheringResult';
import { serverClockOffsetMs } from '../lib/server-clock';
import { useSharedNow } from '../lib/use-shared-now';
import { gatheringTool, gatheringToolRemaining } from '../../../shared/gathering-tools';
import { gatheringToolArtwork } from '../lib/gathering-tool-art';
import { meadowMarkerPosition, meadowPatchArt, meadowPatchTurn } from '../lib/meadow-patch';
import './resource-gathering.css';

export function ResourceWorld({ character, sector, tile, commit, walk, worldBossCrystals, onContest, coastNode, onLeave }: {
    character: Character; sector: number; tile: number; commit: VersionedCharacterCommit; walk: (sector: number, tile: number) => void;
    coastNode?: ResourceNode; onLeave?: () => void;
    /** bossSector: where the world boss stands now. Its placement ignores meadows,
     * so a meadow there steps aside rather than sit under the boss. */
    worldBossCrystals?: { active?: boolean; eventId?: string; minedNodeIds?: readonly string[]; bossSector?: number };
    onContest?: (player: PlayerRecord) => void | Promise<void>;
}) {
    const shared = useSharedResourceNodes(character.name, sector);
    const [selected, setSelected] = useState<ResourceNode | null>(coastNode ?? null), [mode, setMode] = useState<'active' | 'relaxed'>(character.resourceGathering?.active?.mode ?? 'active');
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [receipt, setReceipt] = useState<ResourceReceipt | null>(null);
    const [worldBossHollowShard, setWorldBossHollowShard] = useState<ResourceResponse['worldBossHollowShard']>();
    const [locallyMinedCrystals, setLocallyMinedCrystals] = useState<Record<string, string[]>>({});
    // The same receipt can arrive directly or during reconnect. Bind the
    // marker to the event that paid it, even if a new event has since begun.
    const showResult = useCallback((result: ResourceResponse, site: ResourceNode | null) => {
        const settled = result.receipt;
        if (!settled) return;
        setSelected(site);
        clearAttemptInput(settled.id);
        setReceipt(settled);
        setWorldBossHollowShard(result.worldBossHollowShard);
        const eventId = settled.worldBossEventId;
        if (site?.worldBossCrystal && settled.outcome === 'success' && eventId) {
            setLocallyMinedCrystals(current => current[eventId]?.includes(site.id) ? current
                : { ...current, [eventId]: [...(current[eventId] ?? []), site.id] });
        }
    }, []);
    // Server time on the shared 1s display clock, which pauses while the tab is
    // hidden and catches up when it returns.
    const now = useSharedNow() + serverClockOffsetMs();
    const [recovery, setRecovery] = useState({ name: '', status: 'checking' as 'checking' | 'ready' | 'failed' });
    const [recoveryRetry, setRecoveryRetry] = useState(0);
    const ready = recovery.name === character.name && recovery.status === 'ready';
    const recoveryAttemptRef = useRef(character.resourceGathering?.active);
    const recoveryTargetRef = useRef<{ name: string; id: string; nodeId: string } | null>(null);
    useEffect(() => { recoveryAttemptRef.current = character.resourceGathering?.active; }, [character.resourceGathering?.active]);
    const inFlight = useRef(false), commitRef = useRef(commit); useEffect(() => { commitRef.current = commit; }, [commit]);
    useEffect(() => {
        let alive = true;
        const target = recoveryTargetRef.current;
        const attempt = target?.name === character.name ? target : recoveryAttemptRef.current;
        void recoverResourceStatus({ playerName: character.name, attempt,
            commit: (next, version) => commitRef.current(next, version), isCurrent: () => alive }).then(recovered => {
            if (!alive || !recovered) return;
            const result = recovered.response;
            if (!recovered.accepted || !result.character) {
                if (recovered.target) recoveryTargetRef.current = { name: character.name, ...recovered.target };
                setRecovery({ name: character.name, status: 'failed' });
                setError(result.error ?? 'A newer save arrived. Check gathering again to recover your attempt.');
                return;
            }
            if (result.receipt) showResult(result, resourceNode(result.nodeId ?? recovered.target?.nodeId) ?? null);
            else setReceipt(null);
            const restored = result.character.resourceGathering?.active;
            if (restored) setMode(restored.mode);
            recoveryTargetRef.current = null;
            setError(''); setRecovery({ name: character.name, status: 'ready' });
        });
        return () => { alive = false; };
    }, [character.name, recoveryRetry, showResult]);
    const state = readResourceGathering(character.resourceGathering), active = state.active;
    const node = active ? resourceNode(active.nodeId) : selected;
    const level = node ? resourceSkillLevel(state[`${node.activity}Xp`]) : 1;
    const info = RESOURCE_ACTIVITY_INFO[node?.activity ?? 'fishing'], toolSlot = info.slot;
    const toolId = character.equipment[toolSlot];
    const usableTool = gatheringTool(toolId)?.slot === toolSlot && gatheringToolRemaining(character, toolId!) !== 0;
    const availability = node ? shared.nodes?.[node.id] : undefined;
    const offered = (site: ResourceNode) => {
        const view = shared.nodes?.[site.id];
        if (!view) return resourceNodeOffer(site, now);
        const leveled = view.difficulty ? resourceNodeAtLevel(site, view.difficulty) : site;
        if (site.activity !== 'harvesting' || coastNode) return leveled;
        // A meadow takes this half hour's bloom; the server's view is the authority,
        // and the name follows whichever plant is shown.
        return view.family ? harvestNodeAs(leveled, view.family, !view.dormant) : harvestNodeAt(leveled, now);
    };
    const offer = node ? offered(node) : undefined;
    // A refusal describes the level it was refused at. Drop it when the site
    // rotates, or the dialog shows the new level above the old requirement.
    // Attempt and recovery errors stay: they are about the attempt, not the level.
    const offerLevel = offer?.difficulty, idle = !active && ready, shownLevel = useRef(offerLevel);
    useEffect(() => {
        const prior = shownLevel.current;
        shownLevel.current = offerLevel;
        if (idle && prior && offerLevel && prior !== offerLevel) setError('');
    }, [offerLevel, idle]);
    const charges = availability?.remaining ?? 0;
    const occupied = !!availability?.gatherer && availability.gatherer !== playerSlug(character.name);
    const repeatBlocked = !node || sector !== node.sector || tile !== node.approach ? 'Return to the marked gathering spot to try again.'
        : node.worldBossCrystal && receipt?.outcome === 'success' ? 'This crystal seam is finished for this event.'
        : !availability ? shared.error || 'Checking shared node availability…'
        : offer?.dormant ? 'These plants have gone to seed. Look for a new meadow.'
        : occupied ? 'Another shinobi is gathering here.' : undefined;
    const canInspectOffer = ready && !receipt && !active && Boolean(offer);
    const today = resourceAttemptsToday(character, active?.activity ?? node?.activity ?? receipt?.activity ?? 'mining', now);
    async function request(action: 'start' | 'resolve' | 'cancel', input: Record<string, unknown> = {}) {
        if (inFlight.current || !node || !ready) return;
        inFlight.current = true; setBusy(true); setError('');
        try {
            const result = await resourceRequest({ action, playerName: character.name, nodeId: node.id, mode, requestId: active?.id, ...input });
            if (result.unconfirmedAttemptId || (result.character && !commitRef.current(result.character, result._saveVersion))) {
                // Preserve the requested attempt even if a newer snapshot has
                // already cleared active. Status can then recover its receipt.
                const id = result.unconfirmedAttemptId ?? result.receipt?.id ?? result.attempt?.id ?? result.character?.resourceGathering?.active?.id ?? active?.id;
                if (id) recoveryTargetRef.current = { name: character.name, id, nodeId: node.id };
                setRecovery({ name: character.name, status: 'failed' });
                setError(result.unconfirmedAttemptId
                    ? 'The attempt could not be confirmed. Check gathering again to recover its result.'
                    : 'A newer save arrived. Check gathering again to recover its result.');
                return false;
            }
            if (!result.ok) { setError(result.error ?? 'Gathering is unavailable.'); return false; }
            if (result.receipt) showResult(result, node);
            else if (action === 'start') setReceipt(null);
            return true;
        } finally { inFlight.current = false; setBusy(false); shared.refresh(); }
    }
    function close() {
        if (busy || (active && !ready)) return;
        if (active) { void request('cancel'); return; }
        setSelected(null); setReceipt(null); setError(''); onLeave?.();
    }
    const minedCrystals = new Set([...(worldBossCrystals?.minedNodeIds ?? []), ...(locallyMinedCrystals[worldBossCrystals?.eventId ?? ''] ?? [])]);
    // Meadows bloom on the half hour: only spots growing right now appear.
    // Only meadows the server's node view reports are drawn: availability is the
    // server's call, and a view that has not arrived (or omits them) shows none
    // rather than a clock-guessed bloom.
    const meadows = worldBossCrystals?.bossSector === sector ? []
        : HARVEST_NODES.filter(candidate => candidate.sector === sector && shared.nodes?.[candidate.id]).map(offered).filter(candidate => !candidate.dormant);
    const visibleNodes = [
        ...RESOURCE_NODES,
        ...TIMBER_NODES,
        ...meadows,
        ...(worldBossCrystals?.active ? WORLD_BOSS_CRYSTAL_NODES.filter(candidate => !minedCrystals.has(candidate.id)) : []),
    ];
    return <>
        {!coastNode && <div className="resource-node-layer" role="group" aria-label="Fishing, mining, harvesting, woodcutting, and event crystal nodes">
        {/* The painted plant patch sits on the ground under each meadow marker. */}
        {meadows.map(meadow => <img key={`${meadow.id}-patch`} className="resource-meadow-patch" src={meadowPatchArt(meadow)} alt="" aria-hidden="true" draggable={false}
            style={{ left: `${(meadow.target % 12 + .5) / 12 * 100}%`, top: `${(Math.floor(meadow.target / 12) + .5) / 12 * 100}%`,
                ['--patch-turn' as string]: `${meadowPatchTurn(meadow)}deg` }} />)}
        {visibleNodes.filter(candidate => candidate.sector === sector).map(candidate => {
            const sharedNode = shared.nodes?.[candidate.id], remaining = sharedNode?.remaining ?? '?';
            const pos = meadowMarkerPosition(candidate), candidateLevel = offered(candidate).difficulty;
            return <button type="button" key={candidate.id} className={`resource-world-node resource-world-node--${candidate.activity}${candidate.worldBossCrystal ? ' resource-world-node--world-boss-crystal' : ''}${remaining === 0 ? ' depleted' : ''}`}
                style={{ left: `${pos.left}%`, top: `${pos.top}%` }} aria-label={`${candidate.name}, ${candidate.activity}, ${remaining} attempts remaining, skill ${candidateLevel}${sharedNode?.gatherer ? ', occupied by ' + sharedNode.gatherer : ''}`}
                title={candidate.name + ' · Skill ' + candidateLevel + (candidate.worldBossCrystal ? ' · yields one Hollow Shard for the World Boss event' : ' · ' + remaining + '/3 attempts')}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => {
                    event.stopPropagation();
                    // A tap in WebKit can open the dialog without focusing the node.
                    event.currentTarget.focus({ preventScroll: true });
                    setSelected(resourceNode(candidate.id) ?? candidate);
                    setReceipt(null);
                    setError('');
                }}>
                <span className="resource-node-medallion" aria-hidden="true">
                    <img className="resource-node-art" src={candidate.worldBossCrystal ? '/items/gather-stormglass-shard-v1.webp' : candidate.activity === 'fishing' ? '/items/gather-river-fish.svg'
                        : candidate.activity === 'harvesting' || candidate.activity === 'woodcutting' ? `/items/${candidate.family}-v1.webp` : gatheringToolArtwork('tool-basic-pickaxe')} alt="" draggable={false} />
                </span>
                <small className="resource-node-charges" aria-hidden="true">{sharedNode?.gatherer ? 'BUSY' : candidate.worldBossCrystal ? 'EVENT' : `${remaining}/3`}</small>
            </button>;
        })}</div>}
        <Modal open={Boolean(node || receipt)} onClose={close} title={offer?.name ?? node?.name ?? 'Gathering result'} className={`resource-dialog${receipt ? ' resource-dialog--report' : active ? ' resource-dialog--working' : canInspectOffer ? ' resource-dialog--offer' : ''}`} disableBackdropClose={Boolean(active)} disableEscapeClose={busy}>
            {!ready ? <div className="resource-node-intro">
                <p role="status">{recovery.status === 'failed' ? 'Gathering could not be checked. Your attempt has not been restarted.' : 'Checking your gathering attempt…'}</p>
                {recovery.status === 'failed' && <button type="button" className="resource-primary" onClick={() => { setRecovery({ name: character.name, status: 'checking' }); setError(''); setRecoveryRetry(value => value + 1); }}>Check gathering again</button>}
            </div> : receipt ? <GatheringResult character={character} receipt={receipt} relaxed={mode === 'relaxed'} node={node} requiredSkill={availability?.difficulty} charges={availability?.remaining} today={today} busy={busy} repeatBlocked={repeatBlocked}
                onBack={close} onAgain={() => void request('start')} /> : active ? <><div className="resource-attempt-strip"><span>Attempt spent · {today}/{DAILY_RESOURCE_ATTEMPT_LIMIT} today</span><span>{Math.max(0, Math.min(Math.ceil((active.expiresAt - active.startedAt) / 1000), Math.ceil((active.expiresAt - now) / 1000)))}s remaining</span></div>
                {now >= active.expiresAt && <p role="status">This attempt expired. Close it to return to the map.</p>}
                <ResourceMinigame key={active.id} attempt={active} busy={busy || now >= active.expiresAt} fishingGold={toolId === 'tool-golden-fishing-pole'} resolve={input => void request('resolve', input)} />
                <button type="button" className="resource-cancel" disabled={busy} onClick={() => void request('cancel')}>{now >= active.expiresAt ? 'Close expired attempt' : 'Abandon attempt (attempt stays spent)'}</button>
            </> : node && offer && <div className="resource-node-intro">
                <div className="resource-node-details" role="region" aria-label="Gathering site details" tabIndex={0}>
                    <p className="resource-kicker">{node.worldBossCrystal ? 'World threat · Hollow Shard' : node.activity === 'mining' ? 'Mountain seam · Veinbreaking' : node.activity === 'harvesting' ? 'Wild meadow · Kama reaping' : node.activity === 'woodcutting' ? 'Timber stand · Skysplit' : 'Water shoal · Kunai fishing'}</p>
                    <div className="resource-node-stats"><span>Your skill <strong>{level}</strong></span><span>Shared attempts <strong>{charges}/3</strong></span><span>{node.activity === 'fishing' ? 'Relaxed success' : 'Baseline success'} <strong>{resourceSuccessRate(level, offer.difficulty)}%</strong></span></div>
                    <p>{offer.difficulty === 1 ? 'Basic' : offer.difficulty === 4 ? 'Rich' : 'Master'} site · Requires skill {offer.difficulty} · {node.activity === 'harvesting'
                        ? `${GATHER_NAMES[offer.family] ?? 'Meadow plants'}${offer.trace ? ` · rare find: ${GATHER_NAMES[offer.trace]}` : ''}`
                        : node.activity === 'woodcutting' ? `Wood up to ${TIMBER_WOODS[offer.ceiling]}${offer.trace ? ` · rare find: ${GATHER_NAMES[offer.trace]}` : ''}` : `Quality up to ${RESOURCE_GRADES[offer.ceiling]}`}</p>
                    <p><strong>{Math.max(0, DAILY_RESOURCE_ATTEMPT_LIMIT - today)} {node.activity} attempts left today</strong></p>
                    {node.worldBossCrystal && <p>This vein is shared across the world. A successful mine stores one Hollow Shard for you. Turn it in on the World Bosses screen for contribution points and to fill the world's weakening meter.</p>}
                    {node.activity === 'harvesting' && <p>{!coastNode && 'Wild plants spring up in new places every half hour. '}Cut each stalk at its gold band in the calm between gusts. A perfect row pays double.</p>}
                    {node.activity === 'woodcutting' && <p>Throw the log as the ring closes, then split it along its pale grain line before it lands. Eight clean billets from a clean throw pay double.</p>}
                    <p>Gathering does not protect you from PvP. Fighting or leaving ends the attempt.</p>
                    <details className="resource-node-rules">
                        <summary>Attempt rules</summary>
                        <p>Empty nodes replenish after 10 minutes{coastNode ? '.' : ', and every 10 minutes a site can change level.'} Each gathering skill allows {DAILY_RESOURCE_ATTEMPT_LIMIT} attempts per UTC day, separate from your {DAILY_SECTOR_EXPLORE_LIMIT} explores.</p>
                        <p>Failures and abandoned attempts count. A prolonged disconnection can end an attempt. Unfinished attempts grant no reward.</p>
                    </details>
                </div>
                <div className="resource-node-controls">
                    {!availability ? <p role="status">{shared.error || 'Checking shared node availability…'}</p>
                    : offer.dormant ? <p role="status">The plants here have gone to seed. Wild meadows spring up somewhere new every half hour.</p>
                    : occupied ? <ResourceNodeContest gatherer={availability.gatherer!} selfName={character.name} onContest={onContest} />
                    : charges === 0 ? <p role="status">Replenishes in {Math.max(1, Math.ceil((availability.refillAt - now) / 60_000))} {Math.ceil((availability.refillAt - now) / 60_000) <= 1 ? 'minute' : 'minutes'}.</p>
                    : level < offer.difficulty ? <p role="status">Train your {node.activity} skill to {offer.difficulty} to use this node.</p>
                    : !usableTool ? <p role="status">Equip a {info.tool} in Inventory first. Basic tools are available at the Ryo Shop.</p>
                    : tile !== node.approach || sector !== node.sector ? <button type="button" className="resource-primary" onClick={() => { setSelected(null); onLeave?.(); requestAnimationFrame(() => walk(node.sector, node.approach)); }}>Approach {node.activity === 'mining' ? 'rock base' : node.activity === 'harvesting' ? 'meadow' : node.activity === 'woodcutting' ? 'tree' : 'shore'}</button>
                    : <><fieldset className="resource-mode"><legend>Gathering style</legend><label><input type="radio" name="gather-mode" checked={mode === 'active'} onChange={() => setMode('active')} />{node.activity === 'fishing' ? 'Kunai fishing · higher-level fish fail the attempt' : node.activity === 'harvesting' ? 'Reap with the kama · up to +10% success' : node.activity === 'woodcutting' ? 'Split the log yourself · up to +10% success' : 'Play minigame · up to +10% success'}</label><label><input type="radio" name="gather-mode" checked={mode === 'relaxed'} onChange={() => setMode('relaxed')} />Watch animation · baseline success</label></fieldset>
                        <button type="button" className="resource-primary" disabled={busy || today >= DAILY_RESOURCE_ATTEMPT_LIMIT} onClick={() => void request('start')}>{busy ? 'Starting…' : node.activity === 'mining' ? 'Begin mining · 1 attempt' : node.activity === 'harvesting' ? 'Ready kama · 1 attempt' : node.activity === 'woodcutting' ? 'Ready axe · 1 attempt' : 'Ready kunai · 1 attempt'}</button></>}
                    {error && <p className="resource-warning" role="alert">{error}</p>}
                </div>
            </div>}
            {receipt && node?.worldBossCrystal && receipt.outcome === 'success' && worldBossHollowShard && <p className="resource-world-boss-receipt" role="status">{worldBossHollowShard.harvested ? 'Hollow Shard secured' : 'This Hollow Shard was already claimed'} · You hold {worldBossHollowShard.heldHollowShards} · {worldBossHollowShard.pointsPerShard.toLocaleString()} points per shard when turned in.</p>}
            {error && !canInspectOffer && <p className="resource-warning" role="alert">{error}</p>}
        </Modal>
    </>;
}

function clearAttemptInput(id: string) {
    try {
        sessionStorage.removeItem(`outpost-fishing:${id}`);
        sessionStorage.removeItem(`outpost-kunai:${id}`);
        sessionStorage.removeItem(`outpost-mining:${id}`);
        sessionStorage.removeItem(`outpost-kama:${id}`);
        sessionStorage.removeItem(`outpost-skysplit:${id}`);
    } catch { /* optional recovery storage */ }
}
