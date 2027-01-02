/*
 * The owner's view of the Catacombs (api/admin/catacombs-operations.ts): the
 * runs being played now, and the switch that closes or reopens the mode.
 * Closing stops new parties and new runs. A run already open plays to its end.
 */
import { useCallback, useEffect } from "react";
import { gameConfirm } from "../components/GameAlert";
import { useAdminView } from "../lib/use-admin-view";

type View = {
    closed: boolean; overdue: number; generatedAt: number;
    runs: Array<{
        id: string; clan: string; endsAt: number; bossesDead: number; bosses: number;
        members: Array<{ name: string; floor: number; points: number; left: boolean; fighting: boolean }>;
    }>;
};

function validView(value: View | null): value is View {
    const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
    return !!value && typeof value.closed === "boolean" && count(value.overdue) && Number.isFinite(value.generatedAt)
        && Array.isArray(value.runs) && value.runs.every(run => run && typeof run.id === "string"
            && typeof run.clan === "string" && Number.isFinite(run.endsAt)
            && count(run.bossesDead) && count(run.bosses) && run.bossesDead <= run.bosses
            && Array.isArray(run.members) && run.members.every(member => member && typeof member.name === "string"
                && count(member.floor) && count(member.points) && typeof member.left === "boolean" && typeof member.fighting === "boolean"));
}

function timeLeft(ms: number) {
    if (ms <= 0) return ms === 0 ? "time up" : `${Math.ceil(-ms / 60_000)} min overdue`;
    return `${Math.ceil(ms / 60_000)} min left`;
}

export function AdminCatacombsPanel({ adminPw, canSwitch }: { adminPw: string; canSwitch: boolean }) {
    const { request, view, busy, message } = useAdminView<View>(adminPw, canSwitch ? "manage" : "view");
    const load = useCallback((closed?: boolean, confirm?: (signal: AbortSignal) => Promise<boolean>) => {
        if (!adminPw || (closed !== undefined && !canSwitch)) return;
        return request(async signal => {
            const headers = { "Content-Type": "application/json", "x-admin-password": adminPw };
            const r = await fetch("/api/admin/catacombs-operations", closed === undefined ? { headers, signal }
                : { method: "POST", headers, signal, body: JSON.stringify({ action: "set-closed", closed, confirm: true }) });
            const data = await r.json();
            if (!r.ok || data?.ok !== true) throw new Error(data?.error || "Could not read the Catacombs.");
            if (!validView(data) || (closed !== undefined && data.closed !== closed)) {
                throw new Error("Invalid Catacombs status.");
            }
            return data;
        }, closed === undefined ? "" : closed ? "Closed to new runs." : "Open to new runs.", confirm);
    }, [adminPw, canSwitch, request]);
    useEffect(() => { void load(); }, [load]);

    function toggleRunAdmission() {
        if (!view || !canSwitch || busy) return;
        const closed = view.closed;
        const prompt = closed ? "Reopen the Catacombs?" : "Close the Catacombs? Open runs play to their end.";
        void load(!closed, signal => gameConfirm(prompt, {
            title: "Catacombs", confirmLabel: closed ? "Reopen" : "Close mode", danger: !closed, initialFocus: "cancel", signal,
        }));
    }

    return (
        <div>
            <button type="button" disabled={!adminPw || busy} onClick={() => void load()}>Refresh</button>{" "}
            {view && canSwitch && (
                <button type="button" disabled={busy} onClick={toggleRunAdmission}>
                    {view.closed ? "Reopen" : "Close"} the Catacombs
                </button>
            )}
            {message && <p role="status">{message}</p>}
            {view && <pre>{[
                `The Catacombs are ${view.closed ? "CLOSED" : "open"}. Runs being played: ${view.runs.length}. Past their time and not yet closed: ${view.overdue}.`,
                ...view.runs.map((run) => `${run.id} · ${run.clan} · ${timeLeft(run.endsAt - view.generatedAt)} · bosses ${run.bossesDead}/${run.bosses}\n  `
                    + run.members.map((member) => `${member.name}: ${member.left ? "left" : `floor ${member.floor}${member.fighting ? ", fighting" : ""}`}, ${member.points} pts`).join(" · ")),
            ].join("\n")}</pre>}
        </div>
    );
}
