import type { KvLike } from '../../api/_storage.js';

/** Interrupt only the selected player's save. World progress and leases still use the real test store. */
export async function withSaveWriteOutage<T>(store: KvLike, player: string, run: () => Promise<T>): Promise<T> {
    const target = `save:${player}`;
    const { compareSet, compareSetMany } = store;
    const fail = () => { throw new Error('Simulated player save outage'); };
    try {
        store.compareSet = async (key, ...rest) => key === target ? fail() : compareSet.call(store, key, ...rest);
        if (compareSetMany) {
            store.compareSetMany = async ops => ops.some(op => op.key === target) ? fail() : compareSetMany.call(store, ops);
        }
        return await run();
    } finally {
        store.compareSet = compareSet;
        store.compareSetMany = compareSetMany;
    }
}
