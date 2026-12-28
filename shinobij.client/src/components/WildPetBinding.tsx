import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { JourneySpriteView } from '../screens/first-pact/use-journey-options';
import { createPortal } from 'react-dom';
import type { Character, VersionedCharacterCommit } from '../types/character';
import type { Pet } from '../types/pet';
import type { Biome } from '../types/core';
import { type ShowdownStateView, type ShowdownTurnResponse } from '../../../shared/pet-showdown-contract';
import { PetShowdownBattle } from './PetShowdownBattle';
import { CapturedPetActor } from './CapturedPetActor';
import { withPetSceneRecall } from './PetSceneRecall';
import type { WildBindingCinematic } from './WildBindingArenaFx';
import { petScenicPortraitImage as petCardImage } from '../lib/pet-scenic-portrait';
import { warmShowdownModels } from '../lib/pet-model-preload';
import { activeCarriedPets } from '../lib/entitlements';
import { petHaptic, playPetSfx } from '../lib/pet-sfx';
import { playWildArrival } from '../lib/pet-cry';
import { declineWildPetEncounter } from '../lib/wild-pet-encounter-api';
import {
    wildTraitHint, WILD_BINDING_FAILED_ATTEMPT_BONUS, WILD_BINDING_FAILED_ATTEMPT_MAX, WILD_BINDING_TRUST_MAX,
} from '../../../shared/wild-binding';
import {
    captureWildPet, forfeitWildBattle, readWildBattle, startWildBattle, turnWildBattle, wildBattleOpen,
    type WildBindingView,
} from '../lib/wild-binding-api';
import './WildPetBinding.css';
import './WildPetBindingCinematic.css';
import '../styles/pet-battle-theme.css';

import { JourneyWinPreview, WildTrainingPreview } from '../screens/first-pact/JourneyExperience';
import { healthNote, wildLead } from '../screens/first-pact/journey-health';
import type { JourneyEntrance } from '../screens/first-pact/journey-entrance';

type Forecast = ComponentProps<typeof WildTrainingPreview>['forecast'];

type Outcome = 'captured' | 'ended' | 'left';
const CAPTURE_ANIMATION_MS = 3600;
const RUN_COPY = {
    chip: 'Run', label: 'Run from the wild pet', title: 'Run from this animal?',
    confirm: 'Run', cancel: 'Keep fighting', pending: 'Running…',
};
/** Whoever is standing on the field. A replaced companion is down and benched. */
const fielded = (side: ShowdownStateView['player']) => side.find((fighter) => !fighter.benched && !fighter.ko) ?? side[0];

