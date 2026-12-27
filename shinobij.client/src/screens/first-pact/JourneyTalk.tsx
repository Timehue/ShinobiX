import { useEffect, useEffectEvent, useId, useRef, useState, type KeyboardEvent } from 'react';
import { prefersReducedMotion } from '../../lib/device-tier';
import { playPetSfx } from '../../lib/pet-sfx';
import { advanceVnTypewriter, initialTextSpeed, vnTypingPace } from '../../lib/vn-typewriter';
import { JourneyFace } from './journey-entrance';
import { pageAt, talkPages, type TalkChoice, type TalkPlan } from './journey-talk';

type Props = {
    /** The site's name. It is the dialog's heading. */
    name: string;
    /** The area's name, in small type above it. */
    place: string;
    /** A story portrait (`talkFace`), a world figure (`figureImage`) or an animal's portrait. */
    face?: string;
    plan: TalkPlan;
    /** A choice was taken. `decline` is one of them and closes the talk. */
    choose(choice: TalkChoice): void;
    /** The last page was read and there was nothing to choose. For a trainer this starts the fight. */
    finish(): void;
    /** The close button. Escape, X and the B button arrive through the sheet's own `onDismiss`. */
    close(): void;
    /** Holds the choices while a request is out. The close button stays live. */
    busy: boolean;
    /** The atlas mark, for sites that can carry one. */
    mark?: { active: boolean; toggle(): void };
};

/** Presses this soon after a page is complete belong to the press that completed it. */
const SETTLE_MS = 240;
const STEPS: Record<string, number> = { ArrowUp: -1, ArrowLeft: -1, w: -1, a: -1, ArrowDown: 1, ArrowRight: 1, s: 1, d: 1 };

/**
 * The talk box. Render it as the only child of a `JourneySheet` of kind `say`.
 * New lines start again from the first page by themselves; no key is needed.
 */
export function JourneyTalk(props: Props) {
    return <Talk key={[props.place, props.name, ...props.plan.lines].join('|')} {...props}/>;
}

