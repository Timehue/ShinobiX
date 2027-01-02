/*
 * The owner's view of the Catacombs (api/admin/catacombs-operations.ts): the
 * runs being played now, and the switch that closes or reopens the mode.
 * Closing stops new parties and new runs. A run already open plays to its end.
 */
import { useCallback, useEffect, useState } from "react";
import { usePanelConfirm } from "../components/GameAlert";

type View = {
    closed: boolean; overdue: number; generatedAt: number;
    runs: Array<{
        id: string; clan: string; endsAt: number; bossesDead: number; bosses: number;
        members: Array<{ name: string; floor: number; points: number; left: boolean; fighting: boolean }>;
    }>;
};

export function AdminCatacombsPanel({ adminPw, canSwitch }: { adminPw: string; canSwitch: boolean }) {
    const [view, setView] = useState<View | null>(null);
    const ask = usePanelConfirm(canSwitch && view);
    const [status, setStatus] = useState("");
    const load = useCallback(async (closed?: boolean) => {
        try {
            const headers = { "Content-Type": "application/json", "x-admin-password": adminPw };
            const r = await fetch("/api/admin/catacombs-operations", closed === undefined ? { headers }
                : { method: "POST", headers, body: JSON.stringify({ action: "set-closed", closed, confirm: true }) });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error);
            setView(data as View);
            setStatus("");
        } catch (e) {
            setStatus(`X ${(e as Error).message}`);
        }
    }, [adminPw]);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    useEffect(() => { void load(); }, [load]);

    return (
        <div>
            <button onClick={() => void load()}>Refresh</button>{" "}
            {view && canSwitch && (
                <button type="button" onClick={async () => {
                    const message = view.closed ? "Reopen the Catacombs?" : "Close the Catacombs? Open runs play to their end.";
                    if (await ask(message, {
                        title: "Catacombs", confirmLabel: view.closed ? "Reopen" : "Close mode", danger: !view.closed,
                    })) void load(!view.closed);
                }}>
                    {view.closed ? "Reopen" : "Close"} the Catacombs
                </button>
            )}
            <pre>{status || !view ? status : [
                `The Catacombs are ${view.closed ? "CLOSED" : "open"}. Runs being played: ${view.runs.length}. Past their time and not yet closed: ${view.overdue}.`,
                ...view.runs.map((run) => `${run.id} · ${run.clan} · ${Math.round((run.endsAt - view.generatedAt) / 60_000)} min left · bosses ${run.bossesDead}/${run.bosses}\n  `
                    + run.members.map((member) => `${member.name}: ${member.left ? "left" : `floor ${member.floor}${member.fighting ? ", fighting" : ""}`}, ${member.points} pts`).join(" · ")),
            ].join("\n")}</pre>
        </div>
    );
}
