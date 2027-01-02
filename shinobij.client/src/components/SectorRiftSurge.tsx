import { useEffect, useRef, useState } from 'react';
import type { Biome } from '../types/core';
import type { VersionedCharacterCommit } from '../types/character';
import { merchantWait } from '../lib/use-merchant-run';
import { surgeEndText, surgeMyPart, useRiftSurge } from '../lib/use-rift-surge';
import { acceptRift } from '../lib/rift-server';
import { riftBossPortrait } from '../lib/hollow-rifts';
import { hollowRiftById } from '../data/hollow-rifts';
import { sectorFloorLayout } from '../lib/sector-floor-layout';
import { SectorWanderer } from './SectorWanderer';
import { Modal } from './ui/Modal';
import { gameToast } from './GameToast';
import { firstTelling, useLandmark, useOpenClock } from './use-sector-mode';
import './sector-life.css';

/** The boss at the bottom of a rift, beside its line in the list. */
function BossPicture({ riftId }: { riftId: string }) {
    const rift = hollowRiftById(riftId);
    return rift && <img className="sector-life-picture" src={riftBossPortrait(rift)} alt="" width={72} height={72} />;
}

const REFUSED: Record<string, string> = {
    busy: 'Finish or abandon the rift you already carry first.',
    level: 'That rift is beyond you for now.',
    'daily-cap': "You have claimed today's rift rewards. You can close more after midnight UTC.",
    'surge-over': 'The mouth has already shut.',
    'surge-elsewhere': 'You have to be standing at the mouth to go in.',
};

/** Which part of the sector the rift opened in. A phone shows only the ground near the player, so "in this sector" is not enough. */
function riftPlace(sector: number): string {
    const site = sectorFloorLayout(sector)?.sites.rift;
    if (!site) return 'in';
    const part = [site.top < 40 ? 'north' : site.top > 60 ? 'south' : '', site.left < 40 ? 'west' : site.left > 60 ? 'east' : ''].filter(Boolean).join('-');
    return `in the ${part || 'middle'} of`;
}

/**
 * The open mouth of a rift surge on the sector board, and the choice of which
 * rift to go down into. Taking one marks it on this same board as any accepted
 * rift is, and the run itself is the game's own rift run.
 */
export function SectorRiftSurge({ sector, player, tile, biome, commit }: { sector: number; player: string; tile: number; biome: Biome; commit?: VersionedCharacterCommit }) {
    const { surge, at, refresh } = useRiftSurge(player);
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [clock, setClock] = useOpenClock(open);
    const busyRef = useRef(false);

    // Tell a player who had a part in it, once, how it ended.
    useEffect(() => {
        if (!surge || surge.status === 'open' || !firstTelling(surge.id)) return;
        if (surge.me.rifts > 0) gameToast(surgeEndText(surge), { kind: 'info', duration: 9000 });
    }, [surge]);

    const figure = surge?.status === 'open' && surge.sector === sector ? surge.id : '';
    const wanderer = useLandmark(sector, figure && `rift-surge-${figure}`, surge && surge.closed >= surge.needed * .75 ? 'rift-mouth-narrow' : surge && surge.closed >= surge.needed * .4 ? 'rift-mouth-closing' : 'rift-mouth', 'Rift Mouth', '#7c3aed', 'The rift mouth has opened in the middle of this sector.');
    if (!surge || !wanderer) return null;

    const take = (riftId: string, bossName: string) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        void acceptRift(player, riftId, true).then(async (reply) => {
            if (!reply.ok) { setNote(REFUSED[reply.reason ?? ''] ?? 'Nothing happened. Try again.'); return; }
            if (reply.character) commit?.(reply.character, reply._saveVersion);
            await refresh();
            setNote('');
            setOpen(false);
            gameToast(`The way down to ${bossName} is open ${riftPlace(sector)} this sector. Go in when you are ready.`, { kind: 'info', duration: 7000, board: true });
        }).finally(() => { busyRef.current = false; setBusy(false); });
    };

    return <>
        <SectorWanderer key={wanderer.id} wanderer={wanderer} sector={sector} playerIndex={tile} biome={biome} onEngage={() => { setNote(''); setClock(Date.now()); setOpen(true); void refresh(); }} />
        <Modal open={open} onClose={() => setOpen(false)} size="md" title="Rift surge">
            <div className="sector-life-dialog" data-surge-dialog={surge.carrying ? 'carrying' : 'open'}>
                <p className="sector-life-task" data-surge-closed>{surge.mouth} It is {surge.closed} of {surge.needed} closed, and it stands open for another {merchantWait(surge.leftMs - (clock - at))}.</p>
                {surge.carrying ? <p data-surge-carrying>You are already on a rift: {surge.carrying}. Finish it or abandon it before you take another.</p>
                    : surge.rifts.length === 0 ? <p>None of these rifts will let you in before level 12.</p> : <>
                        <p>Several rifts run down from here. Choose which one to close. Each ends in a boss, and you may take on its condition as you go in.</p>
                        <ul className="sector-life-help sector-life-pictured" aria-label="Rifts at the mouth">
                            {surge.rifts.map((rift) => <li key={rift.id} data-surge-rift={rift.id}>
                                <BossPicture riftId={rift.id} />
                                <strong>{rift.bossName}:</strong> {rift.floors} {rift.floors === 1 ? 'floor' : 'floors'}. Closes {rift.points}, or {rift.points + rift.conditionPoints} if you keep its condition. {rift.condition.name}: {rift.condition.rule}{' '}
                                <button type="button" disabled={busy} data-surge-take={rift.id} onClick={() => take(rift.id, rift.bossName)}>Take on {rift.bossName}</button>
                            </li>)}
                        </ul>
                        <p className="sector-life-help">Every rift pays its own report as usual and uses one of your Hollow Gate runs for the day. One closed here starts no wait for the next.</p>
                    </>}
                <p data-surge-mine>{surgeMyPart(surge)}</p>
                {note && <p role="status">{note}</p>}
            </div>
        </Modal>
    </>;
}
