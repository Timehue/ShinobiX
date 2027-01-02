import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CircuitResponse } from '../../../../shared/dojo-circuit';
import { visiblePoll } from '../../lib/poll';
import { fetchCircuit } from './client';

type Action = Record<string, unknown>;
type Board = { data: CircuitResponse | null; error: string; busy: boolean };
const empty: Board = { data: null, error: '', busy: false };

export function useCircuit(credential?: string, playerName?: string) {
    const owner = useMemo(() => ({
        playerName,
        load: (action?: Action) => fetchCircuit(action, credential),
    }), [credential, playerName]);
    const [board, setBoard] = useState<Board & { owner: typeof owner }>({ ...empty, owner });
    const active = useRef<{ owner: typeof owner; generation: number; writing: boolean } | null>(null);

    const send = useCallback(async (action?: Action) => {
        const session = active.current;
        if (!session || session.owner !== owner || session.writing) return null;
        const request = ++session.generation;
        const current = () => active.current === session && session.generation === request;
        if (action) {
            session.writing = true;
            setBoard(previous => ({ ...(previous.owner === owner ? previous : empty), owner, busy: true, error: '' }));
        }
        try {
            const data = await owner.load(action);
            if (!current()) return null;
            setBoard({ owner, data, busy: false, error: '' });
            return data;
        } catch (cause) {
            if (current()) {
                const error = cause instanceof Error ? cause.message : action ? 'Unable to update the Circuit.' : 'Unable to reach the Circuit.';
                setBoard(previous => ({ ...(previous.owner === owner ? previous : empty), owner, busy: false, error }));
            }
            return null;
        } finally {
            // Only this session owns its write lock. A later viewer may already be writing.
            if (action) session.writing = false;
        }
    }, [owner]);
    const refresh = useCallback(async () => { await send(); }, [send]);
    useEffect(() => {
        active.current = { owner, generation: 0, writing: false };
        const stop = visiblePoll(refresh, 15_000, .1, { immediate: true });
        return () => { active.current = null; stop(); };
    }, [owner, refresh]);
    const { data, error, busy } = board.owner === owner ? board : empty;
    return { data, error, busy, act: send, refresh };
}
