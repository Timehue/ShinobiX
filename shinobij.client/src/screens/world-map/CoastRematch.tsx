/*
 * The rematch depots (api/coast/rematch.ts, api/coast/_rematch.ts): when a clan
 * picks Avenge the Clan against the clan that took its coast land, three supply
 * depots stand on that sector for two days. The raiders take a depot by beating
 * its guard; the holders deliver binding fiber to a depot, then hold it by
 * beating the ambush. The side with more marks at the close keeps (or wins) the
 * banner. Both fights are world fights of kind 'coast-rematch', scored by the server.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Character } from "../../types/character";
import { Modal } from "../../components/ui/Modal";
import { requestAiFight } from "../../lib/ai-fight-request";
import { footprintStyle } from "./coast-grid";
import { pendingEconomyIntent } from "../../lib/economy-request-intent";
import { hasPlayerSave } from "../../lib/save-version";
import { depotAction, sectorRematches } from "./coast-rematch-view";
import { CoastError, coastMessage, coastPost } from "./coast-service";
import { COAST_REMATCH_DEPOT_ART, COAST_REMATCH_DEPOT_TILES } from "../../../../shared/coast-rematch-depots";
import { COAST_REMATCH_FIBER, coastRematchFightSource, type CoastRematchView } from "../../../../shared/coast-rematch";

const DEPOT_FALLBACK_ART = "markers/atlas-contested-v1.webp";
type State = { ok: true; rematches: CoastRematchView[] };
type Supplied = State & { requestId: string; replayed: boolean; character?: Character; _saveVersion?: number };

const when = (at: number, now: number) => {
    const hours = Math.max(0, Math.round((at - now) / 3_600_000));
    return hours >= 1 ? `${hours} hour${hours === 1 ? "" : "s"}` : "less than an hour";
};

export function CoastRematch({ sector, character, disabled, commit, notify }: {
    sector: number; character: Character; disabled: boolean;
    commit: (character: Character, version: unknown) => boolean; notify: (message: string) => void;
}) {
    const [views, setViews] = useState<CoastRematchView[]>([]);
    const [selected, setSelected] = useState("");
    const [open, setOpen] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [note, setNote] = useState<{ id: string; depot: number; text: string } | null>(null);
    const active = useRef(false);
    const delivering = useRef(false);
    const read = useRef<AbortController | null>(null);
    const refresh = useCallback(() => {
        if (delivering.current) return;
        read.current?.abort();
        const controller = new AbortController();
        read.current = controller;
        coastPost<State>("rematch", { action: "state" }, controller.signal)
            .then(data => {
                if (controller.signal.aborted) return;
                setViews(sectorRematches(data.rematches, sector));
                setFailed(false);
            })
            .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    }, [sector]);
    useEffect(() => {
        active.current = true;
        refresh();
        const resume = () => { if (!document.hidden) refresh(); };
        document.addEventListener("visibilitychange", resume);
        return () => {
            active.current = false;
            read.current?.abort();
            document.removeEventListener("visibilitychange", resume);
        };
    }, [refresh]);

    // Use the server's remaining time. On an open dialog also check for a
    // teammate who has supplied or scored while the player was reading.
    useEffect(() => {
        if (!views.length || failed) return;
        const delays = views.filter(row => row.phase !== "closed")
            .map(row => (row.phase === "notice" ? row.opensAt : row.closesAt) - row.now);
        if (!delays.length) return;
        const timer = window.setTimeout(refresh, Math.max(250, Math.min(3_600_000, ...delays)));
        return () => window.clearTimeout(timer);
    }, [views, failed, refresh]);
    useEffect(() => {
        if (open === null || failed) return;
        const timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 45_000);
        return () => window.clearInterval(timer);
    }, [open, failed, refresh]);

    const tiles = COAST_REMATCH_DEPOT_TILES[sector];
    if (!tiles) return null;
    if (failed && !views.length) return <button type="button" className="coast-site coast-rematch-depot"
        style={footprintStyle(tiles[0] % 12, Math.floor(tiles[0] / 12), 1)} disabled={disabled}
        onClick={event => { event.stopPropagation(); refresh(); }}>Retry depots</button>;
    const current = views.find(row => row.id === selected) ?? views[0];
    if (!current) return null;
    const view = current;
    const depot = selected !== view.id || open === null ? null : view.depots[open] ?? null;
    const raiders = view.side === "raiders";
    const enemy = raiders ? view.holders : view.raiders;
    const action = open === null ? null : depotAction(view, open);
    const locked = disabled || busy || failed;

    async function supply(index: number) {
        if (delivering.current || locked || depotAction(view, index) !== "supply") return;
        delivering.current = true;
        read.current?.abort();
        setBusy(true); setNote(null);
        const message = (text: string) => setNote({ id: view.id, depot: index, text });
        const intent = pendingEconomyIntent("coast-rematch", [character.name.trim().toLowerCase(), view.id, index]);
        try {
            const data = await coastPost<Supplied>("rematch", { action: "supply", rematchId: view.id, depot: index, requestId: intent.requestId });
            if (!active.current) return;
            const next = sectorRematches(data.rematches, sector);
            const supplied = data.rematches.find(row => row.id === view.id && row.sector === sector)?.depots[index]?.suppliedBy;
            if (!hasPlayerSave(data, character.name) || data.requestId !== intent.requestId || typeof data.replayed !== "boolean" ||
                supplied?.trim().toLowerCase() !== character.name.trim().toLowerCase()) {
                message("The depot could not confirm your delivery. Retry to check the same order.");
                return;
            }
            intent.complete();
            setViews(next);
            if (!commit(data.character, data._saveVersion)) {
                message("Delivery confirmed. A newer save is already in use.");
                return;
            }
            message(`You delivered ${COAST_REMATCH_FIBER} binding fiber.`);
        } catch (error) {
            if (!active.current) return;
            if (error instanceof CoastError && error.settled) intent.complete();
            message(coastMessage(error));
        } finally {
            delivering.current = false;
            if (active.current) setBusy(false);
        }
    }
    function fight(index: number) {
        if (locked || delivering.current || depotAction(view, index) !== (raiders ? "guard" : "ambush")) return;
        const started = requestAiFight({
            opponentId: coastRematchFightSource(view.id, index), opponentLevel: character.level,
            opponentName: raiders ? `${enemy} Depot Guard` : `${enemy} Ambush`, battleKind: "world", returnScreen: "worldMap", sector,
            worldEncounter: { kind: "coast-rematch", sourceId: coastRematchFightSource(view.id, index), sector },
        });
        if (started) setOpen(null);
        else {
            const text = "The fight could not start. Try again.";
            setNote({ id: view.id, depot: index, text });
            notify(text);
        }
    }
    const score = `${view.raiders} ${view.raidMarks} · ${view.holders} ${view.defenseMarks}`;
    return <>
        {tiles.map((tile, index) => {
            const entry = view.depots[index];
            const marked = [entry?.raidedBy && "taken", entry?.defendedBy ? "held" : entry?.suppliedBy && "supplied"].filter(Boolean).join(", ")
                || (view.phase === "notice" ? "opening soon" : view.phase);
            const label = `Rematch depot ${index + 1} · ${marked}`;
            return <button key={index} type="button" className="coast-site coast-rematch-depot" title={label} aria-label={label}
                style={footprintStyle(tile % 12, Math.floor(tile / 12), 1)} disabled={disabled}
                onClick={event => { event.stopPropagation(); setNote(null); setSelected(view.id); setOpen(index); }}>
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
                {views.length > 1 && <label>Rematch
                    <select value={view.id} disabled={busy} onChange={event => { setSelected(event.target.value); setNote(null); }}>
                        {views.map(row => <option key={row.id} value={row.id}>{row.raiders} vs {row.holders} · {row.phase}</option>)}
                    </select>
                </label>}
                <p>{view.raiders} came back for the land {view.holders} took. {raiders
                    ? "Beat the depot guard to take this depot for your clan."
                    : `Deliver ${COAST_REMATCH_FIBER} binding fiber to this depot, then beat the ambush to hold it.`}</p>
                <p>{view.phase === "notice" ? `The depots open in ${when(view.opensAt, view.now)}.`
                    : view.phase === "open" ? `The depots close in ${when(view.closesAt, view.now)}. Marks so far: ${score}.`
                        : `The rematch is over. ${view.winner === "raiders" ? view.raiders : view.holders} won it. Marks: ${score}.`}</p>
                {depot.raidedBy && <p>{depot.raidedBy} took this depot.</p>}
                {depot.suppliedBy && <p>{depot.suppliedBy} supplied this depot.</p>}
                {depot.defendedBy && <p>{depot.defendedBy} held this depot.</p>}
                {note?.id === view.id && note.depot === open && <p role="status">{note.text}</p>}
                {failed && <p role="alert">The depot record could not be refreshed.</p>}
                <div className="coast-work-actions">
                    {action === "guard" && <button type="button" disabled={locked} onClick={() => fight(open)}>Fight the depot guard</button>}
                    {action === "ambush" && <button type="button" disabled={locked} onClick={() => fight(open)}>Hold against the ambush</button>}
                    {action === "supply" && <button type="button" disabled={locked} onClick={() => void supply(open)}>Deliver {COAST_REMATCH_FIBER} binding fiber</button>}
                    {failed && <button type="button" disabled={busy} onClick={refresh}>Retry depots</button>}
                    <button type="button" onClick={() => setOpen(null)}>Leave</button>
                </div>
            </>}
        </Modal>
    </>;
}
