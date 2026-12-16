import { useEffect, useRef, useState } from 'react';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import type { Jutsu, SavedBloodline } from '../../types/combat';
import type { CreatorEvent } from '../../types/vn';
import {
    COMPACT_ENTRY_SECTOR, COMPACT_INTRO, COMPACT_MIN_LEVEL, COMPACT_RITSU, compactCaseReady, compactServiceAvailable,
    type CompactBattleKind, type CompactCampaign, type CompactClueRole, type CompactLead,
} from '../../../../shared/compact-case';
import {
    compactChoiceOptions, compactPersonalService, compactStoryEvidenceReady, compactStoryLeads, compactStoryRoles, compactStorySite,
    type CompactPersonalCommand,
} from '../../../../shared/compact-campaign';
import { COMPACT_CLANS, COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import {
    compactCoverEcho, compactDispositionEcho, compactEndingLine, compactNextChapter, COMPACT_STORY,
    type CompactChapter, type CompactLine,
} from '../../../../shared/compact-story';
import {
    compactCutoff, compactSuccessor, compactWorldLeads, compactWorldReady, compactWorldService, COMPACT_WORLD_ROLES,
    type CompactWorldCommand, type CompactWorldCycle,
} from '../../../../shared/compact-world';
import type { SoloPveSession } from '../../lib/solo-pve-api';
import { TriggeredVisualNovel } from '../../components/TriggeredVisualNovel';
import { MissionArenaFight } from '../../screens/MissionArenaFight';
import { soloPveArenaTransport, soloPveSessionForArena } from '../../lib/solo-pve-arena-adapter';
import { useSharedNow } from '../../lib/use-shared-now';
import { CompactCompound } from './CompactCompound';
import './compact.css';

type Action = CompactPersonalCommand | CompactWorldCommand | { type: 'start-fight'; kind: CompactBattleKind } | { type: 'settle-fight' };
type Reply = {
    case: CompactCampaign; session: SoloPveSession | null; character?: Character; _saveVersion?: number; message?: string;
    cycle?: CompactWorldCycle; serverNow?: number;
};
type Scene = { kind: 'cameo' | 'opening' | 'boss' | 'aftermath' }
    | { kind: 'chapter' | 'conclusion' | 'replay'; chapter: CompactChapter };
const RITSU_PORTRAIT = '/portraits/wanderer-courier.webp'; // Placeholder pending original character art.
const CLUE_LABELS = { who: 'Who sent the order', where: 'Where the wagons went', access: 'A way inside' };
const CONFIRMED: Readonly<Record<string, string>> = {
    'ritsu-testimony': 'Ritsu names Kuroto of the Caldera Oath.',
    'convoy-verified-wagon': 'Your verified wagon route leads to the War Compound.',
    'terms-council': 'The signatures and your investigation name Kuroto.',
    'scout-verified-archive': 'You copied the route to the furnace.',
    'scout-verified-exit': 'You verified the way out in the advance operation.',
};
const REVIEW_REASONS = { 'no-extraction': 'nobody extracted after defeating the ruler',
    'more-support': 'more challenger support', 'longest-out': 'longest time out of power', 'stable-order': 'the standing clan order settled the tie' };

function compactScene(scene: Scene, state: CompactCampaign): CreatorEvent {
    let title: string;
    let lines: readonly CompactLine[];
    const ledger = state.story;
    if (scene.kind === 'cameo') {
        title = 'The wrong dispatch';
        lines = COMPACT_INTRO.cameo.map(text => ({ speaker: 'Courier', text, portrait: RITSU_PORTRAIT }));
    } else if (scene.kind === 'opening') {
        title = COMPACT_STORY[15].title;
        lines = [{ speaker: 'Ritsu', text: state.impression ? COMPACT_INTRO[state.impression] : COMPACT_INTRO.skipped, portrait: RITSU_PORTRAIT },
            ...COMPACT_STORY[15].intro];
    } else if (scene.kind === 'boss') {
        const hold = COMPACT_HIDEOUTS[state.operation?.clan ?? 'caldera'];
        title = hold.title;
        lines = [{ speaker: hold.commander, text: hold.confrontation, portrait: hold.portrait }];
    } else if (scene.kind === 'aftermath') {
        title = 'The empty wagons';
        lines = [{ speaker: '', text: COMPACT_INTRO.aftermath }];
    } else if ('chapter' in scene) {
        const beat = COMPACT_STORY[scene.chapter];
        title = beat.title;
        if (scene.kind === 'conclusion') {
            lines = scene.chapter === 100 && ledger?.ending ? [...beat.close, compactEndingLine(ledger.ending, ledger)] : beat.close;
        } else if (scene.kind === 'replay') {
            lines = scene.chapter === 100 && ledger?.ending
                ? [...beat.intro, ...beat.close, compactEndingLine(ledger.ending, ledger)] : [...beat.intro, ...beat.close];
        } else {
            lines = scene.chapter === 35 ? [compactDispositionEcho(state.disposition), ...beat.intro]
                : scene.chapter === 75 && ledger ? [compactCoverEcho(ledger), ...beat.intro] : beat.intro;
        }
    } else {
        title = COMPACT_STORY[15].title;
        lines = COMPACT_STORY[15].intro;
    }
    return {
        id: `compact-${scene.kind}-${'chapter' in scene ? scene.chapter : state.story?.chapter ?? 15}`,
        name: title, icon: '◇', biome: 'volcano', eventKind: 'visualNovel', trigger: 'manual',
        levelReq: 1, xpReward: 0, ryoReward: 0, staminaReward: 0, dialogue: lines.map(line => line.text),
        vnPages: lines.map((line, i) => ({
            id: `compact-line-${i}`, title, scene: 'Cinderhold', speaker: line.speaker, dialogue: [line.text],
            ...(line.speaker && line.portrait ? { leftName: line.speaker, leftImage: line.portrait } : {}),
            cinematic: { mode: 'cinematic', tone: 'danger', atmosphere: 'embers', cue: i === 0 ? 'paper' : 'none' },
        })),
    };
}

function CompactLeads({ roles, leads, clues, currentSector, inspect, goToSector, busy }: {
    roles: readonly CompactClueRole[]; leads: readonly CompactLead[]; clues: CompactCampaign['clues'];
    currentSector: number; inspect: (leadId: string) => void; goToSector: (sector: number) => void; busy: boolean;
}) {
    return <div className="compact-leads">{roles.map(role => <article key={role}>
        <h5>{CLUE_LABELS[role]}</h5>
        {clues[role] ? <p><strong>Confirmed.</strong> {leads.find(lead => lead.id === clues[role])?.evidence
            ?? CONFIRMED[clues[role] ?? ''] ?? 'This evidence is already in your dossier.'}</p>
            : <><p className="hint">Unconfirmed leads</p>{leads.filter(lead => lead.role === role).map(lead => <div key={lead.id}>
                <p>{lead.landmark}</p>
                {currentSector === lead.sector ? <button disabled={busy} onClick={() => inspect(lead.id)}>{lead.action}</button>
                    : <button onClick={() => goToSector(lead.sector)}>View sector {lead.sector}</button>}
            </div>)}</>}
    </article>)}</div>;
}

export default function CompactCasebook({ character, currentSector, goToSector, onVersionedCharacter,
    onBattleActive, savedBloodlines, creatorJutsus }: {
    character: Character; currentSector: number; goToSector: (sector: number) => void;
    onVersionedCharacter: VersionedCharacterCommit; onBattleActive?: (active: boolean) => void;
    savedBloodlines: SavedBloodline[]; creatorJutsus: Jutsu[];
}) {
    const [loaded, setLoaded] = useState<Reply | null>(null);
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [scene, setScene] = useState<Scene | null>(null);
    const [page, setPage] = useState(0);
    const [line, setLine] = useState(0);
    const [cameoChoice, setCameoChoice] = useState(false);
    const [fightOpen, setFightOpen] = useState(false);
    const [clockOffset, setClockOffset] = useState(0);
    const live = useRef<AbortController | null>(null);
    const awaiting = useRef(false);
    const result = useRef<Reply | null>(null);
    const now = useSharedNow() + clockOffset;
    useEffect(() => () => { live.current?.abort(); }, []);
    useEffect(() => {
        if (!fightOpen) return;
        onBattleActive?.(true);
        return () => onBattleActive?.(false);
    }, [fightOpen, onBattleActive]);
    const state = loaded?.case;
    const ledger = state?.story;
    const chapter = ledger?.chapter;
    const beat = chapter ? COMPACT_STORY[chapter] : null;
    const next = chapter ? compactNextChapter(chapter) : undefined;
    const level = character.level;
    const session = loaded?.session;
    const cycle = loaded?.cycle;
    const canResume = session && (session.status === 'done' || session.expiresAt > now);
    if (level > 10 && level < COMPACT_MIN_LEVEL) return null;

    async function request(action?: Action, holdForResult = false) {
        if (awaiting.current) throw new Error('The case is syncing.');
        const controller = new AbortController();
        live.current = controller;
        awaiting.current = true;
        setBusy(true);
        setMessage('');
        try {
            const res = await fetch(action ? '/api/story/compact' : `/api/story/compact?playerName=${encodeURIComponent(character.name)}`,
                action ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
                    body: JSON.stringify({ playerName: character.name, revision: state?.revision, command: action }) }
                    : { cache: 'no-store', signal: controller.signal });
            const body = await res.json() as Reply & { error?: string };
            if (!res.ok) throw new Error(body.error ?? 'The case could not sync.');
            if (controller.signal.aborted) throw new Error('The case was closed.');
            if (body.character) onVersionedCharacter(body.character, body._saveVersion);
            if (typeof body.serverNow === 'number') setClockOffset(body.serverNow - Date.now());
            if (holdForResult) result.current = body;
            else { setLoaded(body); setMessage(body.message ?? ''); }
            return body;
        } finally {
            awaiting.current = false;
            if (!controller.signal.aborted) setBusy(false);
        }
    }
    const explain = (error: unknown) => setMessage(error instanceof Error ? error.message : 'The case could not sync.');
    function act(action: Action) { void request(action).catch(explain); }
    function narrate(nextScene: Scene) { setPage(0); setLine(0); setScene(nextScene); }
    function startFight(kind: CompactBattleKind) {
        void request({ type: 'start-fight', kind }).then(reply => { if (reply.session) setFightOpen(true); }).catch(explain);
    }
    function showBoard(nextOpen: boolean) {
        setOpen(nextOpen);
        if (nextOpen) void request().catch(explain);
    }
    function finishScene() {
        setScene(null);
        if (scene?.kind === 'cameo') setCameoChoice(true);
        if (scene?.kind === 'opening' && state?.phase === 'entry') act({ type: 'begin' });
        if (scene?.kind === 'boss') startFight('commander');
        if (scene?.kind === 'chapter') act({ type: 'read-chapter' });
        if (scene?.kind === 'conclusion' && (next == null || level >= next)) act({ type: 'continue-story' });
    }
    if (fightOpen && session && state?.encounter) {
        const rival = state.encounter.kind === 'rival';
        const hold = COMPACT_HIDEOUTS[state.operation?.clan ?? 'caldera'];
        const finish = () => {
            if (!result.current) return;
            setLoaded(result.current);
            setMessage(result.current.message ?? '');
            result.current = null;
            setFightOpen(false);
        };
        return <MissionArenaFight key={session.sessionId} character={character} runId={session.sessionId}
            initialSession={soloPveSessionForArena(session)} transport={soloPveArenaTransport}
            missionName={rival ? chapter === 35 ? 'The second meeting' : 'Someone knows your name' : `${hold.title} · ${hold.commander}`}
            savedBloodlines={savedBloodlines} creatorJutsus={creatorJutsus}
            enemyAvatarOverride={rival ? RITSU_PORTRAIT : hold.portrait}
            settleFn={() => request({ type: 'settle-fight' }, true)} settleOnAnyDone onExit={finish}
            renderResult={({ won, settleState, retry }) => <div className="story-fight-complete" role="dialog" aria-label="Compact encounter result">
                <div className="story-fight-complete-card"><h2>{won ? 'Victory' : 'Encounter ended'}</h2>
                    <p>{rival ? 'Ritsu waits for your answer.' : won ? 'The extraction stair is open.' : 'Your confirmed leads stay in the Logbook.'}</p>
                    {settleState === 'failed' ? <button onClick={retry}>Retry confirmation</button> :
                        settleState === 'settled' ? <button onClick={finish}>Return to the case</button> : <p>Confirming the result…</p>}
                </div>
            </div>} />;
    }
    const rivalSector = ledger ? compactStorySite(ledger) : 59;
    const choices = ledger && state ? compactChoiceOptions(ledger, state.phase) : [];
    const world = state?.world;
    const worldLive = cycle && now < compactCutoff(cycle.cycle);
    const hasCurrentBrief = worldLive && world?.cycle === cycle.cycle && world.ruler === cycle.ruler;
    const successor = cycle ? compactSuccessor(cycle) : null;
    const review = cycle?.reviews.at(-1);
    const activeWorldRun = state?.operation?.purpose === 'world' ? state.operation : null;
    return <section className="summary-box mission-board-section compact-casebook" aria-label="The Compact">
        <div className="compact-heading"><div><h3>The Compact</h3><p className="hint">An optional Cinderhold investigation.</p></div>
            <button type="button" aria-expanded={open} onClick={() => showBoard(!open)} disabled={busy}>{open ? 'Close case' : 'Open case'}</button></div>
        {open && <>
            {message && <p role="status" className="compact-message">{message}</p>}
            {!state && !busy && <button type="button" onClick={() => void request().catch(explain)}>Reload case</button>}
            {!state && busy && <p role="status">Opening the case…</p>}
            {state && <>
                {ledger && state.phase !== 'complete' && !activeWorldRun && <p className="hint">Personal story · Level {chapter} · {beat?.title}</p>}
                {state.encounter ? <div className="compact-actions">
                    {canResume ? <button type="button" disabled={busy} onClick={() => startFight(state.encounter!.kind)}>{session.status === 'done' ? 'Review fight result' : 'Resume fight'}</button>
                        : <button type="button" disabled={busy} onClick={() => act({ type: 'settle-fight' })}>Recover last checkpoint</button>}
                </div> : state.phase === 'entry' ? <>
                    <h4>{level < COMPACT_MIN_LEVEL ? 'The wrong dispatch' : COMPACT_STORY[15].title}</h4>
                    {level < COMPACT_MIN_LEVEL ? state.impression
                        ? <p>The duplicate dispatch stays in your memory. Ritsu’s case opens at level 15.</p>
                        : cameoChoice ? <div className="compact-actions"><button disabled={busy} onClick={() => act({ type: 'cameo', impression: 'seal' })}>Remember the split seal</button>
                            <button disabled={busy} onClick={() => act({ type: 'cameo', impression: 'name' })}>Remember the changed name</button></div>
                            : <button onClick={() => narrate({ kind: 'cameo' })}>Read the dispatch</button>
                        : <button disabled={busy} onClick={() => narrate({ kind: 'opening' })}>Meet the courier</button>}
                </> : state.phase === 'rival' ? <><h4>Ritsu · Caldera Oath courier</h4><p>{beat?.returnLine ?? 'Ritsu waits at Northroad Saddle.'}</p>
                    {currentSector === rivalSector ? <button disabled={busy} onClick={() => startFight('rival')}>{chapter === 35 ? 'Rematch Ritsu' : 'Duel Ritsu'}</button>
                        : <button onClick={() => goToSector(rivalSector)}>View sector {rivalSector}</button>}</>
                    : state.phase === 'choice' ? <><h4>Ritsu lowers their guard</h4><p>“You can make me talk. It won’t put that convoy back on the road.”</p>
                        <div className="compact-actions">
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'question' })}>Question · Confirm who</button>
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'release' })}>Release · Find another witness</button>
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'turn' })}>Turn · Offer cover for a way in</button>
                        </div></> : state.phase === 'chapter-intro' && chapter ? <><h4>{beat?.title}</h4>
                            <button onClick={() => narrate({ kind: 'chapter', chapter })}>Read the chapter</button></>
                        : state.phase === 'chapter-end' && chapter ? <><h4>{chapter === 100 ? 'The last conversation' : 'Read the aftermath'}</h4>
                            {next && level < next && <p>Next chapter opens at level {next}.</p>}
                            <button disabled={busy} onClick={() => narrate({ kind: 'conclusion', chapter })}>{chapter === 100 ? 'Speak to Ritsu' : 'Read the aftermath'}</button>
                            {next && level >= next && <button disabled={busy} onClick={() => act({ type: 'continue-story' })}>Skip scene and continue</button>}</>
                            : state.phase === 'decision' ? <><h4>{beat?.title}</h4><p>{beat?.returnLine}</p>
                                {chapter === 35 && currentSector !== 60 ? <button onClick={() => goToSector(60)}>View Ashbrook Hills</button>
                                    : <div className="compact-actions">{choices.map(choice => <button key={choice.id} disabled={busy}
                                        onClick={() => act({ type: 'story-decision', choice: choice.id })}>{choice.label}</button>)}</div>}</>
                                : state.phase === 'investigation' ? <>
                                    <h4>{beat?.title ?? 'Investigation board · The empty wagons'}</h4>
                                    {beat && <p className="hint">{beat.returnLine}</p>}
                                    {!!choices.length && <div className="compact-actions">{choices.map(choice => <button key={choice.id} disabled={busy}
                                        onClick={() => act({ type: 'story-decision', choice: choice.id })}>{choice.label}</button>)}</div>}
                                    <CompactLeads roles={chapter ? compactStoryRoles(chapter) : COMPACT_WORLD_ROLES} leads={compactStoryLeads(state)}
                                        clues={state.clues} currentSector={currentSector} goToSector={goToSector} busy={busy}
                                        inspect={leadId => act({ type: 'inspect', leadId })} />
                                    {(ledger ? compactStoryEvidenceReady(state) : compactCaseReady(state)) && <div><h4>War Compound · Cinder Foothills</h4>
                                        {currentSector === COMPACT_ENTRY_SECTOR ? <div className="compact-actions">
                                            <button disabled={busy} onClick={() => act({ type: 'breach', route: 'front' })}>Front gate · Shorter, watched</button>
                                            {(ledger ? compactPersonalService(state) : compactServiceAvailable(state)) &&
                                                <button disabled={busy} onClick={() => act({ type: 'breach', route: 'service' })}>Service stair · Longer, quieter</button>}
                                        </div> : <button onClick={() => goToSector(COMPACT_ENTRY_SECTOR)}>View Cinder Foothills</button>}
                                    </div>}
                                </> : state.operation ? <CompactCompound key={state.operation.id} run={state.operation} busy={busy} act={act}
                                    confront={() => narrate({ kind: 'boss' })} active={!scene} sessionNow={now}
                                    survey={() => act({ type: 'survey' })} influence={support => act({ type: 'world-extract', support })} />
                                    : state.extracted && <><h4>Case closed · Extracted</h4>
                                        {ledger?.ending ? <p>Ritsu’s decision: <strong>{ledger.ending}</strong>. Your personal story is finished.</p>
                                            : <button onClick={() => narrate({ kind: 'aftermath' })}>Read the aftermath</button>}
                                        {!ledger && level >= 25 && <button disabled={busy} onClick={() => act({ type: 'continue-story' })}>Continue the personal story</button>}
                                    </>}
                {ledger && !state.encounter && !state.operation && !!ledger.completed.length && <details className="compact-history">
                    <summary>Story journal · {ledger.dossier.length} confirmed leads</summary>
                    <ul>{ledger.completed.map(item => <li key={item}><button onClick={() => narrate({ kind: 'replay', chapter: item })}>Replay: {COMPACT_STORY[item].title}</button></li>)}</ul>
                </details>}
                {state.phase === 'complete' && ledger?.ending && cycle && !state.operation && <div className="compact-world">
                    <div className="compact-heading"><h4>World operations · {COMPACT_HIDEOUTS[cycle.ruler].title}</h4>
                        <button disabled={busy} onClick={() => void request().catch(explain)}>Refresh review</button></div>
                    <p><strong>Ruling:</strong> {COMPACT_HIDEOUTS[cycle.ruler].faction} · <strong>Likely successor:</strong> {successor && COMPACT_HIDEOUTS[successor.clan].faction}</p>
                    <p className="hint">Review: {new Date(compactCutoff(cycle.cycle)).toLocaleString()} · {cycle.qualifyingExtractions} counted operations</p>
                    {review && <p>Last review: {COMPACT_HIDEOUTS[review.winner].faction} · {REVIEW_REASONS[review.reason]}.</p>}
                    <ul className="compact-standings">{COMPACT_CLANS.map(clan => <li key={clan}>{COMPACT_HIDEOUTS[clan].faction}: {clan === cycle.ruler ? 'ruler' : `${cycle.support[clan]} support`}</li>)}</ul>
                    {world?.receipt && <p className="hint">Last operation extracted · {world.receipt.counted ? 'counted' : world.receipt.reason === 'after-cutoff' ? 'after review cutoff' : 'already contributed'}.</p>}
                    {!worldLive ? <p>Review cutoff passed. Refresh to open the new brief.</p>
                        : !hasCurrentBrief ? <button disabled={busy} onClick={() => act({ type: 'world-brief' })}>Open current operation brief</button>
                            : <>
                                <CompactLeads roles={COMPACT_WORLD_ROLES} leads={compactWorldLeads(cycle.ruler)} clues={world.clues}
                                    currentSector={currentSector} goToSector={goToSector} busy={busy}
                                    inspect={leadId => act({ type: 'world-inspect', leadId })} />
                                {compactWorldReady(world) && (currentSector === COMPACT_HIDEOUTS[cycle.ruler].sector
                                    ? <div className="compact-actions"><button disabled={busy} onClick={() => act({ type: 'world-breach', route: 'front' })}>
                                        {COMPACT_HIDEOUTS[cycle.ruler].frontName} · Watched</button>
                                        {compactWorldService(world) && <button disabled={busy} onClick={() => act({ type: 'world-breach', route: 'service' })}>
                                            {COMPACT_HIDEOUTS[cycle.ruler].serviceName} · Quieter</button>}</div>
                                    : <button onClick={() => goToSector(COMPACT_HIDEOUTS[cycle.ruler].sector)}>View {COMPACT_HIDEOUTS[cycle.ruler].location}</button>)}
                            </>}
                </div>}
            </>}
        </>}
        {scene && state && <TriggeredVisualNovel event={compactScene(scene, state)} character={character}
            pageIndex={page} lineIndex={line} setPageIndex={setPage} setLineIndex={setLine}
            onCancel={() => setScene(null)} onComplete={finishScene} onBattle={() => undefined}
            surface="immersive" finishOnLastLine cancelLabel="Close scene" />}
    </section>;
}
