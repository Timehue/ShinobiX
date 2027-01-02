import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import {
    PUBLIC_INDEX_VERSION,
    buildPublicLeaderboards,
    buildPublicPlayerIndexEntry,
    isPublicPlayerIndexKey,
    needsPublicPlayerIndexBackfill,
    parsePublicPlayerIndexEntry,
    publicIndexToLeaderboardRosterEntry,
    publicPlayerIndexChanged,
    summarizePublicIndexHealth,
} from './_public-index.js';

describe('public player index', () => {
    it('builds a compact public leaderboard row with safe defaults', () => {
        const entry = buildPublicPlayerIndexEntry({
            name: 'Akira',
            level: 12.8,
            village: 'Stormveil',
            specialty: 'Ninjutsu',
            rankedRating: 1450,
            ranked2v2Rating: 1525,
            xp: 12345,
            ryo: 999999,
            inventory: [{ id: 'secret' }],
        }, 'akira', 5000, 4000);

        assert.equal(entry._publicIndexVersion, PUBLIC_INDEX_VERSION);
        assert.equal(entry.name, 'Akira');
        assert.equal(entry.level, 12);
        assert.equal(entry.rankedRating, 1450);
        assert.equal(entry.ranked2v2Rating, 1525);
        assert.equal(entry.xp, 12345);
        assert.equal(entry.lastSeen, 4000);
        assert.equal('ryo' in entry, false);
        assert.equal('inventory' in entry, false);
    });

    it('detects only public-index-visible changes', () => {
        const next = buildPublicPlayerIndexEntry({
            name: 'Akira',
            level: 5,
            village: 'Stormveil',
            specialty: 'Ninjutsu',
        }, 'akira');

        assert.equal(publicPlayerIndexChanged({
            name: 'Akira',
            level: 5,
            village: 'Stormveil',
            specialty: 'Ninjutsu',
            inventory: [{ id: 'hidden-change' }],
        }, next), false);

        assert.equal(publicPlayerIndexChanged({
            name: 'Akira',
            level: 5,
            village: 'Stormveil',
            specialty: 'Ninjutsu',
            rankedRating: 1100,
        }, next), true);
    });

    it('parses legacy rows and marks them for one-time backfill', () => {
        const legacy = { name: 'Akira', level: 5, village: 'Stormveil', specialty: 'Ninjutsu', lastSeen: 123 };
        const parsed = parsePublicPlayerIndexEntry(legacy, 'akira');

        assert.equal(parsed?.rankedRating, 1000);
        assert.equal(parsed?.lastSeen, 123);
        assert.equal(needsPublicPlayerIndexBackfill(legacy), true);
        assert.equal(needsPublicPlayerIndexBackfill(parsed), false);
    });

    it('projects into the existing StartScreen roster shape', () => {
        const entry = buildPublicPlayerIndexEntry({
            name: 'Akira',
            level: 5,
            village: 'Stormveil',
            rankedRating: 1337,
            clan: 'Crimson Moon',
        }, 'akira', 5000, 4000);
        const row = publicIndexToLeaderboardRosterEntry(entry, true);

        assert.equal(row.online, true);
        assert.equal(row.name, 'Akira');
        assert.equal(row.character.rankedRating, 1337);
        assert.equal(row.character.clan, 'Crimson Moon');
    });

    it('builds ranked public boards without admin or clan bookkeeping rows', () => {
        const akira = buildPublicPlayerIndexEntry({
            name: 'Akira',
            level: 14,
            village: 'Stormveil',
            clan: 'Crimson Moon',
            rankedRating: 1200,
            ranked2v2Rating: 1410,
            rankedWins: 1,
            totalPvpKills: 8,
        }, 'akira', 5000, 4000);
        const boro = buildPublicPlayerIndexEntry({
            name: 'Boro',
            level: 18,
            village: 'Ashvale',
            clan: 'Crimson Moon',
            rankedRating: 1320,
            ranked2v2Rating: 1190,
            rankedWins: 2,
        }, 'boro', 5000, 4500);
        const admin = buildPublicPlayerIndexEntry({ name: 'admin1', rankedRating: 9999 }, 'admin1');

        assert.equal(isPublicPlayerIndexKey('admin1'), false);
        assert.equal(isPublicPlayerIndexKey('clan-crimson-moon'), false);

        const boards = buildPublicLeaderboards([akira, boro, admin], ['akira'], 10);
        const ranked = boards.find((board) => board.id === 'ranked');
        const ranked2v2 = boards.find((board) => board.id === 'ranked2v2');
        const online = boards.find((board) => board.id === 'online');
        const clans = boards.find((board) => board.id === 'clans');

        assert.deepEqual(ranked?.rows.map((row) => row.name), ['Boro', 'Akira']);
        assert.deepEqual(ranked2v2?.rows.map((row) => row.name), ['Akira', 'Boro']);
        assert.deepEqual(online?.rows.map((row) => row.name), ['Akira']);
        assert.equal(clans?.rows[0]?.name, 'Crimson Moon');
        assert.equal(clans?.rows[0]?.members, 2);
        assert.equal(clans?.rows[0]?.value, 11);
    });

    it('summarizes registry health and optional save-key parity', () => {
        const akira = buildPublicPlayerIndexEntry({ name: 'Akira', level: 10 }, 'akira', 5000, 4000);
        const legacy = { name: 'Legacy', level: 2, village: 'Stormveil', specialty: 'Ninjutsu', lastSeen: 3000 };
        const health = summarizePublicIndexHealth({
            akira,
            legacy,
            broken: '{nope',
            admin1: buildPublicPlayerIndexEntry({ name: 'admin1' }, 'admin1'),
            'clan-crimson-moon': { name: 'clan-crimson-moon' },
        }, ['save:akira', 'save:legacy', 'save:missing', 'save:admin1', 'save:clan-crimson-moon'], 6000);

        assert.equal(health.totalRegistryEntries, 5);
        assert.equal(health.publicRegistryEntries, 3);
        assert.equal(health.validEntries, 2);
        assert.equal(health.malformedEntries, 1);
        assert.equal(health.staleEntries, 1);
        assert.equal(health.adminEntries, 1);
        assert.equal(health.clanEntries, 1);
        assert.equal(health.saveKeyCount, 3);
        assert.equal(health.missingRegistryCount, 1);
        assert.equal(health.orphanRegistryCount, 1);
        assert.deepEqual(health.missingRegistryKeys, ['missing']);
        assert.deepEqual(health.orphanRegistryKeys, ['broken']);
    });
});

it('uses season tie order for equal player and pet ratings even across a display rename', () => {
    const row = (name: string, level: number, lastSeen: number, accountName: string) => buildPublicPlayerIndexEntry({
        name, accountName, level, rankedRating: 1180, petRankedRating: 1040, totalPvpKills: 3,
    }, name.toLowerCase(), lastSeen, lastSeen);
    const boards = buildPublicLeaderboards([row('Tor', 40, 900, 'Aspen'), row('Bay', 12, 400, 'Zinnia')]);
    const names = (id: string) => boards.find(board => board.id === id)?.rows.map(r => r.name);
    assert.deepEqual(names('ranked'), ['Zinnia', 'Aspen']);
    assert.deepEqual(names('petRanked'), ['Zinnia', 'Aspen']);
    assert.deepEqual(names('kills'), ['Aspen', 'Zinnia']);
});
