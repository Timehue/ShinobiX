import { useCallback, useEffect, useRef, useState } from "react";
import { playerSlug } from "./utils";

const url = "/api/player/blocks";
const invalid = "Could not confirm your block list. Check the list before trying again.";

export function readBlockList(value: unknown, change?: { target: string; blocked: boolean }): string[] {
    const data = value as Record<string, unknown> | null;
    const list = data?.blocked;
    if (!Array.isArray(list) || !list.every(item => typeof item === "string" && !!playerSlug(item))) {
        throw new Error(invalid);
    }
    const names = list.map(playerSlug);
    if (change) {
        // The server may resolve a public account name to a different player ID.
        const requested = playerSlug(change.target);
        const canonical = typeof data?.target === "string" ? playerSlug(data.target) : requested;
        if (data?.ok !== true || !requested || !canonical || (canonical !== requested && data.requested !== requested)
            || names.includes(canonical) !== change.blocked) throw new Error(invalid);
    }
    return names;
}

/** Both screens are keyed to the signed-in player. Retire the opening read
 * before an edit so a delayed list cannot undo a confirmed block. */
export function usePlayerBlocks() {
    const [blocked, setBlocked] = useState<string[]>([]);
    const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
    const current = useRef<AbortController | null>(null);

    const request = useCallback(async (change?: { target: string; blocked: boolean }) => {
        current.current?.abort();
        const attempt = new AbortController();
        current.current = attempt;
        const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(12_000)]);
        let refused = false;
        try {
            const response = await fetch(url, { signal, ...(change ? {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
            } : {}) });
            const data = await response.json().catch(() => null);
            if (!response.ok) {
                refused = response.status >= 400 && response.status < 500;
                throw new Error(typeof data?.error === "string" ? data.error : invalid);
            }
            const names = readBlockList(data, change);
            if (signal.aborted) throw new Error(invalid);
            setBlocked(names);
            setStatus("ready");
        } catch (cause) {
            if (attempt.signal.aborted) return;
            if (!change || !refused) setStatus("failed");
            if (change) throw refused && cause instanceof Error ? cause : new Error(invalid, { cause });
        } finally {
            if (current.current === attempt) current.current = null;
        }
    }, []);

    useEffect(() => {
        // A discarded mount must not start a second read or supersede an edit.
        let active = true;
        queueMicrotask(() => { if (active && !current.current) void request(); });
        return () => { active = false; current.current?.abort(); };
    }, [request]);

    function retry() {
        setStatus("loading");
        void request();
    }

    return { blocked, blockStatus: status, retryBlocks: retry, updateBlock: request };
}
