import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RALLY_HZ, type RallyAction, type RallyState } from '../../../../shared/sunscar/rally-types';
import { queueRallyInput, rallyInputBatch, reconcileRallyBurst, replayPendingRallyInputs } from './rally-checkpoints';
import { rallyOrder, restoreRallyRace, stepRally } from '../../../../shared/sunscar/rally-simulation';
import { rallySection, rallyTrack } from '../../../../shared/sunscar/rally-tracks';
import { RALLY_ATTACK_NAMES, RALLY_TECHNIQUES } from '../../../../shared/sunscar/rally-profiles';
import { playPetSfx, primePetSfx } from '../../lib/pet-sfx';
import type { RallyResponse } from '../../lib/sunscar-rally';
import { RallyControls } from './RallyControls';
import RallyEconomyCanvas from './RallyEconomyCanvas';
import { PetModelBoundary } from '../../components/PetModelBoundary';
import { Modal } from '../../components/ui/Modal';
import { withPetSceneRecall, usePetSceneIsRecalling } from '../../components/PetSceneRecall';
import { festivalPrestige } from '../../../../shared/sunscar/prestige';
import { startGameAmbience, stopGameAmbience } from '../../lib/game-audio';
import { rallyFeedback } from './rally-feedback';
import { RALLY_SHOT_PROFILES } from '../../../../shared/sunscar/rally-combat';
import { RALLY_RENDER_KEY, rallyUsesEconomy, readRallyRenderPreference, type RallyRenderPreference } from './rally-render-mode';
import { advanceRallyFinishPresentation, RALLY_FINISH_PRESENTATION_SECONDS } from './rally-presentation-clock';
import './rally-render.css';

