import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Character, VersionedCharacterCommit } from '../types/character';
import type { Pet } from '../types/pet';
import type { ShowdownStateView, ShowdownTurnResponse } from '../../../shared/pet-showdown-contract';
import { gameToast } from './GameToast';
import { PetShowdownBattle } from './PetShowdownBattle';
import { CapturedPetActor } from './CapturedPetActor';
import { withPetSceneRecall } from './PetSceneRecall';
import type { WildBindingCinematic } from './WildBindingArenaFx';
import { petScenicPortraitImage as petCardImage } from '../lib/pet-scenic-portrait';
import { warmShowdownModels } from '../lib/pet-model-preload';
import { activeCarriedPets } from '../lib/entitlements';
import { newIntentId } from '../lib/economy-request-intent';
import { petHaptic, playPetSfx } from '../lib/pet-sfx';
import { declineWildPetEncounter } from '../lib/wild-pet-encounter-api';
import {
    wildTraitHint, WILD_BINDING_FAILED_ATTEMPT_BONUS, WILD_BINDING_FAILED_ATTEMPT_MAX, WILD_BINDING_TRUST_MAX,
} from '../../../shared/wild-binding';
import {
    captureWildPet, forfeitWildBattle, startWildBattle, turnWildBattle,
    type WildBattleResponse, type WildBindingView,
} from '../lib/wild-binding-api';
import './WildPetBinding.css';
import './WildPetBindingCinematic.css';
import '../styles/pet-battle-theme.css';

type Outcome = 'captured' | 'ended' | 'left';
const CAPTURE_ANIMATION_MS = 3600;
const STARTER_SEAL = 'beast-seal-reinforced';
type PendingAction = 'start' | 'leave' | 'turn' | 'capture' | 'forfeit';

