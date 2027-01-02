import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { fetchBountyBoard, type BountyEntry } from "./pvp-bounty";
import { serverNow } from "./server-clock";
import { subscribeSharedNow } from "./shared-now-store";

const empty: BountyEntry[] = [];
const noClock = () => () => {};

// While viewing timed contracts, wake only when a deadline passes. The
// shared clock pauses in background tabs and checks again on foreground.
export function useActiveBounties(board: BountyEntry[]): BountyEntry[] {
    const timed = board.some(head => head.expiresAt != null);
    const expired = useSyncExternalStore(timed ? subscribeSharedNow : noClock, () => {
        if (!timed) return 0;
        const now = serverNow();
        let last = 0;
        for (const { expiresAt } of board) {
            if (expiresAt && expiresAt > last && expiresAt <= now) last = expiresAt;
        }
        return last;
    }, () => 0);
    return useMemo(() => expired
        ? board.filter(head => head.expiresAt == null || head.expiresAt > expired)
        : board, [board, expired]);
}

export function usePublicBounties() {
    const [board, setBoard] = useState<BountyEntry[] | "error" | null>(null);
    const [reload, setReload] = useState(0);
    const active = useActiveBounties(Array.isArray(board) ? board : empty);
    useEffect(() => {
        let current = true;
        void fetchBountyBoard().then(list => {
            // A placement can finish before this older read returns.
            if (current) setBoard(previous => previous ?? list ?? "error");
        });
        return () => { current = false; };
    }, [reload]);

    function retry() {
        setBoard(null);
        setReload(n => n + 1);
    }
    return { bounties: Array.isArray(board) ? active : board, setBounties: setBoard, retry };
}
