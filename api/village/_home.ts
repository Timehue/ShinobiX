import { BASE_RESIDENCE as base, HOME_TIMEOUT_MS, HOME_UNIT, homeDay, homeProgress, homeRate, homeRemaining, sameTarget,
    type HomeProgress, type HomeTarget, type HomeRow } from '../../shared/residence.js';
import { readResourceGathering, resourceSkillLevel, RESOURCE_SKILL_XP } from '../../shared/resource-gathering.js';
import { activeTrainingPetIds } from '../_entitlements.js';
import { activeBreedingParentIds, festivalAssignedPetIds } from '../pet/_pet-busy.js';
import { gainServerPetXp } from '../pet/_progress.js';
import { professionRankForXp } from '../missions/_progress.js';
import { jutsuRyoTrainingCap, type ServerJutsuTraining } from '../training/_jutsu-ryo.js';
import { characterMayUseJutsu } from '../pvp/_bloodline-gate.js';
import { JUTSU_CATALOG } from '../pvp/_jutsu-catalog.js';

type Data = Record<string, unknown>;
const number = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));
const list = (v: unknown): Data[] => Array.isArray(v) ? v.filter(row => row && typeof row === 'object') : [];
export type HomeAction = 'start' | 'pulse' | 'stop' | 'pause' | 'resume' | 'wake';
export type HomeInput = {
    action: HomeAction; owner: string; hidden: boolean; target?: HomeTarget; interrupted?: boolean;
};
type Reward = { granted: number; levels: number; full: boolean };
type Training = { award: (amount: number) => Reward } | { error: string };
const full = { error: 'This activity has reached its Home training limit.' };

// Resolve the target from the fresh save on every pulse. A switch is validated
// before the old activity is released, and no reward depends on request amounts.
function training(char: Data, record: Data, home: HomeProgress, target: HomeTarget, now: number, admin: ReadonlyMap<string, unknown>): Training {
    const { skill, id } = target;
    if (char.hospitalized) return { error: 'Recover at the hospital first.' };
    if (skill === 'pet') {
        const pets = list(char.pets);
        const pet = pets.find(p => p.id === id);
        if (!pet || !activeTrainingPetIds(char, pets).includes(id)) return { error: 'Choose a companion from your active training squad.' };
        if (pet.training || pet.expedition || activeBreedingParentIds(char, now).has(id) || festivalAssignedPetIds(char).has(id))
            return { error: 'This companion is already busy.' };
        const level = number(pet.level), max = number(pet.maxLevel) || 100;
        if (level >= max) return full;
        return { award(amount) {
            const granted = level + 1 === max ? Math.min(amount, level * 100 - number(pet.xp)) : amount;
            if (granted <= 0) return { granted: 0, levels: 0, full: true };
            const next = gainServerPetXp(pet, granted);
            char.pets = pets.map(p => p === pet ? next : p);
            return { granted, levels: number(next.level) - level, full: number(next.level) >= max };
        } };
    }
    if (skill === 'jutsu') {
        const lessons = record.activeJutsuTraining as ServerJutsuTraining | undefined;
        if (lessons?.jutsuId === id || lessons?.next?.jutsuId === id) return { error: 'This jutsu already has an active or queued lesson.' };
        const rows = list(char.jutsuMastery);
        const current = rows.find(r => r.jutsuId === id);
        const custom = [...list(record.creatorJutsus), ...list(record.savedBloodlines).flatMap(b => list(b.jutsus))];
        const def = (JUTSU_CATALOG[id] ?? admin.get(id) ?? custom.find(j => j.id === id)) as Data | undefined;
        if (!current || !def || id.startsWith('legacy-') || !number(current.level)
            || !characterMayUseJutsu(char, record, { id, element: def.element })) return { error: 'Choose a learned, available jutsu.' };
        const level = number(current.level), cap = jutsuRyoTrainingCap(char.level), xp = number(current.xp);
        if (level >= cap || xp >= level * 50) return full;
        return { award(amount) {
            // A phone can return with a batch that spans a level boundary.
            let next = level, progress = xp, remaining = amount;
            while (remaining > 0 && next < cap) {
                const earned = Math.min(remaining, next * 50 - progress);
                progress += earned;
                remaining -= earned;
                if (progress === next * 50) { next++; progress = 0; }
            }
            char.jutsuMastery = rows.map(row => row === current ? { ...row, level: next, xp: progress } : row);
            return { granted: amount - remaining, levels: next - level, full: next >= cap };
        } };
    }
    if (skill === 'healer' || skill === 'vanguard' || skill === 'petTamer') {
        if (char.profession !== skill) return { error: 'Only your current profession can gain XP here.' };
        const xp = number(char.professionXp), rank = professionRankForXp(skill, xp);
        if (rank >= 10) return full;
        return { award(amount) {
            const granted = Math.min(amount, (skill === 'healer' ? 49275 : 32850) - xp);
            const next = professionRankForXp(skill, xp + granted);
            char.professionXp = xp + granted;
            char.professionRank = next;
            return { granted, levels: next - rank, full: next >= 10 };
        } };
    }
    const resources = readResourceGathering(char.resourceGathering);
    const field = `${skill}Xp` as const;
    const xp = skill === 'hunter' ? home.guide : resources[`${skill}Xp`];
    const cap = RESOURCE_SKILL_XP[RESOURCE_SKILL_XP.length - 1];
    if (xp >= cap) return full;
    if (resources.active) return { error: 'Finish your gathering attempt first.' };
    return { award(amount) {
        const granted = Math.min(amount, cap - xp);
        if (skill === 'hunter') home.guide += granted;
        else {
            char.resourceGathering = { ...resources, [field]: xp + granted };
            home.gathered[field] = number(home.gathered[field]) + granted;
        }
        return { granted, levels: resourceSkillLevel(xp + granted) - resourceSkillLevel(xp), full: xp + granted >= cap };
    } };
}