export const WildPetBinding = withPetSceneRecall(WildPetBindingView, ['onResolved']);
function WildPetBindingView({
    character, token, pet, sharedImages, onVersionedCharacter, onResolved,
}: {
    character: Character;
    token: string;
    pet: Pet;
    sharedImages: Record<string, string>;
    onVersionedCharacter: VersionedCharacterCommit;
    onResolved: (outcome: Outcome, destination?: 'roster' | 'sanctuary' | null) => void;
}) {
    const roster = useMemo(() => activeCarriedPets<Pet>(character), [character]);
    const [selectedPetId, setSelectedPetId] = useState(character.activePetId ?? roster[0]?.id ?? '');
    const chosenPetId = roster.some((companion) => companion.id === selectedPetId)
        ? selectedPetId : roster[0]?.id ?? '';
    const [battle, setBattle] = useState<ShowdownStateView | null>(null);
    const [wild, setWild] = useState<WildBindingView | null>(null);
    const [pending, setPending] = useState<PendingAction | null>(null);
    const busy = pending !== null;
    const inFlight = useRef(false);
    const [retryThrow, setRetryThrow] = useState(false);
    const [forfeitError, setForfeitError] = useState<string | null>(null);
    const [error, setError] = useState('');
    const [open, setOpen] = useState(true);
    const [selectedSeal, setSelectedSeal] = useState(STARTER_SEAL);
    const [tutorialStep, setTutorialStep] = useState(0);
    const [captureStage, setCaptureStage] = useState<'idle' | 'binding' | 'success' | 'failed'>('idle');
    const [capturedPet, setCapturedPet] = useState<Pet | null>(null);
    const [captureDestination, setCaptureDestination] = useState<'roster' | 'sanctuary' | null>(null);
    const [arenaAvailable, setArenaAvailable] = useState(false);
    const [battleReady, setBattleReady] = useState(false);
    const [bindingCinematic, setBindingCinematic] = useState<WildBindingCinematic | null>(null);
    const [battleEnded, setBattleEnded] = useState(false);
    const attemptId = useRef('');
    const settled = useRef(false);
    const timer = useRef<number | null>(null);
    const effectTimers = useRef<number[]>([]);
    const resultRef = useRef<HTMLDivElement>(null);
    const overlayRef = useRef<HTMLElement>(null);
    const restoreFocus = useRef(false);
    const sealCount = wild?.seals.reduce((sum, seal) => sum + seal.count, 0) ?? 0;
    const available = wild?.seals.find((seal) => seal.id === selectedSeal);
    const bestChance = Math.max(0, ...(wild?.seals ?? []).filter((seal) => seal.available).map((seal) => seal.chance));
    // Display only: the server's per-seal chance already includes these.
    const calmBonus = Math.min(WILD_BINDING_TRUST_MAX, Math.floor((100 - (wild?.resolvePercent ?? 100)) / 10));
    const failedBonus = Math.min(WILD_BINDING_FAILED_ATTEMPT_MAX, (wild?.failedAttempts ?? 0) * WILD_BINDING_FAILED_ATTEMPT_BONUS);
    const cardArt = petCardImage(pet, sharedImages);
    const battlePets = useMemo(() => [...roster, ...(wild?.loanerPet ? [wild.loanerPet] : [])],
        [roster, wild?.loanerPet]);

    useEffect(() => {
        settled.current = false;
        const effects = effectTimers.current;
        return () => {
            settled.current = true;
            if (timer.current !== null) window.clearTimeout(timer.current);
            effects.forEach(window.clearTimeout);
        };
    }, []);
    useEffect(() => {
        if (captureStage === 'binding') {
            restoreFocus.current = true;
            resultRef.current?.focus();
        } else if (captureStage === 'success' || captureStage === 'failed') {
            resultRef.current?.querySelector('button')?.focus();
        } else if (restoreFocus.current) {
            restoreFocus.current = false;
            const overlay = overlayRef.current;
            const next = overlay?.querySelector<HTMLButtonElement>('.wild-binding-capture:enabled')
                ?? overlay?.querySelector<HTMLButtonElement>('.wild-binding-seal[data-available="true"]:enabled')
                ?? overlay?.querySelector<HTMLButtonElement>('.wild-binding-toggle');
            next?.focus();
        }
    }, [captureStage]);

    // The battle and the seal panel are separate controls for one encounter.
    // Reserve it synchronously so two inputs in one frame cannot race.
    function reserve(action: PendingAction) {
        if (inFlight.current || settled.current || captureStage !== 'idle') return false;
        inFlight.current = true;
        setPending(action);
        return true;
    }

    function release() {
        inFlight.current = false;
        setPending(null);
    }

    function reconcileThrow(reply: WildBattleResponse) {
        if (reply.character) onVersionedCharacter(reply.character, reply._saveVersion);
        if (!reply.capture?.success) return false;
        const { pet: companion, destination } = reply.capture;
        if (destination && !settled.current) {
            gameToast(`${companion?.name || pet.name} joined ${destination === 'sanctuary' ? 'your Sanctuary' : 'your companions'}.`);
        }
        finish(destination ? 'captured' : 'ended', destination);
        return true;
    }

    async function begin() {
        if (!reserve('start')) return;
        setError('');
        try {
            const response = await startWildBattle(character.name, token, chosenPetId);
            if ('error' in response) return setError(response.error);
            if (response.state.finished) {
                if (!reconcileThrow(response)) finish('ended');
                return;
            }
            if (settled.current) return;
            await warmShowdownModels(response.state, [...roster, ...(response.wild.loanerPet ? [response.wild.loanerPet] : [])]);
            if (settled.current) return;
            setBattle(response.state);
            setWild(response.wild);
            setOpen(response.wild.tutorial);
            // Suggest an owned seal once. After a spend, only the player can switch it.
            const owned = response.wild.seals.filter((seal) => seal.available);
            setSelectedSeal(owned.find((seal) => seal.id === STARTER_SEAL)?.id ?? owned[0]?.id ?? STARTER_SEAL);
        } finally {
            release();
        }
    }

    async function leave() {
        if (!reserve('leave')) return;
        setError('');
        const result = await declineWildPetEncounter(character.name, token);
        release();
        if (!result.ok) return setError(result.error ?? 'The encounter could not be left yet.');
        finish('left');
    }

    async function submitTurn(commands: Parameters<typeof turnWildBattle>[2], expectedRound: number):
        Promise<ShowdownTurnResponse | { expired: true } | null> {
        if (!reserve('turn')) return null;
        const response = await turnWildBattle(character.name, token, commands, expectedRound, attemptId.current || undefined);
        release();
        if ('error' in response) { setError(response.error); return null; }
        if (reconcileThrow(response)) return null;
        // A confirmed turn supplies the current seal counts. The next throw
        // belongs to that round and must not replay an earlier attempt.
        attemptId.current = '';
        setRetryThrow(false);
        setForfeitError(null);
        setWild(response.wild);
        setError('');
        return { ok: true, events: response.events ?? [], state: response.state };
    }

    async function attemptCapture() {
        if (!battleReady || !available?.available || battleEnded || (wild?.tutorial && tutorialStep < 2)) return;
        const stableId = attemptId.current || newIntentId();
        if (!reserve('capture')) return;
        attemptId.current = stableId;
        const animationStartedAt = performance.now();
        playPetSfx('command', { gain: 0.8 });
        setBindingCinematic({
            playerId: battle?.player.find((fighter) => !fighter.benched)?.id ?? battle?.player[0]?.id ?? '',
            enemyId: battle?.enemy.find((fighter) => !fighter.benched)?.id ?? battle?.enemy[0]?.id ?? '',
            sealId: selectedSeal,
            startedAt: animationStartedAt,
            durationMs: CAPTURE_ANIMATION_MS,
        });
        setError(''); setForfeitError(null); setCaptureStage('binding');
        const response = await captureWildPet(character.name, token, selectedSeal, stableId);
        release();
        if ('error' in response || !response.capture) {
            const pending = !('error' in response) || !!response.retryThrow;
            if (!pending) attemptId.current = '';
            setRetryThrow(pending);
            setCaptureStage('idle');
            setBindingCinematic(null);
            setOpen(true);
            return setError('error' in response ? response.error : 'The seal did not answer. Retry the same attempt.');
        }
        attemptId.current = '';
        if (response.character) onVersionedCharacter(response.character, response._saveVersion);
        if (settled.current) return;
        if (response.state.finished && !response.capture.destination) return finish('ended');
        setRetryThrow(false);
        setWild(response.wild);
        const animationMs = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 250 : CAPTURE_ANIMATION_MS;
        const elapsedMs = performance.now() - animationStartedAt;
        const remainingAnimationMs = Math.max(0, animationMs - elapsedMs);
        if (animationMs === CAPTURE_ANIMATION_MS) {
            effectTimers.current.push(window.setTimeout(() => playPetSfx('finisher', { gain: 0.42 }), Math.max(0, 1250 - elapsedMs)));
            effectTimers.current.push(window.setTimeout(() => {
                playPetSfx('crit', { gain: 0.52 });
                petHaptic(35);
            }, Math.max(0, 2950 - elapsedMs)));
        }
        if (response.capture.success) {
            setCapturedPet(response.capture.pet);
            setCaptureDestination(response.capture.destination);
            timer.current = window.setTimeout(() => {
                playPetSfx('victory', { gain: 0.82 });
                setBindingCinematic(null);
                setCaptureStage('success');
            }, remainingAnimationMs);
        } else {
            timer.current = window.setTimeout(() => {
                playPetSfx('uiDenied', { gain: 0.65 });
                setBindingCinematic(null);
                setCaptureStage('failed');
            }, remainingAnimationMs);
        }
    }

    async function forfeit() {
        if (!reserve('forfeit')) return;
        setForfeitError(null);
        const response = await forfeitWildBattle(character.name, token, attemptId.current || undefined);
        release();
        if ('error' in response) return setForfeitError(response.error);
        if (!reconcileThrow(response)) finish('ended');
    }

    function finish(outcome: Outcome, destination?: 'roster' | 'sanctuary' | null) {
        if (settled.current) return;
        settled.current = true;
        onResolved(outcome, destination);
    }

    if (!battle || !wild) return (
        <section className="wild-binding-intro card cinematic-card pet-battle-theme pet-battle-lobby" aria-label="Wild companion encounter">
            <div className="wild-binding-intro-art">
                <span className="wild-binding-intro-crest" aria-hidden="true">✦</span>
                {cardArt && <img src={cardArt} alt={pet.name} />}
                <span className="wild-binding-intro-art-label">WILD COMPANION</span>
            </div>
            <div className="wild-binding-intro-copy">
                <p className="wild-binding-eyebrow">WILD COMPANION ENCOUNTER</p>
                <h2>{pet.name}</h2>
                <p className="wild-binding-intro-lead">A wild {pet.rarity} companion blocks the trail. Face it and wear it down, then commit a Beast Seal before its HP reaches zero. The weaker it is, the better a seal holds.</p>
                {pet.trait && wildTraitHint(pet.trait) && <p className="wild-binding-intro-trait"><span>FIELD CLUE · {pet.trait}</span>{wildTraitHint(pet.trait)}</p>}
                {roster.length > 0 ? <>
                    <label htmlFor="wild-binding-companion">Your companion</label>
                    <select id="wild-binding-companion" value={chosenPetId} disabled={busy} onChange={(event) => setSelectedPetId(event.target.value)}>
                        {roster.map((companion) => <option key={companion.id} value={companion.id}>{companion.name} · Lv {companion.level}</option>)}
                    </select>
                </> : <p className="wild-binding-loaner-note">The Guild will lend you a fox for this first fight. The pet you bind becomes your own companion.</p>}
                {error && <p className="wild-binding-error" role="alert">{error}</p>}
                <div className="wild-binding-intro-actions">
                    <button type="button" className="wild-binding-primary" onClick={() => void begin()} disabled={busy}>
                        {pending === 'start' ? 'Preparing battle…' : 'Face the wild pet'}
                    </button>
                    <button type="button" onClick={() => void leave()} disabled={busy}>
                        {pending === 'leave' ? 'Leaving the trail…' : 'Leave the trail'}
                    </button>
                </div>
            </div>
        </section>
    );

    const captureResolved = captureStage === 'success' || captureStage === 'failed';
    const overlay = <aside ref={overlayRef} className={`wild-binding-overlay pet-battle-theme${open ? ' is-open' : ''}${captureStage !== 'idle' ? ` is-${captureStage}` : ''}${arenaAvailable && bindingCinematic ? ' has-arena-cinematic' : ''}`}
        onKeyDown={(event) => {
            if (captureStage === 'idle' && open && event.key === 'Escape') {
                event.preventDefault(); event.stopPropagation();
                event.currentTarget.querySelector<HTMLButtonElement>('.wild-binding-toggle')?.focus();
                setOpen(false); return;
            }
            if (captureStage === 'idle') return;
            if (event.key === 'Tab') {
                event.preventDefault();
                (resultRef.current?.querySelector('button') ?? resultRef.current)?.focus();
            }
            event.stopPropagation();
        }}>
        {!captureResolved && <button type="button" className="wild-binding-toggle" onClick={() => setOpen((value) => !value)}
            disabled={captureStage !== 'idle'} aria-expanded={open} aria-controls="wild-binding-panel">
            <img src="/items/beast-seal-reinforced.webp" alt="" />
            <span>{open ? 'Hide seals' : bestChance > 0 ? `Bind · best ${bestChance}%` : 'Bind · no seal'}</span>
        </button>}
        {/* The capture reply spends the seal, so this panel would read "No seal" behind the result. */}
        {open && !captureResolved && <div id="wild-binding-panel" className="wild-binding-panel" role="region" aria-label="Binding details" tabIndex={0}>
            <div className="wild-binding-panel-head">
                <span className="wild-binding-panel-crest" aria-hidden="true">✦</span>
                <div><p>WILD BINDING</p><strong>{wild.name}</strong></div>
                <span className="wild-binding-rarity">{wild.rarity}</span>
            </div>
            {wild.traitHint && <div className="wild-binding-trait"><span>FIELD CLUE · {wild.trait}</span><p>{wild.traitHint}</p></div>}
            <div className="wild-binding-vitals">
                <label htmlFor="wild-hp-meter">VITALITY <b>{wild.hpPercent}%</b></label>
                <meter id="wild-hp-meter" min={0} max={100} value={wild.hpPercent} />
                <label htmlFor="wild-resolve-meter">RESOLVE <b>{wild.resolvePercent}%</b></label>
                <meter id="wild-resolve-meter" min={0} max={100} value={wild.resolvePercent} />
            </div>
            {!wild.tutorial && <ul className="wild-binding-bonuses" aria-label="Binding bonuses">
                <li className={wild.statusBonus ? 'is-on' : ''}>Afflicted {wild.statusBonus ? '+10' : '—'}</li>
                <li className={calmBonus > 0 ? 'is-on' : ''}>Calmed {calmBonus > 0 ? `+${calmBonus}` : '—'}</li>
                <li className={failedBonus > 0 ? 'is-on' : ''}>Failed seals {failedBonus > 0 ? `+${failedBonus}` : '—'}</li>
            </ul>}
            {wild.tutorial && tutorialStep < 2 && <div className="wild-binding-tutorial" role="status">
                <span>FIRST ENCOUNTER · {tutorialStep + 1}/2</span>
                <p>{tutorialStep === 0
                    ? 'A seal holds better the lower the pet\'s HP is, and a stronger seal holds better still. Stuns, burns and slows help too, and so does calming it with Rest or Guard. A defeated pet cannot be bound.'
                    : available?.available ? `Your first binding is guaranteed. Activate your ${available.name} when you are ready.`
                        : bestChance > 0 ? 'Your first binding is guaranteed. Choose an owned seal, then activate it.'
                            : sealCount ? 'The pet can no longer be bound.' : 'You need a Beast Seal in your pack to bind this pet.'}</p>
                <button type="button" onClick={() => setTutorialStep((step) => step + 1)}>Continue</button>
            </div>}
            <div className="wild-binding-seal-heading"><span>CHOOSE A BEAST SEAL</span><small>{sealCount} IN PACK</small></div>
            <div className="wild-binding-seals" role="group" aria-label="Beast seals">
                {wild.seals.map((seal) => <button key={seal.id} type="button"
                    className={`wild-binding-seal${selectedSeal === seal.id ? ' selected' : ''}`}
                    onClick={() => setSelectedSeal(seal.id)}
                    disabled={busy || retryThrow || battleEnded || captureStage !== 'idle'}
                    data-available={seal.available} aria-pressed={selectedSeal === seal.id}>
                    <img src={`/items/${seal.id}.webp`} alt="" />
                    <span><b>{seal.name.replace(' Beast Seal', '')}</b><small>{seal.chance}% to bind · ×{seal.power} strength</small></span>
                    <em>{seal.count > 0 ? `×${seal.count}` : '—'}</em>
                    {!seal.available && seal.count < 1 && <i>EMPTY</i>}
                </button>)}
            </div>
            <div className="wild-binding-action-dock">
                {error ? <p className="wild-binding-error" role="alert">{error}</p>
                    : <div className={`wild-binding-readiness${battleReady && available?.available ? ' is-ready' : ''}`} role="status">
                    <span>{!battleReady ? 'BATTLE IN MOTION' : available?.available ? 'SEAL READY' : bestChance > 0 ? 'CHOOSE A SEAL' : sealCount ? 'CANNOT BIND' : 'NO SEAL IN PACK'}</span>
                    <strong>{!battleReady ? 'Wait for your next command' : available?.available ? `${available.chance}% · ${available.opportunity}` : bestChance > 0 ? 'Select an owned seal' : sealCount ? 'The pet can no longer be bound' : 'A Beast Seal is required'}</strong>
                </div>}
                <button type="button" className="wild-binding-primary wild-binding-capture"
                    disabled={!battleReady || !available?.available || busy || battleEnded || captureStage !== 'idle' || (wild.tutorial && tutorialStep < 2)}
                    onClick={() => void attemptCapture()}>
                    <img src={`/items/${selectedSeal}.webp`} alt="" />
                    <span>{pending === 'capture' ? 'Activating seal…' : retryThrow ? 'Retry same throw'
                        : available?.available ? `Bind with ${available.name}` : bestChance > 0 ? 'Select another seal'
                            : sealCount ? 'Cannot bind' : 'No seal available'}</span>
                </button>
            </div>
            <p className="wild-binding-footnote">The seal is spent on activation. If the bind fails, the fight continues.</p>
        </div>}
        {captureStage !== 'idle' && <div ref={resultRef} className="wild-binding-result" data-rarity={wild.rarity} role="dialog" aria-modal="true" aria-label="Binding result" tabIndex={-1}>
            <div className="wild-binding-result-top"><span>THE BINDING RITUAL</span><span>{wild.name.toUpperCase()} · {wild.rarity.toUpperCase()}</span></div>
            <div className="wild-binding-capture-scene" aria-hidden="true">
                {captureStage === 'success' && <div className="wild-binding-rays" />}
                <div className="wild-binding-capture-horizon" />
                <div className="wild-binding-sigil wild-binding-sigil-outer" />
                <div className="wild-binding-sigil wild-binding-sigil-inner" />
                <div className="wild-binding-glyphs">{Array.from({ length: 8 }, (_, index) => <i key={index}>✦</i>)}</div>
                <div className="wild-binding-capture-pet">
                    {captureStage === 'success'
                        ? <CapturedPetActor pet={{ ...pet, ...capturedPet }} showModel={arenaAvailable} />
                        : cardArt ? <img src={cardArt} alt="" /> : <span>{wild.name.slice(0, 1)}</span>}
                </div>
                <div className="wild-binding-capture-beam" />
                <div className="wild-binding-capture-beam wild-binding-capture-beam-side" />
                <div className="wild-binding-magic-ring"><img src={`/items/${selectedSeal}.webp`} alt="" /></div>
                <div className="wild-binding-burst" /><div className="wild-binding-burst wild-binding-burst-late" />
                <div className="wild-binding-motes">{Array.from({ length: 12 }, (_, index) => <i key={index} />)}</div>
            </div>
            <div className="wild-binding-ritual-steps" aria-hidden="true"><span>ATTUNE</span><span>DRAW</span><span>SEAL</span></div>
            {captureStage === 'binding' ? <><h2>A bond takes shape</h2><p>{wild.name} is being drawn into the seal.</p></>
                : captureStage === 'success' ? <><span className="wild-binding-result-kicker">NEW COMPANION</span><h2>Bond formed</h2><strong className="wild-binding-reward-name">{capturedPet?.name ?? wild.name}</strong><p>Joined your {captureDestination === 'sanctuary' ? 'Sanctuary' : 'companions'}.</p>
                    <div className="wild-binding-reward-tags">
                        <span className="wild-binding-reward-rarity">{wild.rarity}</span>
                        {capturedPet?.trait && <span className="wild-binding-reward-trait">TRAIT · {capturedPet.trait}</span>}
                    </div>
                    <button type="button" className="wild-binding-primary" onClick={() => finish('captured', captureDestination)}>Continue</button></>
                    : <><h2>The seal fractured</h2><p>{wild.name} broke free. The fight continues.</p>
                        <button type="button" className="wild-binding-primary" onClick={() => { setBindingCinematic(null); setCaptureStage('idle'); }}>Keep fighting</button></>}
        </div>}
    </aside>;

    return <>
        <PetShowdownBattle
            initialState={battle}
            bindingControls={!battleEnded && captureStage === 'idle' ? overlay : null}
            wildBinding={bindingCinematic}
            onRenderMode={setArenaAvailable}
            onCommandReady={setBattleReady}
            inputLocked={captureStage !== 'idle'}
            playerPets={battlePets}
            sharedImages={sharedImages}
            submitTurn={submitTurn}
            onForfeit={forfeit}
            forfeitStatus={{ pending: busy, error: forfeitError }}
            onFinished={() => { setBattleReady(false); setBattleEnded(true); }}
            onExit={() => finish('ended')}
            onRematch={() => finish('ended')}
            hideRematch
            exitLabel="Return to the trail"
            resultTitle={(outcome) => outcome === 'win' ? 'WILD PET DEFEATED' : 'ENCOUNTER LOST'}
            resultNote={(outcome) => outcome === 'win'
                ? 'The creature was defeated before it could be bound. The discovery is over.'
                : 'Your companion could not continue. The wild pet slipped away.'}
            eventLabel="Wild binding"
        />
        {/* The battle is inert during the ritual. Its result needs its own focusable dialog. */}
        {!battleEnded && captureStage !== 'idle' && createPortal(overlay, document.body)}
    </>;
}
