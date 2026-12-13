/*
 * The trial-giver face of a Legacy Emissary (docs/legacy-assets.md §1): when
 * the player's accepted Legacy category is served by the emissary they're
 * talking to, this panel puts their trial IN the world — live objectives,
 * begin/complete, the emissary's own voice — instead of only in the Profile
 * tab. Self-contained: fetches status on mount, drives the same server-auth
 * trial endpoint the LegacyPanel uses.
 */
import { useEffect, useState } from "react";
import {
    buildChronicleRecordReceipt, fetchLegacyStatus, fetchLegacyDefinitions, trialStart, trialComplete,
    TRIAL_STAT_LABELS, type LegacyStatusView, type LegacyDefView,
} from "../lib/legacy";
import type { EmissaryDef } from "../lib/legacy-emissaries";
import type { Character } from "../types/character";
import { LegacyMoment, type LegacyMomentData } from "./LegacyMoment";
import { legacyTrialHint } from "../lib/legacy-trial-guidance";

const KIND_NAMES: Record<string, string> = {
    awaken: "Trial of Awakening", bind: "Trial of Binding",
    prove: "Trial of Proving", mythic: "The Mythic Trial",
};
const STAGE_NAMES: Record<number, string> = {
    1: "Path Accepted", 2: "Awakened", 3: "Bound", 4: "Proven", 5: "Mythic",
};

