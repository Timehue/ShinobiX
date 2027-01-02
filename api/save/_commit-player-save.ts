/*
 * The one commit every player-save writer goes through (P0-5, step 3 of
 * docs/runbooks/currency-ledger-cutover.md).
 *
 * A save write that MOVES CURRENCY commits the save and its currency ledger
 * row (`ledger:currency:<name>`, api/_currency-ledger.ts) in ONE Postgres
 * transaction (kv.compareSetMany). The save's currency fields stay an exact
 * mirror of the ledger, so every existing reader of `character.ryo` keeps
 * working and a revert never loses money; what changes is that the two can no
 * longer disagree, and that every money write is checked against the ledger
 * before it lands.
 *
 * A write that does NOT move currency (the common autosave) takes the fast
 * path: the same single compare-and-set as before, with no ledger I/O at all.
 *
 * ── The check ────────────────────────────────────────────────────────────────
 * Before each money write the stored ledger row is classified against the
 * stored save it mirrors (classifyCurrencyLedger). Every status other than
 * `match` and `lagging` is counted, and the unexpected ones are logged; those
 * counts are the evidence the fail-closed step is gated on. Until that step
 * the save wins: the new row is always built from the balances being written.
 */
import type { KvCasOp, KvLike } from '../_storage.js';
import { clanBareSlug, clanRecordKey, safeName } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { storedValueEquals } from '../_stored-value.js';
import { isGuardedPlayerSaveKey, withinPlayerSaveCommit } from '../_save-write-guard.js';
import { SAVE_WRITE_MATCH_FIELDS, SAVE_WRITE_SEQ_FIELD, nextSaveWriteSeq, saveWriteSeq } from './_save-write-seq.js';
import { countGameMetric } from '../_game-metrics.js';
import { sampleSaveFieldMetrics } from './_save-field-metrics.js';
import {
    CURRENCY_LEDGER_FIELDS,
    balancesDiffer,
    buildCurrencyLedgerRow,
    classifyCurrencyLedger,
    currencyLedgerKey,
    projectBalances,
    recordCurrencyLedgerEvent,
    syncCurrencyLedger,
    type CurrencyLedger,
    type CurrencyLedgerEvent,
    type LedgerStatus,
} from '../_currency-ledger.js';

type SaveRecord = Record<string, unknown>;
type CommitStore = Pick<KvLike, 'get' | 'compareSet'> & Partial<Pick<KvLike, 'compareSetMany' | 'set'>>;

/** The event each counted status is recorded under; `match` and `lagging` are normal play. */
const STATUS_EVENT: Partial<Record<LedgerStatus, CurrencyLedgerEvent>> = {
    missing: 'ledger-created',
    legacy: 'ledger-upgraded',
    orphan: 'ledger-orphan',
    ahead: 'ledger-ahead',
    'lagging-different': 'ledger-lagging-different',
    divergent: 'ledger-divergent',
};

function num(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function characterOf(record: SaveRecord | null | undefined): SaveRecord | null {
    const character = record?.character;
    return character && typeof character === 'object' && !Array.isArray(character) ? character as SaveRecord : null;
}

/**
 * Whether a `divergent` ledger refuses the write. Report-only until the soak
 * gate in docs/runbooks/currency-ledger-cutover.md is met; that step flips
 * CURRENCY_LEDGER_GATE_ENFORCED in code. DISABLE_CURRENCY_LEDGER_GATE=1 is the
 * emergency opt-out once it is on.
 *
 * What the runbook's step 4 said must land with the flip is in place:
 * - The refusal is the clean one. The commit answers `false`, the same
 *   "nothing was written" every caller already handles as a lost
 *   compare-and-set: mutatePlayerSave runs the decision's onConflict (never
 *   onUnconfirmedWrite) and throws player-save-version-conflict, so handlers
 *   reply with the retryable SAVE_VERSION_CONFLICT_REPLY, and the generic
 *   autosave answers its 409. A thrown error would have reached the player as
 *   a 500, and the autosave has no catch for one.
 * - The operator repair: POST /api/admin/economy with
 *   `{ action: 'repair-currency-ledger', name }` rebuilds one held account's
 *   row from its save (reconcileCurrencyLedger with the gate bypassed), and
 *   `inspect-currency-ledger` shows the disagreement first. `npm run
 *   ledger:repair` does not: it honours the gate, so it holds the row too.
 */
export const CURRENCY_LEDGER_GATE_ENFORCED = false;

/** Test seam: forces the gate for writers that take no options (mutatePlayerSave). null = the shipped default. */
let gateOverrideForTests: boolean | null = null;
export function _setCurrencyLedgerGateForTests(enforced: boolean | null): void {
    gateOverrideForTests = enforced;
}

export function currencyLedgerGateEnforced(
    env: NodeJS.ProcessEnv = process.env,
    enforced: boolean = gateOverrideForTests ?? CURRENCY_LEDGER_GATE_ENFORCED,
): boolean {
    return enforced && env.DISABLE_CURRENCY_LEDGER_GATE !== '1';
}

/** Emergency opt-out: back to compare-and-set followed by a best-effort projection. */
export function currencyLedgerAtomicDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
    return env.DISABLE_CURRENCY_LEDGER_ATOMIC === '1';
}

