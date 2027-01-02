/**
 * Four carried companions per side. Both seats are projected and sealed through
 * the same admission path as ranked and sparring. The only player is RILL. No
 * storage, rewards or account credentials are involved.
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { PET_CATALOG } from '../../api/pet/_catalog.ts';
import { createOwnedPet } from '../../api/pet/_owned-pet.ts';
import { growthPointsEarned, normalizePetGrowth } from '../../api/pet/_growth.ts';
import {
    chooseArenaPets, sealArenaTeam, createArenaBattle, parseArenaCommands, resolveArenaRound,
} from '../../api/_pet-tactics/arena-showdown.ts';
import { KIND_FX, storedStatusKind } from '../../api/_pet-showdown/engine.ts';
import { tacticsPreset } from '../../shared/pet-tactics-roster.ts';
import { SHOWDOWN_ELEMENT_BEATS, SHOWDOWN_TURN_CAP } from '../../shared/pet-showdown-contract.ts';
import { withPartnerCover } from './arena-cover.mjs';

const names = { a: 'RILL', b: 'Sparring team' };
const minLevel = id => /^starter-.+-l$/.test(id) ? 90 : /^starter-.+-r$/.test(id) ? 50 : 1;
const key = (a, b) => a < b ? a + ' + ' + b : b + ' + ' + a;
const sum = (counts, label, value = 1) => { counts[label] = (counts[label] ?? 0) + value; };

// Keep the schedule independent of combat RNG. A changed decision in one
// battle cannot alter any subsequent seed, pairing, partner or reserve.
function shuffleSeed(a, b, sample) {
    let h = 2166136261;
    for (const ch of [a, b, sample].join('/')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    return (h >>> 0) || 1;
}

export function companionFixtures({ level, kit, focus, focusKit }, balancedAllocation) {
    const allocation = balancedAllocation(level, growthPointsEarned(level));
    const roster = Object.keys(PET_CATALOG).filter(id => minLevel(id) <= level).sort().map(id => {
        const starter = id.startsWith('starter-');
        const owned = createOwnedPet(id, {
            origin: starter ? 'starter' : 'wild', instanceId: id + '-1000000000000',
            trait: 'Loyal', secureInt: min => min,
        });
        const savedKit = id === focus ? (focusKit ?? kit) : kit;
        const pet = normalizePetGrowth({
            ...owned, level, growthAllocation: allocation,
            ...(savedKit === 'native' ? {} : { rankedBuild: tacticsPreset(id, Number(savedKit)), battleLoadoutVersion: 'progression-v3' }),
        });
        assert.equal(pet.growthPoints, 0);
        return { id, starter, pet };
    });

    // Each sealed slot is independent of its neighbours. Exercise the real
    // four-pet selector and both seals once per subject. createArenaBattle
    // clones the seals, so no HP, statuses or move cooldowns can leak.
    const pool = roster.filter(entry => !entry.starter);
    for (const entry of roster) {
        const pets = [entry, ...pool.filter(p => p !== entry).slice(0, 3)].map(p => p.pet);
        const ids = pets.map(p => p.id);
        const ready = chooseArenaPets({ pets, activePetId: ids[0], activePetId2v2: ids[1] }, ids);
        for (const seat of ['a', 'b']) {
            const [lead] = sealArenaTeam(ready, seat);
            assert.equal(lead.templateId, entry.id);
            assert.equal(lead.rulesetVersion, 'progression-v3');
            assert.equal(lead.level, level);
            assert.equal(lead.trait, 'Loyal');
            assert.equal(lead.gear, undefined);
            assert.equal(lead.consumable, undefined);
            assert.equal(lead.element, entry.pet.element);
            entry[seat] = lead;
            entry[seat + 'Bench'] = { ...lead, benched: true };
        }
        const available = [...entry.a.moves, entry.a.signatureMove].filter(m => (m.unlockLevel ?? 1) <= level);
        entry.status = [...new Set(available.filter(m => KIND_FX[m.kind]?.rounds > 0).map(m => storedStatusKind(m.kind, '2v2')))];
    }
    return roster;
}

export function partners(pool, left, right, seed, independent) {
    let cursor = seed;
    const used = new Set([left.id, right.id]);
    function draw(rarity) {
        const available = pool.filter(p => !used.has(p.id) && (!rarity || p.a.rarity === rarity));
        assert(available.length, 'No distinct companion available for a support slot');
        cursor = (Math.imul(cursor, 1664525) + 1013904223) >>> 0;
        const entry = available[Math.floor(cursor / 0x100000000 * available.length)];
        used.add(entry.id);
        return entry;
    }
    const shared = [draw(), draw(), draw()];
    return [shared, independent ? shared.map(p => draw(p.a.rarity)) : shared];
}

export function formation(focal, [mate, first, second], seat, swapLeads) {
    const front = [focal[seat], mate[seat]];
    if (swapLeads) front.reverse();
    return [...front, first[seat + 'Bench'], second[seat + 'Bench']];
}

export function simulateArena(left, right, seed, commandsFor, usage) {
    const battle = createArenaBattle('arena-audit', names, { a: left, b: right }, seed);
    assert.equal(battle.playerName, 'RILL');
    assert(battle.pvp && battle.partnerRules && !battle.rewardEligible && battle.format === '2v2');
    const pets = [...battle.player, ...battle.enemy];
    let result, judged = false, firstKO = 0, firstTurnKOs = 0, largestHit = 0;
    const opening = new Set();
    while (!result) {
        assert(battle.round < SHOWDOWN_TURN_CAP, 'Arena failed to resolve at the live turn cap');
        const a = parseArenaCommands(battle, 'a', commandsFor(battle, 'player'));
        const b = parseArenaCommands(battle, 'b', commandsFor(battle, 'enemy'));
        for (const order of [...a, ...b]) {
            sum(usage.orders, order.coverId ? 'cover' : order.kind);
            if (!battle.round && order.kind === 'switch') opening.add(order.petId);
        }
        const round = resolveArenaRound(battle, a, b);
        result = round.result;
        for (const event of round.events) {
            if (event.t === 'action') {
                if (battle.round === 1) opening.add(event.actorId);
                sum(usage.actions, event.moveKind);
                for (const hit of event.targets) {
                    if (hit.applied) sum(usage.applied, hit.applied);
                    if (hit.synergy) usage.synergies++;
                    if (hit.coveredBy) {
                        sum(usage, 'interceptions');
                        sum(usage, 'prevented', hit.prevented);
                    }
                    if (hit.damage > 0) {
                        const fraction = hit.damage / pets.find(pet => pet.id === hit.id).maxHp;
                        largestHit = Math.max(largestHit, fraction);
                    }
                }
            } else if (event.t === 'skip') sum(usage.skips, event.reason);
            else if (event.t === 'confused') sum(usage.skips, 'confusion');
            else if (event.t === 'end' && event.byJudge) {
                judged = true;
                sum(usage.judges, event.judgeReason);
            }
        }
        if (!firstKO && pets.some(pet => pet.ko)) {
            firstKO = battle.round;
            if (firstKO === 1) firstTurnKOs = pets.filter(pet => pet.ko && !opening.has(pet.id)).length;
        }
    }
    return { result, rounds: battle.round, judged, firstKO, firstTurnKOs, largestHit };
}

function empty() {
    return { games: 0, wins: 0, draws: 0, rounds: 0, fast: 0, long: 0, judged: 0, earlyKO: 0 };
}
function add(bucket, result, side) {
    bucket.games++;
    if (result.result === side) bucket.wins++;
    if (result.result === 'draw') bucket.draws++;
    bucket.rounds += result.rounds;
    if (result.rounds <= 5) bucket.fast++;
    if (result.rounds >= 20) bucket.long++;
    if (result.judged) bucket.judged++;
    if (result.firstTurnKOs) bucket.earlyKO++;
}
function rate(bucket) {
    const { games, wins, draws } = bucket;
    return { ...bucket, winRate: wins / games, score: (wins + draws / 2) / games, meanRounds: bucket.rounds / games };
}

function track(group, label, outcome, side) {
    add(group[label] ??= empty(), outcome, side);
}

// Attribute availability before the fight. Counting only casts would reward
// long-lived teams with more opportunities and mistake survival for power.
function classify(groups, focal, enemy, partner, outcome, side) {
    const { element, role, rarity } = focal.a;
    const opposing = enemy.a.element;
    const edge = SHOWDOWN_ELEMENT_BEATS[element] === opposing ? 'strong'
        : SHOWDOWN_ELEMENT_BEATS[opposing] === element ? 'weak' : 'neutral';
    const observe = (axis, label) => track(groups[axis] ??= {}, label, outcome, side);
    // Compare against the same focal pets with other partners, so a group
    // full of high-rarity leads is not mistaken for a synergy bonus.
    const combine = (axis, label) => {
        observe(axis, label);
        const bucket = groups[axis][label];
        sum(bucket.focalCounts ??= {}, focal.id);
    };
    observe('species', focal.id);
    observe('rarity', rarity);
    const tiers = rarity + ' vs ' + enemy.a.rarity;
    observe('rarityMatchup', tiers);
    observe('rarityEdge', tiers + ' / ' + edge);
    observe('element', element);
    observe('edge', edge);
    observe('elementMatchup', element + ' vs ' + opposing);
    observe('role', role);
    combine('partners', key(element, partner.a.element));
    combine('rolePairs', key(role, partner.a.role));
    const combinations = new Set();
    for (const status of focal.status) {
        observe('status', status);
        observe('elementStatus', element + ' / ' + status);
        for (const allyStatus of partner.status) combinations.add(key(status, allyStatus));
    }
    for (const pair of combinations) combine('statusPairs', pair);
    if (rarity === enemy.a.rarity) {
        observe('peers', focal.id);
        observe('peerElements', element);
        observe('peerRoles', role);
        for (const status of focal.status) observe('peerStatus', status);
    }
    observe('matchupEdge', focal.id + '/' + edge);
}

/** Shared support isolates a single substitution. Independent support is a
 * second check with different partners and reserves of matching rarity. */
