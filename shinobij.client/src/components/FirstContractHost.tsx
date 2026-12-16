import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readFirstContract, firstContractReturnedLater, completedFirstContractRoutes, nextFirstContractRoute, type FirstContractRoute } from '../../../shared/first-contract';
import type { Character, VersionedCharacterCommit } from '../types/character';
import type { Screen } from '../types/core';
import type { ActiveTraining } from '../types/combat';
import { commitAcademyNarrativeAction, type AcademyNarrativeAction } from '../lib/academy-narrative-api';
import { FIRST_CONTRACT_COPY, FIRST_CONTRACT_OPEN, claimFirstContractOpen, firstContractPreparation, setFirstContractJournalOpen } from '../lib/first-contract';
import { openFirstContractActivity } from '../lib/first-contract-navigation';
import { academyVowDefinition } from '../lib/academy-narrative';
import { captureProductEvent } from '../lib/analytics';
import { Modal } from './ui/Modal';
import { useSharedNow } from '../lib/use-shared-now';
import { FirstContractRoutes } from './FirstContractRoutes';
import { firstContractNextGoal } from '../lib/first-contract-next-goal';
import { openGoal } from '../lib/activity-spine-navigation';
import './first-contract.css';

const SAFE_SCREENS: Screen[] = ['village', 'centralHub', 'logbook', 'missions', 'pets', 'profile', 'inventory', 'jutsuTraining', 'training', 'hospital', 'cafeteria'];

