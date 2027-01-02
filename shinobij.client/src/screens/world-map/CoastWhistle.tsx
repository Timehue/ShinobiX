/*
 * The Tracked Whistle at the Wild Ascendants' broker (api/coast/_whistle.ts):
 * blow it toward a region you have opened. The server rolls which of that
 * region's beasts answers, picks its den and spends the whistle; this only
 * asks. The hunter then walks to the den, where the coast world shows the
 * beast and offers the capture (CoastWhistleDen).
 */
import { useEffect, useRef, useState } from "react";
import type { Character, VersionedCharacterCommit } from "../../types/character";
import { askCoastWhistle, coastBeastKind, coastTrailCold, readCoastWhistleView } from "../../lib/coast-whistle-api";
import { hasPlayerSave } from "../../lib/save-version";
import { useCoastWhistle } from "../../lib/use-coast-whistle";
import "../../components/coast-records.css";

const blowId = () => `whistle-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

type WhistleProps = {
    character: Character;
    sharedImages?: Record<string, string>;
    commit: VersionedCharacterCommit;
};

export default function CoastWhistle(props: WhistleProps) {
    return <WhistleBook key={props.character.name} {...props} />;
}

function WhistleBook({ character, commit }: WhistleProps) {
    const playerName = character.name;
    const { view, failed, reload, accept } = useCoastWhistle(playerName);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState("");
    const pending = useRef(new Map<number, string>());
    const inFlight = useRef(false);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);

    const blow = async (region: number) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setNote("");
        const order = pending.current.get(region) ?? blowId();
        pending.current.set(region, order);
        try {
            const { ok, status, data } = await askCoastWhistle(playerName, { action: "blow-whistle", region, requestId: order });
            if (!mounted.current) return;
            if (!ok && status >= 400 && status < 500 && status !== 408 && status !== 429 && data?.errorCode) {
                pending.current.delete(region);
                setNote(String(data.error || "Check the hunting book before trying again."));
                await reload();
                return;
            }
            const next = ok && data?.ok === true ? readCoastWhistleView(data.whistle) : null;
            if (!next || !hasPlayerSave(data, playerName) || (!next.trail && data.replayed !== true)
                || (next.trail && next.trail.region !== region)) throw new Error("Unconfirmed whistle");
            const current = commit(data.character, data._saveVersion);
            pending.current.clear();
            accept(next);
            if (!current) {
                setNote("Your save changed. Refresh to confirm the trail and whistle count.");
                await reload();
            } else if (!next.trail) {
                setNote("That whistle was already spent. Its trail has ended.");
            }
        } catch {
            if (!mounted.current) return;
            // An interrupted reply can follow a successful spend. Reopen the
            // trail first and reuse this order for any further attempt.
            setNote("The whistle reply was interrupted. Check the trail before trying again.");
            const refreshed = await reload();
            if (refreshed?.trail && mounted.current) {
                pending.current.clear();
                setNote("");
            }
        } finally {
            inFlight.current = false;
            if (mounted.current) setBusy(false);
        }
    };

    if (!view) return failed ? <div className="coast-record-part">
        <p role="status">The hunting book could not be read.</p>
        <button type="button" disabled={busy} onClick={() => void reload()}>Check trail again</button>
    </div> : <p role="status">Checking your whistle trail…</p>;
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
                    {region.open && <div className="coast-record-actions"><button type="button" disabled={busy} onClick={() => void blow(region.region)} aria-label={`Blow toward ${region.name}`}>Blow toward it</button></div>}
                </li>)}
            </ul>
            <p className="hint">Blowing it needs your clan to fly the Wild Ascendants banner over a Fortified Dojo.</p>
        </> : <p className="hint">You carry no Tracked Whistle. The broker sells them to pledged members who have finished Untamed Coast III.</p>}
        {note && <p role="status">{note}</p>}
    </section>;
}
