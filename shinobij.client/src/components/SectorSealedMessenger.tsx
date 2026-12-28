import { useEffect, useMemo, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { PlayerRecord } from '../types/character';
import { useLiveSectorPlayers } from '../lib/presence-store';
import { playerSlug } from '../lib/utils';
import type { Wanderer } from '../../../shared/wanderer-roster';
import { MESSENGER_INFORMANT_NAME, messengerClueText, messengerMarksText, type MessengerCourierView, type MessengerView } from '../../../shared/sealed-messenger';
import { arrivalStandTile, travelArrivalTile } from '../../../shared/sector-links';
import { merchantClock, merchantPaidText } from '../lib/use-merchant-run';
import { messengerEnding, useSealedMessenger } from '../lib/use-sealed-messenger';
import { requestAiFight } from '../lib/ai-fight-request';
import { courierPost, roadPose, useTracedRoads } from '../lib/road-travel';
import { SectorWanderer } from './SectorWanderer';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { besideTile, fightSettled, firstTelling, useOpenClock, useAfterFight } from './use-sector-mode';
import './sector-life.css';

type Open = { kind: 'courier'; index: number } | { kind: 'informant' } | null;
const SILENT = 'Nothing happened. Try again.';
/** An ordinary walk, in tiles a second. */
const COURIER_SPEED = .8;
const actor = { level: 1, greeting: '', archetype: 'courier', avatarKey: 'courier', verb: 'watch', movement: 'stationary' } as const;

/** Where each actor of the event stands in this sector, by actor key. Two actors never share a tile. */
function standTiles(sector: number, couriers: ReadonlyArray<{ index: number; next: number | null }>, informant: boolean, post: boolean): Record<string, number> {
    const taken: number[] = [];
    const tiles: Record<string, number> = {};
    const place = (key: string, towards: number) => {
        let tile = arrivalStandTile(sector, travelArrivalTile(towards, sector) ?? 66);
        if (taken.includes(tile)) tile = besideTile(sector, tile, taken);
        taken.push(tile);
        tiles[key] = tile;
    };
    if (post) place('post', sector);
    // A courier waits where its next road leaves the sector, so both villages can see which way it is going. One that has arrived stands by the post.
    for (const courier of couriers) place(`c${courier.index}`, courier.next ?? sector);
    if (informant) place('informant', sector);
    return tiles;
}

/**
 * The sealed messenger in the sector the player stands in: the couriers who are
 * here, and the informant. The rules and every refusal are the server's
 * (api/world/_sealed-messenger.ts); this draws what the server says this player
 * may see and sends their choice.
 */
export function SectorSealedMessenger({ sector, player, tile, biome, level, onAttack }: {
    sector: number; player: string; tile: number; biome: Biome; level: number;
    /** The sector's ordinary attack on another player, for a raider sent against an escort. */
    onAttack?: (player: PlayerRecord) => void | Promise<void>;
}) {
    const messenger = useSealedMessenger(player);
    const players = useLiveSectorPlayers();
    const { run } = messenger;
    const [open, setOpen] = useState<Open>(null);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useOpenClock(open !== null);
    const busyRef = useRef(false);
    const live = run?.status === 'muster' || run?.status === 'running';

    useEffect(() => {
        if (!run || !run.side || live || run.status === 'stopped') return;
        // A player the event owes is told once the pay is in; one it owes nothing is told at once.
        if (run.paid === null && (run.me.vote !== null || run.me.wins > 0)) return;
        if (!firstTelling(run.id)) return;
        gameToast(messengerEnding(run, run.paid ? merchantPaidText(run.paid) : ''), { kind: 'info', duration: 9000 });
    }, [run, live]);
    useAfterFight('messenger', (back) => { void messenger.refresh().then(() => setOpen(back as Open)); });
    // Walking into a sector is a look around it: the server needs a moment to place the player there.
    const runId = live ? run?.id : undefined;
    const refresh = messenger.refresh;
    useEffect(() => {
        if (!runId) return;
        const timers = [600, 3000].map((delay) => window.setTimeout(() => { void refresh(); }, delay));
        return () => { for (const timer of timers) window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one look per sector walked into, not per render's `refresh`
    }, [runId, sector]);

    // What stands in this sector, as a stable key, so the figures are rebuilt only when it changes.
    const hereKey = live && run ? run.couriers.filter((courier) => courier.sector === sector && courier.status !== 'caught').map((courier) => `${courier.index}>${courier.next ?? ''}`).join(',') : '';
    const informantHere = !!run && live && run.informantSector === sector;
    const postHere = !!run && live && run.relay === sector;
    const wanderers = useMemo((): Array<{ wanderer: Wanderer; open: Open }> => {
        if (!runId) return [];
        const couriers = hereKey ? hereKey.split(',').map((entry) => { const [index, next] = entry.split('>'); return { index: Number(index), next: next ? Number(next) : null }; }) : [];
        const tiles = standTiles(sector, couriers, informantHere, postHere);
        const list: Array<{ wanderer: Wanderer; open: Open }> = couriers.map((courier) => ({
            open: { kind: 'courier', index: courier.index },
            wanderer: { ...actor, id: `messenger-${runId}-c${courier.index}`, name: ['First courier', 'Second courier', 'Third courier'][courier.index]!, figure: ['messenger-courier', 'messenger-courier-2', 'messenger-courier-3'][courier.index]!, tellTint: '#fbbf24', homeTile: tiles[`c${courier.index}`]!, waypoints: [tiles[`c${courier.index}`]!] },
        }));
        if (informantHere) list.push({
            open: { kind: 'informant' },
            wanderer: { ...actor, id: `messenger-${runId}-informant`, name: MESSENGER_INFORMANT_NAME, figure: 'messenger-informant', tellTint: '#94a3b8', homeTile: tiles.informant!, waypoints: [tiles.informant!] },
        });
        if (postHere) list.push({ open: null, wanderer: { ...actor, id: `messenger-${runId}-post`, name: 'Relay Post', figure: 'relay-post', tellTint: '#fbbf24', homeTile: tiles.post!, waypoints: [tiles.post!] } });
        return list;
    }, [runId, hereKey, informantHere, postHere, sector]);
    const roads = useTracedRoads(hereKey !== '');
    if (!run || !live || !wanderers.length) return null;
    // Couriers who share a road walk a little apart. Before they set out they stand along it, clear of the village gate.
    const poseOf = (target: Open) => {
        const courier = target?.kind === 'courier' ? run.couriers[target.index] : undefined;
        if (!courier || !roads || courier.status !== 'walking') return undefined;
        return roadPose(roads, { key: `${run.id}:${courier.index}:${courier.sector}`, sector, previous: courier.previous, next: courier.next, hereMs: courier.hereMs,
            leavesInMs: courier.hopInMs, at: messenger.at, speed: COURIER_SPEED, side: (courier.index - 1) * .35, behind: courier.index * 1.1, post: courier.previous === null ? courierPost(courier.index) : undefined });
    };

    const left = (ms: number) => merchantClock(ms - (clock - messenger.at));
    const send = (action: string, done: string, courier?: number) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        messenger.act(action, courier).then((reply) => setNote(reply.ok ? done : reply.error ?? SILENT))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };
    const fight = (sourceId: string, name: string, back: Open) => {
        setOpen(null);
        const started = requestAiFight({
            opponentId: sourceId, opponentLevel: level, opponentName: name, battleKind: 'world', returnScreen: 'worldMap', sector,
            worldEncounter: { kind: 'messenger', sourceId, sector }, onResolved: () => fightSettled('messenger', back),
        });
        if (!started) { setNote('The fight could not start. Try again.'); setOpen(back); }
    };
    // The server picks who answers: an escort (an ordinary attack on them) or the courier's guard (a world fight).
    const waylay = (courier: MessengerCourierView) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        messenger.act('waylay', courier.index).then(async (reply) => {
            const match = reply.match;
            if (!reply.ok) return setNote(reply.error ?? SILENT);
            if (!match) return setNote('Nobody was left to defend it. You caught the courier and opened its satchel.');
            if (match.kind === 'guard') return fight(match.sourceId, match.name, { kind: 'courier', index: courier.index });
            if (!onAttack) return setNote('The fight could not start. Try again.');
            setOpen(null);
            await onAttack(players.find((entry) => playerSlug(entry.name) === match.slug) ?? ({ name: match.name, village: match.village } as PlayerRecord));
        }).catch(() => setNote('The fight could not start. Try again.'))
            .finally(() => { busyRef.current = false; setBusy(false); });
    };

    const { me } = run;
    const muster = run.status === 'muster';
    const shown = open?.kind === 'courier' ? run.couriers[open.index] ?? null : null;
    const title = open?.kind === 'informant' ? MESSENGER_INFORMANT_NAME : shown?.name ?? 'Courier';

    return <>
        {/* A courier is not drawn until its road is known, so it never appears somewhere else first. */}
        {wanderers.filter((entry) => roads || entry.open?.kind !== 'courier').map((entry) => <SectorWanderer key={`${entry.wanderer.id}:${entry.wanderer.homeTile}`} wanderer={entry.wanderer} sector={sector} playerIndex={tile} biome={biome} pose={poseOf(entry.open)}
            onEngage={() => {
                if (!entry.open) return gameToast('The couriers are bound for this relay post.', { kind: 'info' });
                setNote(''); setClock(Date.now()); setOpen(entry.open); void messenger.refresh();
            }} />)}
        <Modal open={open !== null} onClose={() => setOpen(null)} size="sm" title={title}>
            {shown && <CourierSheet run={run} courier={shown} busy={busy} note={note} left={left}
                onVote={() => send('vote', `Your vote is for the ${shown.name.toLowerCase()}.`, shown.index)}
                onEscort={() => send('escort', `You are escorting the ${shown.name.toLowerCase()}. Raiders who waylay it may be sent against you.`, shown.index)}
                onLeave={() => send('leave', 'You have left your courier.')}
                onWaylay={() => waylay(shown)} />}
            {open?.kind === 'informant' && <div className="sector-life-dialog" data-messenger-dialog={run.side ?? 'none'} data-messenger-informant>
                {run.side !== 'raid' ? <p>He has nothing to say to you.</p> : muster ? <p>He knows nothing yet. Come back when the couriers have left the gate, in {left(run.musterInMs)}.</p> : <>
                    <p className="sector-life-task">He has seen the satchel that holds the real message of {run.defendVillage}.</p>
                    {me.clues.length > 0 && <p role="status" data-messenger-clues>He told you that {me.clues.map(messengerClueText).join(' and ')}.</p>}
                    {me.canAsk && <button type="button" disabled={busy} data-messenger-ask onClick={() => send('ask', 'He told you one mark of the real satchel.')}>Ask what he knows</button>}
                    {me.canBuy && <>
                        <p className="sector-life-help">One mark rules out one courier. A second mark names the real one. He sells it for Ryō, or gives it to anyone who beats his minder.</p>
                        <button type="button" disabled={busy} data-messenger-buy onClick={() => send('buy', 'You paid him and he told you a second mark.')}>Pay {me.clueCost.toLocaleString()} Ryō for a second mark</button>
                        {me.minder ? <button type="button" disabled={busy} data-messenger-minder onClick={() => fight(me.minder!.sourceId, me.minder!.name, { kind: 'informant' })}>Fight his minder for a second mark</button>
                            : <p className="sector-life-help">His minder has already beaten you. He will only take Ryō from you now.</p>}
                    </>}
                    {me.clues.length >= 2 && <p className="sector-life-help">He has told you all he knows. Stand beside a courier to see its satchel.</p>}
                    <p className="sector-life-help">What he tells you is true, and it is told to you alone.</p>
                </>}
                {note && <p role="status">{note}</p>}
            </div>}
        </Modal>
    </>;
}

