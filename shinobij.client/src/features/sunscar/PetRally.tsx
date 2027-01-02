import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import { requestRally, type RallyResponse } from '../../lib/sunscar-rally';
import { gameConfirm } from '../../components/GameAlert';
import { petScenicPortraitImage as petCardImage } from '../../lib/pet-scenic-portrait';
import { RALLY_TRACKS, rallyTrack } from '../../../../shared/sunscar/rally-tracks';
import { RALLY_ATTACK_NAMES, RALLY_STAT_HELP, RALLY_TECHNIQUES, rallyProfile } from '../../../../shared/sunscar/rally-profiles';
import { RALLY_RIVALS } from '../../../../shared/sunscar/rally-rivals';
import { rallyActive, rallyRank, rallyStandings } from '../../../../shared/sunscar/rally-championship';
import { rallyResult } from '../../../../shared/sunscar/rally-simulation';
import { capturePlayerSession } from '../../authFetch';
import type { RallyAction, RallyElement, RallyState, RallyTrack } from '../../../../shared/sunscar/rally-types';
import { RallyRace } from './RallyRace';
import { PetSceneRecall, usePetSceneRecall } from '../../components/PetSceneRecall';
import { RallySession } from './RallySession';
import { SunscarPrestige } from './SunscarPrestige';
import { BrokerCertificateReward } from '../../components/BrokerCertificateReward';
import { RALLY_SHOT_PROFILES } from '../../../../shared/sunscar/rally-combat';
import '../../styles/sunscar-modes.css';

