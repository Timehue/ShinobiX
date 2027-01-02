import { useLayoutEffect, useRef, useState } from "react";

/** Capture .current when a board action starts. An old reply must not edit
 * another visit's contracts, even if the same character reopened the board. */
export function useMissionBoardSignal(playerName: string) {
    const signal = useRef<AbortSignal | undefined>(undefined);
    useLayoutEffect(() => {
        const owner = new AbortController();
        signal.current = owner.signal;
        return () => owner.abort();
    }, [playerName]);
    return signal;
}

type BoardAction = (signal: AbortSignal) => Promise<void>;

/** Contract changes, fight starts and payouts all use the same ledger. Take
 * the lock before asking for confirmation, including two taps in one turn.
 * Only reward claims are subject to the server's claim cooldown. */
export function useMissionBoardActions(playerName: string, claimCooldownMs: number) {
    const board = useMissionBoardSignal(playerName);
    const inFlight = useRef<AbortSignal | null>(null);
    const [pending, setPending] = useState<{ playerName: string; key: string } | null>(null);
    const runAction = async (key: string, action: BoardAction) => {
        const signal = board.current;
        if (!signal || signal.aborted || inFlight.current === signal) return;
        inFlight.current = signal;
        setPending({ playerName, key });
        try {
            await action(signal);
        } finally {
            if (inFlight.current === signal) {
                inFlight.current = null;
                setPending(null);
            }
        }
    };
    const runClaim = (key: string, action: BoardAction) => {
        if (claimCooldownMs > 0) return;
        return runAction(key, action);
    };
    return { board, runAction, runClaim, claimingKey: pending?.playerName === playerName ? pending.key : null };
}
