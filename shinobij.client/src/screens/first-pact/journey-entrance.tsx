import { useState } from 'react';
import type { JourneySite } from '../../../../shared/first-pact-journey-world';
import type { ShowdownPetView } from '../../../../shared/pet-showdown-contract';
import { worldStandingFigureUrl } from '../../../../shared/world-standing-figure';
import { journeyFigure } from './journey-figures';
import { talkFace, type JourneyScene } from './journey-talk';

/** Who opened a fight, for the entrance card and the closing line. Plain text and image addresses:
 * the battle screen is shared with other modes and must not import anything from the road. */
export interface JourneyEntrance {
    name: string;
    /** A story portrait. It wins over `figure`. */
    portrait?: string;
    /** A standing world figure, drawn small. */
    figure?: string;
    /** The opening line, already in quotes. Missing when the talk box has just spoken it. */
    line?: string;
    /** Who comes out, one sentence each: the other side, then the player's. */
    calls: string[];
    /** The closing line for each outcome. */
    result?: Partial<Record<'win' | 'loss', string>>;
}

export type EntranceKind = 'trainer' | 'habitat' | 'wild';
type Fighters = Record<'player' | 'enemy', readonly Pick<ShowdownPetView, 'name' | 'benched' | 'ko'>[]>;

const together = (names: string[]) => names.length < 2 ? names.join('')
    : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);

/** Names the pets that are standing on the field. `name` is the trainer's; for a wild animal it is its
 * full title, such as "Elder Frost Hare". */
export function entranceCalls(state: Fighters, name: string, kind: EntranceKind = 'trainer'): string[] {
    const [theirs, ours] = [state.enemy, state.player]
        .map(side => together(side.filter(pet => !pet.benched && !pet.ko).map(pet => pet.name)));
    const calls: string[] = [];
    if (kind === 'wild') {
        const rare = /^(Elder|Chromatic) /.test(name);
        calls.push((rare ? (name.startsWith('E') ? 'An ' : 'A ') : 'A wild ') + name + ' appears!');
    } else if (theirs) calls.push(kind === 'habitat' ? theirs + ' steps up for the bout.'
        : name + (name.includes(' and ') ? ' send out ' : ' sends out ') + theirs + '.');
    if (ours) calls.push('Go, ' + ours + '!');
    return calls;
}

/** Some lines are stored with their quotes and some without. Both come out with one pair. */
export function entranceLine(text: string): string {
    const said = text.trim();
    const bare = said.startsWith('“') && said.indexOf('”') === said.length - 1 ? said.slice(1, -1) : said;
    return '“' + bare + '”';
}

/** How long the card stays: long enough to read the line, and never a long wait. */
export const entranceMs = (line = '') => Math.min(7000, Math.max(3200, 1400 + 45 * line.length));

/** Build the card. The pool turtle, a practice post and wild animals stand on the stage themselves, so they get no face. */
export function journeyEntrance({ state, name, kind = 'trainer', site, events = [], restored = false, line, spoken, result }: {
    state: Fighters;
    name: string;
    kind?: EntranceKind;
    /** Where the fight started. It supplies the world figure when the speaker has no portrait. */
    site?: JourneySite;
    /** The loaded scene book. */
    events?: Iterable<JourneyScene>;
    /** The road's shrine is restored, so its keeper is no longer hollow. */
    restored?: boolean;
    /** The opening line. Narration, as at a habitat bout, is left without quotes. */
    line?: string;
    /** The talk box has just said it. */
    spoken?: boolean;
    result?: Partial<Record<'win' | 'loss', string>>;
}): JourneyEntrance {
    const quote = (text: string) => kind === 'trainer' ? entranceLine(text) : text.trim();
    const scenes = [...events];
    // A crew is met through the person who leads it.
    const portrait = kind === 'trainer'
        ? talkFace(name, scenes, restored) ?? talkFace(name.split(' and ')[0], scenes, restored) : undefined;
    const figure = kind === 'trainer' && !portrait && site ? journeyFigure(site) : undefined;
    return {
        name, calls: entranceCalls(state, name, kind),
        ...(portrait && { portrait }), ...(figure && { figure: worldStandingFigureUrl(figure) }),
        ...(line?.trim() && !spoken && { line: quote(line) }),
        ...(result && { result: {
            ...(result.win && { win: quote(result.win) }), ...(result.loss && { loss: quote(result.loss) }),
        } }),
    };
}

/** The speaker, standing behind the talk box. A missing picture leaves no gap. */
export function JourneyFace({ src }: { src: string }) {
    const [missing, setMissing] = useState(false);
    if (missing) return null;
    return <span className="pact-face" data-figure={src.startsWith('/world-figures/') || undefined}>
        <img src={src} alt="" decoding="async" onError={() => setMissing(true)}/>
    </span>;
}
