/*
 * The rematch depots (api/coast/rematch.ts, api/coast/_rematch.ts): when a clan
 * picks Avenge the Clan against the clan that took its coast land, three supply
 * depots stand on that sector for two days. The raiders take a depot by beating
 * its guard; the holders deliver binding fiber to a depot, then hold it by
 * beating the ambush. The side with more marks at the close keeps (or wins) the
 * banner. Both fights are world fights of kind 'coast-rematch', scored by the server.
 */
import { useEffect, useRef, useState } from "react";
import type { Character } from "../../types/character";
import { Modal } from "../../components/ui/Modal";
import { requestAiFight } from "../../lib/ai-fight-request";
import { footprintStyle } from "./coast-grid";
import { CoastError, coastMessage, coastPost } from "./coast-service";
import { COAST_REMATCH_DEPOT_ART, COAST_REMATCH_DEPOT_TILES } from "../../../../shared/coast-rematch-depots";
import { COAST_REMATCH_FIBER, coastRematchFightSource, type CoastRematchView } from "../../../../shared/coast-rematch";

const DEPOT_FALLBACK_ART = "markers/atlas-contested-v1.webp";
type State = { ok: true; rematches: CoastRematchView[] };
type Supplied = State & { character?: Character; _saveVersion?: number };

const when = (at: number, now: number) => {
    const hours = Math.max(0, Math.round((at - now) / 3_600_000));
    return hours >= 1 ? `${hours} hour${hours === 1 ? "" : "s"}` : "less than an hour";
};

export function CoastRematch({ sector, character, disabled, commit, notify }: {
    sector: number; character: Character; disabled: boolean;
    commit: (character: Character, version: unknown) => boolean; notify: (message: string) => void;
}) {
    const [rematch, setRematch] = useState<CoastRematchView | null>(null);
    const [open, setOpen] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState("");
    const pending = useRef(new Map<string, string>());
    useEffect(() => {
        const controller = new AbortController();
        coastPost<State>("rematch", { action: "state" }, controller.signal)
            .then(data => setRematch(data.rematches.find(entry => entry.sector === sector) ?? null))
            .catch(() => { /* No depots drawn when the record cannot be read; the quest list keeps pointing here. */ });
        return () => controller.abort();
    }, [sector]);
    const tiles = COAST_REMATCH_DEPOT_TILES[sector];
    if (!rematch || !tiles) return null;
    const view = rematch;
    const depot = open === null ? null : view.depots[open] ?? null;
    const raiders = view.side === "raiders";
    const enemy = raiders ? view.holders : view.raiders;

    // One id per delivery, kept until the server answers, so a delivery whose answer was lost is
    // finished by the next press and the fiber is taken once.
    async function supply(index: number) {
        if (busy) return;
        setBusy(true); setNote("");
        const slot = `${view.id}:${index}`;
        const order = pending.current.get(slot) ?? `crm-supply-${crypto.randomUUID()}`;
        pending.current.set(slot, order);
        try {
            const data = await coastPost<Supplied>("rematch", { action: "supply", rematchId: view.id, depot: index, requestId: order });
            pending.current.delete(slot);
            if (data.character) commit(data.character, data._saveVersion);
            setRematch(data.rematches.find(entry => entry.id === view.id) ?? view);
            setNote(`You delivered ${COAST_REMATCH_FIBER} binding fiber. The depot can be held now.`);
        } catch (error) {
            if (error instanceof CoastError && error.status > 0 && error.status < 500) pending.current.delete(slot);
            setNote(coastMessage(error));
        } finally { setBusy(false); }
    }
    function fight(index: number) {
        setOpen(null);
        const started = requestAiFight({
            opponentId: coastRematchFightSource(view.id, index), opponentLevel: character.level,
            opponentName: raiders ? `${enemy} Depot Guard` : `${enemy} Ambush`, battleKind: "world", returnScreen: "worldMap", sector,
            worldEncounter: { kind: "coast-rematch", sourceId: coastRematchFightSource(view.id, index), sector },
        });
        if (!started) notify("The fight could not start. Try again.");
    }
    const score = `${view.raiders} ${view.raidMarks} · ${view.holders} ${view.defenseMarks}`;
    return <>
        {tiles.map((tile, index) => {
            const entry = view.depots[index];
            const marked = entry?.raidedBy ? "taken" : entry?.defendedBy ? "held" : entry?.suppliedBy ? "supplied" : "open";
            const label = `Rematch depot ${index + 1} · ${marked}`;
            return <button key={index} type="button" className="coast-site coast-rematch-depot" title={label} aria-label={label}
                style={footprintStyle(tile % 12, Math.floor(tile / 12), 1)} disabled={disabled}
                onClick={event => { event.stopPropagation(); setNote(""); setOpen(index); }}>
                <img src={"/coast-map/" + COAST_REMATCH_DEPOT_ART} alt="" draggable={false} onError={event => {
                    // Until the depot's own painting is delivered, the painted "contested" marker stands for it,
                    // so a depot is never an invisible button.
                    const fallback = "/coast-map/" + DEPOT_FALLBACK_ART;
                    if (!event.currentTarget.src.endsWith(fallback)) event.currentTarget.src = fallback;
                    else event.currentTarget.hidden = true;
                }} />
            </button>;
        })}
        <Modal open={depot !== null} title={`Rematch depot ${(open ?? 0) + 1}`} onClose={() => setOpen(null)}>
            {depot && open !== null && <>
                <p>{view.raiders} came back for the land {view.holders} took. {raiders
                    ? "Beat the depot guard to take this depot for your clan."
                    : `Deliver ${COAST_REMATCH_FIBER} binding fiber to this depot, then beat the ambush to hold it.`}</p>
                <p>{view.phase === "notice" ? `The depots open in ${when(view.opensAt, view.now)}.`
                    : view.phase === "open" ? `The depots close in ${when(view.closesAt, view.now)}. Marks so far: ${score}.`
                        : `The rematch is over. ${view.winner === "raiders" ? view.raiders : view.holders} won it. Marks: ${score}.`}</p>
                {depot.raidedBy && <p>{depot.raidedBy} took this depot.</p>}
                {depot.suppliedBy && <p>{depot.suppliedBy} supplied this depot.</p>}
                {depot.defendedBy && <p>{depot.defendedBy} held this depot.</p>}
                {note && <p role="status">{note}</p>}
                <div className="coast-work-actions">
                    {view.phase === "open" && !depot.raidedBy && !depot.defendedBy && (raiders
                        ? <button type="button" disabled={busy} onClick={() => fight(open)}>Fight the depot guard</button>
                        : depot.suppliedBy
                            ? <button type="button" disabled={busy} onClick={() => fight(open)}>Hold against the ambush</button>
                            : <button type="button" disabled={busy} onClick={() => void supply(open)}>Deliver {COAST_REMATCH_FIBER} binding fiber</button>)}
                    <button type="button" onClick={() => setOpen(null)}>Leave</button>
                </div>
            </>}
        </Modal>
    </>;
}