export function EmissaryTrialPanel({ playerName, emissary, onVersionedCharacter }: {
    playerName: string;
    emissary: EmissaryDef;
    onVersionedCharacter: (character: Character, saveVersion: number) => boolean | void;
}) {
    // undefined = fetch in flight, null = failed/flag-off (render nothing).
    const [status, setStatus] = useState<LegacyStatusView | null | undefined>(undefined);
    const [defView, setDefView] = useState<LegacyDefView | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [moment, setMoment] = useState<LegacyMomentData | null>(null);

    useEffect(() => {
        let alive = true;
        void fetchLegacyStatus(playerName).then(s => {
            if (!alive) return;
            setStatus(s);
            if (s?.legacy) {
                void fetchLegacyDefinitions().then(d => {
                    if (alive && d) setDefView(d.legacies.find(l => l.id === s.legacy!.legacyId) ?? null);
                });
            }
        });
        return () => { alive = false; };
    }, [playerName]);

    // Reserve the section while the status fetch is pending so the dialog's
    // buttons don't shift under the player's thumb when it pops in. A FAILED
    // fetch (null — network error or flag off) hides the section instead of
    // showing a forever-loading line (final-gate finding).
    if (status === undefined) {
        return (
            <div style={{ borderTop: "1px solid rgba(192,132,252,.3)", marginTop: 10, paddingTop: 10 }}>
                <p style={{ fontSize: ".74rem", color: "#9aa3b2", fontStyle: "italic", margin: 0 }}>…the emissary consults the threads.</p>
            </div>
        );
    }
    if (!status?.legacy) return null;
    const served = !!status.legacyCategory && emissary.categories.includes(status.legacyCategory);
    if (!served) return null;

    const stage = status.legacy.stage;
    const trial = status.trial;

    async function begin() {
        setBusy(true);
        const r = await trialStart(playerName);
        setBusy(false);
        if (r?.ok && r.trial) {
            setStatus(s => s ? { ...s, trial: r.trial! } : s);
            setNote("“Then it begins. I will be watching.”");
        } else if (r?.reason === "busy") {
            // A trial already runs (started moments ago in the Profile tab) —
            // refresh so it renders here instead of a misleading refusal.
            const fresh = await fetchLegacyStatus(playerName);
            if (fresh) setStatus(fresh);
            setNote("“You already carry a trial, shinobi. Show me how you fare.”");
        } else if (r?.reason === "complete") {
            setNote("“Your path is already complete. Walk it proudly.”");
        } else {
            setNote("“Not yet. I can't start this trial for you right now.”");
        }
    }
    async function complete() {
        setBusy(true);
        const r = await trialComplete(playerName, trial?.id);
        setBusy(false);
        if (r?.ok && r.legacy) {
            if (!r.character || typeof r._saveVersion !== "number") {
                setNote("“Your trial is complete, but your updated character could not be loaded. Refresh before continuing.”");
                return;
            }
            // The trial is sealed even if a newer save was adopted first and this
            // commit is refused as stale (the coordinator then reads the stored
            // save back), so witness it rather than call the reply set aside.
            onVersionedCharacter(r.character, r._saveVersion);
            setStatus(s => s ? { ...s, legacy: r.legacy!, trial: null } : s);
            const chronicleRecord = buildChronicleRecordReceipt(r.chronicleCards, "legacy-awakening", defView?.name);
            // The emissary's own voice — the Sage's completion passage plays in
            // the LegacyMoment, so this line must not echo it.
            const witnessedNote = r.title ? `“Done, and witnessed. Wear it well: ${r.title}.”` : "“Done, and witnessed. It's on the record now.”";
            setNote(!defView && chronicleRecord ? `${witnessedNote} ${chronicleRecord.message}` : witnessedNote);
            if (defView) {
                setMoment({
                    mode: "stage-up",
                    stage: r.legacy.stage,
                    stageName: STAGE_NAMES[r.legacy.stage] ?? "Advanced",
                    legacyName: defView.name,
                    badge: defView.badge,
                    grantedTitle: r.title ?? null,
                    text: r.completion ?? "Your legacy deepens.",
                    ...(chronicleRecord ? { chronicleRecord } : {}),
                });
            }
        } else if (r?.objectives) {
            setStatus(s => s?.trial ? { ...s, trial: { ...s.trial, objectives: r.objectives! } } : s);
            setNote("“Closer. But the trial is not finished with you.”");
        } else {
            setNote("“I couldn't record that just now. Come back to me in a moment.”");
        }
    }

    return (
        <div style={{ borderTop: "1px solid rgba(192,132,252,.3)", marginTop: 10, paddingTop: 10, textAlign: "left" }}>
            <p style={{ fontSize: ".76rem", fontStyle: "italic", color: "var(--sj-gold-bright)", margin: "0 0 8px" }}>{emissary.trialLine}</p>
            {trial ? (
                <>
                    <p style={{ fontSize: ".78rem", fontWeight: 700, margin: "0 0 6px", color: "var(--slate-200)" }}>
                        {KIND_NAMES[trial.kind] ?? "Legacy Trial"}, attempt {trial.attempt}
                    </p>
                    {trial.objectives.map(o => (
                        <div key={o.stat} style={{ fontSize: ".73rem", color: o.done ? "var(--green-300)" : "var(--slate-300)", marginBottom: 8 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                                <span>{o.done ? "✓ " : ""}{TRIAL_STAT_LABELS[o.stat] ?? o.stat}</span>
                                <span>{(o.progress ?? 0).toLocaleString()} / {o.delta.toLocaleString()}</span>
                            </div>
                            <p style={{ margin: "4px 0 0", fontSize: ".7rem", color: "var(--slate-300)" }}>{legacyTrialHint(o.stat)}</p>
                        </div>
                    ))}
                    <button disabled={busy} onClick={() => void complete()} style={{ width: "100%", marginTop: 6 }}>
                        {trial.objectives.every(o => o.done) ? "Complete the trial here" : "Ask how you fare"}
                    </button>
                </>
            ) : stage < 5 ? (
                <button disabled={busy} onClick={() => void begin()} style={{ width: "100%" }}>
                    Ask for your next trial
                </button>
            ) : (
                <p style={{ fontSize: ".75rem", color: "var(--purple-400)", margin: 0, fontStyle: "italic" }}>
                    “Stage V. There is nothing left for me to test. From here, I only watch what you do.”
                </p>
            )}
            {note && <p role="status" aria-live="polite" style={{ fontSize: ".74rem", color: "var(--gold)", margin: "8px 0 0", fontStyle: "italic" }}>{note}</p>}
            {moment && <LegacyMoment moment={moment} onClose={() => setMoment(null)} />}
        </div>
    );
}