export type PlayerSaveCommit = {
    /** Owner of the save; the ledger key is derived from it. */
    playerName: string;
    saveKey: string;
    /** The exact stored row this write replaces (null: the save must not exist). */
    expected: SaveRecord | null;
    /** The complete record to store. */
    intended: SaveRecord;
};

export type AtomicSaveProof = {
    key: string;
    expected?: unknown;
    value: unknown;
    ex?: number;
    /**
     * For a proof row other writers also change (Legacy stats, under their own
     * lock): rebuilds `value` on the row as it now stands. With it, a refusal
     * caused only by that row moving is retried once on the fresh row, as the
     * ledger row is below; without it such a refusal is the caller's conflict.
     */
    rebase?: (current: unknown) => unknown;
} | { key: string; expected: unknown; assertOnly: true; value?: never; ex?: never; rebase?: never };

/** Consume an existing authority row only if it still matches the one read.
 * A missing or replaced row refuses the entire save and ledger transaction. */
type ConsumeSaveProof = { key: string; expected: unknown; consume: true; value?: never; ex?: never; rebase?: never };

export type AtomicSaveTransaction = (AtomicSaveProof | ConsumeSaveProof) & {
    /** Related authority rows committed with this save; never other saves or currency ledgers. */
    additionalOps?: KvCasOp[];
};

export type ClanRosterRelease = { key: string; expected: SaveRecord; value: SaveRecord };

export type PlayerSaveCommitOptions = {
    /** A departure may remove this player from their own clan in the same transaction. */
    clanRelease?: ClanRosterRelease;
    /** Publish, verify or consume a proof with the save and ledger. */
    atomicProof?: AtomicSaveTransaction;
    /** Test seam for the fail-closed gate (defaults to CURRENCY_LEDGER_GATE_ENFORCED). */
    gateEnforced?: boolean;
    /** Test seam for the counter compare (defaults to SAVE_WRITE_SEQ_COMPARE); false matches the whole document. */
    counterCompare?: boolean;
    now?: number;
};

/**
 * Commit a player save, and — when it moves currency — its ledger row in the
 * same transaction. Resolves true when committed, false when the save (or the
 * ledger row) moved since it was read; nothing is written on false. Errors
 * propagate unchanged, so a caller's lost-reply read-back still applies: if the
 * save reads back as `intended`, the ledger row committed with it.
 *
 * The caller must hold the save's lock (`withKvLock('save:<name>')`), exactly as
 * for the plain compare-and-set this replaces.
 */
export function commitPlayerSaveRecord(
    store: CommitStore,
    commit: PlayerSaveCommit,
    opts: PlayerSaveCommitOptions = {},
): Promise<boolean> {
    // The scope the runtime raw-write guard (api/_save-write-guard.ts) treats
    // as the sanctioned path for a player-save write.
    return withinPlayerSaveCommit(async () => {
        const committed = await commitPlayerSaveAttempts(store, commit, opts);
        // Live load counters (api/_game-metrics.ts): writes, and refused compares.
        countGameMetric(committed ? 'save.commit' : 'save.conflict');
        // Save-split phase 0: sampled field sizes and which writer changed what.
        if (committed) sampleSaveFieldMetrics(commit.expected as Record<string, unknown> | null, commit.intended as Record<string, unknown>);
        return committed;
    });
}