export function FirstContractHost({ character, screen, blocked, navigate, onVersionedCharacter, activeTraining }: {
    character: Character; screen: Screen; blocked: boolean; navigate: (screen: Screen) => void;
    onVersionedCharacter: VersionedCharacterCommit; activeTraining: ActiveTraining | null;
}) {
    const state = readFirstContract(character.firstContract);
    const completedRoutes = state ? completedFirstContractRoutes(state) : [];
    const nextRoute = state ? nextFirstContractRoute(state) : null;
    const now = useSharedNow();
    const [open, setOpen] = useState(false);
    const [choosing, setChoosing] = useState(false);
    const [dismissedCompletionKey, setDismissedCompletionKey] = useState<string | null>(null);
    const [basics, setBasics] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const openerRef = useRef<HTMLElement>(null);
    const errorRef = useRef<HTMLParagraphElement>(null);
    const actionLock = useRef(false);
    const mounted = useRef(true);
    const eventKeys = useRef(new Set<string>());
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const eligible = Boolean(state && character.onboardingStep === 'done' && !blocked);
    const allowed = eligible && (SAFE_SCREENS.includes(screen) || screen === 'worldMap');
    useEffect(() => {
        const show = () => {
            if (!claimFirstContractOpen() || !eligible) return;
            // Other non-combat screens keep their journal shortcut functional
            // without opening another overlay above their own specialized UI.
            if (!allowed) navigate('logbook');
            openerRef.current = document.activeElement as HTMLElement | null;
            setOpen(true); setChoosing(false);
        };
        window.addEventListener(FIRST_CONTRACT_OPEN, show);
        // The rail can be clicked before this lazy host mounts. Answer that click now.
        show();
        return () => window.removeEventListener(FIRST_CONTRACT_OPEN, show);
    }, [allowed, eligible, navigate]);
    const completionPromptKey = state?.completedAt && nextRoute ? `${state.completedAt}:${nextRoute}` : null;
    const completionPrompt = Boolean(completionPromptKey && dismissedCompletionKey !== completionPromptKey);
    const allRoutesComplete = completedRoutes.length === 3;
    const laterDay = Boolean(allRoutesComplete && state && firstContractReturnedLater(state, now) && !state.returnedAt);
    const suppressed = Boolean(state?.acknowledgedAt && !laterDay && !open && screen !== 'logbook');
    const modal = (open || completionPrompt) && allowed && !suppressed;
    useLayoutEffect(() => {
        if (!modal) return;
        setFirstContractJournalOpen(true);
        return () => { setFirstContractJournalOpen(false); };
    }, [modal]);
    useEffect(() => {
        if (error) errorRef.current?.focus();
    }, [error]);
    useEffect(() => {
        if (!allowed || !state) return;
        const milestone = state.completedAt ? 'activity-completed' : state.route ? 'route-active' : 'journal-offered';
        const key = `${state.offeredAt}:${milestone}`;
        if (eventKeys.current.has(key)) return;
        eventKeys.current.add(key);
        captureProductEvent('first_hour_milestone', { source: 'first-contract', stateCategory: milestone, mode: state.route ?? 'undecided' });
    }, [allowed, state]);
    if (!allowed || !state || suppressed) return null;
    const route = state.route;
    const copy = route ? FIRST_CONTRACT_COPY[route] : null;
    const complete = Boolean(state.completedAt);
    const nextGoal = firstContractNextGoal(character, Boolean(activeTraining && activeTraining.endsAt > now));
    const preparation = route ? firstContractPreparation(character, route) : null;
    const journalTitle = laterDay ? 'Welcome back to the road.' : complete && !allRoutesComplete ? 'The next assignment is ready.' : complete ? 'Your field path is complete.' : route && !choosing ? copy!.title : 'Your legend starts here.';
    const execute = async (action: AcademyNarrativeAction, destination?: Screen, activity?: FirstContractRoute, intent?: typeof nextGoal.intent) => {
        if (actionLock.current) return;
        actionLock.current = true; setBusy(true); setError('');
        try {
            const result = await commitAcademyNarrativeAction(character.name, action);
            if (!mounted.current) return;
            if (!onVersionedCharacter(result.character, result._saveVersion)) throw new Error('Your save changed while the journal was open. Please try again.');
            setChoosing(false);
            if (activity) { setOpen(false); openFirstContractActivity(result.character, activity, navigate); }
            // A goal can name a panel (the Awakening Stone on Central, the jutsu
            // tab on Profile): open it, or a journal read there just closes.
            else if (destination) { setOpen(false); openGoal(navigate, destination, intent); }
        } catch (reason) {
            if (mounted.current) setError(reason instanceof Error ? reason.message : 'Your journal could not be saved. Try again.');
        } finally { actionLock.current = false; if (mounted.current) setBusy(false); }
    };
    const choose = (next: FirstContractRoute) => { void execute(next, undefined, next); };
    const closeJournal = () => { setOpen(false); if (completionPromptKey) setDismissedCompletionKey(completionPromptKey); };
    const go = () => {
        captureProductEvent('first_hour_milestone', { source: 'first-contract', stateCategory: 'activity-opened', mode: route ?? 'undecided' });
        setOpen(false); openFirstContractActivity(character, route!, navigate);
    };
    const trainingNote = activeTraining
        ? activeTraining.endsAt <= now ? 'Your stat-training timer has finished. Check the Training Grounds to collect it.' : 'Your stat training is running. Check the Training Grounds when its timer finishes.'
        : 'Before you leave, start a stat-training timer. It keeps running while you are away.';
    const content = <>
        <header className="fc-journal-hero">
            <div className="fc-journal-art" aria-hidden="true" />
            <div className="fc-hero-copy">
                <p className="fc-eyebrow">{laterDay ? 'The next chapter' : complete ? 'Field journal · Entry 01' : 'First Contract · Beyond the Academy'}</p>
                <h2>{journalTitle}</h2>
            </div>
        </header>
        <div className="fc-journal-body">
            {laterDay ? <>
                <p>Your first assignment is behind you. Decide what you want to improve today.</p><p className="fc-note">{trainingNote}</p>
                <p><strong>Next goal: {nextGoal.title}</strong><br />{nextGoal.detail}</p>
                <div className="fc-actions"><button className="fc-primary" disabled={busy} onClick={() => { void execute('contract-return', nextGoal.screen, nextGoal.screen === 'missions' ? 'combat' : undefined, nextGoal.intent); }}>{nextGoal.action}</button><button className="fc-secondary" disabled={busy} onClick={() => { void execute('contract-return', nextGoal.screen === 'training' ? 'missions' : 'training', nextGoal.screen === 'training' ? 'combat' : undefined); }}>{nextGoal.screen === 'training' ? 'Take a mission' : 'Check your training'}</button></div>
            </> : complete && !allRoutesComplete ? <>
                <p className="fc-success"><span aria-hidden="true">✓</span> Step {completedRoutes.length} of 3 complete: {copy?.title}.</p>
                <FirstContractRoutes onChoose={choose} busy={busy} hasCompanion={character.pets.length > 0} completedRoutes={completedRoutes} />
            </> : complete ? <>
                <p className="fc-success"><span aria-hidden="true">✓</span> {copy?.success}</p>
                {state.evidence?.sector && <p>Field record: Sector {state.evidence.sector}.</p>}
                {character.academyVow && <blockquote>“{academyVowDefinition(character.academyVow).quote}”<cite>Your answer to Shiranui</cite></blockquote>}
                <p className="fc-note">{trainingNote}</p>
                <p><strong>Next goal: {nextGoal.title}</strong><br />{nextGoal.detail}</p>
                <div className="fc-actions"><button className="fc-primary" disabled={busy} onClick={() => { void execute('contract-acknowledge', nextGoal.screen, nextGoal.screen === 'missions' ? 'combat' : undefined, nextGoal.intent); }}>{nextGoal.action}</button><button className="fc-secondary" disabled={busy} onClick={() => { void execute('contract-acknowledge', undefined, route ?? 'combat'); }}>{copy?.next ?? 'Take another assignment'}</button></div>
            </> : !route || choosing ? <>
                <p className="fc-intro">Complete each assignment to unlock the next. Your Logbook tracks your progress.</p>
                <FirstContractRoutes onChoose={choose} busy={busy} hasCompanion={character.pets.length > 0} selected={route} completedRoutes={completedRoutes} />
            </> : <>
                <p>{copy!.line}</p><p className="fc-note">{preparation?.detail ?? copy!.why}</p>
                {route === 'combat' && <p className="fc-footnote">Mission Hall → Combat → E-Rank Drill. After winning, return to claim the reward.</p>}
                <div className="fc-actions"><button className="fc-primary" disabled={busy} onClick={go}>{preparation?.label ?? copy!.action}</button></div>
            </>}
            {<div className="fc-basics"><button type="button" className="fc-text-button" aria-expanded={basics} onClick={() => { setBasics(!basics); if (!basics) captureProductEvent('first_hour_milestone', { source: 'first-contract', stateCategory: 'basics-opened' }); }}>Two-minute refresher <span aria-hidden="true">{basics ? '−' : '+'}</span></button>
                {basics && <ol><li><strong>Prepare.</strong> Equip learned jutsu in Profile and starter gear in Inventory. Spend unused stat points in Profile.</li><li><strong>Fight.</strong> Move into range, spend AP on attacks or jutsu, and Wait to pass the turn. Watch chakra and cooldowns.</li><li><strong>Collect.</strong> A mission win may leave a reward to claim in Mission Hall. Recover at the Noodle Den; a knockout sends you to the Hospital.</li><li><strong>Grow.</strong> Start stat training before logging out. Your Logbook points to the next goal.</li></ol>}
            </div>}
            {busy && <p role="status">Saving your journal…</p>}{error && <p ref={errorRef} tabIndex={-1} className="fc-error" role="alert">{error}</p>}
        </div>
    </>;
    return <>
        {screen !== 'worldMap' && <section className="fc-ribbon" aria-label="First Contract">
            <span className="fc-ribbon-mark" aria-hidden="true">01</span><div><span className="fc-eyebrow">{laterDay ? 'Welcome back' : complete ? 'Assignment complete' : 'Your first contract'}</span><strong>{complete ? 'A new entry in your field journal' : copy?.title ?? 'Your field assignments'}</strong></div>
            <button type="button" onClick={(event) => { openerRef.current = event.currentTarget; setOpen(true); }}>{laterDay ? 'Continue' : complete ? 'Read your entry' : route ? 'View assignment' : 'View assignments'} <span aria-hidden="true">↗</span></button>
        </section>}
        <Modal open={modal} onClose={closeJournal} ariaLabel="First Contract field journal" bare
            disableBackdropClose backdropClassName="fc-backdrop" className="fc-journal" returnFocusRef={openerRef}>
            <button className="fc-close" type="button" aria-label="Close field journal" onClick={closeJournal}>×</button>
            <div className="fc-journal-scroll">{content}</div>
        </Modal>
    </>;
}
