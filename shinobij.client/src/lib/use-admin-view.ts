import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

type Result<T> = { owner: object; view?: T; busy?: boolean; message?: string };

// A panel can stay mounted across a sign-in or a change of target. A stale
// view must never supply the action buttons for the next selection.
export function useAdminView<T>(adminPw: string, selection = "") {
    const owner = useMemo(() => ({ enabled: !!adminPw, selection }), [adminPw, selection]);
    const pending = useRef<AbortController | null>(null);
    const [result, setResult] = useState<Result<T>>({ owner });
    useLayoutEffect(() => () => {
        pending.current?.abort();
        pending.current = null;
    }, [owner]);

    const request = useCallback(async (
        load: (signal: AbortSignal) => Promise<T>,
        success: string | ((view: T) => string) = "",
        confirm?: (signal: AbortSignal) => Promise<boolean>,
    ) => {
        if (!owner.enabled || pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setResult(previous => ({
            owner, busy: true, view: previous.owner === owner ? previous.view : undefined,
            message: confirm ? "Awaiting confirmation…" : success ? "Updating…" : "Loading…",
        }));
        try {
            if (confirm) {
                const accepted = await confirm(controller.signal);
                if (controller.signal.aborted) return;
                setResult(previous => ({ ...previous, busy: accepted, message: accepted ? "Updating…" : "" }));
                if (!accepted) return;
            }
            const view = await load(AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]));
            if (!controller.signal.aborted) {
                setResult({ owner, view, message: typeof success === "string" ? success : success(view) });
            }
        } catch (error) {
            if (controller.signal.aborted) return;
            const detail = error instanceof Error && error.message ? error.message : "Request interrupted.";
            setResult({ owner, message: success ? `Update unconfirmed. ${detail} Reload the latest state before retrying.` : detail });
        } finally {
            if (pending.current === controller) pending.current = null;
        }
    }, [owner]);

    const current = result.owner === owner ? result : null;
    const clear = () => { if (!pending.current) setResult({ owner }); };
    return { request, owner, clear, view: current?.view, busy: !!current?.busy, message: current?.message ?? "" };
}