/** One courier, as this player may see it, and what they can do beside it. */
function CourierSheet({ run, courier, busy, note, left, onVote, onEscort, onLeave, onWaylay }: {
    run: MessengerView; courier: MessengerCourierView; busy: boolean; note: string; left: (ms: number) => string;
    onVote: () => void; onEscort: () => void; onLeave: () => void; onWaylay: () => void;
}) {
    const { me } = run;
    const muster = run.status === 'muster';
    const walking = courier.status === 'walking';
    const mine = me.escort === courier.index;
    const guards = courier.npcGuards ?? 0, escorts = courier.escorts ?? 0;
    return <div className="sector-life-dialog" data-messenger-dialog={run.side ?? 'none'} data-messenger-courier={courier.index}>
        {courier.marks ? <p className="sector-life-task" data-messenger-marks>Its satchel has {messengerMarksText(courier.marks)}.</p>
            : <p className="sector-life-task">It is in sector {courier.sector}. Stand beside it to see its satchel.</p>}
        {!walking ? <p role="status">{courier.status === 'caught' ? 'This courier was caught and its satchel opened.' : 'This courier has reached the relay post.'}</p>
            : muster ? <p>The couriers leave the gate for the relay post in sector {run.relay} in {left(run.musterInMs)}.</p>
                : <p>{courier.halted ? `It is waiting for a fight to end, then leaves for sector ${courier.next}.` : `It leaves for sector ${courier.next} in ${left(courier.hopInMs)}.`}</p>}
        {walking && courier.escorts !== null && <p className="sector-life-help" data-messenger-guard>With it: {escorts} of {run.seats} escorts, and {guards} {guards === 1 ? 'guard' : 'guards'} of its own free.</p>}
        {courier.real !== null && <p role="status" data-messenger-real={courier.real ? 'real' : 'decoy'}>{courier.real ? 'This courier carries the real message.' : 'This courier is a decoy.'}</p>}

        {run.side === 'defend' && walking && <>
            {courier.route && <p className="sector-life-help" data-messenger-route>Its road runs through sectors {courier.route.join(', ')}.</p>}
            {muster && <>
                <p className="sector-life-help" data-messenger-votes>Votes for this courier: {courier.votes ?? 0}. When the couriers leave, the one with the most votes carries the real message.</p>
                <button type="button" aria-pressed={me.vote === courier.index} disabled={busy || me.vote === courier.index || !courier.here} data-messenger-vote onClick={onVote}>
                    {me.vote === courier.index ? 'You voted for this courier' : 'Vote for this courier'}</button>
            </>}
            {mine ? <>
                {me.matched && <p role="status">A raider has waylaid this courier and you were picked. The fight is starting.</p>}
                <p className="sector-life-help">You are escorting this courier. When it moves on, you walk with it to the next sector.</p>
                <button type="button" disabled={busy} data-messenger-leave onClick={onLeave}>Leave this courier</button>
            </> : <button type="button" disabled={busy || !courier.canEscort} data-messenger-escort onClick={onEscort}>
                {escorts >= run.seats ? 'This courier has all its escorts' : me.escort === null ? 'Escort this courier' : 'Escort this courier instead'}</button>}
            <p className="sector-life-help">A raider beside a courier sees its satchel and how many escorts it has, and may waylay only two couriers. Escorts sent with a decoy can mislead them, and leave the real courier with fewer.</p>
        </>}

        {run.side === 'raid' && walking && <>
            {courier.fitsClues !== null && <p role="status" data-messenger-fits={courier.fitsClues ? 'yes' : 'no'}>{courier.fitsClues ? 'This satchel fits what the informant told you.' : 'This satchel does not fit what the informant told you.'}</p>}
            {courier.out ? <p role="status">You were beaten here. You are out until this courier moves on.</p> : !muster && <>
                <button type="button" disabled={busy || !courier.canWaylay} data-messenger-waylay onClick={onWaylay}>Waylay this courier</button>
                <p className="sector-life-help" data-messenger-waylays>{me.waylaid.includes(courier.index) ? 'You have already waylaid this courier, so stopping it again costs you nothing.'
                    : me.waylaysLeft > 0 ? `You may waylay ${me.waylaysLeft} more ${me.waylaysLeft === 1 ? 'courier' : 'couriers'}. This one would be one of them.`
                        : 'You have waylaid two couriers and cannot stop another.'}</p>
                <p className="sector-life-help">An escort answers first, then the courier's own guard. Beat every defender and the satchel is opened. Lose and you are out until this courier moves on.</p>
            </>}
            {muster && <p className="sector-life-help">The couriers cannot be stopped at the gate. An informant will wait in sector {run.informantSector} once they leave.</p>}
            {run.stake && !muster && <p className="sector-life-help" data-messenger-stake>Each fight won pays {merchantPaidText(run.stake, 'resources')}, when the event ends{run.stake.bonus ? `, and catching the real courier pays ${merchantPaidText(run.stake.bonus)} more` : ''}. Wins so far: {me.wins}.</p>}
        </>}
        {run.side === 'defend' && run.stake && <p className="sector-life-help" data-messenger-stake>When the real message arrives, everyone who voted or escorted is paid {merchantPaidText(run.stake, 'resources')}, with a chance of a weapon medallion.</p>}
        {!run.side && <p>This event is between {run.defendVillage}, who send the message, and {run.raidVillage}, who try to stop it.</p>}

        {note && <p role="status">{note}</p>}
        {run.log.length > 0 && <ul className="sector-life-help">{run.log.slice(-4).map((line, index) => <li key={`${index}:${line}`}>{line}</li>)}</ul>}
    </div>;
}