function Talk({ name, place, face, plan, choose, finish, close, busy, mark }: Props) {
    const textId = useId(), noteId = useId();
    const root = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null);
    // Fixed for this mount: other lines are another talk.
    const [lines] = useState(plan.lines);
    const [speed] = useState(initialTextSpeed);
    const [instant] = useState(() => speed === 'instant' || prefersReducedMotion());
    const [measured, setMeasured] = useState<string[]>();
    const pages = measured ?? lines;
    // Places in the whole talk, not in a page, so a rotated phone keeps the reader's place.
    const [place0, setPlace] = useState(0);
    const [written, setWritten] = useState({ key: 'talk', count: 0 });

    const index = pageAt(pages, place0), page = pages[index];
    const start = pages.slice(0, index).reduce((sum, each) => sum + each.length + 1, 0), end = start + page.length;
    const last = index === pages.length - 1;
    const count = !measured ? 0 : instant ? page.length : Math.min(page.length, Math.max(0, written.count - start));
    const complete = !!measured && count >= page.length;
    const pageKey = start + ':' + end;
    const [settledPage, settle] = useState('');
    const settled = complete && settledPage === pageKey;
    const choosing = settled && last && plan.choices.length > 0;
    // A run of quick presses can still be going when the answers appear. They are held until it pauses.
    const [readyPage, ready] = useState(''), [early, hurry] = useState(0);
    const held = readyPage !== pageKey;

    useEffect(() => {
        const element = box.current!;
        let live = true;
        const measure = () => {
            // The sheet yields to the sign-in window by closing, which leaves nothing to measure.
            if (!live || !element.clientWidth) return;
            const probe = document.createElement('p');
            probe.className = 'pact-say-words pact-say-probe';
            element.append(probe);
            const fits = (part: string) => { probe.textContent = part; return probe.scrollHeight <= probe.clientHeight + 1; };
            const next = lines.flatMap(line => talkPages(line, fits));
            probe.remove();
            setMeasured(now => now?.join('\n') === next.join('\n') ? now : next);
        };
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        void document.fonts?.ready.then(measure);
        return () => { live = false; observer.disconnect(); };
    }, [lines]);

    useEffect(() => {
        if (!measured || complete || instant) return;
        const { characters, interval } = vnTypingPace(speed);
        const timer = window.setInterval(() => setWritten(now =>
            advanceVnTypewriter(now, 'talk', Math.max(now.count, start) + characters, end)), interval);
        return () => window.clearInterval(timer);
    }, [measured, complete, instant, speed, start, end]);

    useEffect(() => {
        if (!complete) return;
        const timer = window.setTimeout(() => settle(pageKey), SETTLE_MS);
        return () => window.clearTimeout(timer);
    }, [complete, pageKey]);

    useEffect(() => {
        if (!choosing) return;
        const timer = window.setTimeout(() => ready(pageKey), SETTLE_MS);
        return () => window.clearTimeout(timer);
    }, [choosing, pageKey, early]);

    // A new page, or the choices, take the focus the old text had. The atlas and close buttons keep theirs.
    // A line too long for the box makes the paper scroll until it is split, and a browser may open the dialog
    // with its focus there. The paper takes no presses, so the text claims the focus once the pages are known.
    useEffect(() => {
        const held = document.activeElement;
        if (held && root.current?.contains(held) && held.matches('button:not(.pact-say-text)')) return;
        root.current?.querySelector<HTMLElement>('[data-pact-start]:enabled')?.focus({ preventScroll: true });
    }, [pageKey, choosing, busy, measured]);

    function press() {
        if (choosing || !measured) return;
        if (!complete) setWritten({ key: 'talk', count: end });
        else if (!settled) return;
        else if (!last) setPlace(end + 1);
        else if (!plan.choices.length && !busy) finish();
    }
    const pressAnywhere = useEffectEvent(press);
    useEffect(() => {
        const dialog = root.current?.closest('dialog');
        if (!dialog) return;
        // The map opens a talk as the finger lands. Letting go must not turn the first page.
        let landed = false;
        const land = () => { landed = true; };
        const guard = (event: MouseEvent) => {
            if (event.detail > 0 && !landed) { event.preventDefault(); event.stopImmediatePropagation(); }
            landed = false;
        };
        const control = (event: Event) => (event.target as Element).closest('button');
        // The road around the box reads on like the text does, and a tap there leaves the focus where it is.
        const hold = (event: Event) => { if (!control(event)) event.preventDefault(); };
        const tap = (event: Event) => { if (!control(event)) pressAnywhere(); };
        dialog.addEventListener('pointerdown', land, true);
        dialog.addEventListener('click', guard, true);
        dialog.addEventListener('mousedown', hold);
        dialog.addEventListener('click', tap);
        return () => {
            dialog.removeEventListener('pointerdown', land, true);
            dialog.removeEventListener('click', guard, true);
            dialog.removeEventListener('mousedown', hold);
            dialog.removeEventListener('click', tap);
        };
    }, []);

    function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        if (event.repeat && (key === 'Enter' || key === ' ')) event.preventDefault();
        if (!Object.hasOwn(STEPS, key)) return;
        // Arrows stay among the answers. One that wandered onto the atlas button would set a mark on the next press.
        event.preventDefault();
        event.stopPropagation();
        const answers = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-talk-choice]:enabled')];
        const at = answers.indexOf(document.activeElement as HTMLElement);
        const next = at < 0 ? event.currentTarget.querySelector<HTMLElement>('[data-pact-start]:enabled')
            : answers[(at + STEPS[key] + answers.length) % answers.length];
        if (!next || next === document.activeElement) return;
        next.focus();
        // Moving among the answers means they have been seen.
        if (at >= 0) ready(pageKey);
        playPetSfx('uiMove');
    }

    const words = <span className="pact-say-words">
        {page.slice(0, count)}<span className="pact-say-unwritten">{page.slice(count)}</span>
    </span>;
    return <div className="pact-say" ref={root} onKeyDown={onKeyDown}>
        {face && <JourneyFace key={face} src={face}/>}
        <div className="pact-say-paper">
            <header><small>{place}</small><h2>{name}</h2></header>
            <div className="pact-say-page" ref={box}>
                {choosing
                    ? <p className="pact-say-text" id={textId} data-last-page="true">{words}</p>
                    : <button type="button" key={start} className="pact-say-text" data-pact-start
                        data-last-page={last || undefined} onClick={press}>
                        {words}{settled && <span className="pact-say-next" aria-hidden="true">▾</span>}
                    </button>}
            </div>
            {settled && last && plan.note && <p className="pact-say-note" id={noteId} role={plan.recorded ? 'status' : 'note'}>{plan.note}</p>}
            {choosing && <div className="pact-say-choices" role="group" aria-label="Your answer" data-held={held || undefined}>
                {plan.choices.map((choice, i) => <button type="button" key={choice.id + (choice.topic ?? '')}
                    data-talk-choice={choice.id} data-pact-start={i ? undefined : true} disabled={busy}
                    aria-describedby={i ? undefined : textId + (plan.note ? ' ' + noteId : '')}
                    onClick={() => held ? hurry(early + 1) : choose(choice)}>{choice.label}</button>)}
            </div>}
        </div>
        {mark && <button type="button" className="pact-say-mark" aria-pressed={mark.active}
            aria-label={mark.active ? 'Remove atlas mark' : 'Mark in atlas'} onClick={mark.toggle}>
            <img src="/ui/icon-96/map.webp" width="28" height="28" alt=""/>
        </button>}
        <button type="button" className="journey-back" onClick={close}><span>Back to the road</span></button>
    </div>;
}
