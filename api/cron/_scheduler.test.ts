import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { clanBossLeaseName } from './_scheduler.js';

test('the ranked settlement sweep runs on its own leased tick and stops with the scheduler', () => {
    // Behaviour is covered through fireRankedSettlementSweep in
    // api/pvp/_player-ranked-settlement-recovery.integration.test.ts; this pins
    // that the always-on server actually schedules it.
    const source = readFileSync('api/cron/_scheduler.ts', 'utf8');
    assert.match(source, /setInterval\(\(\) => void fireRankedSettlementSweep\(\), RANKED_SETTLEMENT_TICK_MS\)/);
    assert.match(source, /withScheduledJobLease\(\s*'player-ranked-settlement',/);
    assert.match(source, /clearInterval\(_rankedSettlementInterval\)/);
    assert.match(source, /clearTimeout\(_rankedSettlementBootTimeout\)/);
});

test('sector wars settle on their own leased 5-minute tick, not only at 03:00', () => {
    // A 72h war ends at whatever hour it was declared; waiting for the daily
    // pass left a finished war unflipped for up to a day.
    const source = readFileSync('api/cron/_scheduler.ts', 'utf8');
    assert.match(source, /const SECTOR_WAR_SETTLE_TICK_MS = 5 \* 60_000;/);
    assert.match(source, /setInterval\(\(\) => void fireSectorWarSettlement\(\), SECTOR_WAR_SETTLE_TICK_MS\)/);
    assert.match(source, /withScheduledJobLease\(\s*'sector-war-settle',\s*\(\) => settleDueSectorWars\(\),/);
    assert.match(source, /if \(_sectorWarSettleRunning \|\| !villageWarMapEnabled\(\)\) return;/);
    assert.match(source, /clearInterval\(_sectorWarSettleInterval\)/);
});

test('coast land settles on its own leased 5-minute tick, with an overlap guard', () => {
    // A contest closes 72 hours after it was declared, at whatever hour that is.
    const source = readFileSync('api/cron/_scheduler.ts', 'utf8');
    assert.match(source, /const COAST_LAND_SETTLE_TICK_MS = 5 \* 60_000;/);
    assert.match(source, /setInterval\(\(\) => void fireCoastLandSettlement\(\), COAST_LAND_SETTLE_TICK_MS\)/);
    assert.match(source, /withScheduledJobLease\(\s*'coast-land-settle',\s*\(\) => runCoastLandTick\(\),/);
    assert.match(source, /if \(_coastLandSettleRunning\) return;/);
    assert.match(source, /clearInterval\(_coastLandSettleInterval\)/);
});

test('the village-war daily pass releases its lease on an unfinished day and is caught up after restarts', () => {
    // The day's lease used to be held for 20 hours after ANY run, so a village
    // that failed (a contended lock, a storage blip) waited a whole day, and a
    // restart spanning 03:00 UTC skipped the day outright. Behaviour is covered in
    // api/cron/_scheduler-village-war.integration.test.ts; this pins the wiring.
    const source = readFileSync('api/cron/_scheduler.ts', 'utf8');
    assert.match(source, /villageWar: 30 \* 60,/);
    assert.match(source, /runLeasedJob\(\s*'village-war-daily',\s*LEASE_TTL\.villageWar,[\s\S]{0,200}?\(result\) => result\.complete,?\s*\)/);
    assert.match(source, /const w = await runLeasedVillageWarDailyPass\(\);/);
    assert.match(source, /setInterval\(\(\) => void fireVillageWarDailyCatchUp\(\), VILLAGE_WAR_CATCHUP_TICK_MS\)/);
    assert.match(source, /_villageWarCatchUpBootTimeout = setTimeout\(\(\) => \{\s*_villageWarCatchUpBootTimeout = null;\s*void fireVillageWarDailyCatchUp\(\);\s*\}, VILLAGE_WAR_CATCHUP_BOOT_DELAY_MS\)/);
    assert.match(source, /clearInterval\(_villageWarCatchUpInterval\)/);
    assert.match(source, /clearTimeout\(_villageWarCatchUpBootTimeout\)/);
});

test('stuck player trades are recovered on the leased settlement tick', () => {
    // Behaviour is covered through recoverPendingPlayerTrades in
    // api/player/_trade-settlement.test.ts; this pins that the always-on server
    // runs it, inside the same lease as the other settlement recoveries.
    const scheduler = readFileSync('api/cron/_scheduler.ts', 'utf8');
    assert.match(scheduler, /import \{ fireSettlementReconciliation \} from '\.\/_settlement-tick\.js'/);
    assert.match(scheduler, /setInterval\(\(\) => void fireSettlementReconciliation\(\), SETTLEMENT_RECONCILIATION_TICK_MS\)/);
    const source = readFileSync('api/cron/_settlement-tick.ts', 'utf8');
    const lease = source.search(/withScheduledJobLease\(\s*'settlement-reconciliation',/);
    assert.ok(lease >= 0, 'the settlement-reconciliation lease exists');
    const tick = source.slice(lease, source.indexOf('return runSettlementReconciliation(', lease));
    assert.match(tick, /await recoverPendingExchangeListings\(\)/);
    assert.match(tick, /await recoverExpiredExchangeAuctions\(\)/);
    assert.match(tick, /await recoverPendingMentorSettlements\(/);
    assert.match(tick, /await recoverPendingPlayerTrades\(\)/);
});

test('the currency-ledger sweep runs on its own leased tick after boot and stops with the scheduler', () => {
    // Behaviour is covered in api/cron/_currency-ledger-sweep.test.ts; this pins
    // that the always-on server runs the backfill the cutover runbook relies on.
    const source = readFileSync('api/cron/_scheduler.ts', 'utf8');
    assert.match(source, /setInterval\(\(\) => void fireCurrencyLedgerSweep\(\), CURRENCY_LEDGER_SWEEP_TICK_MS\)/);
    assert.match(source, /withScheduledJobLease\(\s*'currency-ledger-sweep',\s*\(\) => runCurrencyLedgerSweep\(\),/);
    assert.match(source, /_currencyLedgerSweepBootTimeout = setTimeout\(\(\) => \{\s*_currencyLedgerSweepBootTimeout = null;\s*void fireCurrencyLedgerSweep\(\);\s*\}, CURRENCY_LEDGER_SWEEP_BOOT_DELAY_MS\)/);
    assert.match(source, /clearInterval\(_currencyLedgerSweepInterval\)/);
    assert.match(source, /clearTimeout\(_currencyLedgerSweepBootTimeout\)/);
});

test('the 5-minute sweeps make their first pass after boot, staggered, never at listen time', () => {
    // At listen time /health is already green and the reconnect wave is landing
    // on the same small pool; the first passes wait 20-60 s, one at a time.
    const source = readFileSync('api/cron/_scheduler.ts', 'utf8');
    const start = source.slice(source.indexOf('export function startSnapshotCron'), source.indexOf('export function stopSnapshotCron'));
    for (const [key, fire] of [['settlement', 'fireSettlementReconciliation(true)'], ['clanBossParty', 'fireClanBossPartySweep()'],
        ['territoryLifecycle', 'fireTerritoryLifecycleSweep()'], ['sectorWar', 'fireSectorWarSettlement()'], ['coastLand', 'fireCoastLandSettlement()']] as const) {
        assert.ok(start.includes(`afterBoot(BOOT_SWEEP_STAGGER_MS.${key}, () => void ${fire});`), `${fire} waits for its boot slot`);
        assert.ok(!new RegExp(`^\\s*void ${fire.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')};`, 'm').test(start), `${fire} no longer fires at listen time`);
    }
    const stagger = source.match(/const BOOT_SWEEP_STAGGER_MS = \{([^}]*)\}/)![1];
    const delays = [...stagger.matchAll(/(\d+)_000/g)].map(m => Number(m[1]) * 1000);
    assert.deepEqual(delays, [...delays].sort((a, b) => a - b), 'one at a time');
    assert.ok(delays.every(ms => ms < 5 * 60_000), 'each first pass lands well inside its own 5-minute tick');
    assert.match(source, /for \(const timer of _bootSweepTimeouts\.splice\(0\)\) clearTimeout\(timer\);/, 'stop clears pending first passes');
});

test('clan-boss lease changes at the Monday UTC week boundary', () => {
    const sundayBoot = Date.UTC(2026, 7, 9, 23, 50);
    const mondayTick = Date.UTC(2026, 7, 10, 3, 0);
    assert.notEqual(clanBossLeaseName(sundayBoot), clanBossLeaseName(mondayTick));
});

test('clan-boss replicas share the same lease within one logical week', () => {
    const monday = Date.UTC(2026, 7, 10, 3, 0);
    const friday = Date.UTC(2026, 7, 14, 18, 0);
    assert.equal(clanBossLeaseName(monday), clanBossLeaseName(friday));
});
