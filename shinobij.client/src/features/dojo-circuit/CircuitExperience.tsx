import { useEffect, useRef, useState } from 'react';
import type { Character } from '../../types/character';
import { CIRCUIT_DISCIPLINES, circuitPhase, circuitFeatured, type CircuitDiscipline, type CircuitResponse } from '../../../../shared/dojo-circuit';
import { cardGameLockStatus } from '../../lib/chronicle-lock';
import { CircuitMark } from './CircuitMark';
import { circuitPlayer } from './client';
import { CircuitBoard, CircuitHonours } from './CircuitBoard';
import { DISCIPLINES, PHASE_LABELS, circuitTime, eventDate, villageTone } from './presentation';
import hero from '../../assets/dojo-circuit/dojo-hero.webp';
import heroMobile from '../../assets/dojo-circuit/dojo-hero-mobile.webp';
import './dojo-circuit.css';

// Match the painted trial cards to their crop. Wide paintings must cover
// the full card height even when the desktop grid gives them a narrow column.
const trialArt: Record<CircuitDiscipline, string> = {
    combat: `/ui/menu-v1/room-battle-arena.webp 960w, ${DISCIPLINES.combat.art} 1600w`,
    cards: `/ui/menu-v1/circuit-cards.webp 448w, ${DISCIPLINES.cards.art} 600w`,
    pets: `/ui/menu-v1/duel.webp 600w, ${DISCIPLINES.pets.art} 1024w`,
};

