import { useEffect, useRef, useState } from 'react';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import type { Jutsu, SavedBloodline } from '../../types/combat';
import type { CreatorEvent } from '../../types/vn';
import {
    COMPACT_CLUE_ROLES, COMPACT_ENTRY_SECTOR, COMPACT_INTRO, COMPACT_KUROTO, COMPACT_LEADS, COMPACT_MIN_LEVEL,
    COMPACT_RITSU, compactCaseReady, compactServiceAvailable,
    type CompactBattleKind, type CompactCampaign, type CompactCommand,
} from '../../../../shared/compact-case';
import type { SoloPveSession } from '../../lib/solo-pve-api';
import { TriggeredVisualNovel } from '../../components/TriggeredVisualNovel';
import { MissionArenaFight } from '../../screens/MissionArenaFight';
import { soloPveArenaTransport, soloPveSessionForArena } from '../../lib/solo-pve-arena-adapter';
import { useSharedNow } from '../../lib/use-shared-now';
import { CompactCompound } from './CompactCompound';
import './compact.css';

type Action = CompactCommand | { type: 'start-fight'; kind: CompactBattleKind } | { type: 'settle-fight' };
type Reply = { case: CompactCampaign; session: SoloPveSession | null; character?: Character; _saveVersion?: number; message?: string };
type Scene = 'cameo' | 'opening' | 'boss' | 'aftermath';
const RITSU_PORTRAIT = '/portraits/wanderer-courier.webp'; // Preview placeholder; no new roster portrait.
const TITLES = { cameo: 'The wrong dispatch', opening: 'Someone knows your name', boss: 'Behind the gate', aftermath: 'The empty wagons' };
const CLUE_LABELS = { who: 'Who sent the order', where: 'Where the wagons went', access: 'A way inside' };