function CoursePreview({ track }: { track: RallyTrack }) {
    const bends = track.sections.map((s, i) => `${35 + i * 38},${55 + s.curve}`).join(' ');
    return <svg className={`rally-course-preview rally-course-${track.scenery}`} viewBox="0 0 240 110" aria-hidden="true">
        <path d="M0 100 45 60 94 85 137 32 194 74 240 50V110H0Z" fill="currentColor" opacity=".12" />
        <polyline points={bends} fill="none" stroke="currentColor" strokeWidth="12" strokeLinejoin="round" opacity=".18" />
        <polyline points={bends} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 5" strokeLinejoin="round" />
        <circle cx="35" cy="55" r="5" fill="currentColor" /><path d="M205 31v25m0-24h18l-6 6 6 6h-18" stroke="currentColor" fill="none" />
    </svg>;
}
function RaceResults({ state, response, official, onContinue, onDesk }: { state: RallyState; response: RallyResponse | null; official: boolean; onContinue: () => void; onDesk: () => void }) {
    const results = rallyResult(state);
    const run = response?.progress.current;
    const complete = official && run?.status === 'complete';
    const standing = official && run ? rallyStandings(run.results) : [];
    const label = (id: string) => id === 'player' ? 'You' : RALLY_RIVALS.find(r => r.id === id)?.name ?? id;
    const player = state.racers[0];
    const margin = (results.placements[1].tick - results.placements[0].tick) / 60;
    return <section className="rally-results" aria-labelledby="rally-results-title" tabIndex={-1}>
        <div><p className="sunscar-eyebrow">{complete ? 'Daily championship complete' : official ? 'Official race verified' : 'Practice complete'}</p><h2 id="rally-results-title">{complete ? `${run.reward?.place === 1 ? 'Sunscar is yours today.' : 'A place on the finish board.'}` : 'Across the line'}</h2>
            {complete && run.reward && <p className="rally-earned">{run.reward.ryo.toLocaleString()} Ryo <span>+ {run.reward.reputation} Rally reputation · Saved</span></p>}
            {complete && <BrokerCertificateReward count={run.reward?.brokerCertificates}/>}
        </div>
        <div className="rally-podium" role="group" aria-label="Race podium">{results.placements.slice(0, 3).map((r, i) => <div key={r.id} className={r.id === 'player' ? 'is-player' : ''}><span>{['1st', '2nd', '3rd'][i]}</span><strong>{label(r.id)}</strong><small>{(r.tick / 60).toFixed(2)}s</small></div>)}</div>
        <p className="rally-finish-margin">{margin < .15 ? 'Photo finish' : 'Winning margin'} · {margin.toFixed(2)}s</p>
        <dl className="rally-race-recap">
            <div><dt>Clean jumps</dt><dd>{player.cleanJumps ?? 0}</dd></div>
            <div><dt>Burst restored</dt><dd>+{Math.round(player.staminaEarned ?? 0)}</dd></div>
            <div><dt>Shortcut time gained*</dt><dd>~{(player.shortcutTimeGained ?? 0).toFixed(2)}s</dd></div>
            <div><dt>Rival delay from shots*</dt><dd>~{(player.attackTimeGained ?? 0).toFixed(2)}s</dd></div>
        </dl><p className="sunscar-fine">*Estimated from boost strength and slow duration. Finish times above are recorded race times.</p>
        <div className="rally-result-tables"><table><caption>This race</caption><thead><tr><th scope="col">Place</th><th scope="col">Handler</th><th scope="col">Time</th><th scope="col">Points</th></tr></thead><tbody>{results.placements.map((r, i) => <tr key={r.id} className={r.id === 'player' ? 'is-player' : ''}><td>{i + 1}</td><th scope="row">{label(r.id)}</th><td>{(r.tick / 60).toFixed(2)}s</td><td>{official ? r.points : '—'}</td></tr>)}</tbody></table>
            {official && <table><caption>Grand Prix standings · {run?.results.length}/3 races</caption><thead><tr><th scope="col">Place</th><th scope="col">Handler</th><th scope="col">Points</th></tr></thead><tbody>{standing.map((r, i) => <tr key={r.id} className={r.id === 'player' ? 'is-player' : ''}><td>{i + 1}</td><th scope="row">{label(r.id)}</th><td>{r.points}</td></tr>)}</tbody></table>}
        </div>
        <p>{state.racers[0].hits} obstacle contacts · {state.racers[0].shortcuts} shortcuts taken · {state.racers[0].shotsHit ?? 0}/{state.racers[0].shotsFired ?? 0} elemental shots connected. {RALLY_RIVALS.find(r => r.id === results.placements[0].id)?.outro}</p>
        <div className="sunscar-button-row">{official && !complete && <button onClick={onContinue}>Next race · {rallyTrack(run?.tracks[run.results.length] ?? 'grand-circuit').name}</button>}<button className="sunscar-secondary" onClick={onDesk}>Return to the race desk</button></div>
    </section>;
}
export default function PetRally({ character, onVersionedCharacter, onBack }: { character: Character; onVersionedCharacter: VersionedCharacterCommit; onBack: () => void }) {
    const scene = usePetSceneRecall();
    const [response, setResponse] = useState<RallyResponse | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [selectedPetId, setPetId] = useState(character.pets[0]?.id ?? '');
    const [courseId, setCourseId] = useState('grand-circuit');
    const [race, setRace] = useState<{ state: RallyState; official: boolean; runId?: string; index: number; difficulty: number; key: string } | null>(null);
    const [showHistory, setShowHistory] = useState(false);
    const desk = useRef<HTMLDivElement>(null);
    const hadRace = useRef(false);
    useEffect(() => {
        if (!race && hadRace.current) {
            desk.current?.focus({ preventScroll: true });
            desk.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
        hadRace.current = !!race;
    }, [race]);
    const [finished, setFinished] = useState<RallyState | null>(null);
    // The race whose finish presentation has played. Results take focus as
    // soon as they exist, but the page scrolls to them only afterwards, so the
    // podium and the camera pull-back stay on screen on a phone.
    const [presentedRace, setPresentedRace] = useState<string | null>(null);
    const raceKey = race?.key;
    useEffect(() => {
        if (finished) document.querySelector<HTMLElement>('.rally-results')?.focus({ preventScroll: true });
    }, [finished]);
    useEffect(() => {
        if (!finished || !raceKey || presentedRace !== raceKey) return;
        document.querySelector<HTMLElement>('.rally-results')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
    }, [finished, presentedRace, raceKey]);
    const responseRef = useRef(response);
    const deskRead = useRef(0);
    const mounted = useRef(false);
    const commandPending = useRef(false);
    useLayoutEffect(() => {
        mounted.current = true;
        deskRead.current++;
        return () => { mounted.current = false; };
    }, []);
    const commitCharacter = useRef(onVersionedCharacter);
    useLayoutEffect(() => { commitCharacter.current = onVersionedCharacter; }, [onVersionedCharacter]);
    const adopt = useCallback((data: RallyResponse) => {
        if (!mounted.current) throw new Error('The race desk has closed.');
        const previous = responseRef.current?.progress.current;
        // A background read issued before this checkpoint can no longer replace it.
        deskRead.current++;
        setResponse(data);
        responseRef.current = data;
        const run = data.progress.current;
        if (run && rallyActive(run, data.daily.day) && (run.status !== 'ready' || run.id !== previous?.id)) setPetId(run.pet.id);
        if (data.character) commitCharacter.current(data.character, data._saveVersion);
        return data;
    }, []);
    const readDesk = useCallback(async (signal?: AbortSignal) => {
        const read = ++deskRead.current;
        try {
            const next = await requestRally(character.name, undefined, signal);
            if (mounted.current && !signal?.aborted && read === deskRead.current) adopt(next);
        } catch (cause) {
            if (mounted.current && !signal?.aborted && read === deskRead.current) {
                setError(cause instanceof Error ? cause.message : 'The race desk is unavailable.');
            }
        }
    }, [character.name, adopt]);
    useEffect(() => {
        const controller = new AbortController();
        queueMicrotask(() => {
            if (!controller.signal.aborted) void readDesk(controller.signal);
        });
        return () => controller.abort();
    }, [readDesk]);
    const serverNow = response?.serverNow;
    useEffect(() => {
        if (serverNow === undefined) return;
        const controller = new AbortController();
        const nextDay = Date.parse(`${new Date(serverNow).toISOString().slice(0, 10)}T00:00:00Z`) + 86_400_000;
        const timer = window.setTimeout(() => {
            void readDesk(controller.signal);
        }, Math.max(1000, nextDay - serverNow + 1000));
        return () => { window.clearTimeout(timer); controller.abort(); };
    }, [serverNow, readDesk]);
    async function runCommand(action: () => Promise<void>) {
        // A second tap, including one during a confirmation, can precede React's busy render.
        if (!mounted.current || commandPending.current) return;
        commandPending.current = true;
        deskRead.current++;
        setBusy(true);
        setError('');
        try { await action(); }
        catch (cause) {
            if (mounted.current) setError(cause instanceof Error ? cause.message : 'The race desk is unavailable. Please retry.');
        } finally {
            commandPending.current = false;
            if (mounted.current) setBusy(false);
        }
    }
    function refresh() {
        return runCommand(() => readDesk());
    }
    function openOfficial(data: RallyResponse) {
        const run = data.progress.current;
        if (!run || run.status === 'complete') return;
        const initial = run.status === 'racing' ? run.race : data.preview;
        if (!initial) { setError('The course could not be prepared. Refresh the race desk.'); return; }
        const index = run.status === 'racing' ? run.raceIndex : run.results.length;
        setFinished(null);
        setRace({ state: initial, official: true, runId: run.id, index, difficulty: run.difficulty, key: `${run.id}:${index}` });
    }
    function withdraw() {
        return runCommand(async () => {
            const run = response?.progress.current;
            if (!run || (run.status !== 'racing' && run.status !== 'between')) return;
            const current = capturePlayerSession();
            if (!await gameConfirm(`Withdraw from the Grand Prix you entered on ${run.day} UTC? Your pet will be free. You won’t receive rewards or get that day’s entry back.`)) return;
            if (!current() || !mounted.current || responseRef.current?.progress.current?.id !== run.id) return;
            adopt(await requestRally(character.name, { action: 'withdraw', runId: run.id }));
        });
    }
    function enter(official: boolean) {
        return runCommand(async () => {
            if (!response) return;
            if (official) {
                const data = resume ? response : adopt(await requestRally(character.name, { action: 'prepare', petId }));
                openOfficial(data);
            } else {
                const data = adopt(await requestRally(character.name, { action: 'practice', petId, trackId: courseId }));
                if (!data.practice) throw new Error('Practice could not be prepared.');
                setFinished(null);
                setRace({ state: data.practice, official: false, index: 0, difficulty: 0, key: `practice:${Date.now()}` });
            }
        });
    }
    async function checkpoint(fromTick: number, toTick: number, actions: RallyAction[]) {
        return adopt(await requestRally(character.name, { action: 'checkpoint', runId: race?.runId, raceIndex: race?.index, fromTick, toTick, actions }));
    }
    const pet = character.pets.find(p => p.id === selectedPetId) ?? character.pets[0];
    const petId = pet?.id ?? '';
    const profile = pet ? rallyProfile({ id: pet.templateId ?? pet.id, name: pet.name }, pet) : null;
    const technique = RALLY_TECHNIQUES[(pet?.element ?? 'Fire') as RallyElement];
    const progress = response?.progress;
    const active = rallyActive(progress?.current, response?.daily.day);
    // Preparation is only a reservation. A pet may have left on an expedition or moved out of the roster.
    const locked = active && progress?.current?.status !== 'ready';
    const resume = locked || (active && progress?.current?.pet.id === petId);
    const dailyComplete = !!response && progress?.lastEntryDay === response.daily.day && !active;
    if (race) return <PetSceneRecall controller={scene.controller}><RallySession>
        <RallyRace key={race.key} initial={race.state} difficulty={race.difficulty} official={race.official} title={race.official ? `Sunscar Grand Prix · Race ${race.index + 1} of 3` : 'Open practice'}
            onBegin={race.official ? async () => {
                const next = await requestRally(character.name, { action: 'begin', runId: race.runId, raceIndex: race.index });
                const current = next.progress.current?.race;
                if (!current) throw new Error('Return to the race desk to resume.');
                adopt(next);
                return current;
            } : undefined}
            onCheckpoint={race.official ? checkpoint : undefined}
            reputation={progress?.reputation} onFinished={setFinished} onFinishPresented={() => setPresentedRace(race.key)} onExit={() => { setRace(null); setFinished(null); void refresh(); }} />
        {finished && <div inert={scene.recalling}><RaceResults state={finished} response={response} official={race.official} onContinue={() => { void scene.controller.run(() => { if (responseRef.current) openOfficial(responseRef.current); }); }} onDesk={() => { void scene.controller.run(() => { setRace(null); setFinished(null); void refresh(); }); }} /></div>}
    </RallySession></PetSceneRecall>;
    return <div className="sunscar-mode sunscar-rally" ref={desk} tabIndex={-1} role="group" aria-label="Pet Rally race desk">
        <header className="sunscar-mode-heading"><button className="sunscar-back" onClick={onBack}>← Festival</button><p className="sunscar-eyebrow">The sport of Sunscar</p><h1>Pet Rally</h1><p>Your companion. Four courses. One clean line through the dust.</p><div className="sunscar-status-pills"><span>{rallyRank(progress?.reputation ?? 0).name} · {progress?.reputation ?? 0} reputation</span><span>{!response ? 'Checking Grand Prix entry' : dailyComplete ? 'Grand Prix entry used today' : locked ? `Grand Prix in progress · ${progress?.current?.results.length ?? 0}/3 races` : resume ? 'Grand Prix prepared · Entry unused' : 'Daily Grand Prix available'}</span><span>Practice always open</span></div></header>
        {error && <div className="sunscar-error" role="alert"><p>{error}</p><button disabled={busy} onClick={() => void refresh()}>Retry connection</button></div>}
        {!response && !error && <div className="sunscar-loading" role="status">Opening the race desk…</div>}
        <SunscarPrestige mode="rally" reputation={progress?.reputation ?? 0}/>
        {progress?.current?.status === 'complete' && progress.current.reward && <section className="rally-championship-card"><div><p className="sunscar-eyebrow">Last Grand Prix · {progress.current.day}</p><h2>Finish board: place {progress.current.reward.place}</h2><p>{progress.current.reward.ryo.toLocaleString()} Ryo and {progress.current.reward.reputation} reputation received. Your result is saved.</p><BrokerCertificateReward count={progress.current.reward.brokerCertificates}/></div><button className="sunscar-secondary" onClick={() => setShowHistory(open => !open)}>{showHistory ? 'Close finish board' : 'View finish board'}</button></section>}
        {showHistory && progress?.current?.status === 'complete' && progress.current.race && <RaceResults state={progress.current.race} response={response} official onContinue={() => undefined} onDesk={() => setShowHistory(false)}/>}
        {character.pets.length === 0 ? <section className="sunscar-empty"><h2>A companion makes the team</h2><p>Meet your first pet in the Pet Yard, then bring them to the start line. Every rarity can compete.</p><button onClick={onBack}>Back to Sunscar</button></section> : <>
            <section className="rally-selection" aria-labelledby="rally-pet-heading"><div><p className="sunscar-eyebrow">01 / Your racing partner</p><h2 id="rally-pet-heading">Choose a companion</h2><p>Species sets the racing style. Your pet’s stats add small bonuses, capped at +8 per racing attribute. Clean lines and well-timed moves make the biggest difference.</p><div className="rally-pet-list" role="group" aria-label="Owned pets">{character.pets.map(p => <button key={p.id} className={p.id === petId ? 'selected' : ''} aria-pressed={p.id === petId} disabled={busy || locked} onClick={() => setPetId(p.id)}><img src={petCardImage(p)} alt="" loading="lazy" /><span>{p.nickname || p.name}<small>{p.element}</small></span></button>)}</div><p className="sunscar-fine">Speed improves pace, steering and jumps. Attack improves acceleration and shot impact. HP sustains Burst; Defense softens hits.</p></div>
                <aside className="rally-pet-dossier">{pet && <><img src={petCardImage(pet)} alt={pet.name} /><h3>{pet.nickname || pet.name}</h3><p>{technique?.name} <small>· E</small></p><small>{technique?.description}</small><p>{RALLY_ATTACK_NAMES[pet.element as RallyElement] ?? 'Attack'} <small>· Q</small></p><small>{RALLY_SHOT_PROFILES[pet.element as RallyElement]?.description} Charges every 8s and firing briefly costs you speed.</small>{profile && <dl>{(['speed', 'acceleration', 'agility', 'endurance', 'stability'] as const).map(key => <div key={key} title={RALLY_STAT_HELP[key]}><dt>{key}</dt><dd><meter aria-label={`${key}: ${RALLY_STAT_HELP[key]}`} min={0} max={100} value={profile[key]} />{profile[key]}</dd></div>)}</dl>}</>}</aside>
            </section>
            <section className="rally-championship-card"><div><p className="sunscar-eyebrow">02 / The headline event</p><h2>Daily Sunscar Grand Prix</h2><p>Three courses, the same rivals, and a running points table. Choose a companion until the first race starts. After that, your pet stays with you through all three races.</p><p className="sunscar-fine">One entry per UTC day · 1st: 2 Broker certificates · 2nd: 1 certificate · Ties break on combined race time</p><ol className="rally-daily-courses">{(active ? progress?.current?.tracks : response?.daily.tracks)?.map(id => <li key={id}>{rallyTrack(id).name}</li>)}</ol></div><button disabled={busy || !response || !!dailyComplete} onClick={() => void enter(true)}>{busy ? 'Preparing…' : dailyComplete ? 'Return tomorrow' : resume ? 'Resume Grand Prix' : 'Prepare Grand Prix'}</button>{locked && <button disabled={busy} onClick={() => void withdraw()}>Withdraw</button>}</section>
            <section aria-labelledby="rally-courses-heading"><div className="sunscar-section-heading"><div><p className="sunscar-eyebrow">Learn the road</p><h2 id="rally-courses-heading">Open practice</h2></div><button disabled={busy || !response} onClick={() => void enter(false)}>Practice selected course</button></div><div className="rally-course-grid">{RALLY_TRACKS.map(track => <button key={track.id} className={`rally-course-card ${courseId === track.id ? 'selected' : ''}`} disabled={busy} onClick={() => setCourseId(track.id)} aria-pressed={courseId === track.id}><CoursePreview track={track} /><span className="sunscar-eyebrow">{track.subtitle}</span><strong>{track.name}</strong><span>{track.traits.join(' · ')}</span>{progress?.best[track.id] && <small>Official best {(progress.best[track.id] / 60).toFixed(2)}s</small>}</button>)}</div></section>
            <section aria-labelledby="rally-rivals-heading"><p className="sunscar-eyebrow">Familiar faces at the starting line</p><h2 id="rally-rivals-heading">{active ? 'Your Grand Prix rivals' : 'Today’s rivals'}</h2><div className="rally-rivals">{(active ? progress?.current?.rivals : response?.daily.rivals)?.map(id => { const rival = RALLY_RIVALS.find(r => r.id === id)!; return <article key={id} style={{ borderTopColor: rival.color }}><span className="rally-rival-number">{RALLY_RIVALS.indexOf(rival) + 1}</span><h3>{rival.name}</h3><p>{rival.petName} · {rival.style}</p><blockquote>“{rival.intro}”</blockquote></article>; })}</div></section>
        </>}
    </div>;
}
