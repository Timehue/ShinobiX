// What a person, sign or find on the road says, and what the traveler can answer.
// Nothing here acts: the screen maps each choice to the server call it already makes.
import type { FrontierTouch } from '../../../../shared/first-pact-requests';
import { requestReward } from '../../../../shared/first-pact-requests';

export type TalkChoiceId =
    | 'offer' | 'step' | 'find' | 'field-art' | 'supplies' | 'seals' | 'rest' | 'party'
    | 'errand' | 'enter' | 'note' | 'window' | 'watch' | 'bout' | 'approach'
    | 'drill' | 'topic' | 'more' | 'decline';
export interface TalkTopic {
    id: string; label: string;
    /** The answer, spoken in the same box. Without one the topic opens the talk sheet. */
    say?: string;
    /** After the answer: the label of the button that follows it up, such as a mark on the atlas. */
    follow?: string;
}
/** `topic` names the topic behind a `topic` choice. */
export interface TalkChoice { id: TalkChoiceId; label: string; topic?: string }
export interface TalkPlan {
    /** Each line starts on a page of its own. */
    lines: string[];
    note?: string;
    /** The note reports something already saved, so it is announced as a status. */
    recorded?: boolean;
    choices: TalkChoice[];
}

/** Plain facts about the site in front of the traveler. Leave out whatever does not apply right now. */
export interface TalkInput {
    /** Somebody who can answer, rather than a sign, a find or an animal. `!!journeyFigure(site)` on the road. */
    person: boolean;
    /** What the site says today. For a trainer, `encounterGreeting` or the line after the fight. */
    text?: string;
    /** `siteLockText`, only while the site is not available. It replaces the text and every ordinary choice. */
    lock?: string;
    /** Why the offer cannot be taken yet: a trainer's lock, no ready companion for an animal. */
    reason?: string;
    /** The answer of `frontierTouch`. */
    touch?: FrontierTouch;
    /** A way a field art can clear. `ready` when the party has a companion who knows it. */
    way?: { element: string; art: string; ready: boolean };
    /** The errand's own button text. */
    errand?: string;
    /** The door's own button text. */
    door?: string;
    /** `action` is missing once the visit is recorded. */
    fieldNote?: { action?: string; searches?: boolean };
    /** The window's own button text. */
    window?: string;
    animal?: { seen: boolean; watcher?: string; others?: boolean };
    /** The name of the animal resting in the grove clearing. */
    approach?: string;
    /** `label` starts a friendly bout, or Fen's first one. `invite` is said before the choices. */
    bout?: { label: string; invite?: string };
    /** Someone on the work side of a gate can ask a companion for help. */
    helper?: boolean;
    supplies?: boolean;
    /** The seal seller's pitch. */
    seals?: string;
    /** `offer` is missing at a practice post, which has nobody to make it. */
    drill?: { offer?: string; repeat?: boolean };
    refuge?: { more: boolean };
    topics?: readonly TalkTopic[];
}

export const DRILL_WARNING = 'You fight with your shinobi loadout. A defeat sends you to the hospital.';
const LATER: TalkChoice = { id: 'decline', label: 'Not right now' };

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Split a line into pages that fit the box, at the end of a sentence where possible.
 * Joining the pages with a space gives the line back. */
