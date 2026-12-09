/*
 * The road to the Warlord trials in the World Quests journal
 * (api/coast/_warlord.ts, docs/coast-of-exiles-plan.md section 11): the five
 * territory stamps, the Conqueror's Seals and exactly which clears are still
 * needed. The server judges every clear; this only shows the record.
 */
import { useEffect, useState } from "react";
import "./coast-records.css";

type Territory = { region: number; expedition: string; name: string; stamped: boolean; at?: number };
type Trial = { id: string; name: string; title: string; cleared: boolean; open: boolean; throne: boolean };
type Warlord = { seals: number; territories: Territory[]; trialsOpen: boolean; trials?: Trial[]; rule: { level: number; infamy: number } };

export default function CoastWarlordRecord({ playerName, level }: { playerName: string; level: number }) {
    const [view, setView] = useState<Warlord | null>(null);
    useEffect(() => {
        let alive = true;
        fetch("/api/coast/faction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerName, action: "warlord" }), signal: AbortSignal.timeout(12_000) })
            .then(response => response.json().catch(() => null))
            .then(data => { if (alive && data?.warlord) setView(data.warlord); })
            .catch(() => undefined);
        return () => { alive = false; };
    }, [playerName]);

    // Nothing here can be acted on, so a record that cannot be read is left out, not reported.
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
        </div>
    </section>;
}