export function advanceHome(character: Data, record: Data, input: HomeInput, now: number, admin: ReadonlyMap<string, unknown> = new Map()) {
    const char = { ...character };
    const saved = character.residence as HomeProgress | undefined;
    const home = structuredClone(saved ?? homeProgress(undefined, now));
    const { action, owner, hidden, target } = input;
    const refuse = (error: string) => ({ ok: false as const, error, status: 409 });
    let summary = '';
    const finish = (message = '') => ({ ok: true as const, character: { ...char, residence: home },
        value: { message: [summary, message].filter(Boolean).join(' ') } });
    const lease = home.active;
    // A suspended tab cannot send pulses. Only its own returning visit may
    // settle that gap. A new visit can still replace an abandoned one after
    // the short ownership timeout and permanently invalidates the old key.
    // A phone may also deliver the hide request itself only on unlock.
    const lateHide = action === 'pulse' && hidden && !!lease && now - lease.cursor > HOME_TIMEOUT_MS;
    const halfRate = lease?.hidden || action === 'wake' || lateHide;
    const sleeping = lease && lease.owner === owner && !lease.paused
        && halfRate && action !== 'start' && action !== 'resume';
    if (lease && !sleeping && now - lease.cursor > HOME_TIMEOUT_MS) home.active = null;
    if (home.active && home.active.owner !== owner) return refuse('Home training is open in another tab or device.');
    if (!home.active && action !== 'start') return refuse('This session has ended. Start a new practice.');
    if (action === 'start') {
        if (!target) return refuse('Select an activity.');
        const check = training(char, record, homeProgress(home, now), target, now, admin);
        if ('error' in check) return refuse(check.error);
    }
    if (home.active && lease) {
        const check = training(char, record, home, lease, now, admin);
        home.active = null;
        if ('error' in check) return finish(check.error);
        const end = Math.min(now, Date.parse(home.day + 'T00:00:00Z') + 86400000);
        const interval = action === 'resume' || input.interrupted || lease.paused ? 0 : Math.min(homeRemaining(home), Math.max(0, end - lease.cursor));
        if (interval > 0) {
            let row = home.rows.find(r => sameTarget(r, lease));
            if (!row) {
                row = { skill: lease.skill, id: lease.id, elapsed: 0, earned: 0, levels: 0, fraction: 0 } satisfies HomeRow;
                home.rows.push(row);
            }
            // If the OS froze the page before its hide packet arrived, a wake
            // can recover only the lower rate for the unconfirmed interval.
            const rate = homeRate(halfRate);
            const units = row.fraction + interval * rate;
            const amount = Math.min(base.xpLimit - home.earned, Math.floor(units / HOME_UNIT));
            const reward = amount > 0 ? check.award(amount) : { granted: 0, levels: 0, full: false };
            const elapsed = reward.full ? Math.max(0, Math.ceil((reward.granted * HOME_UNIT - row.fraction) / rate)) : interval;
            row.elapsed += elapsed;
            row.fraction = reward.full ? 0 : units % HOME_UNIT;
            row.earned += reward.granted;
            row.levels += reward.levels;
            home.elapsed += elapsed;
            home.earned += reward.granted;
            if (action === 'wake' && reward.granted > 0) summary = 'Background practice earned ' + reward.granted + ' XP.';
            if (reward.full) return finish('Training complete. Choose a new activity.');
        }
        if (homeDay(now) !== home.day) {
            Object.assign(home, homeProgress(home, now));
            return finish('A new day has begun. Choose your next practice.');
        }
    } else Object.assign(home, homeProgress(home, now));
    if (!homeRemaining(home) || home.earned >= base.xpLimit) return finish('Daily practice complete. Return after midnight UTC.');
    const next = action === 'start' ? target : lease;
    if (action !== 'stop' && next) home.active = { skill: next.skill, id: next.id, owner, hidden, cursor: Math.max(now, lease?.cursor ?? 0), paused: action === 'pause' };
    return finish();
}
