/*
 * The trial-giver face of a Legacy Emissary (docs/legacy-assets.md §1): when
 * the player's accepted Legacy category is served by the emissary they're
 * talking to, this panel puts their trial IN the world — live objectives,
 * begin/complete, the emissary's own voice — instead of only in the Profile
 * tab. Self-contained: fetches status on mount, drives the same server-auth
 * trial endpoint the LegacyPanel uses.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
    buildChronicleRecordReceipt, fetchLegacyStatus, fetchLegacyDefinitions, trialStart, trialComplete,
    TRIAL_STAT_LABELS, type LegacyStatusView, type LegacyDefView,
} from "../lib/legacy";
import type { EmissaryDef } from "../lib/legacy-emissaries";
import { useLiveCapabilities } from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed } from "../lib/live-capability-admission";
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

type EmissaryTrialProps = {
    playerName: string;
    emissary: EmissaryDef;
    onVersionedCharacter: (character: Character, saveVersion: number) => boolean | void;
};

export function EmissaryTrialPanel(props: EmissaryTrialProps) {
    return <EmissaryTrial key={`${props.playerName}:${props.emissary.slug}`} {...props} />;
}

function EmissaryTrial({ playerName, emissary, onVersionedCharacter }: EmissaryTrialProps) {
    const [status, setStatus] = useState<LegacyStatusView | null | undefined>(undefined);
    const [definition, setDefView] = useState<LegacyDefView | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [moment, setMoment] = useState<LegacyMomentData | null>(null);

    const { mutationAvailability } = useLiveCapabilities();
    const canAct = capabilityAdmissionAllowed(mutationAvailability("legacy"));
    const mounted = useRef(false);
    const pending = useRef(false);
    const revision = useRef(0);
    const commit = useRef(onVersionedCharacter);
    useEffect(() => { commit.current = onVersionedCharacter; }, [onVersionedCharacter]);

    const refresh = useCallback(async () => {
        const request = ++revision.current;
        const fresh = await fetchLegacyStatus(playerName);
        if (!mounted.current || request !== revision.current) return;
        if (!fresh || (fresh.character && typeof fresh._saveVersion === "number"
            && commit.current(fresh.character, fresh._saveVersion) === false)) {
            setStatus(s => s ?? null);
            setNote("I couldn't read the latest trial. Check again in a moment.");
            return;
        }
        setStatus(fresh);
        if (fresh.legacy) {
            void fetchLegacyDefinitions().then(d => {
                if (mounted.current && request === revision.current && d) setDefView(d.legacies.find(l => l.id === fresh.legacy!.legacyId) ?? null);
            });
        }
    }, [playerName]);
    useEffect(() => {
        mounted.current = true;
        void refresh();
        // Each new refresh advances revision before its first await.
        return () => { mounted.current = false; };
    }, [refresh]);

    async function run(action: () => Promise<void>) {
        if (pending.current) return;
        if (action !== refresh && !capabilityAdmissionAllowed(mutationAvailability("legacy"))) {
            setNote("Trial changes are temporarily paused.");
            return;
        }
        pending.current = true;
        setBusy(true);
        setNote(null);
        try { await action(); }
        finally {
            pending.current = false;
            if (mounted.current) setBusy(false);
        }
    }

    // Reserve space while the first status is in flight.
    if (status === undefined) {
        return (
            <div style={{ borderTop: "1px solid rgba(192,132,252,.3)", marginTop: 10, paddingTop: 10 }}>
                <p style={{ fontSize: ".74rem", color: "#9aa3b2", fontStyle: "italic", margin: 0 }}>…the emissary consults the threads.</p>
            </div>
        );
    }
    if (!status) return <button disabled={busy} onClick={() => void run(refresh)}>Check Legacy again</button>;
    if (!status.legacy) return null;
    const served = !!status.legacyCategory && emissary.categories.includes(status.legacyCategory);
    if (!served) return null;

    const stage = status.legacy.stage;
    const trial = status.trial;

    const legacy = status.legacy;
    const defView = definition?.id === legacy.legacyId ? definition : null;
    async function begin() {
        const r = await trialStart(playerName, legacy);
        if (!mounted.current) return;
        if (r?.ok && r.trial) {
            setStatus(s => s ? { ...s, trial: r.trial! } : s);
            setNote("“Then it begins. I will be watching.”");
        } else {
            if (r?.reason === "busy") setNote("“You already carry a trial, shinobi. Show me how you fare.”");
            else if (r?.reason === "complete") setNote("“Your path is already complete. Walk it proudly.”");
            else setNote("“Let me check which trial you carry.”");
            await refresh();
        }
    }
    async function complete() {
        if (!trial) return;
        const r = await trialComplete(playerName, trial?.id);
        if (!mounted.current) return;
        if (r?.ok && r.legacy && r.character && typeof r._saveVersion === "number"
            && r.legacy.legacyId === legacy.legacyId && r.legacy.stage === stage + 1) {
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
        } else if (r?.reason === "stale-trial" || r?.reason === "none") {
            setNote("“Your trial changed. Let me check the current objectives.”");
            await refresh();
        } else if (r?.reason === "incomplete" && r.objectives) {
            setStatus(s => s?.trial ? { ...s, trial: { ...s.trial, objectives: r.objectives! } } : s);
            setNote("“Closer. But the trial is not finished with you.”");
        } else {
            setNote("“I couldn't confirm that result. Ask me again to check this same trial.”");
        }
    }

    return (
        <div style={{ borderTop: "1px solid rgba(192,132,252,.3)", marginTop: 10, paddingTop: 10, textAlign: "left" }}>
            <p style={{ fontSize: ".76rem", fontStyle: "italic", color: "var(--sj-gold-bright)", margin: "0 0 8px" }}>{emissary.trialLine}</p>
            {stage < 5 && !canAct && <p role="status">Trial changes are temporarily paused.</p>}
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
                    <button disabled={busy || !canAct} onClick={() => void run(complete)} style={{ width: "100%", marginTop: 6 }}>
                        {trial.objectives.every(o => o.done) ? "Complete the trial here" : "Ask how you fare"}
                    </button>
                </>
            ) : stage < 5 ? (
                <button disabled={busy || !canAct} onClick={() => void run(begin)} style={{ width: "100%" }}>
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
