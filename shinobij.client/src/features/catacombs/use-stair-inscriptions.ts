import { useCallback, useMemo, useState } from 'react';
import { stairCipher, stairLeg, type StairSign } from '../../../../shared/catacombs-inscriptions';
import type { HollowGateShrineRun } from '../../types/character';

type Page = { marks: number[]; orders: StairSign[][]; selected?: number; pin?: number | null };
const empty: Page = { marks: [], orders: [] };

/** One notebook per run. Party discoveries unlock clues, but the answer and
 * chosen bearing belong to this explorer, including after a return upstairs. */
export function useStairInscriptions(seed: string, board: HollowGateShrineRun, visited: string | undefined,
    mask: string, at: number, bosses: { name: string; tile: number }[]) {
    const { floor, width, tiles } = board;
    const cipher = useMemo(() => stairCipher(seed, floor, tiles.flatMap((t, i) =>
        t.kind === (floor > 1 ? 'exit' : 'descend') ? [i] : [])), [seed, floor, tiles]);
    const [pages, setPages] = useState<Record<number, Page>>({});
    const { marks, orders, selected, pin } = pages[floor] ?? empty;
    const answer = orders.at(-1) ?? [];
    const change = useCallback((patch: Partial<Page>) => {
        setPages(old => ({ ...old, [floor]: { ...(old[floor] ?? empty), ...patch } }));
    }, [floor]);

    // Only record a submitted step when the server accepts it. Party steps
    // also arrive through the shared visited mask, including after reconnects.
    const record = useCallback(({ x, y, floor: level }: { x: number; y: number; floor: number }) => {
        const tile = y * width + x;
        if (level !== floor || !cipher?.clues.some(clue => tile === clue.tile)) return;
        setPages(old => {
            const page = old[floor] ?? empty;
            return page.marks.includes(tile) ? old : { ...old, [floor]: { ...page, marks: [...page.marks, tile] } };
        });
    }, [cipher, floor, width]);
    const clues = bosses.length ? cipher?.clues.map(clue => ({ ...clue, read: marks.includes(clue.tile) || visited?.[clue.tile] === '1' })) : undefined;
    const count = clues?.filter(c => c.read).length ?? 0;
    const solved = count === 2 && !!cipher?.order.every((s, i) => answer[i] === s);
    const target = solved && pin !== null ? bosses.find(b => b.tile === pin) ?? bosses[0] : undefined;
    const goal = target?.tile;
    const leg = useMemo(() => goal == null ? null : stairLeg(mask, width, at, goal), [mask, width, at, goal]);
    const trace = new Set<number>();
    if (leg) for (let i = 1; i <= Math.min(3, leg.count); i++) trace.add(at + i * leg.delta);
    return { floor, clues, count, cipher, orders, answer, selected, solved, bosses, target, leg, trace, change, record };
}