export function runArenaAudit(options, { balancedAllocation, commandsFor, progress }) {
    const cover = options.cover ?? 'off';
    if (!['off', 'both', 'player', 'enemy'].includes(cover)) throw new Error('Use --cover off|both|player|enemy');
    const choose = cover === 'off' ? commandsFor : (battle, side) => {
        const orders = commandsFor(battle, side);
        return cover === 'both' || cover === side ? withPartnerCover(battle, side, orders) : orders;
    };
    const { level, seeds, offset, kit, teams, focus, versus, compareKit, focusKit } = options;
    if (focusKit !== undefined && (!focus || compareKit !== undefined || !['native', '0', '1'].includes(focusKit))) {
        throw new Error('--focus-kit requires --focus and a single move set. Use native, 0 or 1 without --compare-kit.');
    }
    if (compareKit !== undefined && (versus || teams !== 'shared' || kit === compareKit
        || !['native', '0', '1'].includes(compareKit))) {
        throw new Error('Compare two different move sets on the same companion with shared supports.');
    }
    const roster = companionFixtures(options, balancedAllocation);
    // Allocate the same supports for native vs preset and preset vs preset.
    // Only the focal companion's saved moves may differ across a mirror.
    const other = compareKit === undefined ? undefined
        : companionFixtures({ level, kit: compareKit }, balancedAllocation);
    const supports = !other || kit === 'native' ? roster
        : compareKit === 'native' ? other : companionFixtures({ level, kit: 'native' }, balancedAllocation);
    const pool = supports.filter(p => !p.starter);
    if (focus && !roster.some(p => p.id === focus)) throw new Error('Focal companion unavailable at this level: ' + focus);
    if (versus && (!focus || !roster.some(p => p.id === versus))) throw new Error('--versus needs --focus and an opponent available at this level');
    const total = empty(), usage = { actions: {}, orders: {}, applied: {}, skips: {}, synergies: 0, judges: {} };
    const rounds = {}, firstKO = {}, largestHitPercent = {}, groups = {}, matchups = [];
    const opening = { lossesBeforeActing: 0 };
    for (const [i, left] of roster.entries()) {
        for (const right of other ? [other[i]] : roster.slice(i)) {
            if (other) assert.equal(left.id, right.id);
            if (focus && left.id !== focus && right.id !== focus) continue;
            if (versus && (left.id === focus ? right.id : left.id) !== versus) continue;
            const cell = empty();
            for (let sample = 0; sample < seeds; sample++) {
                const seed = shuffleSeed(left.id, right.id, offset + sample);
                const [ours, theirs] = partners(pool, left, right, seed, teams === 'independent');
                const swapLeads = sample % 2 === 1;
                for (const swap of [false, true]) {
                    const l = swap ? 'b' : 'a', r = swap ? 'a' : 'b';
                    const teamL = formation(left, ours, l, swapLeads);
                    const teamR = formation(right, theirs, r, swapLeads);
                    const battle = simulateArena(swap ? teamR : teamL, swap ? teamL : teamR, seed, choose, usage);
                    add(cell, battle, l);
                    add(total, battle, 'a');
                    sum(rounds, battle.rounds);
                    sum(firstKO, battle.firstKO || 'none');
                    sum(largestHitPercent, Math.round(battle.largestHit * 100));
                    opening.lossesBeforeActing += battle.firstTurnKOs;
                    if (other) {
                        track(groups.kits ??= {}, kit, battle, l);
                        track(groups.kits, compareKit, battle, r);
                    } else if (left !== right) {
                        // Exclude same-set mirrors from species rates.
                        classify(groups, left, right, ours[0], battle, l);
                        classify(groups, right, left, theirs[0], battle, r);
                    }
                }
            }
            matchups.push({ a: left.id, b: right.id, ...rate(cell) });
        }
        if (progress && !focus && (i + 1) % 10 === 0) progress(total.games, i + 1, roster.length);
    }
    const describe = squad => squad.map(({ id, a, status }) => ({
        id, name: a.name, rarity: a.rarity, element: a.element, role: a.role, status,
        stats: [a.maxHp, a.attack, a.defense, a.spAttack, a.spDefense, a.speed],
        moves: [...a.moves, a.signatureMove].filter(m => (m.unlockLevel ?? 1) <= level).map(m => ({
            id: m.abilityId, name: m.name, kind: m.kind, power: m.power, element: m.element, cooldown: m.reuseRounds ?? 0,
        })),
        ...(a.arenaTierStat === undefined ? {} : { arenaTierStat: a.arenaTierStat }),
    }));
    for (const rows of Object.values(groups)) {
        for (const [id, { focalCounts, ...stats }] of Object.entries(rows)) {
            const row = rate(stats);
            if (focalCounts) {
                const expected = Object.entries(focalCounts).reduce((sum, [pet, n]) =>
                    sum + rate(groups.species[pet]).score * n, 0) / stats.games;
                row.lift = row.score - expected;
            }
            rows[id] = row;
        }
    }
    return {
        player: names.a, format: '2v2', reserves: 2, rules: 'progression-v3', trait: 'Loyal',
        level, seeds, offset, kit, teams, focus, versus, turnCap: SHOWDOWN_TURN_CAP, fastAtMost: 5, longAtLeast: 20,
        ...(cover !== 'off' && { cover }),
        ...(focusKit !== undefined && { focusKit }),
        species: describe(roster), ...(other && { compareKit, opponents: describe(other) }),
        seatA: rate(total), rounds, firstKO, largestHitPercent, opening, usage, groups, matchups,
    };
}

