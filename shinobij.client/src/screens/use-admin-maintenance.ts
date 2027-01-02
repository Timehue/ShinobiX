import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { gameConfirm } from "../components/GameAlert";

// Both tools operate on the same saves. Keep them mutually exclusive in this
// tab, even during the gap between a preview, confirmation and its first write.
let occupied = false;

type MaintenanceTask = (options: {
    adminPw: string;
    signal: AbortSignal;
    setMessage: (text: string) => void;
    confirm: typeof gameConfirm;
}) => Promise<void>;

export function useAdminMaintenance(adminPw: string) {
    const session = useMemo(() => ({ enabled: !!adminPw }), [adminPw]);
    const active = useRef<AbortController | null>(null);
    const [status, setStatus] = useState({ session, running: false, message: "" });
    useLayoutEffect(() => () => { active.current?.abort(); }, [session]);

    async function run(task: MaintenanceTask) {
        if (!session.enabled || (active.current && !active.current.signal.aborted)) return;
        if (occupied) {
            setStatus({ session, running: false, message: "Wait for the current save maintenance task to finish." });
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        active.current = controller;
        occupied = true;
        const setMessage = (message: string) => {
            if (!signal.aborted) setStatus({ session, running: true, message });
        };
        try {
            await task({ adminPw, signal, setMessage, confirm: gameConfirm });
        } catch {
            setMessage("Maintenance interrupted. Check the audit log and server state before trying again.");
        } finally {
            active.current = null;
            occupied = false;
            if (!signal.aborted) setStatus(current => ({ ...current, running: false }));
        }
    }

    return {
        run,
        running: status.session === session && status.running,
        message: status.session === session ? status.message : "",
    };
}