async function commitPlayerSaveAttempts(store: CommitStore, commit: PlayerSaveCommit, opts: PlayerSaveCommitOptions): Promise<boolean> {
    {
        commit = stampSaveWriteSeq(commit);
        if (await commitInScope(store, commit, opts)) return true;
        const proof = opts.atomicProof;
        if (!proof?.rebase) return false;
        // Retry only when the save is exactly as read and the proof row is not:
        // the save lock is held, so that row is the only thing that moved.
        if (!storedValueEquals(await store.get<SaveRecord>(commit.saveKey), commit.expected)) return false;
        const current = (await store.get(proof.key)) ?? null;
        if (storedValueEquals(current, proof.expected ?? null)) return false;
        return commitInScope(store, commit, {
            ...opts,
            atomicProof: { key: proof.key, expected: current, value: proof.rebase(current), ex: proof.ex,
                additionalOps:proof.additionalOps },
        });
    }
}


/*
 * ── The write counter (full-game audit P5, phase 2) ──────────────────────────
 * Every commit raises the save's `_writeSeq` (api/save/_save-write-seq.ts) to
 * one above both the row it replaces and the record it writes, and the row is
 * replaced only if the stored counter is still the one the caller read. So no
 * two committed states of a save share a counter, including the two writers
 * that deliberately leave `_saveVersion` alone (the idle-recovery settle in
 * api/_elapsed-state.ts and api/admin/slim-player-saves.ts), and a restore
 * lands above the live row AND the backup, where no writer holding either can
 * match it.
 *
 * The counter is written into the caller's own `intended` object, on purpose:
 * callers confirm a lost reply by reading the save back and comparing it with
 * that object, and chain a second write on it as the next `expected`.
 *
 * A stored row with no counter (written before this existed, or by a build
 * that predates it) is matched on the whole document, exactly as before, and
 * the write that replaces it adopts counter 1.
 */
export const SAVE_WRITE_SEQ_COMPARE = true;

function stampSaveWriteSeq(commit: PlayerSaveCommit): PlayerSaveCommit {
    // A caller that passes one object as both sides keeps its base counter.
    const expected = commit.expected && commit.expected === commit.intended ? { ...commit.expected } : commit.expected;
    commit.intended[SAVE_WRITE_SEQ_FIELD] = nextSaveWriteSeq(expected, commit.intended);
    return expected === commit.expected ? commit : { ...commit, expected };
}

/**
 * The save's own compare-and-set step: on the counter when the stored row has
 * one. A `save:` row that is not a player save (the admin content slots) keeps
 * the whole-document match: those rows also have a sanctioned raw writer
 * (api/admin/content-publish.ts), which does not raise the counter.
 */
function saveCasMatch(saveKey: string, expected: SaveRecord | null, opts: PlayerSaveCommitOptions): { matchFields: readonly string[] } | undefined {
    if (saveKey.startsWith('save:') && !isGuardedPlayerSaveKey(saveKey)) return undefined;
    return (opts.counterCompare ?? SAVE_WRITE_SEQ_COMPARE) && saveWriteSeq(expected) > 0
        ? { matchFields: SAVE_WRITE_MATCH_FIELDS }
        : undefined;
}