const RallyCanvas = lazy(() => import('./RallyCanvas'));
// Keep the small 2D fallback with the race screen. A rejected dynamic import
// remains cached across race-desk remounts, so it cannot be a recovery path.
function raceHud(race: RallyState) {
    const player = race.racers[0], track = rallyTrack(race.trackId);
    const section = rallySection(track, Math.max(0, player.distance));
    return { ...rallyFeedback(race), tick: race.tick, raceTime: player.finishTick ?? race.tick, stamina: player.stamina, position: rallyOrder(race).findIndex(r => r.id === 'player') + 1,
        progress: Math.max(0, player.distance / track.length), used: player.techniqueUsed, techniqueActive: player.techniqueTicks > 0,
        section: player.finishTick !== null ? 'Finish' : section.name, terrain: section.terrain, finished: race.finished,
        playerFinished: player.finishTick !== null, speed: player.speed, charge: player.attackCharge ?? 0,
        attackBlocked: player.stagger > 0 || player.recoilTicks > 0,
        bursting: player.burst && player.stamina > 0 && !player.stagger,
        status: race.finished ? 'Race complete' : player.finishTick !== null ? 'Across the line · waiting for rivals' : player.stagger > 0 ? 'Obstacle hit · recovering'
            : player.slowTicks > 0 ? 'Elemental hit · slowed' : player.recoilTicks > 0 ? 'Shot fired · brief slowdown'
                : player.shortcutTicks > 0 ? 'Shortcut boost' : player.techniqueTicks > 0 ? RALLY_TECHNIQUES[player.pet.element].name
                    : player.burst && player.stamina > 0 ? 'Burst · +28% pace' : 'Release Burst to recover stamina' };
}
type Props = {
    initial: RallyState; difficulty: number; official: boolean; title: string;
    onBegin?: () => Promise<RallyState>;
    onCheckpoint?: (fromTick: number, toTick: number, actions: RallyAction[]) => Promise<RallyResponse>;
    onExit: () => void; onFinished: (state: RallyState) => void;
    /** Called once the finish presentation has played (or cannot play). */
    onFinishPresented?: () => void;
    reputation?: number;
};
export const RallyRace = withPetSceneRecall(RallyRaceView, ['onExit']);
function RallyRaceView({ initial, difficulty, official, title, onBegin, onCheckpoint, onExit, onFinished, onFinishPresented, reputation = 0 }: Props) {
    const sceneRecalling = usePetSceneIsRecalling();
    const [initialState] = useState(() => restoreRallyRace(initial));
    const state = useRef(initialState);
    const [hud, setHud] = useState(() => raceHud(initialState));
    const [ready, setReady] = useState<string[]>([]);
    const [countdown, setCountdown] = useState<number | null>(null);
    const [started, setStarted] = useState(false);
    const [paused, setPaused] = useState(false);
    const pauseOpenerRef = useRef<HTMLButtonElement | null>(null);
    const [error, setError] = useState('');
    const [modelError, setModelError] = useState(false);
    const [renderGeneration, setRenderGeneration] = useState(0);
    const [renderPreference, setRenderPreference] = useState(readRallyRenderPreference);
    const [economy, setEconomy] = useState(() => rallyUsesEconomy(readRallyRenderPreference(), navigator.hardwareConcurrency, (navigator as Navigator & { deviceMemory?: number }).deviceMemory));
    const [graphicsNotice, setGraphicsNotice] = useState('');
    const [saving, setSaving] = useState(false);
    const running = useRef(false);
    const accumulator = useRef(0);
    const inputs = useRef<RallyAction[]>([]);
    // A saved Burst flag has no corresponding held key/pointer in this session.
    // Record its release as a normal input on the first resumed tick.
    const queued = useRef<RallyAction['kind'][]>(official && initialState.racers[0].burst ? ['burst-off'] : []);
    const acknowledged = useRef(initial.tick);
    const saveBusy = useRef(false);
    const completed = useRef(false);
    const finishTime = useRef(0);
    const presenting = useRef(false);
    const presentationReported = useRef(false);
    const [finishSettled, setFinishSettled] = useState(false);
    const [finishSaved, setFinishSaved] = useState(false);
    const countdownActive = countdown !== null;
    const [leaving, setLeaving] = useState(false);
    const saveRef = useRef(onCheckpoint);
    const onFinishedRef = useRef(onFinished);
    const onPresentedRef = useRef(onFinishPresented);
    useLayoutEffect(() => { saveRef.current = onCheckpoint; onFinishedRef.current = onFinished; onPresentedRef.current = onFinishPresented; });
    const [reducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const track = rallyTrack(initial.trackId);
    const prestige = festivalPrestige('rally', reputation);
    useLayoutEffect(() => {
        const active = !sceneRecalling && started && ready.length >= initial.racers.length && !paused && !error && !modelError;
        presenting.current = active && !finishSettled;
        running.current = active && !state.current.finished && (!official || state.current.tick - acknowledged.current < 600);
    });
    // A replacement renderer starts its own clips from the beginning.
    useLayoutEffect(() => { finishTime.current = 0; }, [economy, renderGeneration]);
    // Match victory playback on actual renderer frames, capped at 50 ms. The
    // longest clip is 2.3 s; 2.5 s also lets pets/camera settle before sleeping.
    const onPresentationFrame = useCallback((delta: number) => {
        const active = presenting.current && state.current.finished;
        finishTime.current = advanceRallyFinishPresentation(finishTime.current, delta, active);
        if (active && finishTime.current >= RALLY_FINISH_PRESENTATION_SECONDS) {
            presenting.current = false;
            setFinishSettled(true);
        }
    }, []);
    const onReady = useCallback((id: string) => setReady(old => old.includes(id) ? old : [...old, id]), []);
    const onEconomy = useCallback(() => { running.current = false; setReady([]); setEconomy(true); setGraphicsNotice('Battery saver graphics enabled for smoother racing.'); }, []);
    const onFail = useCallback(() => {
        running.current = false;
        queued.current = ['burst-off'];
        if (economy) { setModelError(true); return; }
        setReady([]); setEconomy(true); setGraphicsNotice('Switched to battery saver graphics after a graphics interruption.');
        if (started) setPaused(true);
    }, [economy, started]);
    function chooseGraphics(value: RallyRenderPreference) {
        setRenderPreference(value); setModelError(false); setGraphicsNotice('');
        const next = rallyUsesEconomy(value, navigator.hardwareConcurrency, (navigator as Navigator & { deviceMemory?: number }).deviceMemory);
        if (next !== economy || modelError) { running.current = false; setReady([]); }
        if (modelError) setRenderGeneration(generation => generation + 1);
        setEconomy(next);
        try { localStorage.setItem(RALLY_RENDER_KEY, value); } catch { /* private mode */ }
    }
    const graphicsControl = <label className="rally-graphics-control">Graphics<select data-gamepad-horizontal-select="true" aria-label="Race graphics" value={renderPreference} onChange={event => chooseGraphics(event.target.value as RallyRenderPreference)}>
        <option value="auto">Automatic</option><option value="3d">3D</option><option value="economy">Battery saver (2D)</option>
    </select><small>{economy ? 'Battery saver active' : '3D active'}</small></label>;
    const input = useCallback((kind: RallyAction['kind']) => {
        // Releases must survive a pause or a checkpoint stall.
        if (!leaving && (running.current || kind === 'burst-off')) queueRallyInput(queued.current, kind);
    }, [leaving]);
    useEffect(() => { if (leaving && (economy || modelError)) onExit(); }, [leaving, economy, modelError, onExit]);
    const advance = useCallback((delta: number) => {
        if (!running.current) { accumulator.current = 0; return; }
        accumulator.current += delta;
        while (accumulator.current >= 1 / RALLY_HZ && !state.current.finished) {
            const race = state.current;
            if (official && race.tick - acknowledged.current >= 600) { running.current = false; break; }
            const actions = queued.current.splice(0).map(kind => ({ tick: race.tick, kind }));
            if (official) inputs.current.push(...actions);
            const player = race.racers[0];
            const hit = player.hits, jump = player.jump, used = player.techniqueUsed, fired = player.shotsFired, landed = player.shotsHit, slowed = player.slowTicks;
            const finishedAt = player.finishTick, distance = player.distance, cleanJumps = player.cleanJumps, shortcuts = player.shortcuts;
            stepRally(race, actions, difficulty);
            if (player.hits > hit) playPetSfx('hit');
            if (player.jump > 0 && jump === 0) playPetSfx('move');
            if (player.techniqueUsed && !used) playPetSfx('finisher');
            if (player.shotsFired > fired) playPetSfx('command');
            if (player.shotsHit > landed || player.slowTicks > slowed) playPetSfx('hit');
            if (player.cleanJumps > cleanJumps || player.shortcuts > shortcuts) playPetSfx('command');
            if (distance < track.length - 140 && player.distance >= track.length - 140) playPetSfx('crowd');
            if (finishedAt === null && player.finishTick !== null) playPetSfx('crowd');
            accumulator.current -= 1 / RALLY_HZ;
            if (race.tick % 6 === 0 || race.finished || player.techniqueUsed !== used || player.finishTick !== finishedAt) {
                setHud(raceHud(race));
            }
        }
    }, [difficulty, official, track]);
    // Simulation is independent of either renderer. A 5fps graphics frame no
    // longer slows the race clock; gaps from suspension do not fast-forward it.
    useEffect(() => {
        if (!started || paused || error || modelError || hud.finished) return;
        let frame = 0, previous = performance.now();
        const tick = (now: number) => {
            const delta = (now - previous) / 1000; previous = now;
            if (delta > 0 && delta <= .5) advance(delta);
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [advance, started, paused, error, modelError, hud.finished]);
    const checkpoint = useCallback(async (force = false) => {
        const race = state.current;
        if (saveBusy.current || !official || !saveRef.current || race.tick <= acknowledged.current) return;
        if (!force && !race.finished && race.tick - acknowledged.current < 300) return;
        saveBusy.current = true;
        setSaving(true);
        const from = acknowledged.current;
        try {
            const { to, actions } = rallyInputBatch(from, race.tick, inputs.current);
            const response = await saveRef.current(from, to, actions);
            const saved = response.progress.current?.race;
            if (!saved || saved.tick < to && !saved.finished) throw new Error('The race desk has not confirmed this checkpoint. Retry to continue.');
            // Keep the input log intact until the saved state can actually be restored.
            const remaining = inputs.current.filter(a => a.tick >= saved.tick);
            state.current = saved.tick < race.tick && !saved.finished
                ? replayPendingRallyInputs(saved, race.tick, remaining, difficulty)
                : restoreRallyRace(saved);
            acknowledged.current = saved.tick;
            inputs.current = remaining;
            // Another device's accepted inputs can replace a predicted finish
            // with an unfinished race. Wake rendering and the next finish clip.
            if (!state.current.finished) {
                reconcileRallyBurst(queued.current, race.racers[0].burst, state.current.racers[0].burst);
                finishTime.current = 0;
                presentationReported.current = false;
                setFinishSettled(false);
            }
            setHud(raceHud(state.current));
            setError('');
            if (saved.finished) {
                setFinishSaved(true);
                setPaused(false);
            }
            return true;
        } catch (cause) {
            running.current = false;
            setError(cause instanceof Error ? cause.message : 'Connection lost. Retry your saved inputs.');
            return false;
        } finally { saveBusy.current = false; setSaving(false); }
    }, [official, difficulty]);
    useEffect(() => {
        if (!official || !started || error || saving || finishSaved) return;
        const timer = window.setInterval(() => void checkpoint(paused), 300);
        return () => window.clearInterval(timer);
    }, [checkpoint, paused, error, official, started, finishSaved, saving]);
    useEffect(() => {
        if (started && !paused && !error && !hud.finished) startGameAmbience('ambience-road', { gain: .018 });
        else stopGameAmbience(250);
        return () => stopGameAmbience(250);
    }, [started, paused, error, hud.finished]);
    useEffect(() => {
        const pause = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || !started || state.current.finished) return;
            event.preventDefault(); running.current = false; queued.current = ['burst-off']; setPaused(true);
        };
        window.addEventListener('keydown', pause);
        return () => window.removeEventListener('keydown', pause);
    }, [started]);
    useEffect(() => {
        const hide = () => {
            if (!document.hidden || leaving || (!started && !countdownActive)) return;
            if (!state.current.finished) {
                running.current = false;
                queued.current = ['burst-off'];
                setPaused(true);
            }
            void checkpoint(true);
        };
        document.addEventListener('visibilitychange', hide);
        return () => document.removeEventListener('visibilitychange', hide);
    }, [checkpoint, started, countdownActive, leaving]);

    // A final save can arrive after the clip has settled, even in a single batched render.
    // Only a confirmed result may release an official finish and its results panel.
    const finishReady = hud.finished && (!official || finishSaved);
    useEffect(() => {
        if (!finishReady) return;
        if (!completed.current) {
            completed.current = true;
            playPetSfx('victory');
            onFinishedRef.current(state.current);
        }
        if (!presentationReported.current && (finishSettled || modelError)) {
            presentationReported.current = true;
            onPresentedRef.current?.();
        }
    }, [finishReady, finishSettled, modelError]);
    useEffect(() => {
        if (countdown === null || paused || modelError) return;
        playPetSfx('command');
        const timer = window.setTimeout(() => {
            if (countdown <= 1) { setStarted(true); setCountdown(null); playPetSfx('crowd'); }
            else setCountdown(countdown - 1);
        }, 850);
        return () => window.clearTimeout(timer);
    }, [countdown, paused, modelError]);
    async function begin() {
        if (saveBusy.current) return;
        saveBusy.current = true;
        try {
            primePetSfx();
            setSaving(true);
            if (onBegin) {
                // A second device may have saved a checkpoint since the desk loaded.
                const saved = await onBegin();
                if (saved.trackId !== initial.trackId || saved.tick < acknowledged.current || saved.finished) {
                    throw new Error('The race has changed. Return to the race desk to resume.');
                }
                const resumed = restoreRallyRace(saved);
                state.current = resumed;
                acknowledged.current = resumed.tick;
                inputs.current = [];
                queued.current = resumed.racers[0].burst ? ['burst-off'] : [];
                setHud(raceHud(resumed));
            }
            if (document.hidden) setPaused(true);
            setCountdown(3);
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'The race could not start. Please retry.'); }
        finally { saveBusy.current = false; setSaving(false); }
    }
    async function leave() {
        running.current = false; setPaused(true);
        if (saveBusy.current) return;
        while (official && state.current.tick > acknowledged.current) if (!await checkpoint(true)) return;
        if (economy || modelError || !ready.includes(state.current.racers[0].id)) onExit();
        else setLeaving(true);
    }
    return <section className="rally-race" aria-label={`${track.name} race`}>
        <div className="rally-hud">
            {prestige && <span className="rally-prestige-pennant" title={prestige.cosmetic} style={{ color: prestige.color }}>✥</span>}
            <div className="rally-position"><strong>{hud.position}<small>/4</small></strong><span>{hud.section || title}</span></div>
            <div className={`rally-progress${hud.finalStretch ? ' is-final-stretch' : ''}`}><span>{hud.finalStretch ? 'Final stretch' : track.name} · {hud.remaining} m</span><progress aria-label="Race progress" value={hud.progress} max={1} /><small>{(hud.raceTime / RALLY_HZ).toFixed(1)}s {saving ? '· Saving' : official ? '· Official' : '· Practice'}{hud.terrain === 'deep-sand' && !hud.finished ? ' · Deep sand slows' : ''}</small></div>
            <button ref={pauseOpenerRef} className="rally-pause" aria-label={paused ? 'Resume race' : 'Pause race'} onClick={() => { running.current = false; queued.current = ['burst-off']; setPaused(p => !p); }} disabled={!started || hud.finished || leaving}>{paused ? 'Resume' : 'Pause'}</button>
        </div>
        <div className={`rally-stage${!started && countdown === null ? ' has-rally-intro' : ''}`} role="group" aria-label="Race course">
            <PetModelBoundary key={`${economy ? 'economy' : '3d'}:${renderGeneration}`} onFail={onFail}><Suspense fallback={<div className="sunscar-loading" role="status">Preparing the course…</div>}>
                {economy ? <RallyEconomyCanvas state={state} onReady={onReady} onPresentationFrame={onPresentationFrame} reducedMotion={reducedMotion}
                    frameloop={paused || finishSettled || modelError || !!error || !started && countdown === null && ready.length >= 4 ? 'demand' : 'always'} />
                    : <RallyCanvas state={state} onReady={onReady} onPresentationFrame={onPresentationFrame} onFail={onFail} onEconomy={onEconomy} allowEconomy={renderPreference !== '3d'} reducedMotion={reducedMotion} moving={running}
                        present={!leaving} summonOnMount={!started} onRecallComplete={onExit}
                        frameloop={leaving ? 'always' : paused || finishSettled || modelError || !!error || !started && countdown === null && ready.length >= 4 ? 'demand' : 'always'} />}
            </Suspense></PetModelBoundary>
            {!started && countdown === null && <div className="rally-intro-overlay"><div className="rally-intro-copy" tabIndex={0} role="region" aria-label="Race instructions"><p className="sunscar-eyebrow">{title}</p><h2>{track.name}</h2><p>{track.description}</p><p className="rally-learn">Amber arrows: jump low barriers (+4 Burst). Coral crosses: steer around tall loads. Green arrows: Burst + jump into a shortcut (+7 Burst). Hold Shift for +28% pace. E uses {RALLY_TECHNIQUES[initial.racers[0].pet.element].name} once per race.</p><p className="rally-learn">Q fires a shot every 8 seconds. {RALLY_SHOT_PROFILES[initial.racers[0].pet.element].description} Look for the aiming ring. Firing slows you 10% for 0.45 seconds. Jump or steer to dodge.</p></div>
                {modelError ? <p className="rally-intro-status" role="alert">The race graphics could not load. Choose another graphics mode or return to the race desk and retry; your entry is safe.</p> : <p className="rally-intro-status" role="status">{ready.length < 4 ? `Preparing companions · ${ready.length}/4` : 'All companions ready'}</p>}
                {graphicsControl}{graphicsNotice && <p role="status">{graphicsNotice}</p>}
                <div className="sunscar-button-row"><button onClick={() => void begin()} disabled={ready.length < 4 || modelError || saving || leaving}>{saving ? 'Starting…' : initial.tick > 0 ? 'Resume from checkpoint' : 'Ready to race'}</button><button className="sunscar-secondary" disabled={saving || leaving} onClick={() => void leave()}>Race desk</button></div>
            </div>}
            {countdown !== null && <div className="rally-countdown" role="status" aria-live="assertive">{countdown || 'GO'}</div>}
            <Modal open={Boolean(paused || error || started && modelError)} bare size="md"
                ariaLabel={error ? 'Race held safely' : modelError ? 'Rendering interrupted' : 'Taking a breather'}
                className="rally-pause-modal" backdropClassName="rally-pause-backdrop"
                returnFocusRef={pauseOpenerRef} disableBackdropClose
                disableEscapeClose={Boolean(error || modelError || saving || leaving)}
                onClose={() => setPaused(false)}>
            <div className="rally-pause-overlay"><h2>{error ? 'Race held safely' : modelError ? 'Rendering interrupted' : 'Taking a breather'}</h2><p role={error ? 'alert' : undefined}>{error || 'Your race clock is paused. Continue when you are ready.'}</p>{graphicsControl}{graphicsNotice && <p role="status">{graphicsNotice}</p>}<div className="sunscar-button-row">
                <button onClick={() => { if (error && started) void checkpoint(true); else if (error) { setError(''); void begin(); } else setPaused(false); }} disabled={saving || modelError || ready.length < 4 || leaving}>{saving ? 'Saving…' : error ? 'Retry connection' : 'Continue race'}</button>
                <button className="sunscar-secondary" disabled={saving || leaving} onClick={() => void leave()}>Save & return</button>{error && <button className="sunscar-secondary" disabled={saving || leaving} onClick={onExit}>Return to last saved checkpoint</button>}</div>{error && <small>Returning to the saved checkpoint discards only inputs the race desk has not confirmed.</small>}</div>
            </Modal>
        </div>
        <div className="rally-dashboard">
            <span className="ui-sr-only" role="status" aria-atomic="true">{started && !hud.playerFinished ? hud.incomingLabel.split(' · ').slice(0, 2).join(' · ') : ''}</span>
            <div className="rally-context">
                {started && !hud.playerFinished && <div className="rally-race-hints">
                    {hud.incomingLabel && <span className="rally-incoming-hint" aria-hidden="true">{hud.incomingLabel}</span>}
                    {hud.roadHint && <span className="rally-road-hint">{hud.roadHint}</span>}
                    {hud.charge >= 100 && !hud.attackBlocked && <span className={`rally-aim-hint${hud.targetId ? ' has-target' : ''}`}>Q · {hud.targetLabel}</span>}
                    <span className={`rally-event rally-event-${hud.eventKind}`} role="status" aria-live="polite">{hud.message}</span>
                </div>}
                {started && hud.playerFinished && <div className="rally-finish-banner" role="status"><span>Across the line</span><strong>{['1st', '2nd', '3rd', '4th'][hud.position - 1]} · {(hud.raceTime / RALLY_HZ).toFixed(2)}s</strong><small>{hud.finished ? 'Finish board ready' : 'Rivals are finishing'}</small></div>}
            </div>
            <div className="rally-telemetry"><span className="rally-speed">{hud.playerFinished ? 'Finished' : `${(hud.speed * 3.6).toFixed(0)} km/h`}</span><span>{hud.status}</span></div>
            <div className={`rally-stamina${hud.bursting ? ' is-active' : ''}`}><span>Burst</span><meter min={0} max={100} value={hud.stamina} aria-label="Burst stamina" /><span>{Math.ceil(hud.stamina)}%</span></div>
        </div>
        <RallyControls input={input} disabled={!started || paused || !!error || modelError || leaving || hud.playerFinished || ready.length < initial.racers.length} technique={RALLY_TECHNIQUES[initial.racers[0].pet.element].name} techniqueUsed={hud.used} techniqueActive={hud.techniqueActive} stamina={hud.stamina}
            bursting={hud.bursting} attack={RALLY_ATTACK_NAMES[initial.racers[0].pet.element]} attackDescription={RALLY_SHOT_PROFILES[initial.racers[0].pet.element].description} charge={hud.charge} attackBlocked={hud.attackBlocked} />
        <p className="rally-save-note">{official ? 'Official checkpoints save during the race. Backgrounding pauses the clock.' : 'Practice is unlimited. No entry or reward is consumed.'}</p>
    </section>;
}