export function writeArenaAudit(args, helpers) {
    const { values } = parseArgs({ args, options: {
        arena: { type: 'boolean' }, level: { type: 'string', default: '100' },
        seeds: { type: 'string', default: '4' }, 'seed-offset': { type: 'string', default: '0' },
        teams: { type: 'string', default: 'shared' }, kit: { type: 'string', default: 'native' },
        cover: { type: 'string', default: 'off' },
        'compare-kit': { type: 'string' }, 'focus-kit': { type: 'string' },
        focus: { type: 'string' }, versus: { type: 'string' }, report: { type: 'string', default: '.ci-evidence/arena/summary.json' },
    } });
    const level = Number(values.level), seeds = Number(values.seeds), offset = Number(values['seed-offset']);
    const { teams, kit, focus, versus } = values;
    if (!Number.isInteger(level) || level < 1 || level > 100 || !Number.isSafeInteger(seeds) || seeds < 1
        || !Number.isSafeInteger(offset) || !Number.isSafeInteger(offset + seeds)
        || !['native', '0', '1'].includes(kit) || !['shared', 'independent'].includes(teams)) {
        throw new Error('Use --level 1..100, --seeds >=1, integer --seed-offset, --kit native|0|1 and --teams shared|independent');
    }
    const path = resolve(values.report);
    if (!path.toLowerCase().endsWith('.json')) throw new Error('Choose a JSON report path.');
    const start = Date.now();
    const progress = (games, n, count) => console.log('[arena]', games, 'battles,', n, 'of', count, 'rows in', Date.now() - start, 'ms');
    const result = runArenaAudit({
        level, seeds, offset, teams, kit, focus, versus, cover: values.cover,
        compareKit: values['compare-kit'], focusKit: values['focus-kit'],
    }, { ...helpers, progress });
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(result) + '\n');
    console.log('[arena]', result.player, result.species.length, 'forms,', result.matchups.length, 'pairings,', Date.now() - start, 'ms,', path);
    console.log(result.groups.kits ?? result.seatA);
}
