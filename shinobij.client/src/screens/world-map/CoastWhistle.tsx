/*
 * The Tracked Whistle at the Wild Ascendants' broker (api/coast/_whistle.ts):
 * blow it toward a region you have opened. The server rolls which of that
 * region's beasts answers, picks its den and spends the whistle; this only
 * asks. The hunter then walks to the den, where the coast world shows the
 * beast and offers the capture (CoastWhistleDen).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Character, VersionedCharacterCommit } from "../../types/character";
import { askCoastWhistle, coastBeastKind, coastTrailCold, type CoastWhistleView } from "../../lib/coast-whistle-api";
import "../../components/coast-records.css";

const blowId = () => `whistle-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

export default function CoastWhistle({ character, commit }: {
    character: Character;
    sharedImages?: Record<string, string>;
    commit: VersionedCharacterCommit;
}) {
    const playerName = character.name;
    const [view, setView] = useState<CoastWhistleView | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState("");

    const load = useCallback(() => askCoastWhistle(playerName, { action: "whistle" })
        .then(({ data }) => { if (data?.whistle) setView(data.whistle); })
        .catch(() => setNote("The broker's hunting book could not be read.")), [playerName]);
    useEffect(() => { void load(); }, [load]);

    /**
     * One id per blow, kept until the server answers. If the answer is lost, blowing
     * toward the same region again sends the same id, so the server finishes that
     * blow and does not spend a second whistle.
     */
    const pending = useRef(new Map<number, string>());
    const blow = (region: number) => {
        if (busy) return;
        setBusy(true); setNote("");
        const order = pending.current.get(region) ?? blowId();
        pending.current.set(region, order);
        askCoastWhistle(playerName, { action: "blow-whistle", region, requestId: order }).then(({ ok, status, data }) => {
            if (status < 500) pending.current.delete(region);
            if (!ok) {
                setNote(String(data?.error || "The whistle made no sound. Try again."));
                // A trail may already be marked from a blow whose answer was lost: show it.
                void load();
                return;
            }
            if (data?.character) commit(data.character, data._saveVersion);
            if (data?.whistle) setView(data.whistle);
            setNote("The whistle carries, and something answers from a den.");
        }).catch(() => setNote("The whistle made no sound. Try again.")).finally(() => setBusy(false));
    };

    if (!view) return note ? <p role="status">{note}</p> : null;
    const trail = view.trail;
    return <section className="coast-record-part" aria-label="Tracked Whistle">
        <h4>Tracked Whistle</h4>
        {trail ? <p>
            {trail.found
                ? <>The {trail.name} is waiting in its den at {trail.sectorName}. Go back there to finish the encounter.</>
                : <>Something answered your whistle from a den at {trail.sectorName}, in {trail.regionName}. Travel there to see what it is and try to capture it. The trail goes cold at <time dateTime={new Date(trail.expiresAt).toISOString()}>{coastTrailCold(trail.expiresAt)}</time>.</>}
        </p> : view.whistles > 0 ? <>
            <p>You carry {view.whistles} Tracked Whistle{view.whistles === 1 ? "" : "s"}. Choose the region to blow it toward. One of its beasts answers from a den. About 1 in 4 is rare, and 1 whistle in 2,000 calls a legendary instead. The whistle is spent when the trail is marked.</p>
            <ul className="coast-record-list">
                {view.regions.map(region => <li key={region.region} className="has-action">
                    <span><strong>{region.name}</strong>
                        {region.open
                            ? <> · {region.species.map(beast => beast.name + (coastBeastKind(beast) ? ` (${coastBeastKind(beast)})` : "")).join(", ")}</>
                            : <span className="hint"> · It opens when you reach this region.</span>}</span>
                    {region.open && <div className="coast-record-actions"><button type="button" disabled={busy} onClick={() => blow(region.region)}>Blow toward it</button></div>}
                </li>)}
            </ul>
            <p className="hint">Blowing it needs your clan to fly the Wild Ascendants banner over a Fortified Dojo.</p>
        </> : <p className="hint">You carry no Tracked Whistle. The broker sells them to pledged members who have finished Untamed Coast III.</p>}
        {note && <p role="status">{note}</p>}
    </section>;
}