async function commitInScope(
    store: CommitStore,
    commit: PlayerSaveCommit,
    opts: PlayerSaveCommitOptions,
): Promise<boolean> {
    const { playerName, saveKey, expected, intended } = commit;
    const match = saveCasMatch(saveKey, expected, opts);
    const saveOp: KvCasOp = { op: 'cas', key: saveKey, expected, value: intended, ...match };
    const proof = opts.atomicProof;
    if (proof && (proof.key.startsWith('save:') || proof.key.startsWith('ledger:') || !store.compareSetMany)) {
        throw new Error('Invalid atomic player-save proof');
    }
    const proofOps: KvCasOp[] = !proof ? [] : 'assertOnly' in proof
        ? [{ op: 'assert', key: proof.key, expected: proof.expected }]
        : 'consume' in proof
            ? [{ op: 'delete', key: proof.key, expected: proof.expected }]
            : [{ op: 'cas', key: proof.key, expected: proof.expected ?? null, value: proof.value, ex: proof.ex }];
    if (proof?.additionalOps!==undefined) {
        if (!Array.isArray(proof.additionalOps) || proof.additionalOps.length>64 ||
            proof.additionalOps.some(op=>!op || !['cas','assert','delete'].includes(op.op) || typeof op.key!=='string' ||
                !op.key || op.key.startsWith('save:') || op.key.startsWith('ledger:')))
            throw new Error('Invalid additional player-save authority');
        proofOps.push(...proof.additionalOps);
        if (new Set(proofOps.map(op=>op.key)).size!==proofOps.length)
            throw new Error('Duplicate player-save authority');
    }
    // Clan membership spans this player and one shared roster. Never make
    // save:* an allowed proof key. Derive and check this specific pairing
    // from the old player save, and refuse it if the member is still listed.
    const release = opts.clanRelease;
    if (release) {
        const oldClan = clanBareSlug(String(characterOf(expected)?.clan ?? ''));
        if (proof || !store.compareSetMany || !oldClan || release.key !== clanRecordKey(oldClan)
            || !isGuardedPlayerSaveKey(saveKey) || saveKey !== `save:${safeName(playerName)}`
            || characterOf(intended)?.clan !== null
            || (release.expected.name && clanBareSlug(String(release.expected.name)) !== oldClan)
            || release.expected.name !== release.value.name
            || characterOf(release.expected) || characterOf(release.value)
            || !Array.isArray(release.value.members)
            || release.value.members.some(member => safeName(String(member?.name ?? '')) === safeName(playerName))) {
            throw new Error('Invalid clan membership release');
        }
        proofOps.push({ op: 'cas', key: release.key, expected: release.expected, value: release.value });
    }
    const after = projectBalances(characterOf(intended));
    const movesCurrency = Object.keys(after).length > 0
        && balancesDiffer(projectBalances(characterOf(expected)), after);

    // Fast path: currency did not move, so the ledger cannot have become more
    // wrong. One compare-and-set, exactly as before this helper existed.
    if (!movesCurrency) return proofOps.length
        ? await store.compareSetMany!([saveOp, ...proofOps])
        : await store.compareSet(saveKey, expected, intended, match);

    if (!store.compareSetMany || currencyLedgerAtomicDisabled()) {
        // The emergency switch takes the LEDGER row out of the transaction. A
        // proof (a receipt, a consumed token, a shared row) still has to land
        // with the save or not at all, exactly as it does on the fast path
        // above for a write that moves no currency. Refusing here instead made
        // every proof-carrying payout fail for as long as the switch was on.
        if (proofOps.length && !store.compareSetMany) {
            throw new Error('Atomic authority proofs require a transactional store');
        }
        const committed = proofOps.length
            ? await store.compareSetMany!([saveOp, ...proofOps])
            : await store.compareSet(saveKey, expected, intended, match);
        if (committed && store.set) {
            await syncCurrencyLedger(playerName, intended, {
                kv: store as Pick<KvLike, 'get' | 'set'>,
                previousCharacter: characterOf(expected),
            });
        }
        return committed;
    }

    const ledgerKey = currencyLedgerKey(playerName);
    // Two attempts: the second only when the SAVE is unchanged, i.e. the ledger
    // row alone moved (an older process's best-effort projection during a deploy
    // overlap, or an unlocked audit repair). The save lock is held throughout.
    for (let attempt = 1; ; attempt++) {
        const ledger = await store.get<CurrencyLedger>(ledgerKey);
        const status = classifyCurrencyLedger(expected, ledger);
        if (status === 'divergent' && currencyLedgerGateEnforced(process.env, opts.gateEnforced)) {
            // Refused before anything is sent: a definite "nothing written",
            // answered exactly like a lost compare-and-set (see the gate above).
            reportStatus(playerName, status, expected, ledger);
            console.error('[currency-ledger] money write REFUSED: the ledger is held for review', safeLogValue(playerName));
            return false;
        }
        // An orphan belongs to a deleted account: nothing of it carries over.
        const continuing = status === 'orphan' ? null : ledger;
        const ops: KvCasOp[] = [
            saveOp,
            { op: 'cas', key: ledgerKey, expected: ledger ?? null, value: buildCurrencyLedgerRow(playerName, intended, continuing, opts.now) },
            ...proofOps,
        ];
        if (await store.compareSetMany(ops)) {
            // Counted only once committed: a caller without the save lock (the
            // ranked-season rollover) can classify a save it then loses the
            // race for, and that row state was never acted on.
            reportStatus(playerName, status, expected, ledger);
            return true;
        }
        if (attempt >= 2) return false;
        // Retry only for the one refusal this helper can explain and repair:
        // the save is exactly as read, and the ledger row is not. Anything else
        // (the save moved, or a refusal with both rows unchanged) is the
        // caller's conflict, answered as before.
        if (!storedValueEquals(await store.get<SaveRecord>(saveKey), expected)) return false;
        if (storedValueEquals(await store.get<CurrencyLedger>(ledgerKey), ledger)) return false;
        void recordCurrencyLedgerEvent('ledger-race');
    }
}