type Props = {
    character: Pick<Character, 'name' | 'village' | 'level' | 'starterCardsClaimed' | 'pets'>;
    data: CircuitResponse | null; busy?: boolean; error?: string; archive?: boolean; preview?: boolean;
    onBack: () => void; onAction: (action: string, discipline?: CircuitDiscipline) => void;
    onLaunch: (discipline: CircuitDiscipline) => void; onRefresh: () => void; onHistory: (id: string) => void;
};
export function CircuitExperience(props: Props) {
    // An archive is a separate view, with its own tab and briefing state.
    return <CircuitExperienceContent key={`${props.archive ? 'archive' : 'current'}:${props.data?.event?.id ?? ''}`} {...props} />;
}
function CircuitExperienceContent({ character, data, busy = false, error = '', archive = false, preview = false, onBack, onAction, onLaunch, onRefresh, onHistory }: Props) {
    const [tab, setTab] = useState<'trials' | 'board' | 'honours'>(archive ? 'honours' : 'trials');
    const [brief, setBrief] = useState<CircuitDiscipline | null>(null);
    const circuitRoot = useRef<HTMLElement>(null);
    const serverNow = data?.serverNow;
    const [clock, setClock] = useState(() => ({ serverNow, now: serverNow ?? Date.now() }));
    // New responses are reflected immediately; only timer callbacks update state.
    const now = clock.serverNow === serverNow ? clock.now : serverNow ?? clock.now;
    useEffect(() => {
        if (serverNow == null) return;
        const receivedAt = Date.now();
        const tick = setInterval(() => setClock({ serverNow, now: (serverNow ?? receivedAt) + Date.now() - receivedAt }), 10_000);
        return () => clearInterval(tick);
    }, [serverNow]);
    useEffect(() => {
        if (!brief || document.documentElement.dataset.gamepadConnected !== 'true') return;
        const frame = requestAnimationFrame(() => {
            const action = circuitRoot.current?.querySelector<HTMLButtonElement>('#dc-brief .dc-brief-actions button:not(:disabled)');
            action?.focus({ preventScroll: true });
            action?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        });
        return () => cancelAnimationFrame(frame);
    }, [brief]);
    const event = data?.event ? { ...data.event, featured: circuitFeatured(data.event, now) } : null;
    const phase = circuitPhase(archive || !!data?.enabled, event, now);
    const mine = circuitPlayer(event, character.name);
    const seals = mine?.seals ?? [];
    const active = phase === 'live' && !archive;
    const finished = phase === 'results';
    const lockedReason = (d: CircuitDiscipline) => d === 'cards' && cardGameLockStatus(character).locked ? cardGameLockStatus(character).body : d === 'pets' && !character.pets.length ? 'Adopt a companion before entering this discipline.' : '';
    const act = (action: string, discipline?: CircuitDiscipline) => { if (!preview) onAction(action, discipline); };
    const target = phase === 'upcoming' ? event?.startsAt : event?.endsAt;
    return <section ref={circuitRoot} className="dojo-circuit" data-village-tone={villageTone(character.village)} aria-label="Dojo Circuit">
        <div className="dc-topline"><button className="dc-back" onClick={onBack}><span aria-hidden="true">←</span> {archive ? 'Current Circuit' : 'Return to village'}</button><span>{preview ? 'ADMIN PREVIEW · No activity recorded' : archive ? 'CIRCUIT ARCHIVE' : 'WORLD EVENT · ALL FOUR VILLAGES'}</span></div>
        <header className="dc-hero">
            <picture><source media="(max-width: 700px)" srcSet={heroMobile} /><img src={hero} alt="Dojo courtyard at dusk with four village pennants, a card table, and a carved companion guardian" fetchPriority="high" /></picture>
            <div className="dc-hero-shade" />
            <div className="dc-hero-content"><div className="dc-brand"><CircuitMark /><span>THE FOUR VILLAGES PRESENT</span></div><h1>Dojo <em>Circuit</em></h1><p>Win a spar, a card duel and a pet battle<br />to earn the three Circuit seals.</p>
                <div className="dc-hero-actions">{!data ? null : active && !mine ? <button className="dc-primary" disabled={busy || preview} onClick={() => act('join')}>{busy ? 'Joining…' : 'Join the Circuit'} <span aria-hidden="true">↗</span></button> : <button className="dc-primary" onClick={() => { setTab(finished ? 'honours' : 'trials'); document.getElementById('dc-content')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }}>{finished ? 'View the honours' : mine ? 'Your Circuit passport' : 'Explore the disciplines'} <span aria-hidden="true">↓</span></button>}<span className="dc-hero-note">Open to players from every village.</span></div>
            </div>
            <div className="dc-event-strip"><span className={`dc-live-dot ${active ? 'live' : ''}`} /><strong>{data ? PHASE_LABELS[phase] : error ? 'Event board unavailable' : 'Opening the event board…'}</strong><span className="dc-event-name">{event?.name ?? (data ? 'No Circuit scheduled' : '')}</span>{target && !finished && phase !== 'offline' ? <span className="dc-timer">{phase === 'upcoming' ? 'Begins in' : 'Closes in'} <b>{circuitTime(target, now)}</b></span> : <span className="dc-timer">{event ? `${event.entrants.length} participants` : 'Open to every village'}</span>}</div>
        </header>
        {error && <div className="dc-alert" role="alert"><span>{error}</span><button onClick={onRefresh} disabled={busy}>Retry</button></div>}
        {data?.message && <div className="dc-announcement" role="status">{data.message}</div>}
        {!data && !error && <div className="dc-loading" role="status" aria-busy="true"><CircuitMark /><p>Unrolling the Circuit record…</p><div /><div /><div /></div>}
        {data && <>
            <nav className="dc-tabs" aria-label="Circuit pages">{([['trials', 'The disciplines'], ['board', 'World board'], ['honours', 'Honours & history']] as const).map(([id, label]) => <button key={id} aria-current={tab === id ? 'page' : undefined} className={tab === id ? 'active' : ''} onClick={() => { setTab(id); setBrief(null); }}>{label}{id === 'board' && event ? <span>{event.entrants.length}</span> : null}</button>)}</nav>
            <div id="dc-content" className="dc-content">
                {tab === 'trials' && <>
                    {(phase === 'offline' || phase === 'unscheduled' || phase === 'upcoming') && <section className="dc-state-note"><CircuitMark /><div><h2>{phase === 'upcoming' ? 'The Circuit opens soon.' : phase === 'offline' ? 'The dojo is closed.' : 'No Circuit is scheduled yet.'}</h2><p>{phase === 'upcoming' && event ? `The Circuit opens ${eventDate(event.startsAt)}. You can read the disciplines before it starts.` : phase === 'offline' ? 'The host has closed entry for now. Earned seals and past honours remain in the record.' : 'The host has not scheduled the next Circuit yet. You can explore its disciplines and visit the archive.'}</p></div></section>}
                    {finished && <section className="dc-state-note"><CircuitMark /><div><h2>This Circuit has ended.</h2><p>The trials have closed. Visit Honours & history to see the finishers and the champion, once named.</p></div><button className="dc-secondary" onClick={() => setTab('honours')}>View honours</button></section>}
                    <div className="dc-section-heading"><div><span className="dc-eyebrow">The disciplines</span><h2>Earn one seal in each discipline.</h2></div><span className="dc-section-note">Complete them in any order</span></div>
                    <div className="dc-trial-grid">
                        {CIRCUIT_DISCIPLINES.map((d, index) => {
                            const def = DISCIPLINES[d];
                            const earned = seals.some(s => s.discipline === d);
                            const selected = data.attempt?.discipline === d;
                            return <button key={d} className={`dc-trial-card ${earned ? 'is-earned' : ''} ${brief === d ? 'is-selected' : ''}`}
                                onClick={() => setBrief(d)} aria-expanded={brief === d} aria-controls={brief === d ? "dc-brief" : undefined}>
                                <img src={def.art} srcSet={trialArt[d]} alt="" loading="lazy"
                                    sizes={d === 'cards' ? '(max-width: 650px) 90vw, 440px' : '(max-width: 650px) max(392px, 90vw), 590px'}
                                    onError={e => e.currentTarget.removeAttribute('srcset')} />
                                <span className="dc-trial-shade" />
                                <span className="dc-trial-top">
                                    <span>0{index + 1}</span>
                                    <span className="dc-tag">{earned ? 'Seal earned' : selected ? 'Trial in progress' : event?.featured === d ? 'Featured discipline' : def.seal.replace('Seal of ', '')}</span>
                                </span>
                                <span className="dc-trial-text">
                                    <CircuitMark discipline={d} />
                                    <span className="dc-eyebrow">{def.eyebrow}</span>
                                    <strong>{def.title}</strong>
                                    <span>{def.description}</span>
                                    <span className="dc-trial-link">{earned ? 'View your seal' : 'View the trial'} <span aria-hidden="true">↗</span></span>
                                </span>
                            </button>;
                        })}
                    </div>
                    {brief && <section className="dc-brief dc-panel" id="dc-brief" aria-label={`${DISCIPLINES[brief].title} briefing`}><CircuitMark discipline={brief} /><div><span className="dc-eyebrow">Your trial briefing</span><h2>{DISCIPLINES[brief].seal}</h2><p>{DISCIPLINES[brief].detail}</p><strong>{DISCIPLINES[brief].objective}</strong>{lockedReason(brief) && <p className="dc-requirement">{lockedReason(brief)}</p>}</div><div className="dc-brief-actions"><button className="dc-primary" disabled={!active || busy || preview || !!lockedReason(brief) || seals.some(s => s.discipline === brief) || (!!data.attempt && data.attempt.discipline !== brief)} onClick={() => mine ? onLaunch(brief) : act('join')}>{seals.some(s => s.discipline === brief) ? 'Seal earned' : !mine ? 'Join to participate' : data.attempt?.discipline === brief ? 'Resume trial' : 'Enter this trial'} <span aria-hidden="true">↗</span></button><button className="dc-text-button" onClick={() => setBrief(null)}>Close briefing</button></div></section>}
                    <div className="dc-lower-grid">
                        <section className="dc-passport dc-panel"><div className="dc-section-heading"><div><span className="dc-eyebrow">Your Circuit passport</span><h2>{mine ? character.name : 'Not joined yet'}</h2></div><span className="dc-passport-count">{seals.length}<small> / 3 seals</small></span></div><div className="dc-passport-seals">{CIRCUIT_DISCIPLINES.map(d => <div key={d} className={seals.some(s => s.discipline === d) ? 'earned' : ''}><CircuitMark discipline={d} /><strong>{DISCIPLINES[d].seal.replace('Seal of ', '')}</strong><small>{seals.some(s => s.discipline === d) ? 'Recorded' : 'Not earned yet'}</small></div>)}</div>
                            {data.attempt && active ? <div className="dc-check-in">
                                <p><strong>{DISCIPLINES[data.attempt.discipline].title}</strong> {data.attempt.discipline === 'combat'
                                    ? 'is in progress. Your seal is recorded automatically when the verified fight settles.'
                                    : data.attempt.verifiedVictory ? 'victory verified. Record your seal before the Circuit closes.'
                                        : 'is in progress. Return after your victory to have the scribe record your seal.'}</p>
                                <div>
                                    {data.attempt.discipline === 'combat'
                                        ? <button className="dc-primary" disabled={busy || preview} onClick={onRefresh}>Refresh passport</button>
                                        : <button className="dc-primary" disabled={busy || preview} onClick={() => act('check')}>Record my victory</button>}
                                    <button className="dc-text-button" disabled={busy || preview} onClick={() => act('leaveTrial')}>Leave trial</button>
                                </div>
                            </div> : <p className="dc-muted">{seals.length === 3 ? 'Your three-seal honour is recorded. Check the world board to see who finishes next.' : 'Earn one seal per discipline. Your passport stays with this Circuit, across visits and villages.'}</p>}
                        </section>
                        <aside className="dc-panel dc-how"><span className="dc-eyebrow">How it works</span><h2>Open to all four villages.</h2><p>Join from your own village. Every seal joins the same world record.</p><ol><li><span>01</span><div><strong>Enter the Circuit</strong><p>Choose a discipline and read its briefing.</p></div></li><li><span>02</span><div><strong>Earn your three seals</strong><p>Play on your schedule. Each discipline counts once.</p></div></li><li><span>03</span><div><strong>Join the archive</strong><p>All finishers receive a place in the event archive.</p></div></li></ol></aside>
                    </div>
                    <details className="dc-rules"><summary>Event rules & rewards</summary><p>Each Circuit runs for the period shown above. Join and begin a trial before playing; earlier victories do not count. Combat seals are recorded automatically from verified new spars. Card AI and companion seals require a new win followed by a check-in before closing. Qualifying player card duels record automatically; see the card briefing for eligibility. Normal mode costs and unlocks apply. You may leave an unfinished trial and choose another, but leaving discards that trial’s pending credit.</p><p>Rewards are event honours: an individual seal for each discipline, the three-seal finisher distinction, and an optional host-selected champion from eligible finishers after closing. These are kept in the Circuit archive. Each new seal also pays a small ryo purse by time in the winning fight. No Circuit rating is awarded. If the host turns the event off, recorded seals remain but unfinished trials must be started again when it reopens. The closing time continues while the event is off.</p></details>
                </>}
                {tab === 'board' && (event ? <CircuitBoard event={event} playerName={character.name} /> : <div className="dc-panel dc-empty"><CircuitMark /><h2>No Circuit is scheduled.</h2><p>A shared participant board will open when the host schedules the next Circuit.</p></div>)}
                {tab === 'honours' && <CircuitHonours event={event} history={data.history.filter(h => h.id !== event?.id)} onHistory={onHistory} />}
            </div>
            <footer className="dc-footer"><CircuitMark /><span>DOJO CIRCUIT</span><span>Stormveil · Ashen Leaf · Frostfang · Moonshadow</span><button className="dc-text-button" onClick={onRefresh}>Refresh board</button></footer>
        </>}
    </section>;
}
