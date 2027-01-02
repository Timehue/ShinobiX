import assert from 'node:assert/strict';
import test from 'node:test';
import { arenaArrival, clearArenaArrival, openClanBattles, openPetSpar } from './arena-handoff';
import { openPetArenaView } from './pet-arena-navigation';

test('opening Clan Battles selects only the arriving account and survives two React reads', () => {
    const screens: string[] = [];
    openClanBattles(' Reed ', screen => screens.push(screen));
    assert.deepEqual(screens, ['shinobiCouncil']);
    assert.equal(arenaArrival('reed', 'petArena'), undefined);
    assert.equal(arenaArrival('Reed Vale', 'shinobiCouncil'), undefined);
    assert.equal(arenaArrival('reed', 'shinobiCouncil'), '');
    clearArenaArrival('petArena');
    assert.equal(arenaArrival('REED', 'shinobiCouncil'), '');
    clearArenaArrival('shinobiCouncil');
    assert.equal(arenaArrival('Reed', 'shinobiCouncil'), undefined);
});

test('pet spar shortcuts preserve the selected name, reject self and expire if navigation is blocked', t => {
    let now = 1_000;
    t.mock.method(Date, 'now', () => now);
    const screens: string[] = [];
    const navigate = (screen: string) => { screens.push(screen); };
    openPetSpar('Reed', ' REED ', navigate);
    openPetSpar('Reed', '  ', navigate);
    openPetSpar('Reed', '  West-Wind  ', navigate);
    assert.deepEqual(screens, ['petArena']);
    assert.equal(arenaArrival('Rain', 'petArena'), undefined);
    assert.equal(arenaArrival('reed', 'petArena'), 'West-Wind');
    assert.equal(arenaArrival('Reed', 'petArena'), 'West-Wind');
    now += 60_000;
    assert.equal(arenaArrival('Reed', 'petArena'), undefined);
    openPetSpar('Reed', 'New name', navigate);
    openPetArenaView('gauntlet', navigate);
    assert.equal(arenaArrival('Reed', 'petArena'), undefined);
});