export const WildPetBinding = withPetSceneRecall(WildPetBindingView, ['onResolved']);
function WildPetBindingView({
    character, token, pet, land, sharedImages, onVersionedCharacter, onResolved, journey,
}: {
    character: Character;
    token: string;
    pet: Pet;
    land?: Biome;
    sharedImages: Record<string, string>;
    onVersionedCharacter: VersionedCharacterCommit;
    onResolved: (outcome: Outcome, destination?: 'roster' | 'sanctuary' | null) => void;
    journey?: {
        team: { id: string; name: string; level: number; element?: string; disabled?: string; preferred?: boolean; forecast: Forecast;
            /** Whole percent. Only a hurt companion has it. */
            health?: number }[];
        sealCount: number;
        shop: () => void;
        renderTraining: (training: NonNullable<WildBindingView['training']>) => ReactNode;
        /** Carried and Sanctuary companions by plain pet id, so each is drawn from its own record. */
        pets?: Pet[];
        /** Named on the waiting view. */
        place?: string;
        /** False after a reload, which goes straight back to the orders without the entrance card. */
        fresh?: boolean;
        /** The arena, or the page that replaces it when the fight cannot open, is on screen. */
        onShown?: () => void;
    };
}) {
    const roster = useMemo(() => activeCarriedPets<Pet>(character), [character]);
    const travelers = journey?.team.length ? journey.team : undefined;
    const choices = travelers ?? roster;
    const meeting = travelers && wildLead(travelers), sent = meeting?.sent, lead = meeting?.lead;
    // When someone is hurt and there is a better choice, the player sees it before the fight opens.
    const [choice] = useState(meeting?.choice);
    /** After a reload the server says whether the fight had begun. If it had not, the choice is still open. */
    const [unopened, setUnopened] = useState(false);
    const first = sent?.id ?? character.activePetId ?? choices[0]?.id ?? '';
    const [selectedPetId, setSelectedPetId] = useState(first);
    const chosenPetId = choices.some((companion) => companion.id === selectedPetId) ? selectedPetId : choices[0]?.id ?? '';
    const traveler = travelers?.find(p=>p.id===chosenPetId);
    const unavailable = traveler?.disabled;
    // On the road the fight opens by itself. The page below is for when it cannot, and for choosing when a companion is hurt.
    const [starting, setStarting] = useState(() => !!sent && (!choice || journey?.fresh === false));
    const [battle, setBattle] = useState<ShowdownStateView | null>(null);
    /** The server's last word. The arena keeps its own copy and replays up to it. */
    const [latest, setLatest] = useState<ShowdownStateView | null>(null);
    const [entrance, setEntrance] = useState<JourneyEntrance>();
    const [wild, setWild] = useState<WildBindingView | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [open, setOpen] = useState(true);
    const [selectedSeal, setSelectedSeal] = useState('beast-seal-reinforced');
    const [tutorialStep, setTutorialStep] = useState(0);
    const [captureStage, setCaptureStage] = useState<'idle' | 'binding' | 'success' | 'failed'>('idle');
    const [capturedPet, setCapturedPet] = useState<Pet | null>(null);
    const [captureDestination, setCaptureDestination] = useState<'roster' | 'sanctuary' | null>(null);
    const [arenaAvailable, setArenaAvailable] = useState(false);
    const [battleReady, setBattleReady] = useState(false);
    const [ordersOpened, setOrdersOpened] = useState(false);
    const [running, setRunning] = useState<{ pending: boolean; error: string | null }>({ pending: false, error: null });
    const [bindingCinematic, setBindingCinematic] = useState<WildBindingCinematic | null>(null);
    const [battleEnded, setBattleEnded] = useState(false);
    const attemptId = useRef('');
    const [checkingSeal, setCheckingSeal] = useState(false);
    const settled = useRef(false);
    const begun = useRef(false);
    const shown = useRef(false);
    /** Counts requests, so a slow pack refresh cannot overwrite a newer answer. */
    const asked = useRef(0);
    const sealCount = journey?.sealCount ?? 0;
    const packed = useRef(sealCount);
    const timer = useRef<number | null>(null);
    const effectTimers = useRef<number[]>([]);
    const resultRef = useRef<HTMLDivElement>(null);
    const intro = useRef<HTMLElement>(null);
    const pack = useRef<HTMLElement>(null);
    const onRoad = !!journey;
    const sprites = useContext(JourneySpriteView);
    const available = wild?.seals.find((seal) => seal.id === selectedSeal);
    const bestChance = Math.max(0, ...(wild?.seals ?? []).filter((seal) => seal.available).map((seal) => seal.chance));
    // Display only: the server's per-seal chance already includes these.
    const calmBonus = Math.min(WILD_BINDING_TRUST_MAX, Math.floor((100 - (wild?.resolvePercent ?? 100)) / 10));
    const failedBonus = Math.min(WILD_BINDING_FAILED_ATTEMPT_MAX, (wild?.failedAttempts ?? 0) * WILD_BINDING_FAILED_ATTEMPT_BONUS);
    const cardArt = petCardImage(pet, sharedImages);
    const ownPets = journey?.pets ?? roster;
    const battlePets = useMemo(() => [...ownPets, ...(wild?.loanerPet ? [wild.loanerPet] : [])],
        [ownPets, wild?.loanerPet]);
    // Seals wait behind the entrance card, and while the player names the next companion.
    const sealsShown = !onRoad || (ordersOpened && !latest?.awaitingReserve);
    const commandReady = useCallback((ready: boolean) => {
        setBattleReady(ready);
        if (ready) setOrdersOpened(true);
    }, []);

    const arrival = pet.templateId ?? pet.id, elder = pet.name.includes('Elder ');
    const special = elder || pet.name.startsWith('Chromatic ') || pet.rarity !== 'standard';
    useEffect(() => {
        if (onRoad) playWildArrival(arrival, special, elder);
    }, [onRoad, arrival, special, elder]);
    useEffect(() => {
        if (!onRoad || battle || starting) return;
        const action = intro.current?.querySelector<HTMLElement>('[data-first-command]');
        action?.focus({preventScroll:true});
    }, [onRoad, battle, starting]);
    useEffect(() => {
        // The shop sheet drops focus when it closes, so pick it up again here.
        if (!journey || document.activeElement !== document.body) return;
        (intro.current?.querySelector<HTMLElement>('[data-first-command]')
            ?? pack.current?.querySelector<HTMLElement>('.wild-binding-shop'))?.focus({preventScroll:true});
    }, [journey]);
    useEffect(() => {
        if (!onRoad || !battle || battleEnded || captureStage !== 'idle') return;
        const tray = pack.current;
        if (!open || !sealsShown) {
            // The seal tray and result are both siblings of the arena. After a
            // dismissal the newly unlocked order should receive the next input.
            if (document.activeElement === document.body || tray?.contains(document.activeElement)) {
                document.querySelector<HTMLElement>('.showdown-menu .focused, .pet-native-targets button')?.focus({preventScroll:true});
            }
            return;
        }
        const first = tray?.querySelector<HTMLElement>(checkingSeal ? '.wild-binding-capture' : '.wild-binding-tutorial button, .wild-binding-seal.selected')
            ?? tray?.querySelector<HTMLElement>('.wild-binding-seal')
            ?? tray?.querySelector<HTMLElement>('.wild-binding-shop')
            ?? tray?.querySelector<HTMLElement>('.wild-binding-toggle');
        first?.focus({preventScroll:true});
        first?.scrollIntoView({block:'nearest'});
    }, [onRoad, battle, battleEnded, open, sealsShown, captureStage, tutorialStep, checkingSeal]);
    useEffect(() => () => {
        if (timer.current !== null) window.clearTimeout(timer.current);
        effectTimers.current.forEach(window.clearTimeout);
    }, []);
    useEffect(() => {
        if (captureStage === 'binding') {
            resultRef.current?.focus();
        } else if (captureStage === 'success' || captureStage === 'failed') {
            resultRef.current?.querySelector('button')?.focus();
        }
    }, [captureStage]);

    async function begin(petId = chosenPetId) {
        if (busy) return;
        setBusy(true); setError('');
        if (starting && choice && !await wildBattleOpen(character.name, token)) {
            setBusy(false); setUnopened(true);
            return setStarting(false);
        }
        const response = await startWildBattle(character.name, token, petId);
        if ('error' in response) { setBusy(false); setStarting(false); return setError(response.error); }
        if (response.state.finished) { setBusy(false); return finish('ended'); }
        const { state } = response;
        if (!sprites) {
            const models = [...ownPets, ...(response.wild.loanerPet ? [response.wild.loanerPet] : [])];
            const reserves = state.player.filter((fighter) => fighter.benched && !fighter.ko);
            // Only the pair on the field is worth waiting for. The rest load during the fight.
            await warmShowdownModels(reserves.length ? { player: [fielded(state.player)], enemy: state.enemy } : state, models);
            if (reserves.length) void warmShowdownModels({ player: reserves, enemy: [] }, models);
        }
        if (onRoad) {
            // The road has this loaded already. Other places that open this screen never fetch it.
            const cards = await import('../screens/first-pact/journey-entrance').catch(() => null);
            setEntrance(cards?.journeyEntrance({ state, name: pet.name, kind: 'wild' }));
        }
        setBusy(false);
        setBattle(state);
        setLatest(state);
        setWild(response.wild);
        setOpen(response.wild.tutorial && !state.awaitingReserve);
        if (journey) {
            // Start with the lightest seal in the pack. Rare seals always need an explicit choice.
            const basic = response.wild.seals.find(seal => seal.available && seal.id === 'beast-seal-worn');
            setSelectedSeal(basic?.id ?? 'beast-seal-reinforced');
        } else if (response.wild.tutorial) setSelectedSeal('beast-seal-reinforced');
    }

    useEffect(() => {
        if (!starting || begun.current) return;
        begun.current = true;
        // Without a name the server sends the first companion who is ready.
        void begin(sent && (sent.preferred || sent.id !== lead?.id) ? sent.id : '');
    });
    const onShown = journey?.onShown;
    useEffect(() => {
        if (shown.current || (!battle && starting)) return;
        shown.current = true;
        onShown?.();
    }, [battle, starting, onShown]);
    useEffect(() => {
        const bought = sealCount > packed.current;
        packed.current = sealCount;
        if (!bought || !battle || battleEnded) return;
        const request = ++asked.current;
        // Only a read: if the fight closed while the shop was open, asking to start would begin another.
        void readWildBattle(character.name, token).then((response) => {
            if (request !== asked.current) return;
            if ('error' in response) return setError('Your new seals are packed, but they are not showing here yet. They will appear after your next order.');
            setError('');
            setWild(response.wild);
            const owned = response.wild.seals.filter((seal) => seal.count > 0);
            setSelectedSeal((current) => owned.some((seal) => seal.id === current) ? current
                : owned.find((seal) => seal.id === 'beast-seal-worn')?.id ?? current);
        });
    }, [sealCount, battle, battleEnded, character.name, token]);

    async function leave() {
        if (busy || settled.current) return;
        setBusy(true); setError('');
        const result = await declineWildPetEncounter(character.name, token);
        setBusy(false);
        if (!result.ok) return setError(result.error ?? 'The encounter could not be left yet.');
        settled.current = true;
        onResolved('left');
    }

    async function submitTurn(commands: Parameters<typeof turnWildBattle>[2], expectedRound: number):
        Promise<ShowdownTurnResponse | { expired: true } | null> {
        if (captureStage !== 'idle') return null;
        asked.current++;
        const response = await turnWildBattle(character.name, token, commands, expectedRound);
        if ('error' in response) { setError(response.error); return null; }
        if (checkingSeal && (response.wild.failedAttempts ?? 0) > (wild?.failedAttempts ?? 0)) {
            attemptId.current = '';
            setCheckingSeal(false);
        }
        setWild(response.wild);
        setLatest(response.state);
        if (response.state.awaitingReserve) setOpen(false);
        setError('');
        return { ok: true, events: response.events ?? [], state: response.state };
    }

    async function attemptCapture() {
        if (!battleReady || !available?.available || busy || captureStage !== 'idle' || battleEnded) return;
        const stableId = attemptId.current || crypto.randomUUID();
        attemptId.current = stableId;
        asked.current++;
        const animationStartedAt = performance.now();
        playPetSfx('command', { gain: 0.8 });
        setBindingCinematic({
            playerId: latest ? fielded(latest.player)?.id ?? '' : '',
            enemyId: latest ? fielded(latest.enemy)?.id ?? '' : '',
            sealId: selectedSeal,
            startedAt: animationStartedAt,
            durationMs: CAPTURE_ANIMATION_MS,
        });
        setBusy(true); setError(''); setCaptureStage('binding');
        const response = await captureWildPet(character.name, token, selectedSeal, stableId);
        setBusy(false);
        if ('error' in response || !response.capture) {
            setCaptureStage('idle');
            setBindingCinematic(null);
            // A lost receipt may already have spent the chosen seal. Reuse the
            // same attempt and keep the item fixed until the server answers.
            if (onRoad && (!('error' in response) || response.uncertain)) {
                setCheckingSeal(true);
                return setError('');
            }
            if (onRoad) { attemptId.current = ''; setCheckingSeal(false); }
            return setError('error' in response ? response.error : 'The seal did not answer. Retry the same attempt.');
        }
        attemptId.current = '';
        setCheckingSeal(false);
        setWild(response.wild);
        setLatest(response.state);
        if (response.character) onVersionedCharacter(response.character, response._saveVersion);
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
        if (settled.current || captureStage !== 'idle') return;
        setBusy(true);
        setRunning({ pending: true, error: null });
        const response = await forfeitWildBattle(character.name, token);
        setBusy(false);
        setRunning({ pending: false, error: 'error' in response ? response.error : null });
        if ('error' in response) {
            // The road's own Run prompt says why. It would only linger on the seal tray.
            if (!onRoad) setError(response.error);
            return;
        }
        settled.current = true;
        onResolved('ended');
    }

    function finish(outcome: Outcome, destination?: 'roster' | 'sanctuary' | null) {
        if (settled.current) return;
        settled.current = true;
        onResolved(outcome, destination);
    }

    if (starting && !battle) return <div className="pact-wild-arrival" role="status">
        {cardArt && <img alt="" src={cardArt}/>}
        <strong>{pet.name}</strong>
        <span>{journey?.place && journey.place + ' · '}Preparing the encounter…</span>
        {sent?.health !== undefined && journey?.fresh !== false && <div>{sent.name + healthNote(sent.health)}</div>}
    </div>;
    if (!battle || !latest || !wild) return (
        <section ref={intro} className={onRoad ? "wild-binding-intro"
            : "wild-binding-intro card cinematic-card pet-battle-theme pet-battle-lobby"} aria-label="Wild companion encounter">
            <div className="wild-binding-intro-art">
                <span className="wild-binding-intro-crest" aria-hidden="true">✦</span>
                {cardArt && <img src={cardArt} alt={pet.name} />}
                <span className="wild-binding-intro-art-label">WILD COMPANION</span>
            </div>
            <div className="wild-binding-intro-copy">
                <p className="wild-binding-eyebrow">{journey ? 'Wild · ' + (pet.element ? pet.element + ' · ' : '') + pet.rarity : 'WILD COMPANION ENCOUNTER'}</p>
                <h2>{pet.name}</h2>
                <p className="wild-binding-intro-lead">{journey
                    ? 'Lower HP and Resolve to improve your chances. Use a Beast Seal before HP reaches zero.'
                    : 'A wild ' + pet.rarity + ' companion blocks the trail. Face it and wear it down, then commit a Beast Seal before its HP reaches zero. The weaker it is, the better a seal holds.'}</p>
                {pet.trait && wildTraitHint(pet.trait) && <p className="wild-binding-intro-trait"><span>FIELD CLUE · {pet.trait}</span>{wildTraitHint(pet.trait)}</p>}
                {choices.length > 0 ? <>
                    <label htmlFor="wild-binding-companion">Your companion</label>
                    <select id="wild-binding-companion" value={chosenPetId} data-gamepad-horizontal-select={journey ? 'true' : undefined}
                        onChange={(event) => setSelectedPetId(event.target.value)}>
                        {choices.map((companion) => <option key={companion.id} value={companion.id}
                            disabled={!!travelers?.find(row=>row.id===companion.id)?.disabled}>{companion.name} · Lv {companion.level}{healthNote(travelers?.find(row=>row.id===companion.id)?.health)}{journey && companion.element && ' · ' + companion.element}</option>)}
                    </select>
                    {choice && lead && chosenPetId === first && traveler && <p>{(choice === 'replaced' ? lead.name + ' is hurt, so ' + traveler.name + ' goes first.' : traveler.name + ' is hurt.') + ' You can choose someone else.'}</p>}
                    {unavailable ? <p role="status">{unavailable}</p> :
                        traveler && <WildTrainingPreview forecast={traveler.forecast} element={traveler.element} opponent={pet.element}/>}
                </> : <p className="wild-binding-loaner-note">The Guild will lend you a fox for this first fight. The pet you bind becomes your own companion.</p>}
                {journey && <div className="pact-encounter-pack">
                    <img src="/ui/icon-96/supply.webp" alt="" width="36" height="36"/>
                    <strong>{journey.sealCount ? journey.sealCount + (journey.sealCount === 1 ? ' Beast Seal' : ' Beast Seals') : 'No Beast Seals in your bag'}</strong>
                    <button disabled={busy} type="button" data-first-command={!journey.sealCount || undefined} onClick={journey.shop}>Buy seals</button>
                </div>}
                {error && <p className="wild-binding-error" role="alert">{error}</p>}
                <div className="wild-binding-intro-actions">
                    <button type="button" className="wild-binding-primary" data-first-command={journey?.sealCount || undefined} onClick={() => void begin()} disabled={busy || !!unavailable}>
                        {busy ? 'Preparing battle…' : 'Face the wild pet'}
                    </button>
                    <button type="button" onClick={() => void leave()} disabled={busy}>Leave the trail</button>
                </div>
            </div>
        </section>
    );

    const captureResolved = captureStage === 'success' || captureStage === 'failed';
    const seals = onRoad ? wild.seals.filter(seal => seal.count > 0) : wild.seals;
    const needsChoice = onRoad && seals.length > 0 && !available?.count;
    const training = journey && wild.training ? journey.renderTraining(wild.training) : null;
    const joinLevel = journey && wild.training?.wildLevel;
    const beforeOrders = onRoad && latest.round === 0 && !checkingSeal && captureStage === 'idle';
    const choosingSeal = onRoad && sealsShown && open && !battleEnded && captureStage === 'idle';
    const overlay = <aside ref={pack} data-pact-seals={onRoad || undefined} data-gamepad-panel={choosingSeal ? 'open' : undefined}
        role={choosingSeal ? 'dialog' : undefined} aria-modal={choosingSeal || undefined} aria-label={choosingSeal ? 'Choose a Beast Seal' : undefined}
        onClick={event => { if (choosingSeal && event.target === event.currentTarget) setOpen(false); }}
        className={`wild-binding-overlay pet-battle-theme${open ? ' is-open' : ''}${captureStage !== 'idle' ? ` is-${captureStage}` : ''}${arenaAvailable && bindingCinematic ? ' has-arena-cinematic' : ''}`}
        onKeyDown={(event) => {
            if (onRoad && open && captureStage === 'idle' && event.key === 'Tab') {
                event.preventDefault(); event.stopPropagation();
                const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')];
                const at = options.indexOf(document.activeElement as HTMLButtonElement);
                options[(at + (event.shiftKey ? -1 : 1) + options.length) % options.length]?.focus();
                return;
            }
            if (captureStage === 'idle' && open && event.key === 'Escape') {
                event.preventDefault(); event.stopPropagation();
                event.currentTarget.querySelector<HTMLButtonElement>('.wild-binding-toggle')?.focus();
                setOpen(false); return;
            }
            if (captureStage === 'idle') return;
            if (onRoad && captureResolved && !event.ctrlKey && !event.altKey && !event.metaKey
                && ['z','e'].includes(event.key.toLowerCase())) {
                event.preventDefault();
                const focused = document.activeElement;
                if (!event.repeat) (focused instanceof HTMLElement && focused.matches('.wild-binding-result summary') ? focused
                    : resultRef.current?.querySelector('button'))?.click();
            }
            if (event.key === 'Tab') {
                event.preventDefault();
                // New arts open for details, so they take their turn too.
                const stops = [...resultRef.current?.querySelectorAll<HTMLElement>('summary, button') ?? []];
                const at = stops.indexOf(document.activeElement as HTMLElement);
                (stops[at < 0 ? stops.length - 1 : (at + (event.shiftKey ? -1 : 1) + stops.length) % stops.length] ?? resultRef.current)?.focus();
            }
            event.stopPropagation();
        }}>
        {!captureResolved && <button type="button" className="wild-binding-toggle" data-journey-seals={onRoad && captureStage === 'idle' || undefined}
            title={onRoad?'Beast Seals · B':undefined} onClick={() => setOpen((value) => !value)}
            aria-expanded={open} aria-controls="wild-binding-panel">
            <img src={onRoad ? '/ui/icon-96/supply.webp' : '/items/beast-seal-reinforced.webp'} alt="" />
            <span>{open ? 'Hide seals' : bestChance > 0 ? `Bind · best ${bestChance}%` : 'Bind · no seal'}</span>
        </button>}
        {/* The capture reply spends the seal, so this panel would read "No seal" behind the result. */}
        {open && !captureResolved && <div id="wild-binding-panel" className="wild-binding-panel">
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
                    : !onRoad ? 'Your first binding is guaranteed. Select the gifted Reinforced Seal, then activate it.'
                    : available?.available ? 'Your first binding is guaranteed. Use the selected ' + available.name + ' to make your pact.'
                    : wild.seals.some(seal => seal.available) ? 'Your first binding is guaranteed. Choose a seal from your bag to make your pact.'
                    : beforeOrders ? 'Your bag is empty. You can buy a seal now, before you give your first order.'
                    : 'Your bag is empty. You can finish this battle and buy a seal before your next encounter.'}</p>
                <button type="button" onClick={() => setTutorialStep((step) => step + 1)}>Continue</button>
            </div>}
            <div className="wild-binding-seal-heading"><span>{seals.length ? 'CHOOSE A BEAST SEAL' : 'NO BEAST SEALS'}</span>
                <small>{onRoad ? seals.reduce((count, seal) => count + seal.count, 0) : wild.seals.filter((seal) => seal.count > 0).length} IN PACK</small>
            </div>
            <div className="wild-binding-seals" role="group" aria-label="Beast seals">
                {seals.map((seal) => <button key={seal.id} type="button"
                    className={`wild-binding-seal${selectedSeal === seal.id ? ' selected' : ''}`}
                    onClick={() => setSelectedSeal(seal.id)}
                    disabled={checkingSeal || busy || battleEnded || captureStage !== 'idle'}
                    aria-pressed={selectedSeal === seal.id}>
                    <img src={`/items/${seal.id}.webp`} alt="" />
                    <span><b>{seal.name.replace(' Beast Seal', '')}</b><small>{seal.chance}% to bind · ×{seal.power} strength</small></span>
                    <em>{seal.count > 0 ? `×${seal.count}` : '—'}</em>
                    {!seal.available && seal.count < 1 && <i>EMPTY</i>}
                </button>)}
            </div>
            {beforeOrders && <div className="pact-encounter-pack">
                <span>The road shop is open until your first order.</span>
                <button type="button" className="wild-binding-primary wild-binding-shop" disabled={busy} onClick={journey?.shop}>Buy seals</button>
            </div>}
            {seals.length ? <div className="wild-binding-action-dock">
                {checkingSeal && <p className="wild-binding-error" role="alert">No receipt yet for {available?.name}. Retry the same attempt to check the result.</p>}
                <div className={`wild-binding-readiness${battleReady && available?.available ? ' is-ready' : ''}`} role="status">
                    <span>{!battleReady ? 'BATTLE IN MOTION' : available?.available ? 'SEAL READY' : available?.count ? 'CANNOT BIND' : needsChoice ? 'CHOOSE A SEAL' : 'NO SEAL IN PACK'}</span>
                    <strong>{!battleReady ? 'Wait for your next command' : available?.available ? `${available.chance}% · ${available.opportunity}` : available?.count ? 'The pet can no longer be bound' : 'Select an owned seal'}</strong>
                </div>
                <button type="button" className="wild-binding-primary wild-binding-capture"
                    disabled={!battleReady || !available?.available || busy || battleEnded || captureStage !== 'idle' || (wild.tutorial && tutorialStep < 2)}
                    onClick={() => void attemptCapture()}>
                    {!needsChoice && <img src={`/items/${selectedSeal}.webp`} alt="" />}
                    <span>{busy ? 'Activating seal…' : checkingSeal ? 'Retry same binding' : available?.available ? `Bind with ${available.name}` : available?.count ? 'Cannot bind' : needsChoice ? 'Choose a seal above' : 'No seal available'}</span>
                </button>
            </div> : null}
            <p className="wild-binding-footnote">{seals.length ? 'The seal is spent on activation. If the bind fails, the fight continues.' : beforeOrders ? 'You can refill your bag now, or after this battle.' : 'Finish this battle, then visit the Road shop to refill your bag.'}</p>
            {error && <p className="wild-binding-error" role="alert">{error}</p>}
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
                : captureStage === 'success' ? <><span className="wild-binding-result-kicker">NEW COMPANION</span><h2>Bond formed</h2>
                    <strong className="wild-binding-reward-name">{capturedPet?.name ?? wild.name}</strong>
                    <p>Joined your {captureDestination === 'sanctuary' ? 'Sanctuary' : 'companions'}.
                        {joinLevel && <> {latest.enemy[0].level > joinLevel
                            ? 'Joins at Lv ' + joinLevel + ', your route’s limit' : 'Journey Lv ' + joinLevel} · Lv 1 back home</>}
                    </p>
                    <div className="wild-binding-reward-tags">
                        <span className="wild-binding-reward-rarity">{wild.rarity}</span>
                        {capturedPet?.trait && <span className="wild-binding-reward-trait">TRAIT · {capturedPet.trait}</span>}
                    </div>
                    {training}
                    <button type="button" className="wild-binding-primary"
                        style={wild.training?.team ? { position: 'sticky', bottom: 0, zIndex: 7, flex: 'none' } : undefined}
                        onClick={() => finish('captured', captureDestination)}>Continue</button></>
                    : <><h2>The seal fractured</h2><p>{wild.name} broke free. The fight continues.</p>
                        <button type="button" className="wild-binding-primary" onClick={() => {
                            if (onRoad) setOpen(false);
                            setBindingCinematic(null);
                            setCaptureStage('idle');
                        }}>Keep fighting</button></>}
        </div>}
    </aside>;

    return <>
        <PetShowdownBattle
            initialState={battle}
            land={land}
            wildBinding={bindingCinematic}
            onRenderMode={setArenaAvailable}
            onCommandReady={commandReady}
            resumed={journey?.fresh === false && !unopened}
            entrance={entrance}
            exitCopy={onRoad ? RUN_COPY : undefined}
            forfeitStatus={onRoad ? running : undefined}
            inputLocked={choosingSeal || captureStage !== 'idle'}
            playerPets={battlePets}
            sharedImages={sharedImages}
            submitTurn={submitTurn}
            onForfeit={forfeit}
            onFinished={() => { setBattleReady(false); setBattleEnded(true); }}
            onExit={() => finish('ended')}
            onRematch={() => finish('ended')}
            hideRematch
            exitLabel="Return to the trail"
            victoryDetail={training}
            winPreview={journey && (wild.winPreviews || wild.winPreview)
                ? (id, reserve) => <JourneyWinPreview gain={wild.winPreviews ? wild.winPreviews[id] : reserve ? undefined : wild.winPreview} reserve={reserve}/>
                : undefined}
            resultTitle={(outcome) => journey
                ? outcome === 'win' ? 'Wild pet defeated' : 'Encounter lost'
                : outcome === 'win' ? 'WILD PET DEFEATED' : 'ENCOUNTER LOST'}
            resultNote={(outcome) => outcome === 'win'
                ? training ? 'The wild companion left the trail.' : 'The creature was defeated before it could be bound. The discovery is over.'
                : (onRoad && battle.player.length > 1 ? 'Your companions' : 'Your companion') + ' could not continue. The wild pet slipped away.'}
            eventLabel="Wild binding"
        />
        {!battleEnded && sealsShown && createPortal(overlay, document.body)}
    </>;
}
