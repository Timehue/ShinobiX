/*
 * The road to the Warlord trials in the World Quests journal
 * (api/coast/_warlord.ts, docs/coast-of-exiles-plan.md section 11): the five
 * territory stamps, the Conqueror's Seals and exactly which clears are still
 * needed, and the Warlord's Regalia each Throne win lets the player choose.
 * The server judges every clear and every pick; this only shows and asks.
 */
import { useEffect, useRef, useState } from "react";
import { capturePlayerSession } from "../authFetch";
import { hasPlayerSave } from "../lib/save-version";
import { ownsRelic } from "../../../shared/relics";
import type { Character } from "../types/character";
import "./coast-records.css";

type Territory = { region: number; expedition: string; name: string; stamped: boolean; at?: number };
type Trial = { id: string; name: string; title: string; cleared: boolean; open: boolean; throne: boolean };
type Regalia = { id: string; name: string; image: string; description: string; taken: boolean };
type Warlord = { seals: number; territories: Territory[]; trialsOpen: boolean; trials?: Trial[]; rule: { level: number; infamy: number }; regalia?: { picks: number; choices: Regalia[] } };

const ask = (playerName: string, body: Record<string, unknown>) =>
    fetch("/api/coast/faction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerName, ...body }), signal: AbortSignal.timeout(12_000) })
        .then(async response => ({ ok: response.ok, data: await response.json().catch(() => null) }));

const text = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const count = (v: number) => Number.isSafeInteger(v) && v >= 0;
function readable(view?: Warlord): view is Warlord {
    return !!view && count(view.seals) && typeof view.trialsOpen === "boolean"
        && !!view.rule && count(view.rule.level) && count(view.rule.infamy)
        && Array.isArray(view.territories) && view.territories.length > 0
        && view.territories.every(t => text(t?.name) && count(t.region) && typeof t.stamped === "boolean")
        && (view.trials === undefined || (Array.isArray(view.trials)
            && view.trials.every(t => text(t?.id) && text(t.name) && text(t.title) && typeof t.cleared === "boolean" && typeof t.open === "boolean")))
        && (view.regalia === undefined || (!!view.regalia && count(view.regalia.picks) && Array.isArray(view.regalia.choices)
            && view.regalia.choices.every(r => text(r?.id) && text(r.name) && text(r.image) && text(r.description) && typeof r.taken === "boolean")));
}

export default function CoastWarlordRecord({ playerName, level, onVersionedCharacter }: {
    playerName: string;
    level: number;
    onVersionedCharacter?: (character: Character, saveVersion: unknown) => boolean | void;
}) {
    const [view, setView] = useState<Warlord | null>(null);
    const [note, setNote] = useState("");
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const pending = useRef<Regalia | null>(null);
    useEffect(() => {
        let alive = true;
        const current = capturePlayerSession();
        ask(playerName, { action: "warlord" }).then(({ ok, data }) => {
            if (!alive || !current()) return;
            if (!ok || data?.ok !== true || !readable(data.warlord)) throw new Error();
            setView(data.warlord);
            const choice = pending.current;
            if (choice) {
                const recorded = data.warlord.regalia?.choices.some((r: Regalia) => r.id === choice.id && r.taken);
                setNote(recorded ? choice.name + " is recorded. Refresh your save if the item is missing." : "Check the available choices before trying again.");
                pending.current = null;
            }
        }).catch(() => { if (alive && current()) setFailed(true); });
        return () => { alive = false; };
    }, [playerName, attempt]);

    const choose = async (regalia: Regalia) => {
        if (busyRef.current || pending.current) return;
        const current = capturePlayerSession();
        busyRef.current = true;
        setBusy(true);
        setNote("");
        try {
            const { ok, data } = await ask(playerName, { action: "claim-regalia", regalia: regalia.id });
            if (!current()) return;
            if (!ok || data?.ok !== true || data.regalia !== regalia.id || !hasPlayerSave(data, playerName)
                || !ownsRelic(data.character, regalia.id) || !readable(data.warlord)
                || !data.warlord.regalia?.choices.some((r: Regalia) => r.id === regalia.id && r.taken)) {
                throw new Error(!ok && typeof data?.error === "string" ? data.error : "");
            }
            setView(data.warlord);
            onVersionedCharacter?.(data.character, data._saveVersion);
            setNote(regalia.name + " is recorded in your collection.");
        } catch (error) {
            if (!current()) return;
            pending.current = regalia;
            setFailed(true);
            setNote(error instanceof Error && error.message || "The Regalia choice could not be confirmed.");
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    };

    if (failed) return <section className="quest-line-group" aria-label="The Warlord trials">
        <h3>The Warlord Trials</h3>
        <p role="status">{note || "The trial record could not be loaded."}</p>
        <button type="button" onClick={() => { setView(null); setFailed(false); setAttempt(n => n + 1); }}>Check trial record</button>
    </section>;
    if (!view) return null;
    const missing = view.territories.filter(entry => !entry.stamped);
    return <section aria-label="The Warlord trials" className="quest-line-group">
        <h3>The Warlord Trials</h3>
        <div className="mh-fetch-card quest-line-card coast-record-card">
            <p>Each territory is stamped by its first clear at level {view.rule.level} with Infamy {view.rule.infamy}, all three acts and the champion beaten. Every such clear also earns a Conqueror's Seal.
                {level < view.rule.level ? ` You reach the trials at level ${view.rule.level}.` : ""}</p>
            <ul className="coast-record-list">
                {view.territories.map(entry => <li key={entry.region}>
                    <strong>{entry.name}</strong>: {entry.stamped ? "stamped" : "not stamped yet"}.
                </li>)}
            </ul>
            <p>You hold {view.seals.toLocaleString()} Conqueror's {view.seals === 1 ? "Seal" : "Seals"}.{" "}
                {view.trialsOpen ? "All five territories are stamped. The three trials are open to you."
                    : `Still needed: a clear of ${missing.map(entry => entry.name).join(", ")}.`}</p>
            {view.trialsOpen && !!view.trials?.length && <ul className="coast-record-list" aria-label="Trials">
                {view.trials.map(entry => <li key={entry.id}>
                    <strong>{entry.name}</strong>: {entry.cleared ? `cleared. You hold the title ${entry.title}.`
                        : entry.open ? `open. Its first clear gives the title ${entry.title}.`
                            : "shut until all three trials are cleared, and The Crossing War V is done."}
                </li>)}
            </ul>}
            {view.trialsOpen && view.regalia && <>
                <p>Each win of the Throne of Exiles lets you choose one Warlord's Regalia you do not have yet.{view.regalia.picks > 0
                    ? ` You have ${view.regalia.picks} ${view.regalia.picks === 1 ? "choice" : "choices"} to make.` : ""}</p>
                <ul className="coast-record-list" aria-label="Warlord's Regalia">
                    {view.regalia.choices.map(entry => <li key={entry.id} className="has-art">
                        <img src={entry.image} alt="" width={44} height={44} loading="lazy" />
                        <div><strong>{entry.name}</strong>: {entry.description}{entry.taken ? " You have chosen it." : ""}
                            {!entry.taken && view.regalia!.picks > 0 && <div className="coast-record-actions"><button type="button" disabled={busy} onClick={() => void choose(entry)}>Choose it</button></div>}</div>
                    </li>)}
                </ul>
                {note && <p role="status">{note}</p>}
            </>}
        </div>
    </section>;
}