function compactScene(scene: Scene, state: CompactCampaign): CreatorEvent {
    const speaker = scene === 'cameo' ? 'Courier' : scene === 'opening' ? COMPACT_RITSU.name : scene === 'boss' ? COMPACT_KUROTO.name : '';
    const dialogue = scene === 'cameo' ? [...COMPACT_INTRO.cameo]
        : scene === 'opening' ? [state.impression ? COMPACT_INTRO[state.impression] : COMPACT_INTRO.skipped, COMPACT_INTRO.opening]
            : scene === 'boss' ? [COMPACT_INTRO.boss]
                : [COMPACT_INTRO.aftermath, state.disposition === 'turn'
                    ? 'Ritsu waits beyond the stair. “Next time, ask me who the ledger leaves out.”'
                    : state.disposition === 'release' ? 'Ritsu has left one line in the margin: “I knew you could find it.”'
                        : 'Beside Kuroto’s signature, Ritsu had written their own name. They had wanted you to find it.'];
    const portrait = scene === 'boss' ? COMPACT_KUROTO.portrait : scene === 'opening' || scene === 'cameo' ? RITSU_PORTRAIT : undefined;
    return {
        id: `compact-${scene}`, name: TITLES[scene], icon: '◇', biome: 'volcano', eventKind: 'visualNovel',
        trigger: 'manual', levelReq: 1, xpReward: 0, ryoReward: 0, staminaReward: 0, dialogue,
        vnPages: [{ id: scene, title: TITLES[scene], scene: 'Cinderhold', speaker, dialogue,
            ...(speaker && portrait ? { leftName: speaker, leftImage: portrait } : {}),
            cinematic: { mode: 'cinematic', tone: 'danger', atmosphere: 'embers', cue: 'paper' } }],
    };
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
    const live = useRef<AbortController | null>(null);
    const awaiting = useRef(false);
    const result = useRef<Reply | null>(null);
    const now = useSharedNow();
    useEffect(() => () => { live.current?.abort(); }, []);
    useEffect(() => {
        if (!fightOpen) return;
        onBattleActive?.(true);
        return () => onBattleActive?.(false);
    }, [fightOpen, onBattleActive]);
    const state = loaded?.case;
    const level = character.level;
    const session = loaded?.session;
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
    function narrate(next: Scene) { setPage(0); setLine(0); setScene(next); }
    function startFight(kind: CompactBattleKind) {
        void request({ type: 'start-fight', kind }).then(reply => { if (reply.session) setFightOpen(true); }).catch(explain);
    }
    function showBoard(next: boolean) {
        setOpen(next);
        if (next) void request().catch(explain);
    }
    function finishScene() {
        setScene(null);
        if (scene === 'cameo') setCameoChoice(true);
        if (scene === 'opening' && state?.phase === 'entry') act({ type: 'begin' });
        if (scene === 'boss') startFight('commander');
    }
    if (fightOpen && session && state?.encounter) {
        const rival = state.encounter.kind === 'rival';
        const finish = () => {
            if (!result.current) return;
            setLoaded(result.current);
            setMessage(result.current.message ?? '');
            result.current = null;
            setFightOpen(false);
        };
        const settle = () => request({ type: 'settle-fight' }, true);
        return <MissionArenaFight key={session.sessionId} character={character} runId={session.sessionId}
            initialSession={soloPveSessionForArena(session)} transport={soloPveArenaTransport}
            missionName={rival ? 'Someone knows your name' : 'War Compound · Kuroto'} savedBloodlines={savedBloodlines}
            creatorJutsus={creatorJutsus} enemyAvatarOverride={rival ? RITSU_PORTRAIT : COMPACT_KUROTO.portrait}
            settleFn={settle} settleOnAnyDone onExit={finish}
            renderResult={({ won, settleState, retry }) => <div className="story-fight-complete" role="dialog" aria-label="Compact encounter result">
                <div className="story-fight-complete-card"><h2>{won ? 'Victory' : 'Encounter ended'}</h2>
                    <p>{rival ? 'Ritsu waits for your answer.' : won ? 'The extraction stair is open.' : 'Your investigation stays in the Logbook.'}</p>
                    {settleState === 'failed' ? <button onClick={retry}>Retry confirmation</button> :
                        settleState === 'settled' ? <button onClick={finish}>Return to the case</button> : <p>Confirming the result…</p>}
                </div>
            </div>} />;
    }
    return <section className="summary-box mission-board-section compact-casebook" aria-label="The Compact">
        <div className="compact-heading"><div><h3>The Compact</h3><p className="hint">An optional Cinderhold investigation.</p></div>
            <button type="button" aria-expanded={open} onClick={() => showBoard(!open)} disabled={busy}>{open ? 'Close case' : 'Open case'}</button></div>
        {open && <>
            {message && <p role="status" className="compact-message">{message}</p>}
            {!state && !busy && <button type="button" onClick={() => void request().catch(explain)}>Reload case</button>}
            {!state && busy && <p role="status">Opening the case…</p>}
            {state && <>
                {state.encounter ? <div className="compact-actions">
                    {canResume ? <button type="button" disabled={busy} onClick={() => startFight(state.encounter!.kind)}>{session.status === 'done' ? 'Review fight result' : 'Resume fight'}</button>
                        : <button type="button" disabled={busy} onClick={() => act({ type: 'settle-fight' })}>Recover last checkpoint</button>}
                </div> : state.phase === 'entry' ? <>
                    <h4>{level < COMPACT_MIN_LEVEL ? TITLES.cameo : TITLES.opening}</h4>
                    {level < COMPACT_MIN_LEVEL ? state.impression
                        ? <p>The duplicate dispatch stays in your memory. Ritsu’s case opens at level 15.</p>
                        : cameoChoice ? <div className="compact-actions"><button disabled={busy} onClick={() => act({ type: 'cameo', impression: 'seal' })}>Remember the split seal</button>
                            <button disabled={busy} onClick={() => act({ type: 'cameo', impression: 'name' })}>Remember the changed name</button></div>
                            : <button onClick={() => narrate('cameo')}>Read the dispatch</button>
                        : <button disabled={busy} onClick={() => narrate('opening')}>Meet the courier</button>}
                </> : state.phase === 'rival' ? <><h4>Ritsu · Caldera Oath courier</h4><p>Ritsu waits by the split-flame toll post at Northroad Saddle, sector 59.</p>
                    {currentSector === 59 ? <button disabled={busy} onClick={() => startFight('rival')}>Duel Ritsu</button>
                        : <button onClick={() => goToSector(59)}>View Northroad Saddle</button>}</>
                    : state.phase === 'choice' ? <><h4>Ritsu lowers their guard</h4><p>“You can make me talk. It won’t put that convoy back on the road.”</p>
                        <div className="compact-actions">
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'question' })}>Question · Confirm who</button>
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'release' })}>Release · Find another witness</button>
                            <button disabled={busy} onClick={() => act({ type: 'choose', disposition: 'turn' })}>Turn · Offer cover for a way in</button>
                        </div></>
                        : state.phase === 'investigation' ? <>
                            <h4>Investigation board · The empty wagons</h4>
                            <div className="compact-leads">{COMPACT_CLUE_ROLES.map(role => <article key={role}>
                                <h5>{CLUE_LABELS[role]}</h5>
                                {state.clues[role] ? <p><strong>Confirmed.</strong> {COMPACT_LEADS.find(lead => lead.id === state.clues[role])?.evidence ?? 'Ritsu names Kuroto of the Caldera Oath.'}</p> :
                                    <><p className="hint">Unconfirmed leads</p>{COMPACT_LEADS.filter(lead => lead.role === role).map(lead => <div key={lead.id}>
                                        <p>{lead.landmark}</p>
                                        {currentSector === lead.sector ? <button disabled={busy} onClick={() => act({ type: 'inspect', leadId: lead.id })}>{lead.action}</button>
                                            : <button onClick={() => goToSector(lead.sector)}>View sector {lead.sector}</button>}
                                    </div>)}</>}
                            </article>)}</div>
                            {compactCaseReady(state) && <div><h4>War Compound · Cinder Foothills</h4>
                                {currentSector === COMPACT_ENTRY_SECTOR ? <div className="compact-actions">
                                    <button disabled={busy} onClick={() => act({ type: 'breach', route: 'front' })}>Front gate · Shorter, watched</button>
                                    {compactServiceAvailable(state) && <button disabled={busy} onClick={() => act({ type: 'breach', route: 'service' })}>Service stair · Longer, quieter</button>}
                                </div> : <button onClick={() => goToSector(COMPACT_ENTRY_SECTOR)}>View Cinder Foothills</button>}
                            </div>}
                        </> : state.operation ? <CompactCompound run={state.operation} busy={busy} act={act} confront={() => narrate('boss')} active={!scene} />
                            : state.extracted && <><h4>Case closed · Extracted</h4><p>Ritsu’s list is safe. Your first Compact case is recorded.</p>
                                <button onClick={() => narrate('aftermath')}>Read the aftermath</button></>}
            </>}
        </>}
        {scene && state && <TriggeredVisualNovel event={compactScene(scene, state)} character={character}
            pageIndex={page} lineIndex={line} setPageIndex={setPage} setLineIndex={setLine}
            onCancel={() => setScene(null)} onComplete={finishScene} onBattle={() => undefined}
            surface="immersive" finishOnLastLine cancelLabel="Close scene" />}
    </section>;
}
