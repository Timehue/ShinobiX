import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const panel = readFileSync(new URL('./PetLadderQueuePanel.tsx', import.meta.url), 'utf8');
const ladder = readFileSync(new URL('../screens/PetLadder.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
const watchClient = readFileSync(new URL('../lib/pet-ranked-watch-api.ts', import.meta.url), 'utf8');
const asyncClient = readFileSync(new URL('../lib/pet-ladder-client.ts', import.meta.url), 'utf8');

/*
 * Live Pet Ranked was retired because the queue launched an ordinary no-reward
 * realtime duel: the fight a player watched and the Elo they were awarded came
 * from two different engines over two different seeds. That defect is fixed —
 * one server resolution, replayed to both players and rated from the same
 * derivation — so the queue is live again.
 *
 * What this file guards is the reason it was retired, not the retirement: the
 * panel must never decide a ranked outcome locally.
 */
describe('live Pet Ranked UI', () => {
    it('never simulates or judges a ranked fight in the browser', () => {
        assert.doesNotMatch(panel, /runPetDuel|runPetDuelCinematic|Math\.random/);
        // The winner shown is the server's, read off the watch response.
        assert.match(panel, /fetchRankedPetDuel/);
        assert.match(panel, /fetchRankedPetDuel\(token, character\.name, opponent\)/);
        assert.match(panel, /const outcome = watched\.outcome/);
        assert.match(watchClient, /me = playerSlug\(player\).*winner = playerSlug\(data\.winnerName\)/);
        assert.match(watchClient, /winner === me \? "win" : "loss"/);
        assert.match(watchClient, /readPlayerPetReplay\(data\.script, foe, outcome\)/);
        // No local fallback: showing an unrated fight is the original bug.
        assert.match(panel, /Retry to recover its recorded result/);
    });

    it('admits new matches through human commands and retains only historical result recovery', () => {
        assert.match(panel, /petRankedQueue\("poll", character\.name\)/);
        assert.match(panel, /settleRankedPetMatch/);
        assert.match(panel, /<PetArenaCommands[\s\S]*?ranked rankedEligible=/);
        assert.match(panel, /!next\.control/);
        // Historical recovery cannot launch a new match through the replay UI.
        assert.doesNotMatch(panel, /startRankedPetMatch|act\("join"\)|Choose lineup order/);
    });

    it('retains the distinct asynchronous Pet Ladder surface', () => {
        assert.match(ladder, /<PetLadderQueuePanel/);
        assert.match(asyncClient, /\/api\/pet-ladder/);
        // The live queue must not drag the legacy duel host back in.
        assert.doesNotMatch(ladder, /PetDuelLiveHost|queuedAgainst|autoAcceptFrom/);
    });

    it('paints and polls without waiting on a battle renderer', () => {
        // The replay pulls in PetShowdownBattle, react-three-fiber and three.js.
        // A static import anywhere on this path makes that whole stack arrive
        // before the queue can paint or send its first discovery poll.
        const staticRenderer = /^import\s+(?!type\b)[^;]*from\s+["'][^"']*(PetShowdownReplay|PetShowdownBattle|PetWarfrontRite)["']/m;
        assert.doesNotMatch(panel, staticRenderer);
        assert.doesNotMatch(ladder, staticRenderer);
        assert.match(panel, /import\("\.\/PetShowdownReplay"\)/);
    });

    it('routes both settlement and recovery snapshots through the current App versioned commit', () => {
        assert.match(app, /<PetLadder\b[^>]*onVersionedCharacter=\{commitVersionedCharacter\}/);
        assert.match(ladder, /<PetLadderQueuePanel\b[^>]*onVersionedCharacter=\{onVersionedCharacter\}/);
        assert.match(panel, /useEffectEvent\(onVersionedCharacter\)/);
        assert.match(panel, /state\.state === "active"\s*\? await settleRankedPetMatch[\s\S]*?: await fetchRankedPetCharacter\(character\.name\)/);
        assert.match(panel, /if \(cancelled\) return;\s*receiveCharacter\(snapshot\.character, snapshot\._saveVersion\);\s*setWatch\(watched\)/);
    });

    it('lifts the human battle and fullscreen state through the ladder to App guards', () => {
        assert.match(app, /<PetLadder\b[^>]*onBattleActiveChange=\{setPetBattleActive\}[^>]*onFullscreenActiveChange=\{setPetFullscreenActive\}/);
        assert.match(ladder, /<PetLadderQueuePanel\b[^>]*onBattleActiveChange=\{onBattleActiveChange\}[^>]*onFullscreenActiveChange=\{onFullscreenActiveChange\}/);
        assert.match(panel, /<PetArenaCommands\b[^>]*onActiveChange=\{props\.onBattleActiveChange\}[^>]*onFullscreenChange=\{props\.onFullscreenActiveChange\}/);
    });
});