/** The player a `save:<name>` key belongs to. */
export function playerNameOfSaveKey(saveKey: string): string {
    return saveKey.startsWith('save:') ? saveKey.slice('save:'.length) : saveKey;
}

/**
 * Drop-in for `store.compareSet(saveKey, expected, intended)` on a player save:
 * the same true/false contract, with the currency ledger committed alongside
 * when the write moves currency.
 */
export function commitPlayerSave(
    store: CommitStore,
    saveKey: string,
    expected: SaveRecord | null,
    intended: SaveRecord,
): Promise<boolean> {
    return commitPlayerSaveRecord(store, { playerName: playerNameOfSaveKey(saveKey), saveKey, expected, intended });
}

/**
 * The exact-acceptance variant (the rule of compareSetExactKvRow): the write is
 * accepted only when the save reads back as `intended`, which also adopts a
 * write whose acknowledgement was lost. Otherwise the commit's own error, or
 * `kv-compare-set-unconfirmed:<key>`, is thrown.
 */
export async function commitPlayerSaveExact(store: CommitStore, commit: PlayerSaveCommit): Promise<void> {
    let writeError: unknown;
    try {
        await commitPlayerSaveRecord(store, commit);
    } catch (error) {
        writeError = error;
    }
    const readback = await store.get(commit.saveKey).catch(() => null);
    if (storedValueEquals(readback, commit.intended)) return;
    if (writeError) throw writeError;
    throw new Error(`kv-compare-set-unconfirmed:${commit.saveKey}`);
}

function reportStatus(playerName: string, status: LedgerStatus, save: SaveRecord | null, ledger: CurrencyLedger | null): void {
    const event = STATUS_EVENT[status];
    if (!event) return;
    void recordCurrencyLedgerEvent(event);
    // Creating or upgrading a row is the expected backfill: counted, not logged.
    if (status === 'missing' || status === 'legacy') return;
    const detail = {
        status,
        saveVersion: num(save?._saveVersion),
        ledgerVersion: num(ledger?.saveVersion),
        mismatched: CURRENCY_LEDGER_FIELDS
            .map((field) => ({ field, save: num(characterOf(save)?.[field]), ledger: num(ledger?.balances?.[field]) }))
            .filter((entry) => entry.save !== entry.ledger),
    };
    if (status === 'divergent') {
        console.error('[currency-ledger] DIVERGENT', safeLogValue(playerName), safeLogValue(JSON.stringify(detail)));
    } else {
        console.warn(`[currency-ledger] ${status}`, safeLogValue(playerName), safeLogValue(JSON.stringify(detail)));
    }
}