export function talkPages(text: string, fits: (part: string) => boolean): string[] {
    const pages: string[] = [];
    let page = '';
    const turn = () => { if (page) pages.push(page); page = ''; };
    for (const sentence of collapse(text).match(/\S.*?(?:[.!?…]+[”’"')\]]*(?=\s|$)|$)/g) ?? []) {
        const longer = page ? page + ' ' + sentence : sentence;
        if (fits(longer)) { page = longer; continue; }
        turn();
        if (fits(sentence)) { page = sentence; continue; }
        for (const word of sentence.split(' ')) {
            const next = page ? page + ' ' + word : word;
            if (page && !fits(next)) turn();
            page = page ? next : word;
        }
    }
    turn();
    return pages;
}

/** The page that holds a character of the whole text. It keeps the reader's place when the box changes size. */
export function pageAt(pages: string[], offset: number): number {
    let end = 0;
    for (const [index, page] of pages.entries()) {
        end += page.length + 1;
        if (offset < end) return index;
    }
    return Math.max(0, pages.length - 1);
}

/** The first thing the traveler can do here, and everything else that is on offer. */
function openings(input: TalkInput): TalkChoice[] {
    const { touch, way, fieldNote, animal } = input, open = !input.lock, found: TalkChoice[] = [];
    if (touch?.kind === 'step' && !touch.blocked || touch?.kind === 'offer' || touch?.kind === 'find')
        found.push({ id: touch.kind, label: touch.action });
    if (way?.ready) found.push({ id: 'field-art', label: 'Use ' + way.art });
    if (input.helper) found.push({ id: 'more', label: 'Ask a companion to help' });
    if (!open) return found;
    if (input.errand) found.push({ id: 'errand', label: input.errand });
    if (input.door) found.push({ id: 'enter', label: input.door });
    if (fieldNote?.action) found.push({ id: 'note', label: fieldNote.action });
    if (input.window) found.push({ id: 'window', label: input.window });
    if (animal && !animal.seen && animal.watcher) found.push({ id: 'watch', label: 'Watch with ' + animal.watcher });
    if (input.approach) found.push({ id: 'approach', label: 'Approach ' + input.approach });
    if (input.bout) found.push({ id: 'bout', label: input.bout.label });
    if (input.supplies) found.push({ id: 'supplies', label: 'Browse supplies' });
    if (input.seals) found.push({ id: 'seals', label: 'Browse Beast Seals' });
    if (input.drill) found.push({ id: 'drill', label: input.drill.repeat ? 'Repeat field drill' : 'Begin field drill' });
    return found;
}

/** What is said here and what can be answered. Never more than three choices, and never a way out first. */
export function talkPlan(input: TalkInput): TalkPlan {
    const { touch, way, person, lock, drill, animal } = input;
    const [forward, ...others] = openings(input);
    const extras: TalkChoice[] = others
        // Past the first choice a drill opens the sheet, so its warning is always read before it starts.
        .map(choice => choice.id === 'drill' ? { ...choice, id: 'more' } : choice);
    if (!lock) {
        if (animal && !animal.seen && animal.watcher && animal.others) extras.push({ id: 'more', label: 'Bring another companion' });
        if (input.fieldNote?.searches) extras.push({ id: 'more', label: 'Look closer' });
        for (const topic of input.topics ?? []) extras.push({ id: 'topic', label: topic.label, topic: topic.id });
    }

    const choices: TalkChoice[] = [];
    if (input.refuge && !lock) {
        choices.push({ id: 'rest', label: 'Rest here' }, { id: 'party', label: 'Change party' },
            input.refuge.more ? { id: 'more', label: 'Something else' } : LATER);
    } else {
        if (forward) choices.push(forward);
        const more = extras.length === 1 ? extras[0]
            : extras.length ? { id: 'more' as const, label: person ? 'Ask something else' : 'Look closer' } : undefined;
        // One sheet holds everything, so a forward choice that already opens it is enough.
        if (more && !(more.id === 'more' && forward?.id === 'more')) choices.push(more);
        if (choices.length) choices.push(forward ? LATER : { id: 'decline', label: person ? 'Goodbye' : 'Leave it' });
    }

    const asked = touch && touch.kind !== 'line';
    const lines = [asked ? touch.text : lock || touch?.text || input.text];
    if (touch?.kind === 'step') lines.push(touch.blocked);
    if (way && !way.ready) lines.push((/^[AEIOU]/.test(way.element) ? 'An ' : 'A ') + way.element + ' companion could clear this with ' + way.art + '.');
    lines.push(input.reason);
    if (!lock) {
        if (choices.some(choice => choice.id === 'bout')) lines.push(input.bout?.invite);
        if (choices.some(choice => choice.id === 'seals')) lines.push(input.seals);
        if (forward?.id === 'drill') lines.push(drill?.offer, DRILL_WARNING);
    }
    const said = lines.flatMap(line => line && collapse(line) || []);

    const recorded = lock ? undefined : animal?.seen ? 'Recorded in your wildlife journal'
        : input.fieldNote && !input.fieldNote.action ? 'Recorded in your field journal' : undefined;
    const note = touch?.kind === 'offer' ? 'Request · ' + touch.request.name + ' · ' + requestReward(touch.request) : recorded;
    return {
        lines: said.length ? said : ['The road continues here.'],
        ...(note && { note }), ...(note && note === recorded && { recorded: true }), choices,
    };
}

/** The answer to a topic, in the same box. A `topic` choice here is the follow-up itself. */
export function topicPlan(topic: TalkTopic & { say: string }): TalkPlan {
    return { lines: [collapse(topic.say)], choices: topic.follow
        ? [{ id: 'topic', label: topic.follow, topic: topic.id }, LATER] : [] };
}

/** The parts of a story scene a face can be found in. */
export type JourneyScene = { vnPages?: readonly { speaker?: string; rightImage?: string }[] };

/** The portrait a speaker has in the story. A keeper looks hollow until the shrine is restored. */
export function talkFace(name: string, events: Iterable<JourneyScene>, restored: boolean): string | undefined {
    let first: string | undefined;
    for (const scene of events) for (const page of scene.vnPages ?? []) {
        if (page.speaker !== name || !page.rightImage) continue;
        first ??= page.rightImage;
        if (page.rightImage.includes('-hollow') !== restored) return page.rightImage;
    }
    return first;
}
