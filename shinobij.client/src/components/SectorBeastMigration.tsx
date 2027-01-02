import { useMemo, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { Pet } from '../types/pet';
import type { Wanderer } from '../../../shared/wanderer-roster';
import {
    MIGRATION_ALARM_BOLT, MIGRATION_KINDS, MIGRATION_MOVES, MIGRATION_MOVE_NAMES, MIGRATION_NOTES, MIGRATION_OPENING_TEXT, MIGRATION_SIGN_TEXT, MIGRATION_TEMPERS, migrationBeatText,
    type MigrationKind, type MigrationView,
} from '../../../shared/beast-migration';
import { isWalkableTile } from '../../../shared/sector-walk-mask';
import { merchantClock, merchantWait } from '../lib/use-merchant-run';
import { petSpeciesTemplate, petWorldArt } from '../lib/road-beast';
import { startWildPetEncounter } from '../lib/wild-pet-encounter-api';
import { migrationLastText, useBeastMigration, type MigrationActInput, type MigrationReply } from '../lib/use-beast-migration';
import { roadPose, useTracedRoads } from '../lib/road-travel';
import type { LoiterPosition } from '../lib/wanderer-loiter';
import { SectorWanderer } from './SectorWanderer';
import { Modal } from './ui/Modal';
import { useLandmarkNote, useOpenClock } from './use-sector-mode';
import { landmarkTile } from '../../../shared/sector-landmark';
import './sector-life.css';

const KIND_NAME: Record<MigrationKind, string> = { straggler: 'straggler', grown: 'grown beast', leader: 'herd leader' };
const KIND_SCALE: Record<MigrationKind, number> = { straggler: .85, grown: 1, leader: 1.25 };
const TROUBLE = 'Nothing happened. Try again.';
/** The leader walks in front, the grown beast and the straggler a little apart behind it. */
const HERD: Record<MigrationKind, { side: number; behind: number }> = { leader: { side: 0, behind: 0 }, grown: { side: -.6, behind: 1.1 }, straggler: { side: .6, behind: 2 } };
const HERD_SPEED = .6;
/** Where each beast was last drawn, and when. One the player goes after stands still there, and walks back to the herd if it is let go. */
const lastSeen = new Map<string, LoiterPosition & { t: number }>();

/** Three tiles near where travellers arrive, a little apart, one for each beast of the herd. */
function herdTiles(sector: number): number[] {
    const home = landmarkTile(sector);
    const gap = (a: number, b: number) => Math.max(Math.abs(a % 12 - b % 12), Math.abs(Math.floor(a / 12) - Math.floor(b / 12)));
    const inner = (tile: number) => tile % 12 > 0 && tile % 12 < 11 && tile > 11 && tile < 132;
    const open = Array.from({ length: 144 }, (_, tile) => tile).filter((tile) => inner(tile) && isWalkableTile(sector, tile)).sort((a, b) => gap(a, home) - gap(b, home) || a - b);
    const picked = [home];
    for (const apart of [3, 2, 1]) for (const tile of open) if (picked.length < MIGRATION_KINDS.length && picked.every((other) => gap(other, tile) >= apart)) picked.push(tile);
    return picked;
}

const ALARM_WORDS = [[25, 'calm'], [50, 'uneasy'], [75, 'restless'], [MIGRATION_ALARM_BOLT, 'about to bolt']] as const;
const alarmWord = (alarm: number) => ALARM_WORDS.find(([most]) => alarm <= most)?.[1] ?? 'about to bolt';
const paces = (count: number) => count === 0 ? 'right beside it' : `${count} ${count === 1 ? 'pace' : 'paces'} from it`;

/** The beasts of the herd this player can go up to in this sector. One they are after stands alone. */
function beastsHere(migration: MigrationView, sector: number): Array<{ id: string; kind: MigrationKind; species: string; name: string }> {
    const { stalk, thrown } = migration;
    if (stalk?.status === 'stalking') return stalk.sector === sector ? [{ id: `${migration.id}-stalk-${stalk.no}`, kind: stalk.kind, species: stalk.beast.species, name: stalk.beast.name }] : [];
    if (thrown?.open) return thrown.sector === sector ? [{ id: thrown.requestId, kind: 'grown', species: thrown.beast.species, name: thrown.beast.name }] : [];
    if (migration.status !== 'walking' || migration.sector !== sector) return [];
    return migration.beasts.filter((beast) => !beast.gone).map((beast) => ({ id: `${migration.id}-${migration.stop}-${beast.kind}`, kind: beast.kind, species: beast.species, name: beast.name }));
}

/**
 * The Beast migration in the herd's sector: its beasts on the board, and behind
 * them the pick, the stalk and the throw. The rules and every refusal are the
 * server's (api/world/_beast-migration.ts); this draws what the server sent and
 * sends what the player chose. The capture that follows a throw is the ordinary
 * wild pet encounter, opened by the world map through `onWildEncounter`.
 */
export function SectorBeastMigration({ sector, player, tile, biome, sharedImages, onWildEncounter }: {
    sector: number; player: string; tile: number; biome: Biome; sharedImages?: Record<string, string>; onWildEncounter?: (token: string, pet: Pet) => void;
}) {
    const { migration, at, act, refresh } = useBeastMigration(player);
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useOpenClock(open);
    const busyRef = useRef(false);


    const shown = migration ? JSON.stringify(beastsHere(migration, sector)) : '[]';
    const beasts = useMemo((): Wanderer[] => {
        const list = JSON.parse(shown) as ReturnType<typeof beastsHere>;
        if (!list.length) return [];
        const tiles = herdTiles(sector);
        return list.map((beast) => {
            const home = tiles[MIGRATION_KINDS.indexOf(beast.kind)] ?? tiles[0]!, species = petSpeciesTemplate(beast.species);
            return { id: `beast-migration-${beast.id}`, level: 1, greeting: '', tellTint: '#8a7a4a', homeTile: home, waypoints: [home], movement: 'stationary', verb: 'watch',
                archetype: 'beast', avatarKey: 'beast', name: `${beast.name}, ${KIND_NAME[beast.kind]}`,
                ...(species ? { roadBeastArt: { ...petWorldArt(species, sharedImages), scale: KIND_SCALE[beast.kind] } } : {}) };
        });
    }, [shown, sector, sharedImages]);
    useLandmarkNote(beasts.length && migration?.status === 'walking' ? `${sector}:${migration.id}-${migration.stop}` : '', 'The herd is on the road through this sector.');
    const roads = useTracedRoads(beasts.length > 0);
    if (!migration || (!beasts.length && !open)) return null;
    const onRoad = migration.status === 'walking' && migration.sector === sector && migration.stalk?.status !== 'stalking' && !migration.thrown?.open;
    const poseOf = (id: string) => {
        const seen = `${sector}:${beastsHere(migration, sector).find((entry) => id.endsWith(entry.id))?.species}`;
        const beast = onRoad && roads ? migration.beasts.find((entry) => id.endsWith(`-${entry.kind}`)) : undefined;
        // One the player is after stands still, listening, where it was.
        if (!beast || !roads) return lastSeen.has(seen) ? () => {
            const spot = { ...lastSeen.get(seen)!, walking: false, t: Date.now() };
            lastSeen.set(seen, spot);
            return spot;
        } : undefined;
        const pose = roadPose(roads, { key: `${migration.id}:${migration.stop}:${beast.kind}`, sector, previous: migration.previous, next: migration.next, hereMs: migration.hereMs, leavesInMs: migration.leavesInMs, at, speed: HERD_SPEED, ...HERD[beast.kind] });
        return () => {
            const due = pose(), last = lastSeen.get(seen), t = Date.now(), late = last ? t - last.t : Infinity;
            const col = due.col - (last?.col ?? 0), row = due.row - (last?.row ?? 0), far = Math.hypot(col, row), step = late / 1000 * HERD_SPEED * 2.5;
            const spot: LoiterPosition & { t: number } = last && late < 1500 && far > step
                ? { col: last.col + col / far * step, row: last.row + row / far * step, walking: true, facing: col < 0 ? -1 : 1, t } : { ...due, t };
            lastSeen.set(seen, spot);
            return spot;
        };
    };

    const picture = (id: string) => {
        const species = petSpeciesTemplate(id), src = species && petWorldArt(species, sharedImages).pose;
        return src ? <img className="sector-life-picture" src={src} alt="" width={72} height={72} /> : null;
    };
    const { me, stalk, thrown } = migration;
    const elapsed = Math.max(0, clock - at);
    const stalking = stalk?.status === 'stalking' ? stalk : null;
    const waiting = !stalking && thrown?.open ? thrown : null;
    const last = migrationLastText(migration);

    const run = async (work: () => Promise<string>) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        try { setNote(await work()); } finally { busyRef.current = false; setBusy(false); }
    };
    /** Send one action. A refusal is shown with the state it was refused on, so the player sees why. */
    const ask = async (action: string, input: MigrationActInput): Promise<MigrationReply> => {
        const reply = await act(action, input);
        if (!reply.ok) await refresh();
        return reply;
    };
    const send = (action: string, input: MigrationActInput = {}) => run(async () => {
        const reply = await ask(action, input);
        return reply.ok ? '' : reply.error ?? TROUBLE;
    });
    /** Meet the beast that was thrown at. A retry of the same throw meets the same beast. */
    const face = async (target: NonNullable<MigrationView['thrown']>): Promise<string> => {
        const found = await startWildPetEncounter(player, target.sector, target.requestId);
        if (found.kind === 'hit') {
            setOpen(false);
            onWildEncounter?.(found.token, found.pet);
            return '';
        }
        await refresh();
        return found.kind === 'blocked' ? found.error : `The ${target.beast.name} has already gone.`;
    };
    const throwNow = (beat: number) => run(async () => {
        const reply = await ask('throw', { beat });
        const next = reply.migration?.thrown;
        return !reply.ok ? reply.error ?? TROUBLE : next?.open ? face(next) : '';
    });

    const lastBeat = stalking?.history[stalking.history.length - 1];
    const notes = <details className="sector-life-help" data-migration-notes>
        <summary>What trackers say about a beast's temper</summary>
        <ul>{MIGRATION_TEMPERS.map((temper) => <li key={temper}>{MIGRATION_NOTES[temper]}</li>)}</ul>
        <p>The right answer settles it and brings you closer. A fair one gains a pace and unsettles it. A wrong one gains nothing and alarms it. How it takes each answer tells you which temper it has.</p>
    </details>;

    return <>
        {/* The herd is not drawn until its road is known, so it never appears somewhere else first. */}
        {(onRoad && !roads ? [] : beasts).map((beast) => <SectorWanderer key={beast.id} wanderer={beast} sector={sector} playerIndex={tile} biome={biome} pose={poseOf(beast.id)}
            onEngage={() => { setNote(''); setClock(Date.now()); setOpen(true); void refresh(); }} />)}
        <Modal open={open} onClose={() => setOpen(false)} size="md" title="Beast migration">
            <div className="sector-life-dialog" data-migration-dialog={stalking ? 'stalking' : waiting ? 'waiting' : 'herd'}>
                {stalking ? <>
                    <p className="sector-life-task" data-migration-sign={stalking.sign ?? ''}>{picture(stalking.beast.species)}You are {paces(stalking.distance)}. {stalking.sign ? MIGRATION_SIGN_TEXT[stalking.sign] : ''}</p>
                    {lastBeat && <p role="status" data-migration-last={lastBeat.grade}>{migrationBeatText(lastBeat)}</p>}
                    <p data-migration-state data-beat={stalking.beat} data-distance={stalking.distance} data-alarm={stalking.alarm}>
                        The {stalking.beast.name} is {alarmWord(stalking.alarm)}. Its alarm is {stalking.alarm}, and it bolts at {MIGRATION_ALARM_BOLT}. It will follow the herd after {stalking.beatsLeft} more {stalking.beatsLeft === 1 ? 'answer' : 'answers'}, or in {merchantClock(stalking.leftMs - elapsed)}.
                    </p>
                    {MIGRATION_MOVES.map((move) => <button key={move} type="button" disabled={busy || (move === 'bait' && stalking.baits <= 0)} data-migration-move={move}
                        onClick={() => void send('beat', { move, beat: stalking.beat })}>{MIGRATION_MOVE_NAMES[move]}{move === 'bait' ? ` (${stalking.baits} left)` : ''}</button>)}
                    <p data-migration-opening={stalking.opening ?? ''}>If you threw now: {stalking.opening ? MIGRATION_OPENING_TEXT[stalking.opening] : ''}</p>
                    <button type="button" disabled={busy} data-migration-throw onClick={() => void throwNow(stalking.beat)}>Throw now</button>{' '}
                    <button type="button" disabled={busy} data-migration-leave onClick={() => void send('leave')}>Let it go</button>
                    {stalking.history.length > 0 && <ol className="sector-life-help" aria-label="What it has done so far">
                        {stalking.history.map((beat, index) => <li key={index}>{MIGRATION_SIGN_TEXT[beat.sign]} {migrationBeatText(beat)}</li>)}
                    </ol>}
                    {notes}
                    {!stalking.here && <p role="status">You have to be standing in sector {stalking.sector} to go on with this stalk.</p>}
                </> : waiting ? <>
                    <p className="sector-life-task">{picture(waiting.beast.species)}You threw at the {waiting.beast.name}, and it is waiting for you.</p>
                    <button type="button" disabled={busy} data-migration-face onClick={() => void run(() => face(waiting))}>Face the {waiting.beast.name}</button>
                    {!waiting.met && <p className="sector-life-help">It will not wait longer than {merchantClock(waiting.leftMs - elapsed)}.</p>}
                </> : migration.status === 'walking' ? <>
                    <p className="sector-life-task">The herd is in sector {migration.sector} for about {merchantWait(Math.max(0, migration.leavesInMs - elapsed))}. {migration.next ? `It is heading for sector ${migration.next}.` : 'After that it leaves the wilds.'}</p>
                    {last && <p role="status" data-migration-result>{last}</p>}
                    <p>Pick a beast and stalk it. Watch what it does, answer it, and work out its temper from how it takes your answers. Throw when you think you are close enough. The closer and calmer the throw, the weaker the beast starts the fight to bind it.</p>
                    {migration.beasts.map((beast) => <div key={beast.kind} className="sector-life-beast" data-migration-beast={beast.kind}>
                        {picture(beast.species)}
                        <p><strong>{beast.name}</strong>, the {KIND_NAME[beast.kind]}. It is a {beast.rarity} pet, {beast.distance} paces off with its alarm at {beast.alarm}.</p>
                        <button type="button" disabled={busy || beast.gone || me.stalksLeft <= 0} onClick={() => void send('stalk', { kind: beast.kind })}>{beast.gone ? 'It will not let you near again' : `Stalk the ${beast.name}`}</button>
                    </div>)}
                    <p className="sector-life-help" data-migration-stalks>
                        {me.stalksLeft > 0 ? `You have ${me.stalksLeft} ${me.stalksLeft === 1 ? 'stalk' : 'stalks'} left on this migration, and each beast can be tried once.` : 'You have used every stalk on this migration.'}
                        {migration.wary > 0 && ' Beasts have been spooked, so the whole herd starts more alarmed for every player until it settles.'}
                        {' '}A beast that bolts makes the herd warier for everyone.
                    </p>
                    {me.seals <= 0 && <p role="status" data-migration-no-seals>You are carrying no Beast Seals. You can still stalk and fight, but you cannot bind a pet without one.</p>}
                    {notes}
                    {!me.here && <p role="status">You have to be standing in sector {migration.sector} to stalk a beast.</p>}
                </> : <p className="sector-life-task" data-migration-result>{last} The herd has left the wilds.</p>}
                {note && <p role="status" data-migration-note>{note}</p>}
            </div>
        </Modal>
    </>;
}
