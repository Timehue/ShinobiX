import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('authoritative balance response migration', () => {
    // Daily login now has real authenticated-handler/client/coordinator/save
    // regressions in shinobij.client/src/lib/daily-login-recovery.test.mjs,
    // discovered by the same CI runner. The former source-text check required
    // the unsafe unversioned modal assignment those regressions replace.

    it('weekly claims commit the matching authoritative balances through the save version gate', () => {
        const api = read('api/missions/weekly-board.ts');
        const client = read('shinobij.client/src/components/WeeklyBoard.tsx');
        assert.match(api, /balances:\s*\{\s*ryo:\s*num\(nextChar\.ryo\)/);
        assert.match(api, /out\.body\.character = committed\.character/);
        assert.match(api, /out\.body\._saveVersion = committed\._saveVersion/);
        const receipt = read('shinobij.client/src/lib/weekly-board.ts');
        assert.match(receipt, /\['ryo', 'fateShards', 'boneCharms'\] as const\)\.every/);
        assert.match(receipt, /amount === Number\(data\.character\?\.\[key\] \?\? 0\)/);
        assert.match(receipt, /!confirmedEconomySave\(data, playerName\) \|\| !walletMatches/);
        assert.match(client, /commitAuthoritativeMissionClaim\(res, onVersionedCharacter\)/);
        assert.match(read('shinobij.client/src/lib/versioned-mission-claim.ts'), /return commit\(result\.character, result\._saveVersion\)/);
        assert.doesNotMatch(client, /res\.balances/);
        assert.doesNotMatch(client, /prev\.ryo\s*\+\s*\(reward\.ryo/);
    });

    it('village daily claims return stored balances and Town Hall assigns them', () => {
        const agenda = read('api/village/claim-daily-agenda.ts');
        const map = read('api/village/claim-map-control.ts');
        const client = read('shinobij.client/src/screens/TownHall.tsx');
        const receipt = read('shinobij.client/src/lib/village-claim.ts');
        assert.match(agenda, /const next = applied\.character;[\s\S]*balances:\s*\{\s*ryo:\s*num\(next\.ryo\)/);
        assert.match(map, /balances:\s*\{\s*ryo:\s*num\(nextChar\.ryo\)/);
        assert.match(map, /balances:\s*\{\s*ryo:\s*num\(char\.ryo\)/, 'replays return the stored balance');
        assert.match(receipt, /const award = map \? data : data\.personal;/);
        assert.match(receipt, /const \{ ryo, honorSeals, boneCharms, fateShards \} = award\.balances;/);
        assert.match(receipt, /patch:\s*\{\s*ryo, honorSeals, boneCharms,/);
        assert.match(client, /const receipt = readVillageClaim\(kind, request, data\);[\s\S]*?if \(!onServerVersion\(receipt\.version\)\) return;[\s\S]*?\.\.\.prev,\s*\.\.\.receipt\.patch,/);
        assert.doesNotMatch(client, /ryo:\s*prev\.ryo\s*\+\s*grant\.ryo/);
    });

    it('pet reward clients assign balances committed by their server endpoints', () => {
        const gauntletApi = read('api/pet/gauntlet.ts');
        const gauntletClient = read('shinobij.client/src/components/PetGauntlet.tsx');
        const arenaApi = read('api/pet/battle-result.ts');
        const arenaClient = read('shinobij.client/src/screens/PetArena.tsx');
        const expeditionApi = read('api/missions/report-pet-event.ts');
        const expeditionClient = read('shinobij.client/src/screens/PetYard.tsx');
        assert.match(gauntletApi, /balances,\s*score,\s*rank/);
        assert.match(gauntletClient, /versionedRef\.current\(rep\.character, rep\._saveVersion!/);
        assert.match(gauntletClient, /updateCharacterRef\.current\(rep\.character\)/);
        assert.doesNotMatch(gauntletClient, /ryo:\s*[^\n]*\+/,
            'Gauntlet must adopt the committed snapshot rather than add displayed awards');
        assert.match(arenaApi, /balances:\s*\{\s*ryo:\s*Number\(updatedChar\.ryo\)\s*\}/);
        const receive = arenaClient.indexOf('const receivePetBattleSettlement');
        const apply = arenaClient.indexOf('const applyPetBattleSettlement');
        const post = arenaClient.indexOf('function postPetBattleSettlement');
        assert.ok(receive >= 0 && apply > receive && post > apply);
        const receiveArenaSettlement = arenaClient.slice(receive, apply);
        assert.match(receiveArenaSettlement, /onVersionedCharacter\(authoritativeCharacter, data\._saveVersion, scope\.playerName\)/);
        const applyArenaSettlement = arenaClient.slice(apply, post);
        assert.match(applyArenaSettlement, /if \(!data\.character\) throw new Error/);
        assert.match(applyArenaSettlement, /const decision = receivePetBattleSettlement\(data, scope, authoritativeCharacter\)/);
        assert.match(applyArenaSettlement, /const authoritativeCharacter = data\.character;/,
            'adopt the committed roster and balances together, including any newly equipped supplies');
        assert.match(applyArenaSettlement, /if \(decision === "foreign"\) return false;\s*if \(decision === "stale"\) return true;\s*if \(!onVersionedCharacter\) updateCharacter\(\(current\) =>/);
        assert.match(applyArenaSettlement, /return authoritativeCharacter;\s*\}\);/);
        assert.doesNotMatch(applyArenaSettlement, /pets:|authoritativeCharacter\.[\w.]+\s*=[^=]/);
        assert.doesNotMatch(applyArenaSettlement, /ryo:\s*[^\n]*\+/,
            'Pet Arena must adopt server balances through the committed character, never client reward arithmetic');
        assert.match(expeditionApi, /balances:\s*\{\s*ryo:\s*Number\(finalChar\?\.ryo/);
        const collectExpedition = expeditionClient.slice(
            expeditionClient.indexOf('async function collectExpedition'),
            expeditionClient.indexOf('async function collectTraining'),
        );
        // Adopted whatever the commit returns: a collection refused as stale (a
        // newer save was adopted first) is still collected and shows its receipt.
        const ownerCheck = collectExpedition.indexOf('if (!confirmedEconomySave(data, originAccount)');
        const receiptCheck = collectExpedition.indexOf('if (!repaired && !matchesPetHaul(data, expeditionPet.id, expedition.token, returnChoice))');
        const commit = 'onVersionedCharacter(data.character, data._saveVersion);';
        assert.ok(ownerCheck >= 0 && receiptCheck > ownerCheck && collectExpedition.indexOf(commit) > receiptCheck);
        assert.match(collectExpedition, /settledPet\.expedition\.token !== expedition\.token\) \{\s*onVersionedCharacter\(data\.character, data\._saveVersion\);/);
        assert.match(collectExpedition, /onVersionedCharacter\(data\.character, data\._saveVersion\);\s*if \(repaired\)/);
        assert.match(collectExpedition, /if \(!data\.character\) throw new Error/);
        assert.doesNotMatch(collectExpedition, /updateCharacter\([^)]*ryo|ryo:\s*[^\n]*\+/,
            'Pet Yard must adopt the committed character balance, not synthesize expedition ryo');
        assert.doesNotMatch(gauntletClient, /ryo:\s*\(c\.ryo\s*\?\?\s*0\)\s*\+\s*rep\.ryo/);
    });

    it('PvP bounty escrow and payout return committed ryo balances', () => {
        const api = read('api/pvp/bounty.ts');
        const app = read('shinobij.client/src/App.tsx');
        // Bounty placement now lives in the Battle Arena "Bounty Board" tab
        // (BountyBoardPanel); the Hall of Legends duplicate was retired.
        const panel = read('shinobij.client/src/components/BountyBoardPanel.tsx');
        // Placement answers with the character its committed debit wrote (the
        // retry-safe saga, api/_save-debit-saga.ts); the payout with the ryo its
        // committed credit wrote (api/pvp/_bounty-claim.ts).
        assert.match(api, /balances:\s*\{\s*ryo:\s*num\(settled\.character\.ryo\)\s*\}/);
        assert.match(api, /balances:\s*\{\s*ryo:\s*paid\.ryo\s*\}/);
        // App no longer assigns bounty ryo itself. The settled owner save is
        // adopted wholesale through commitVersionedCharacter and the bounty
        // branch only notifies, which is strictly stronger than the previous
        // `ryo: b.balances.ryo` field adoption.
        assert.match(app, /commitVersionedCharacter\(ownerSave\.character, ownerSave\.version\)/);
        assert.match(app, /if \(projection\.bounty\) \{[\s\S]{0,240}gameToast\(`Bounty:/);
        assert.doesNotMatch(app, /ryo:[^\n]*\bbounty\b[^\n]*\.amount/i,
            'App must not self-assign bounty ryo');
        const coordinator = read('shinobij.client/src/lib/player-save-coordinator.ts');
        assert.match(panel, /const commitWallet = beginWalletReceipt\(character\.name\);[\s\S]*?await placeBounty\([\s\S]*?const current = res\.ok && commitWallet\(res\.balances, res\._saveVersion\);[\s\S]*?if \(!current\) return alert\([\s\S]*?gameToast\(/);
        assert.match(coordinator, /function beginWalletReceipt[\s\S]*?if \(saveAuthority\.acceptExternalVersion\(version, accountName\) !== "accepted"\) return false;\s*if \("ryo" in receipt\) applyAuthoritativeRyo\(accountName, receipt\.ryo\)/);
        assert.doesNotMatch(panel, /ryo:\s*character\.ryo\s*[-+]/);
        const sleeper = read('api/player/sleeper-kill.ts');
        assert.match(sleeper, /character: bounty\.character \?\? settled\.character/);
        assert.doesNotMatch(sleeper, /ryo:\s*[^\n]*\+\s*bounty\.amount/);
        assert.doesNotMatch(app, /ryo:\s*\(c\.ryo\s*\?\?\s*0\)\s*\+\s*b\.amount/);
    });

    it('AI fight XP and ryo come from the committed server character', async () => {
        const api = read('api/missions/report-ai-fight.ts');
        const host = read('shinobij.client/src/components/AiFightHost.tsx');
        const settle = read('shinobij.client/src/lib/ai-fight-settle.ts');
        const app = read('shinobij.client/src/App.tsx');
        assert.match(api, /readSoloPveSession\(sealedSessionId\)/);
        assert.match(api, /const settledUsageSession = usage\.session/);
        assert.match(api, /applySoloPveUsageCosts\(character, settledUsageSession\)/);
        assert.match(api, /const leveled = gainXp\(companionCharacter, reward\.xp\)/);
        assert.match(api, /character: finalCharacter,\s*_saveVersion: finalSaveVersion/);
        // The save endpoint's protection of the AI-fight redemption ledger now
        // derives from the ownership manifest (P0-1) — assert it there, where
        // the boundary is actually defined.
        const ownership = await import('./save/_state-ownership.js');
        assert.ok(
            ownership.SERVER_ARRAY_LEDGER_CHARACTER_FIELDS.includes('redeemedAiFightRewards'),
            'redeemedAiFightRewards must stay a server-owned redemption ledger on the save path',
        );
        assert.match(host, /startAiFight\(\{/);
        // `rt` is the host's on-demand runtime module (lib/ai-fight-host-runtime), which
        // re-exports settleAiFight from lib/ai-fight-settle unchanged.
        assert.match(host, /const settled = await rt\.settleAiFight\(\{/);
        assert.match(host, /latestOnSettled\.current\(settled\)/);
        assert.match(settle, /const settledCharacter = \(reported\.character \?\? null\)/);
        assert.match(api, /applyAiFightSecondaryRewards/);
        // The mounted host adopts only the committed character returned through
        // the settlement helper; no client reward arithmetic survives.
        assert.match(app, /onSettled=\{\(result\) => \{\s*if \(result\.character && !commitVersionedCharacter\(result\.character, result\._saveVersion\)\) return;/);
        assert.doesNotMatch(settle, /ryo:\s*\([^\n]*\+|xp:\s*\([^\n]*\+/, 'the client must not synthesize AI fight balances');
    });

    it('story milestones consume the sealed next-boss token and adopt the committed character', () => {
        const api = read('api/story/settle.ts');
        const core = read('api/story/_settle.ts');
        const saveApi = read('api/save/_sanitize-progression.ts');
        const client = read('shinobij.client/src/lib/story-combat-api.ts');
        // The host holds the request listener; the open fight (settle included) is drawn by its lazy view.
        const host = read('shinobij.client/src/components/StoryBossFightHost.tsx') + read('shinobij.client/src/components/StoryBossFightView.tsx');
        const app = read('shinobij.client/src/App.tsx');
        assert.match(api, /const session = await readSoloPveSession\(runId\)/);
        assert.match(api, /const redemptionKey = `run:\$\{runId\}`/);
        assert.match(api, /redeemed\.find\(\(entry\) => entry\.token === redemptionKey\)/);
        assert.match(api, /replayed:\s*true/);
        assert.match(api, /applySoloPveUsageCosts\(character, session!\)/);
        assert.match(api, /applyStoryBossSettlement\([\s\S]*validation\.binding\.opponentId/);
        assert.match(core, /proof\.opponentId !== storyOpponentId\(village, levelReq\)/);
        assert.match(saveApi, /char\.storyProgress = .*exChar\.storyProgress/);
        assert.match(client, /fetch\('\/api\/story\/settle'/);
        assert.match(client, /body: JSON\.stringify\(\{ \.\.\.params, kind: 'storyBoss' \}\)/);
        assert.match(host, /onSettled\(settled\)/);
        const settleHandler = app.slice(
            app.indexOf('function handleServerStoryBossSettled'),
            app.indexOf('function startTriggeredEventArenaBattle'),
        );
        assert.match(settleHandler, /const settledCharacter = prepareStorySettlement\(/);
        assert.ok(settleHandler.indexOf('prepareStorySettlement(') < settleHandler.indexOf('commitVersionedCharacter(settledCharacter, result._saveVersion)'),
            'story settlement must merge its durable narrative receipt before adopting the committed character');
        assert.match(app, /return saveCoordinator\.commitVersionedCharacter\(nextCharacter, incomingVersion\)/);
        assert.match(readFileSync('shinobij.client/src/lib/player-save-coordinator.ts', 'utf8'), /function commitVersionedCharacter[\s\S]{0,420}?acceptVersionedSnapshot\(latestSaveVersionRef\.current, incomingVersion\)/);
    });

    it('war crates are consumed and rewarded by one server save mutation', () => {
        const api = read('api/inventory/open-war-crate.ts');
        const compatibilityApi = read('api/village/open-war-crate.ts');
        const clientApi = read('shinobij.client/src/lib/inventory-settlement.ts');
        const client = read('shinobij.client/src/screens/Inventory.tsx');
        assert.match(api, /mutatePlayerSave\(playerName/);
        assert.match(api, /character: out\.character/);
        assert.match(api, /Promise\.allSettled/);
        // The old /village/open-war-crate alias is retired: it answers 410.
        assert.match(compatibilityApi, /status\(410\)/);
        assert.doesNotMatch(compatibilityApi, /inventory\/open-war-crate\.js/);
        assert.match(clientApi, /fetch\('\/api\/inventory\/open-war-crate'/);
        assert.match(client, /openWarCrate\(character\.name\)/);
        assert.match(client, /onVersionedCharacter\(result\.character, result\._saveVersion\)/);
        assert.match(client, /if \(openingWarCrateRef\.current\) return/);
        assert.doesNotMatch(client, /Math\.random\(\) < 0\.35/);
    });

    it('mission claims return and adopt the final committed character', () => {
        const api = read('api/missions/claim-mission.ts');
        const client = read('shinobij.client/src/lib/claim-mission.ts');
        assert.match(api, /character: finalCharacter, _saveVersion: finalSaveVersion/);
        assert.match(client, /if \(result\.character\) return \{ \.\.\.character, \.\.\.result\.character \}/);
    });

    it('bank interest adopts the committed bank balance', () => {
        const api = read('api/bank/claim-interest.ts');
        const client = read('shinobij.client/src/lib/use-bank-controller.ts');
        assert.match(api, /bankRyo: out\.bankRyo/);
        assert.match(client, /readBankAuthority\(character\.name, reply\.data\)/);
        assert.match(client, /onVersionedCharacter\(\{ \.\.\.character, \.\.\.authority\.character \} as Character, authority\._saveVersion\)/);
        assert.doesNotMatch(client, /bankRyo: prev\.bankRyo \+ claimed/);
    });

    it('player transfers return and adopt the committed sender balance', () => {
        const api = read('api/player/trade.ts');
        const client = read('shinobij.client/src/lib/use-bank-controller.ts');
        assert.match(api, /toPlayer: toDisplay, senderBalance/);
        assert.match(client, /readBankSave\(character\.name, res\._saveVersion\)/);
        assert.doesNotMatch(client, /\[sendCurr\]: res\.senderBalance/);
    });

    it('bank deposits and withdrawals adopt the atomically committed character', () => {
        const api = read('api/bank/transfer.ts');
        const client = read('shinobij.client/src/lib/use-bank-controller.ts');
        assert.match(api, /mutatePlayerSave\(playerName/);
        assert.match(client, /transferBankRyo\(/);
        assert.match(client, /onVersionedCharacter\(data\.character as Character, data\._saveVersion\)/);
        assert.doesNotMatch(client, /bankRyo: character\.bankRyo [+-] value/);
    });

    it('Hollow Gate settlement returns and adopts the committed character, including retries', () => {
        const api = read('api/hollow-gate/settle.ts');
        const client = read('shinobij.client/src/lib/hollow-gate-server.ts');
        assert.match(api, /character: result\.character/);
        assert.match(api, /alreadyReported: true, character: result\.character, _saveVersion: result\._saveVersion/);
        assert.match(client, /if \(!res\.ok\) return \{ \.\.\.res, adopted: false \}/);
        assert.match(client, /if \(!res\.character\) return \{ \.\.\.res, ok: false, adopted: false/);
        assert.match(client, /adoption\.commitCharacter\(res\.character, res\._saveVersion\)/);
        assert.match(client, /adoption\.isCurrent\(\) && adoption\.currentRunToken\(\) === token/);
    });

    it('Battle Tower settlement exposes only and adopts the caller committed character', () => {
        const api = read('api/towers/settle.ts');
        const client = read('shinobij.client/src/screens/BattleTowerFight.tsx');
        assert.match(api, /const responseSlug = callerSlug \?\? safeName\(playerName\)/);
        assert.match(api, /character: committed\?\.character \?\? null/);
        assert.match(client, /if \(mutation\.character\) onVersionedCharacter\?\.\(mutation\.character, mutation\._saveVersion\)/);
    });
});
