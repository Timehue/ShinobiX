import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// The hall does not poll. Edits use a fresh snapshot and send only the
// changed fields with their original values for the locked server check.
const screen = readFileSync(new URL('./ClanHall.tsx', import.meta.url), 'utf8');

test('every clan change is applied to a copy read just before the write', () => {
    assert.match(screen, /async function saveClan\(change: \(latest: EnhancedClanData\) => EnhancedClanData\)/);
    const save = screen.slice(screen.indexOf('async function saveClan('), screen.indexOf('// Claim a completed clan mission'));
    assert.match(save, /const latest = await fetchClanDataDetailed\(clanData\.name\);/);
    assert.match(save, /const before = enhanceClanData\(latest\.data\);\s*const enhanced = change\(before\);/);
    assert.match(save, /await writeClanUpdate\(enhanced, before, latest\.data\);/);
    // No call site may hand saveClan the hall's own copy again.
    assert.doesNotMatch(screen, /saveClan\(\{ \.\.\.clanData/);
    assert.doesNotMatch(screen, /saveClan\(updated\)/);
});

test('only founding and reclaiming a clan send the whole record, treasury included', () => {
    assert.equal(screen.match(/writeClanData\(/g)?.length, 2);
    assert.equal(screen.match(/writeClanData\(newClan\)/g)?.length, 2);
    assert.match(screen, /try \{ await writeClanData\(newClan\); \}/);
    for (const action of ['createClan', 'reclaimClan']) {
        const start = screen.indexOf('async function ' + action + '(');
        const prepare = screen.slice(start, screen.indexOf('await writeClanData(newClan)', start));
        assert.match(prepare, /const existing = await fetchClanDataDetailed\([^)]+\);/);
        assert.match(prepare, /if \(epoch !== membershipEpoch\.current\) return;\s*if \(existing\.ok === true\)[\s\S]*?return[\s\S]*?if \(existing\.reason !== "notFound"\) return alert\("Could not verify the clan name\. Try again\."\);/);
    }
    // The load-time member sync and the join request are updates to a clan
    // that already exists.
    const sync = screen.slice(screen.indexOf('syncClanMember(synced.name, myEntry)'), screen.indexOf('setLoading(false);', screen.indexOf('syncClanMember(synced.name, myEntry)')));
    assert.match(sync, /syncClanMember\(synced\.name, myEntry\)\.then\(counts => \{\s*if \(!current\) return;/);
    assert.match(sync, /if \(counts\) setClanData\(prev => prev\?\.members\.includes\(myEntry\) \? \{/);
    assert.match(sync, /m === myEntry \? \{ \.\.\.m, \.\.\.counts \} : m/);
    assert.match(sync, /setMissionRefresh\(n => n \+ 1\);\s*\}\)\.catch/);
    assert.doesNotMatch(sync, /writeClan|saveClan|treasury:/);
    assert.match(screen, /try \{ await writeClanUpdate\(updated, fresh, latest\.data\); \}/);
});

test('a join request is appended to the clan as it stands now, not the browser list copy', () => {
    const request = screen.slice(screen.indexOf('async function requestJoinClan('), screen.indexOf('async function reviewJoinRequest('));
    assert.match(request, /const latest = await fetchClanDataDetailed\(targetClan\.name\);/);
    assert.match(request, /joinRequests: \[\.\.\.fresh\.joinRequests, request\]/);
});

test('collecting War Supply adopts the credited treasury without re-saving the clan', () => {
    const collect = screen.slice(screen.indexOf('async function collectTerritoryWarSupply('), screen.indexOf('function refreshTerritoryPanel('));
    assert.doesNotMatch(collect, /saveClan\(/);
    assert.match(collect, /setClanData\(\(previous\) => previous \? enhanceClanData\(\{ \.\.\.previous, treasury: cleanClanTreasury\(/);
    // The dead blob-spend of War Supply is gone: the validator refuses it now.
    assert.doesNotMatch(screen, /_spendWarSupplyOnActiveWar/);
});
