import { useEffect, useRef, useState } from 'react';
import { CATACOMBS_HEAL_HP_PER_CHAKRA, type CatacombsHealPercent, type CatacombsHealPreview } from '../../../../shared/catacombs-professions';
import { fetchCatacombsHeal, type CatacombsRunView } from '../../lib/catacombs-api';

type Tile = { roomId?: number | null };
type Treat = (offer: CatacombsHealPreview, percent: CatacombsHealPercent) => Promise<void>;
const number = (v: number) => v.toLocaleString();

/** Keep a single action on the floor. Opening the panel pauses the route and
 * asks for current, sealed values only for the person the Healer selected. */
export function CatacombsHeal({ player, run, mySlug, floor, x, y, width, tiles, maxHp, onOpen, onHeal }: {
    player: string; run: CatacombsRunView; mySlug: string; floor: number; x: number; y: number; width: number;
    tiles: readonly Tile[]; maxHp: number; onOpen: () => void; onHeal: Treat;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const opener = useRef<HTMLButtonElement>(null);
    const [selected, select] = useState('');
    const [pending, setPending] = useState(false);
    const room = tiles[y * width + x]?.roomId;
    const patients = run.members.flatMap(mate => {
        const self = mate.slug === mySlug;
        const hp = self ? run.you?.hp : mate.hp;
        if (mate.left || hp == null || (self && hp >= maxHp)) return [];
        const near = mate.floor === floor && ((room != null && room >= 0 && tiles[mate.y * width + mate.x]?.roomId === room)
            || Math.abs(mate.x - x) + Math.abs(mate.y - y) <= 1);
        return self || near ? [{ slug: mate.slug, name: self ? 'Yourself' : mate.displayName, hp }] : [];
    });
    const patient = patients.find(p => p.slug === selected);
    if (!patients.length && !selected) return null;
    const treat: Treat = async (offer, percent) => {
        if (pending) return;
        setPending(true);
        try {
            await onHeal(offer, percent);
            dialog.current?.close();
        } finally { setPending(false); }
    };
    return <>
        <button ref={opener} type="button" className="catacombs-mend" aria-haspopup="dialog" data-testid="catacombs-heal"
            disabled={pending} onClick={() => {
                onOpen();
                select((patients.find(p => p.slug === mySlug) ?? patients[0]!).slug);
                dialog.current?.showModal();
            }}>
            <img src="/ui/icon-96/healer.webp" alt="" width="26" height="26" />{pending ? 'Healing…' : 'Heal'}
        </button>
        <dialog ref={dialog} aria-label="Healing arts" className="catacombs-treatment" onClose={e => {
            if (e.currentTarget.open) return;
            select('');
            // A modal dialog hands focus back to whatever held it before it
            // opened. WebKit never focuses a clicked button, so there it would
            // drop to the page; send it back to Heal unless it already went
            // somewhere else.
            const at = document.activeElement;
            if (!at || at === document.body || e.currentTarget.contains(at)) opener.current?.focus();
        }}>
            <header><img src="/ui/icon-96/healer.webp" alt="" width="48" height="48" />
                <div><small className="expedition-caption">Between fights</small><h3>Healing arts</h3></div>
                <button type="button" className="secondary" onClick={() => dialog.current?.close()}>Close</button>
            </header>
            <div role="group" aria-label="Choose who to heal" className="catacombs-patients">
                {patients.map(p => <button key={p.slug} type="button" disabled={pending} aria-pressed={p.slug === selected}
                    data-testid={p.slug === mySlug ? 'catacombs-heal-self' : 'catacombs-heal-mate'}
                    onClick={() => select(p.slug)}>{p.name}</button>)}
            </div>
            {selected && (patient ? <Treatment key={patient.slug + '/' + patient.hp + '/' + run.you?.healChakraSpent}
                player={player} runId={run.id} target={patient.slug === mySlug ? undefined : patient.slug}
                pending={pending} treat={treat} /> : <p role="status">That member no longer needs care here.</p>)}
        </dialog>
    </>;
}

function Treatment({ player, runId, target, pending, treat }: {
    player: string; runId: string; target?: string; pending: boolean; treat: Treat;
}) {
    const [offer, setOffer] = useState<CatacombsHealPreview | null>(null);
    const [error, setError] = useState('');
    const [attempt, retry] = useState(0);
    const refused = (reason: unknown) => setError(reason instanceof Error ? reason.message : 'Could not confirm this heal.');
    useEffect(() => {
        let active = true;
        void fetchCatacombsHeal(player, runId, target).then(next => {
            if (active) setOffer(next);
        }, reason => { if (active) refused(reason); });
        return () => { active = false; };
    }, [player, runId, target, attempt]);
    if (error) return <div className="catacombs-note"><p role="alert">{error}</p>
        <button type="button" onClick={() => { setError(''); setOffer(null); retry(n => n + 1); }}>Check again</button></div>;
    if (!offer) return <p role="status">Checking wounds…</p>;
    const { hp, maxHp, chakraLeft, choices } = offer;
    return <>
        <div className="catacombs-balance">
            <span>Health <b>{number(hp)} / {number(maxHp)}</b></span>
            <span data-testid="catacombs-heal-chakra">Healing chakra <b>{number(chakraLeft)}</b></span>
        </div>
        {choices.length ? <>
            <div className="catacombs-doses">
                {choices.map(({ percent, restored, cost }) => <button key={percent} type="button" disabled={pending}
                    data-testid={'catacombs-treat-' + percent} onClick={() => void treat(offer, percent).catch(refused)}>
                    <b>{percent === 50 ? 'Heal 50% of max HP' : hp + restored >= maxHp ? 'Heal to 100% HP' : 'Use remaining chakra'}</b>
                    <strong>+{number(restored)} HP</strong>
                    <span>{number(cost)} chakra</span>
                </button>)}
            </div>
            <p>Spend 1 chakra per {CATACOMBS_HEAL_HP_PER_CHAKRA} HP restored, rounded up. This reserve lasts for the run.</p>
        </> : <p role="status">No healing chakra left. Find a Shrine Keeper for a free heal.</p>}
    </>;
}
