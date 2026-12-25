import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * P0-2 settlement-contract characterization
 * (docs/architecture/reward-settlement-contract.md).
 *
 * Every known payout endpoint is inventoried with the idempotency mechanism it
 * uses and a source marker proving that mechanism is still present. If a
 * rewrite drops an endpoint's replay protection — or a new payout endpoint
 * ships without joining this table — this fails.
 *
 * Markers are deliberately coarse (helper names / receipt field names): the
 * goal is drift detection, not behavior simulation. Behavior lives in each
 * endpoint's own unit tests.
 */

type Mechanism =
    | 'in-save-receipt'      // receipt/stamp/latch written in the payout write
    | 'single-use-token'     // consume gated on delete rowcount
    | 'economy-tx'           // reserve → complete journal (multi-record settlements)
    | 'nx-marker'            // legacy NX once-marker (no new users)
    | 'state-machine';       // payout write transitions the gating state

const INVENTORY: ReadonlyArray<{ file: string; mechanism: Mechanism; markers: readonly (string | RegExp)[] }> = [
    { file: 'world/resource.ts', mechanism: 'economy-tx', markers: ['reserveEconomyTx', 'completeEconomyTx', 'onUnconfirmedWrite', 'resolveResourceAttempt'] },
    { file: 'world/_resource-gathering.ts', mechanism: 'in-save-receipt', markers: ['state.receipts.find', 'receipts: [...state.receipts, receipt]'] },
    { file: 'shop/settle.ts', mechanism: 'in-save-receipt', markers: ['parseSettlementRequestId'] },
    { file: 'inventory/sell.ts', mechanism: 'in-save-receipt', markers: ['parseSettlementRequestId'] },
    { file: 'craft/forge.ts', mechanism: 'in-save-receipt', markers: ['redeemedCrafts'] },
    { file: 'craft/named.ts', mechanism: 'in-save-receipt', markers: ['redeemedNamedForges'] },
    { file: 'craft/schematic.ts', mechanism: 'in-save-receipt', markers: ['redeemedSchematicBuilds'] },
    { file: 'missions/report-ai-fight.ts', mechanism: 'in-save-receipt', markers: ['redeemedAiFightRewards'] },
    { file: 'missions/claim-mission.ts', mechanism: 'in-save-receipt', markers: ['claimedServerMissions'] },
    { file: 'missions/report-raid.ts', mechanism: 'single-use-token', markers: ['consumeSingleUseToken'] },
    { file: 'missions/report-pet-event.ts', mechanism: 'single-use-token', markers: ['redeemedPetExpeditionTokens'] },
    // Daily-mission profession XP and newbie ryo: the completion records a
    // pending grant, and the credit stamps its id into serverSettlementReceipts.
    { file: 'missions/_progress.ts', mechanism: 'in-save-receipt', markers: ['inspectSettlementReceipt', 'receiptAbsenceProvable', 'appendSettlementReceipt', 'pendingXpGrants', 'pendingRyoGrants'] },
    { file: 'world/explore.ts', mechanism: 'in-save-receipt', markers: ['redeemedSectorExplorations'] },
    { file: 'world/open-chest.ts', mechanism: 'in-save-receipt', markers: ['redeemedAncientChests'] },
    { file: 'pet/befriend.ts', mechanism: 'in-save-receipt', markers: ['redeemedPetEncounters'] },
    { file: 'pet/battle-result.ts', mechanism: 'single-use-token', markers: ['redeemedPetBattleTokens', 'redeemedPetRankedMatchTokens'] },
    { file: 'pet/showdown.ts', mechanism: 'in-save-receipt', markers: ['redeemedPetBattleTokens'] },
    { file: 'pet/gauntlet.ts', mechanism: 'in-save-receipt', markers: ['redeemedPetGauntletRuns'] },
    { file: 'story/settle.ts', mechanism: 'in-save-receipt', markers: ['redeemedStoryBattles'] },
    { file: 'hollow-gate/settle.ts', mechanism: 'in-save-receipt', markers: ['redeemedHollowGateRuns'] },
    { file: 'hollow-gate/combat-settle.ts', mechanism: 'nx-marker', markers: [/hg-combat-paid|nx:\s*true/] },
    { file: 'hunter/rank-up.ts', mechanism: 'in-save-receipt', markers: ['actionId'] },
    { file: 'pvp/claim-rewards.ts', mechanism: 'in-save-receipt', markers: ['serverSettlementReceipts'] },
    { file: 'weekly-boss.ts', mechanism: 'nx-marker', markers: [/nx:\s*true/] },
    { file: 'towers/settle.ts', mechanism: 'nx-marker', markers: [/[Rr]eceipt/] },
    { file: 'festival/rally.ts', mechanism: 'in-save-receipt', markers: ['mutatePlayerSave', 'checkpointChampionship'] },
    { file: 'festival/caravan.ts', mechanism: 'in-save-receipt', markers: ['mutatePlayerSave', 'advanceCaravan'] },
    { file: 'events/claim.ts', mechanism: 'in-save-receipt', markers: ['claimBuiltinEvent'] },
    { file: 'achievements/sync.ts', mechanism: 'in-save-receipt', markers: ['mutatePlayerSave'] },
    { file: 'player/daily-login.ts', mechanism: 'in-save-receipt', markers: ['lastLoginRewardDate'] },
    { file: 'bank/claim-interest.ts', mechanism: 'in-save-receipt', markers: ['lastBankInterestAt'] },
    { file: 'clan/mission/claim.ts', mechanism: 'in-save-receipt', markers: ['settleMissionCredit', 'finishMissionReceipt'] },
    { file: 'clan/mission/_settlement.ts', mechanism: 'in-save-receipt', markers: ['reserveEconomicReceipt', 'commitEconomicReceipt', 'clanMissionSettlements', 'kv.compareSet'] },
    { file: 'clan/exchange/purchase.ts', mechanism: 'economy-tx', markers: ['settleClanExchangeTreasury'] },
    { file: 'clan/exchange/_settlement.ts', mechanism: 'economy-tx', markers: ['beginDurableSettlement', 'completeDurableSettlement', 'clanExchangeSettlements', 'proofToken', 'writeVersionedPlayerSave', 'kv.compareSet'] },
    { file: 'clan/treasury/transfer.ts', mechanism: 'state-machine', markers: ['settleCrossKeyTransfer'] },
    { file: 'village/treasury/transfer.ts', mechanism: 'state-machine', markers: ['settleCrossKeyTransfer'] },
    { file: 'card-clash/open-pack.ts', mechanism: 'state-machine', markers: ['mutatePlayerSave'] },
    { file: 'card-clash/ai-move.ts', mechanism: 'in-save-receipt', markers: ['redeemedCardClashAiSessions'] },
    { file: 'player/trade.ts', mechanism: 'economy-tx', markers: ['reserveEconomyTx', 'failEconomyTx', 'tradeNonceKey'] },
    // A trade's two writes each carry an in-save receipt, which is what lets a
    // retry of its nonce, or the admin reconcile, finish it exactly once.
    { file: 'player/_trade-settlement.ts', mechanism: 'in-save-receipt', markers: ['trade:nonce:', 'inspectSettlementReceipt', 'receiptAbsenceProvable', 'appendSettlementReceipt'] },
    { file: 'cron/_ranked-season.ts', mechanism: 'in-save-receipt', markers: ['SEASON_SETTLEMENT_RECEIPTS_FIELD', 'settleRankedSeasonCharacter'] },
    // Retry-safe save->shared settlements (issue #179, api/_save-debit-saga.ts):
    // an in-save receipt on the debit, a shared-record receipt on the credit,
    // and an economy-tx journal the admin economy view lists until it finishes.
    { file: '_save-debit-saga.ts', mechanism: 'economy-tx', markers: ['inspectSettlementReceipt', 'inspectSharedCredit', 'receiptAbsenceProvable', 'markEconomyTx'] },
    { file: 'sector/shrine-offer.ts', mechanism: 'economy-tx', markers: ['runSaveDebitSaga', 'SHRINE_OFFER_SAGA', 'parseSettlementRequestId'] },
    { file: 'clan/treasury/donate.ts', mechanism: 'economy-tx', markers: ['runSaveDebitSaga', 'CLAN_DONATION_SAGA', 'parseSettlementRequestId'] },
    { file: 'clan/_program.ts', mechanism: 'economy-tx', markers: ['runSaveDebitSaga','CLAN_PROJECT_SAGA','parseSettlementRequestId','week.claimed[id]','kv.compareSet'] },
    { file: 'clan/war/_campaign-service-cancel.ts', mechanism: 'state-machine', markers: ['feeRefundedAt','refundCampaignPersonalFee','kv.compareSetMany','declarationPayment'] },
    { file: 'village/treasury/donate.ts', mechanism: 'economy-tx', markers: ['runSaveDebitSaga', 'VILLAGE_DONATION_SAGA', 'parseSettlementRequestId'] },
    // Bounty placement is the saga above; the payout (issue #180) reserves the
    // head on the board before an in-save-receipted credit.
    { file: 'pvp/bounty.ts', mechanism: 'state-machine', markers: ['runSaveDebitSaga', 'BOUNTY_PLACE_SAGA', 'reserveBountyClaim', 'payPendingBountyClaim', 'writeDuelBountyRecord'] },
    { file: 'pvp/_bounty-settle.ts', mechanism: 'state-machine', markers: ['reserveBountyClaim', 'payPendingBountyClaim'] },
    { file: 'pvp/_bounty-claim.ts', mechanism: 'in-save-receipt', markers: ['inspectSettlementReceipt', 'receiptAbsenceProvable', 'appendSettlementReceipt'] },
    // Payout endpoints issue #19 found missing from this inventory.
    { file: 'tebex/webhook.ts', mechanism: 'in-save-receipt', markers: ['redeemedTebexPurchases'] },
    // The reversal's durable record commits in the debit's own transaction and
    // is CAS'd from the state it read, so a redelivery takes nothing twice.
    { file: 'tebex/_reversal.ts', mechanism: 'state-machine', markers: ['atomicProof', "state: 'reversed'", "previous?.state === 'reversed'"] },
    { file: 'village/claim-daily-agenda.ts', mechanism: 'in-save-receipt', markers: ['claimedVillageAgendaDate', 'agendaClaimReceipts'] },
    { file: 'village/claim-map-control.ts', mechanism: 'in-save-receipt', markers: ['claimedMapControlDate', 'writeVersionedPlayerSave'] },
    // Clan Honor Seal pool (issue #179 sibling): the donation keeps its own
    // journal and receipts; a founder's gift is a cross-key settlement.
    { file: 'clan/seal-pool/donate.ts', mechanism: 'economy-tx', markers: ['beginDurableSettlement', 'inspectPlayerReceipt', 'receiptAbsenceProvable'] },
    { file: 'clan/seal-pool/distribute.ts', mechanism: 'state-machine', markers: ['settleCrossKeyTransfer'] },
    { file: '_cross-key-settlement.ts', mechanism: 'state-machine', markers: ['inspectPlayerReceipt', 'receiptAbsenceProvable'] },
    // The village tax's treasury share (save debit -> village row credit) and
    // the parked Kage stake refunds, found by the same audit.
    { file: '_war-tax-apply.ts', mechanism: 'economy-tx', markers: ['runSaveDebitSaga', 'VILLAGE_TAX_SAGA'] },
    { file: 'village/_kage-inactivity.ts', mechanism: 'in-save-receipt', markers: ['inspectSettlementReceipt', 'receiptAbsenceProvable', 'appendSettlementReceipt'] },
    // Stakes that open something on a shared row, moved onto the saga.
    { file: 'village/hollow-gate-unlock.ts', mechanism: 'economy-tx', markers: ['kv.compareSetMany', 'economyTxKey', "funding: 'treasury'", 'parseSettlementRequestId'] },
    { file: 'clan/war/declare.ts', mechanism: 'economy-tx', markers: ['declareClanWarCampaign', 'parseSettlementRequestId'] },
    { file: 'clan/war/_campaign-declare.ts', mechanism: 'economy-tx', markers: ['runSaveDebitSaga', 'CLAN_WAR_DECLARE_SAGA', 'claimClanWarReservations', 'publishPoolDeclaration'] },
    { file: 'clan/war/_pool-declaration.ts', mechanism: 'economy-tx', markers: ['kv.compareSetMany', 'economyTxKey', "state:'complete'", 'clanWarReservationKey'] },
    { file: 'clan/war/_campaign-provisions.ts', mechanism: 'state-machine', markers: ['kv.compareSetMany', 'activatedAt:now', 'provisionCost'] },
    { file: 'clan/war/_campaign-rewards.ts', mechanism: 'in-save-receipt', markers: ['mutatePlayerSave', 'clanWarRewardReceipts', 'campaignRewardId', 'fingerprint'] },
    { file: 'village/kage-challenge.ts', mechanism: 'economy-tx', markers: ['runSaveDebitSaga', 'KAGE_CHALLENGE_DECLARE_SAGA', 'parseSettlementRequestId'] },
];

