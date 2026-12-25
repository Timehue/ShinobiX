import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { BeginCharacterSync, Character, VersionedCharacterCommit } from '../../types/character';
import type { Jutsu, SavedBloodline } from '../../types/combat';
import { Modal } from '../../components/ui/Modal';
import { getReaderMode } from '../../lib/reader-preference';
import {
    COMPACT_ENTRY_SECTOR, COMPACT_MIN_LEVEL, compactCaseReady, compactServiceAvailable, compactEncounterName,
    type CompactBattleKind, type CompactCampaign, type CompactClueRole, type CompactLead,
} from '../../../../shared/compact-case';
import {
    CHAPTER_LEADS, compactChoiceOptions, compactPersonalService, compactStoryEvidenceReady, compactStoryLeads, compactStoryRoles, compactStorySite,
} from '../../../../shared/compact-campaign';
import { COMPACT_CLANS, COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import {
    compactNextChapter, COMPACT_STORY, type CompactChapter,
} from '../../../../shared/compact-story';
import {
    compactCutoff, compactSuccessor, compactWorldLeads, compactWorldReady, compactWorldService, COMPACT_WORLD_ROLES,
    type CompactWorldCase, type CompactWorldCycle,
} from '../../../../shared/compact-world';
import { fetchCompact, readCompact, type Action, type Reply } from './compact-client';
import { compactScene, type Scene } from './compact-scenes';
import { TriggeredVisualNovel } from '../../components/TriggeredVisualNovel';
import { MissionArenaFight } from '../../screens/MissionArenaFight';
import { soloPveArenaTransport, soloPveSessionForArena } from '../../lib/solo-pve-arena-adapter';
import { useSharedNow } from '../../lib/use-shared-now';
import { CompactCompound } from './CompactCompound';
import { compactUsesSiteRules } from '../../../../shared/compact-hideout-flow';
import { CompactDispatch } from './CompactDispatch';
import { COMPACT_CHECKPOINT_SECTOR } from '../../../../shared/compact-entry';

const CLUE_LABELS = { who: 'Who is in charge', where: 'Where the trail ends', access: 'A way inside' };
const RITSU_PORTRAIT = '/npc-portraits/ritsu.avif';
const LABELS: Partial<Record<CompactChapter, Partial<typeof CLUE_LABELS>>> = {
    25: { where: 'Which wagon moved', access: 'What it carried' },
    65: { who: 'Caldera Oath', where: 'The Iron Seal', access: 'The Census' },
    85: { where: 'The archive', access: 'A way out' },
};
const CONFIRMED: Readonly<Record<string, string>> = {
    'ritsu-testimony': 'Ritsu names Kuroto of the Caldera Oath.',
    'convoy-verified-wagon': 'You’ve already traced the wagon to the War Compound.',
    'terms-council': 'Kuroto’s seal is on the patrol order.',
    'scout-verified-archive': 'You copied the route to the furnace.',
    'scout-verified-exit': 'You found the way out when you copied the plans.',
};
const REVIEW_REASONS = { 'no-extraction': 'nobody extracted after defeating the ruler',
    'more-support': 'more challenger support', 'longest-out': 'longest time out of power', 'stable-order': 'the standing clan order settled the tie' };

function lastExtraction(world: CompactWorldCase, cycle: CompactWorldCycle) {
    const receipt = world.receipt!;
    // The server also receives 'undermine' for a practice or late exit. Only
    // a counted receipt records influence, even if the offer changed in flight.
    if (!receipt.counted) return receipt.reason === 'after-cutoff'
        ? 'not counted (after review cutoff).' : 'not counted (practice only, already contributed).';
    // Once that week's review settles, say how it went, so a counted run
    // shows its effect rather than only its receipt.
    const review = cycle.reviews.find(r => r.cycle === receipt.cycle);
    const outcome = !review ? ' The review hasn’t settled yet.'
        : review.winner === review.previous ? ` ${COMPACT_HIDEOUTS[review.winner].faction} held the seat that week.`
            : ` ${COMPACT_HIDEOUTS[review.winner].faction} took the seat from ${COMPACT_HIDEOUTS[review.previous].faction} that week.`;
    if (receipt.support !== 'undermine') return `counted: backed ${COMPACT_HIDEOUTS[receipt.support].faction}.${outcome}`;
    // New briefs keep the previous receipt. Never substitute the new ruler
    // when the relevant weekly review has fallen out of the history.
    const ruler = world.cycle === receipt.cycle ? world.ruler : review?.previous;
    return `counted: undermined ${ruler ? COMPACT_HIDEOUTS[ruler].faction : 'that week’s ruler'}.${outcome}`;
}

function evidenceFor(id: string) {
    if (CONFIRMED[id]) return CONFIRMED[id];
    for (const clan of COMPACT_CLANS) {
        const def = COMPACT_HIDEOUTS[clan];
        if (id === clan + '-ritsu-access') return `Ritsu checked the ${def.serviceName.toLowerCase()} and left it unlatched.`;
        if (id === clan + '-testimony') return `${def.operative} says the orders come from ${def.commander}.`;
        if (id.startsWith(clan + '-testimony-')) return `${def.operative} · ${id.split('-').at(-1)}`;
        const found = compactWorldLeads(clan).find(lead => lead.id === id);
        if (found) return found.evidence;
    }
    return Object.values(CHAPTER_LEADS).flat().find(lead => lead.id === id)?.evidence ?? 'Evidence recorded.';
}

function Dossier({ state }: { state: CompactCampaign }) {
    const ledger = state.story;
    if (!ledger) return null;
    const faces = [{ name: 'Ritsu', portrait: RITSU_PORTRAIT, role: ledger.ending ?? 'Courier' }];
    if (ledger.chapter >= 50) faces.push({ name: 'Kat', portrait: '/npc-portraits/kat.avif', role: 'Quartermaster' });
    for (const clan of COMPACT_CLANS) {
        const def = COMPACT_HIDEOUTS[clan];
        if (ledger.chapter >= 65 || (clan === 'caldera' && (state.disposition === 'question' || state.clues.who))) {
            faces.push({ name: def.commander, portrait: def.portrait, role: def.faction });
        }
        if (clan !== 'caldera' && ledger.dossier.some(id => id.startsWith(clan + '-testimony-'))) {
            faces.push({ name: def.operative, portrait: '/npc-portraits/' + def.operative.toLowerCase() + '.avif', role: def.faction });
        }
    }
    return <>
        <div className="compact-cast">{faces.map(face => <figure key={face.name}>
            <img src={face.portrait} alt="" /><figcaption>{face.name}<small>{face.role}</small></figcaption>
        </figure>)}</div>
        <h5>What you know</h5>
        <ul className="compact-dossier">
            {state.disposition === 'question' && <li>Ritsu named Kuroto. Kat took over the route.</li>}
            {state.disposition === 'release' && <li>You released Ritsu at Northroad Saddle.</li>}
            {state.disposition === 'turn' && <li>Ritsu agreed to open one door.{ledger.favorSpent && ' They’ve opened it.'}</li>}
            {ledger.cover && <li>{ledger.cover === 'cover' ? 'You left Ritsu out of your report.' : 'You named Ritsu in your report.'}</li>}
            {ledger.promise && <li>{ledger.promise === 'keep-evidence' ? 'You kept the signed pass to defend the carter.' : 'You destroyed the signed pass to hide the families’ addresses.'}</li>}
            {ledger.dossier.map(id => <li key={id}>{evidenceFor(id)}</li>)}
        </ul>
    </>;
}

function CompactLeads({ chapter, roles, leads, clues, currentSector, inspect, goToSector, busy }: {
    chapter?: CompactChapter;
    roles: readonly CompactClueRole[]; leads: readonly CompactLead[]; clues: CompactCampaign['clues'];
    currentSector: number; inspect: (leadId: string) => void; goToSector: (sector: number) => void; busy: boolean;
}) {
    return <div className="compact-leads">{roles.map(role => <article key={role}>
        <h5>{chapter && LABELS[chapter]?.[role] || CLUE_LABELS[role]}</h5>
        {clues[role] ? <p><strong>Confirmed.</strong> {leads.find(lead => lead.id === clues[role])?.evidence
            ?? evidenceFor(clues[role]!)}</p>
            : <><p className="hint">Unconfirmed leads</p>{leads.filter(lead => lead.role === role).map(lead => <div key={lead.id}>
                <p>{lead.landmark}</p>
                {currentSector === lead.sector ? <button disabled={busy} onClick={() => inspect(lead.id)}>{lead.action}</button>
                    : <button onClick={() => goToSector(lead.sector)}>View sector {lead.sector}</button>}
            </div>)}</>}
    </article>)}</div>;
}

export default function CompactCasebook({ character, currentSector, goToSector, onVersionedCharacter, beginCharacterSync,
    onBattleActive, onSceneActive, savedBloodlines, creatorJutsus, renderJournal }: {
    renderJournal: (body: ReactNode, busy: boolean) => ReactNode;
    beginCharacterSync: BeginCharacterSync;
    onSceneActive?: (active: boolean) => void;
    character: Character; currentSector: number; goToSector: (sector: number) => void;
    onVersionedCharacter: VersionedCharacterCommit; onBattleActive?: (active: boolean) => void;
    savedBloodlines: SavedBloodline[]; creatorJutsus: Jutsu[];
}) {
    const [loaded, setLoaded] = useState<Reply | null>(null);
    const [intentOpen, setIntentOpen] = useState(false);
    const [needsSync, setNeedsSync] = useState(false);
    const [busy, setBusy] = useState(true);
    const [message, setMessage] = useState('');
    const [scene, setScene] = useState<Scene | null>(null);
    const [classic] = useState(() => getReaderMode() === 'classic');
    const [page, setPage] = useState(0);
    const [line, setLine] = useState(0);
    const [cameoChoice, setCameoChoice] = useState(false);
    const [fightOpen, setFightOpen] = useState(false);
    const [handoff, setHandoff] = useState(false);
    const [clockOffset, setClockOffset] = useState(0);
    const openingRevision = useRef(character.compactCase?.revision ?? 0);
    const live = useRef<AbortController | null>(null);
    const awaiting = useRef(false);
    const result = useRef<Reply | null>(null);
    const now = useSharedNow() + clockOffset;
    useEffect(() => {
        const controller = new AbortController();
        void readCompact(character.name, controller.signal, openingRevision.current, beginCharacterSync).then(body => {
            if (controller.signal.aborted) return;
            setLoaded(body);
            if (typeof body.serverNow === 'number') setClockOffset(body.serverNow - Date.now());
            if (body.session && (body.session.status === 'done' || body.session.expiresAt > (body.serverNow ?? Date.now()))) setFightOpen(true);
        }).catch(() => { if (!controller.signal.aborted) setMessage('Reopen the case to refresh it.'); })
            .finally(() => { if (!controller.signal.aborted) setBusy(false); });
        return () => { controller.abort(); live.current?.abort(); };
    }, [character.name, beginCharacterSync]);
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
    const canResume = loaded?.resumeRequired || session && (session.status === 'done' || session.expiresAt > now);

    // Keep ownership through a line → decision or line → fight transition,
    // never for an idle Logbook, a travel link, or an unopened optional scene.
    const choices = ledger && state ? compactChoiceOptions(ledger, state.phase) : [];
    const prompt = state && !state.encounter && (state.phase === 'choice'
        || state.phase === 'entry' && level < COMPACT_MIN_LEVEL && cameoChoice && !state.impression
        || state.phase === 'decision' && (chapter !== 35 || currentSector === 60)
        || state.phase === 'investigation' && intentOpen && choices.length > 0
        || state.phase === 'complete' && state.world?.contact === 'pending');
    const ownsReader = !!scene || fightOpen || handoff || !!prompt || (!loaded && busy && !!character.compactCase?.encounter);
    useLayoutEffect(() => {
        if (!ownsReader) return;
        onSceneActive?.(true);
        return () => onSceneActive?.(false);
    }, [ownsReader, onSceneActive]);

    async function request(action?: Action, holdForResult = false) {
        if (awaiting.current) throw new Error('The case is syncing.');
        const controller = new AbortController();
        live.current = controller;
        awaiting.current = true;
        if (action?.type === 'start-fight' || action?.type === 'begin' || action?.type === 'read-chapter'
            || action?.type === 'continue-story' || action?.type === 'extract') setHandoff(true);
        setBusy(true);
        setMessage('');
        try {
            const body = action ? await fetchCompact(character.name, controller.signal, action, state?.revision)
                : await readCompact(character.name, controller.signal, character.compactCase?.revision ?? 0, beginCharacterSync);
            setNeedsSync(false);
            if (action && body.character) onVersionedCharacter(body.character, body._saveVersion);
            if (typeof body.serverNow === 'number') setClockOffset(body.serverNow - Date.now());
            if (action?.type === 'start-fight' && body.session) setFightOpen(true);
            if (holdForResult) result.current = body;
            else { setLoaded(body); setMessage(body.message ?? ''); }
            return body;
        } finally {
            awaiting.current = false;
            if (!controller.signal.aborted) { setBusy(false); setHandoff(false); }
        }
    }
    const explain = (error: unknown) => {
        setMessage(error instanceof Error ? error.message : 'The case could not sync.');
        setNeedsSync(true);
    };
    function act(action: Action) { void request(action).catch(explain); }
    function narrate(nextScene: Scene) { setPage(0); setLine(0); setScene(nextScene); }
    function startFight(kind: CompactBattleKind) {
        act({ type: 'start-fight', kind });
    }
    function finishScene() {
        setScene(null);
        if (scene?.kind === 'cameo') setCameoChoice(true);
        if (scene?.kind === 'intent') setIntentOpen(true);
        if (scene?.kind === 'opening' && state?.phase === 'entry') act({ type: 'begin' });
        if (scene?.kind === 'boss') startFight('commander');
        if (scene?.kind === 'chapter') act({ type: 'read-chapter' });
        if (scene?.kind === 'conclusion' && (next == null || level >= next)) act({ type: 'continue-story' });
    }
    if (fightOpen && session && state?.encounter) {
        const kind = state.encounter.kind;
        const rival = kind === 'rival';
        const clan = (kind === 'operative' ? state.world?.ruler : state.operation?.clan) ?? 'caldera';
        const hold = COMPACT_HIDEOUTS[clan];
        const foe = compactEncounterName(kind, state.operation, clan);
        const finish = () => {
            if (!result.current) return;
            setLoaded(result.current);
            setMessage(result.current.message ?? '');
            result.current = null;
            setFightOpen(false);
        };
        return <MissionArenaFight key={session.sessionId} character={character} runId={session.sessionId}
            initialSession={soloPveSessionForArena(session)} transport={soloPveArenaTransport}
            missionName={rival ? chapter === 35 ? 'The second meeting' : 'Someone knows your name' : `${hold.title} · ${foe}`}
            savedBloodlines={savedBloodlines} creatorJutsus={creatorJutsus}
            enemyAvatarOverride={rival ? RITSU_PORTRAIT : '/npc-portraits/' + foe.toLowerCase() + '.avif'}
            settleFn={() => request({ type: 'settle-fight' }, true)} settleOnAnyDone onExit={finish}
            renderResult={({ won, settleState, retry }) => <div className="story-fight-complete" role="dialog" aria-label="Compact encounter result">
                <div className="story-fight-complete-card"><h2>{won ? 'Victory' : 'Encounter ended'}</h2>
                    <p>{result.current?.message ?? (won ? 'This win isn’t in your Logbook yet.' : 'You’ve kept your leads.')}</p>
                    {settleState === 'failed' ? <button onClick={retry}>Retry confirmation</button> :
                        settleState === 'settled' ? <button onClick={finish}>Return to the case</button> : <p>Confirming the result…</p>}
                </div>
            </div>} />;
    }
    const rivalSector = ledger ? compactStorySite(ledger) : 59;
    const world = state?.world;
    const officer = world ? COMPACT_HIDEOUTS[world.ruler] : null;
    const worldLive = cycle && now < compactCutoff(cycle.cycle);
    const hasCurrentBrief = worldLive && world?.cycle === cycle.cycle && world.ruler === cycle.ruler;
    const successor = worldLive && cycle.qualifyingExtractions > 0 ? compactSuccessor(cycle) : null;
    const review = cycle?.reviews.at(-1);
    const activeWorldRun = state?.operation?.purpose === 'world' ? state.operation : null;
    const operationNotice = !!state?.operation && compactUsesSiteRules(state.operation);
    // The cinematic reader owns its own portal and keyboard focus. Only the
    // inline classic reader needs the game's dialog wrapper.
    const storyView = scene && state && <TriggeredVisualNovel event={compactScene(scene, state, character.name)} character={character}
        readOnlyReplay={scene.kind === 'replay' || scene.kind === 'memory'}
        pageIndex={page} lineIndex={line} setPageIndex={setPage} setLineIndex={setLine}
        onCancel={() => setScene(null)} onComplete={finishScene} onBattle={() => undefined}
        surface="immersive" finishOnLastLine advanceOnClick cancelLabel="Close scene" />;
    return renderJournal(<>
            {message && !operationNotice && <p role="status" className="compact-message">{message}</p>}
            {needsSync && state && <button disabled={busy} onClick={() => void request().catch(explain)}>Refresh case</button>}
            {!state && !busy && <button type="button" onClick={() => void request().catch(explain)}>Reload case</button>}
            {!state && busy && <p role="status">Opening the case…</p>}
            {state && <>
                {ledger && state.phase !== 'complete' && !activeWorldRun && <p className="hint">Personal story · Level {chapter} · {beat?.title}</p>}
                {state.encounter ? <div className="compact-actions">
                    {canResume ? <button type="button" disabled={busy} onClick={() => startFight(state.encounter!.kind)}>{session?.status === 'done' ? 'Review fight result' : 'Resume fight'}</button>
                        : <>
                            <p className="hint">Your last fight here was cut off before it finished, so it can’t be resumed. Nothing you found is lost.</p>
                            <button type="button" disabled={busy} onClick={() => act({ type: 'settle-fight' })}>Return to the last safe point</button>
                        </>}
                </div> : state.phase === 'entry' ? <>
                    <h4>{level < COMPACT_MIN_LEVEL ? 'The wrong dispatch' : COMPACT_STORY[15].title}</h4>
                    {level < COMPACT_MIN_LEVEL ? state.impression
                        ? <p>The duplicate dispatch stays on your mind. You’ll meet that courier again at level 15.</p>
                        : cameoChoice ? <div className="compact-actions"><button disabled={busy} onClick={() => act({ type: 'cameo', impression: 'seal' })}>Remember the split seal</button>
                            <button disabled={busy} onClick={() => act({ type: 'cameo', impression: 'name' })}>Remember the changed name</button></div>
                            : <button onClick={() => narrate({ kind: 'cameo' })}>Read the dispatch</button>
                        : <button disabled={busy} onClick={() => narrate({ kind: 'opening' })}>Meet the courier</button>}
                </> : state.phase === 'rival' ? <><h4>Ritsu · Caldera Oath courier</h4><p>{beat?.returnLine ?? 'Ritsu waits at Northroad Saddle.'}</p>
                    {currentSector === rivalSector ? <button disabled={busy} onClick={() => startFight('rival')}>{chapter === 35 ? 'Rematch Ritsu' : 'Duel Ritsu'}</button>
                        : <button onClick={() => goToSector(rivalSector)}>View sector {rivalSector}</button>}</>
                    : state.phase === 'choice' ? <><h4>Ritsu lowers their guard</h4><p>“If it’s the blue wagon you’re after, you’re late. Go on, ask.”</p>
                        <div className="compact-actions">
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'question' })}>Question · Ask who signed for the wagons</button>
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'release' })}>Release · Find another witness</button>
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'turn' })}>Turn · Cover for Ritsu in return for a way in</button>
                        </div></> : state.phase === 'chapter-intro' && chapter ? <><h4>{beat?.title}</h4>
                            <button onClick={() => narrate({ kind: 'chapter', chapter })}>Read the chapter</button></>
                        : state.phase === 'chapter-end' && chapter ? <><h4>{chapter === 100 ? 'The last conversation' : 'Read the aftermath'}</h4>
                            {next && level < next && <p>Next chapter opens at level {next}.</p>}
                            <button disabled={busy} onClick={() => narrate({ kind: 'conclusion', chapter })}>{chapter === 100 ? 'Speak to Ritsu' : 'Read the aftermath'}</button>
                            {next && level >= next && <button disabled={busy} onClick={() => act({ type: 'continue-story' })}>Skip scene and continue</button>}</>
                            : state.phase === 'decision' ? <><h4>{beat?.title}</h4><p>{beat?.returnLine}</p>
                                {chapter === 50 && <p>Ritsu waits outside. “They’ll count the missing sacks, and the watch will read every line you write. Are you putting my name in the report?”</p>}
                                {chapter === 35 && currentSector !== 60 ? <button onClick={() => goToSector(60)}>View Ashbrook Hills</button>
                                    : <div className="compact-actions">{choices.map(choice => <button key={choice.id} disabled={busy}
                                        onClick={() => act({ type: 'story-decision', choice: choice.id })}>{choice.label}</button>)}</div>}</>
                                : state.phase === 'investigation' ? <>
                                    <h4>{beat?.title ?? 'Investigation board · The empty wagons'}</h4>
                                    {beat && <p className="hint">{beat.returnLine}</p>}
                                    {!!choices.length && !intentOpen && <button disabled={busy} onClick={() => narrate({ kind: 'intent' })}>Speak to Ritsu about the exit · Optional</button>}
                                    {!!choices.length && intentOpen && <div className="compact-actions">{choices.map(choice => <button key={choice.id} disabled={busy}
                                        onClick={() => act({ type: 'story-decision', choice: choice.id })}>{choice.label}</button>)}</div>}
                                    <CompactLeads chapter={chapter} roles={chapter ? compactStoryRoles(chapter) : COMPACT_WORLD_ROLES} leads={compactStoryLeads(state)}
                                        clues={state.clues} currentSector={currentSector} goToSector={goToSector} busy={busy}
                                        inspect={leadId => act({ type: 'inspect', leadId })} />
                                    {(ledger ? compactStoryEvidenceReady(state) : compactCaseReady(state)) && <div><h4>War Compound · Cinder Foothills</h4>
                                        {currentSector === COMPACT_ENTRY_SECTOR ? <div className="compact-actions">
                                            {ledger?.chapter === 50 && (state.disposition === 'turn' && !ledger.favorSpent && compactPersonalService(state)
                                                || state.disposition === 'release' && !ledger.releaseHelp) &&
                                                <p className="hint">{state.disposition === 'turn'
                                                    ? 'Ritsu can open the service stair once. Going in that way uses the favor up, even if the fight goes badly.'
                                                    : 'Ritsu can clear the front gate once. Going in that way uses the help up, even if the fight goes badly.'}</p>}
                                            <button disabled={busy} onClick={() => act({ type: 'breach', route: 'front' })}>Front gate · Shorter, watched</button>
                                            {(ledger ? compactPersonalService(state) : compactServiceAvailable(state)) &&
                                                <button disabled={busy} onClick={() => act({ type: 'breach', route: 'service' })}>Service stair · Longer, quieter</button>}
                                        </div> : <button onClick={() => goToSector(COMPACT_ENTRY_SECTOR)}>View Cinder Foothills</button>}
                                    </div>}
                                </> : state.operation ? <CompactCompound key={state.operation.id} run={state.operation} busy={busy} act={act}
                                    message={operationNotice ? message : undefined}
                                    character={character} practice={!!cycle && world?.influencedCycle === cycle.cycle}
                                    patrolFight={startFight} confront={() => narrate({ kind: 'boss' })} active={!scene} sessionNow={now}
                                    survey={() => act({ type: 'survey' })} influence={support => act({ type: 'world-extract', support })} />
                                    : state.extracted && <><h4>Case closed · Extracted</h4>
                                        {ledger?.ending ? <p>How it ended with Ritsu: <strong>{ledger.ending}</strong>. Your personal story is finished.</p>
                                            : <button onClick={() => narrate({ kind: 'aftermath' })}>Read the aftermath</button>}
                                        {!ledger && level >= 25 && <button disabled={busy} onClick={() => act({ type: 'continue-story' })}>Continue the personal story</button>}
                                    </>}
                {ledger && !state.encounter && !state.operation && !!ledger.completed.length && <details className="compact-history">
                    <summary>Story journal · {ledger.dossier.length} confirmed leads</summary>
                    <Dossier state={state} />
                    {state.impression && <button onClick={() => narrate({ kind: 'memory' })}>Replay: The wrong dispatch</button>}
                    <ul>{ledger.completed.map(item => <li key={item}><button onClick={() => narrate({ kind: 'replay', chapter: item })}>Replay: {COMPACT_STORY[item].title}</button></li>)}</ul>
                </details>}
                {state.phase === 'complete' && ledger?.ending && cycle && !state.operation && <div className="compact-world">
                    <div className="compact-heading"><h4>World operations · {COMPACT_HIDEOUTS[cycle.ruler].title}</h4>
                        <button disabled={busy} onClick={() => void request().catch(explain)}>Refresh review</button></div>
                    <p><strong>Ruling:</strong> {COMPACT_HIDEOUTS[cycle.ruler].faction}{successor
                        ? <> · <strong>Likely successor:</strong> {COMPACT_HIDEOUTS[successor.clan].faction}</>
                        : worldLive ? ' · No runs have counted yet, so the ruler stays.' : null}</p>
                    <p className="hint">Review: {new Date(compactCutoff(cycle.cycle)).toLocaleString()} · {cycle.qualifyingExtractions} counted operations</p>
                    {review && <p>Last review: {COMPACT_HIDEOUTS[review.winner].faction} · {REVIEW_REASONS[review.reason]}.</p>}
                    <ul className="compact-standings">{COMPACT_CLANS.map(clan => <li key={clan}>{COMPACT_HIDEOUTS[clan].faction}: {clan === cycle.ruler ? 'ruler' : `${cycle.support[clan]} support`}</li>)}</ul>
                    {world?.receipt && <p className="hint">Last operation extracted · {lastExtraction(world, cycle)}</p>}
                    {world?.contact === 'pending' && officer ? <><p>{officer.operative} yields. How will you respond?</p>
                        {!hasCurrentBrief && <p>The review has closed. This choice is for your dossier only.</p>}
                        <div className="compact-actions">
                            <button disabled={busy} onClick={() => act({ type: 'world-decide', disposition: 'question' })}>Question{hasCurrentBrief && ' · Confirm the commander'}</button>
                            <button disabled={busy} onClick={() => act({ type: 'world-decide', disposition: 'release' })}>Release{hasCurrentBrief && ' · Divert the next patrol'}</button>
                            <button disabled={busy} onClick={() => act({ type: 'world-decide', disposition: 'turn' })}>Turn{hasCurrentBrief && ' · One service favor'}</button>
                        </div></> : !worldLive ? <p>This week’s review has closed. Press Refresh review for the new one.</p>
                        : !hasCurrentBrief ? <button disabled={busy} onClick={() => act({ type: 'world-brief' })}>Open current operation brief</button>
                            : <>
                                {world.influencedCycle === cycle.cycle && <p>Practice only. One of your runs already counted this week.</p>}
                                {state.story?.ending && world.rivalTip && <CompactDispatch board={world} ending={state.story.ending}
                                    here={currentSector === COMPACT_CHECKPOINT_SECTOR} busy={busy} act={act} />}
                                {officer && !world.contact && !world.clues.who && <div>
                                    <h5>Optional contact · {officer.operative}</h5><p>{officer.contact}</p>
                                    {currentSector === officer.contactSector
                                        ? <button disabled={busy} onClick={() => startFight('operative')}>Confront {officer.operative}</button>
                                        : <button onClick={() => goToSector(officer.contactSector)}>View sector {officer.contactSector}</button>}
                                </div>}
                                <CompactLeads roles={COMPACT_WORLD_ROLES} leads={compactWorldLeads(cycle.ruler)} clues={world.clues}
                                    currentSector={currentSector} goToSector={goToSector} busy={busy}
                                    inspect={leadId => act({ type: 'world-inspect', leadId })} />
                                {officer && world.clues.access && !compactWorldService(world) && currentSector === officer.sector &&
                                    <button disabled={busy} onClick={() => act({ type: 'world-inspect', leadId: world.ruler + '-service' })}>
                                        Inspect the {officer.serviceName.toLowerCase()} · Optional</button>}
                                {compactWorldReady(world) && (currentSector === COMPACT_HIDEOUTS[cycle.ruler].sector
                                    ? <div className="compact-actions"><button disabled={busy} onClick={() => act({ type: 'world-breach', route: 'front' })}>
                                        {COMPACT_HIDEOUTS[cycle.ruler].frontName} · Watched</button>
                                        {world.rivalTip === 'truce' && <button disabled={busy}
                                            onClick={() => act({ type: 'world-breach', route: 'front', handover: true })}>
                                            Enter during the patrol handover</button>}
                                        {compactWorldService(world) && <button disabled={busy} onClick={() => act({ type: 'world-breach', route: 'service' })}>
                                            {COMPACT_HIDEOUTS[cycle.ruler].serviceName} · Quieter</button>}</div>
                                    : <button onClick={() => goToSector(COMPACT_HIDEOUTS[cycle.ruler].sector)}>View {COMPACT_HIDEOUTS[cycle.ruler].location}</button>)}
                            </>}
                </div>}
            </>}
        {storyView && (classic ? <Modal open bare ariaLabel="Compact story" size="lg"
            onClose={() => setScene(null)} disableBackdropClose>{storyView}</Modal> : storyView)}
    </>, busy);
}