const read = (rel: string) => readFileSync(join(process.cwd(), 'api', rel), 'utf8');

describe('reward-settlement contract inventory', () => {
    for (const entry of INVENTORY) {
        it(`${entry.file} keeps its ${entry.mechanism} idempotency mechanism`, () => {
            const source = read(entry.file);
            for (const marker of entry.markers) {
                if (typeof marker === 'string') {
                    assert.ok(
                        source.includes(marker),
                        `${entry.file} lost its settlement marker "${marker}" — `
                        + 'see docs/architecture/reward-settlement-contract.md before changing replay protection',
                    );
                } else {
                    assert.match(source, marker);
                }
            }
        });
    }

    it('a settled Showdown session survives its own response, so a dropped reply can be retried', () => {
        // The reward is written under the save lock with a receipt BEFORE the
        // response is known to have landed. Deleting the session at that moment
        // made a dropped reply unrecoverable: the retry found nothing and the
        // client told the winner "no result was recorded" for a fight they had
        // won and been paid for. The endpoint must RETAIN the finished session
        // so the retry hits the already-resolved branch, which the receipt makes
        // idempotent.
        const source = read('pet/showdown.ts');
        const settlingStart = source.indexOf('Finishing turn');
        const settlingEnd = source.indexOf("return res.status(200).json({ ok: true, events, state: viewOf(session), ...settlement });", settlingStart);
        assert.ok(settlingStart >= 0 && settlingEnd > settlingStart, 'the terminal settlement block must remain discoverable');
        const settling = source.slice(settlingStart, settlingEnd);
        assert.doesNotMatch(
            settling,
            /kv\.del\(key\)/,
            'the settling turn must not delete the session — a dropped response would be unrecoverable',
        );
        assert.match(
            settling,
            /if \(!replayed\) await kv\.set\(key, session, \{ ex: SESSION_TTL_SECONDS \}\)/,
            'the settling turn must persist the finished session to its normal TTL',
        );
        assert.match(
            source,
            /if \(session\.finished\) \{/,
            'the retry path (already-resolved -> no new events -> settle) must still exist',
        );
    });

    it('every currency-mutating settlement passes failClosed to its lock (spot inventory)', () => {
        // The full lock audit lives in docs/audits/concurrency-and-locking-audit.md;
        // this pins the currency-path convention on the highest-value endpoints.
        assert.match(read('pvp/claim-rewards.ts'), /failClosed:\s*true/, 'pvp/claim-rewards.ts must lock failClosed');
        // player/trade.ts takes both save locks through mutatePlayerSaves.
        assert.match(read('player/trade.ts'), /mutatePlayerSaves</, 'player/trade.ts must lock both saves through mutatePlayerSaves');
        assert.match(read('save/_mutate-player-save.ts'), /const lockOptions = \{ failClosed: true/, 'mutatePlayerSaves must lock failClosed');
        for (const rel of ['clan/treasury/transfer.ts', 'village/treasury/transfer.ts']) {
            assert.match(read(rel), /settleCrossKeyTransfer/, `${rel} must use the shared cross-key settlement lock`);
        }
        const shared = read('_cross-key-settlement.ts');
        assert.match(shared, /failClosed:\s*true/, 'shared cross-key settlement helper must lock failClosed');
        assert.match(read('_save-debit-saga.ts'), /failClosed:\s*true/, 'the save->shared settlement saga must lock failClosed');
    });

    it('server-owned journals on shared rows cannot be written by a client save', () => {
        // Each is read as proof that a server write already happened, so a blob
        // that could forge or clear one could skip a debit or repeat a credit
        // (api/village/treasury/transfer-receipt-forgery.test.ts drives both).
        const village = read('_village-state-validate.ts');
        // warSpoilsReceipts: the won-war spoils journal (api/world-state.ts
        // settleVillageWarSpoils) — a cleared receipt would debit a loser twice.
        assert.match(village, /for \(const journal of \['settlementReceipts', 'agendaClaimReceipts', 'warSpoilsReceipts'\] as const\)/);
        assert.match(read('_clan-save-validate.ts'), /'settlementReceipts'/);
    });
});
