import { randomInt, randomUUID } from 'node:crypto';
import { kv } from '../_storage.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { retryOnSaveVersionConflict } from '../save/_projected-write.js';
import { resolveDungeonPetAuthority, applyDungeonPetTerminal, dungeonPetWasWon } from '../dungeon/_encounter-proof.js';
import { dungeonPetSessionField, proofFields, type DungeonProofSlot } from '../dungeon/_proof-state.js';
import { dungeonHoldDuelOpen } from '../dungeon/_hold-gate.js';
import { createShowdownSession, type ShowdownSession } from '../_pet-showdown/engine.js';
import type { Pet } from '../_pet-sim/pet-types.js';
import { buildDungeonCommandBeast } from './_dungeon-command-beast.js';
import { buildDungeonSealBeast } from './_authored-encounter.js';
import { isDungeonElement } from '../../shared/elemental-dungeons.js';
import { publishShowdownPresence } from './_showdown-presence.js';
import { activeCarriedPets } from '../_entitlements.js';
import { showdownBusyIssue } from './_showdown-readiness.js';
import { admitShowdown, type AdmittedShowdown } from './_showdown-admission.js';

/** `slot: 'hold'` marks the beast duel an elemental boss fight pauses into;
 * absent is the guardian battle every run has always had. */
export type DungeonShowdownSession = ShowdownSession & { dungeonRun?: { runToken: string; petId: string; slot?: 'hold' } };
const keyOf = (name: string, id: string) => `pet:showdown:${name}:${id}`;
type Failure = { ok: false; error: string };
type Commit = { ok: true; character: Record<string, unknown>; _saveVersion: number };

const slotOf = (binding: { slot?: 'hold' } | undefined): DungeonProofSlot => binding?.slot === 'hold' ? 'hold' : 'guardian';

/** One immutable command session per exact parent run and slot. Lost replies resume it. */
export async function startDungeonShowdown(name: string, runToken: string, petId: string, slot: DungeonProofSlot = 'guardian', resumeSessionId?: string): Promise<(Commit & { session: DungeonShowdownSession }) | (Commit & { completed: true }) | Failure> {
    const sessionField = dungeonPetSessionField(slot);
    const mutation = await admitShowdown<DungeonShowdownSession | null>(name, async character => {
        let authority;
        try { authority = resolveDungeonPetAuthority({ character, dungeonRunToken: runToken, slot }); }
        catch (cause) { return { ok: false as const, status: 409, error: cause instanceof Error ? cause.message : 'This Dungeon seal is unavailable.' }; }
        const existing = authority.activeRun[sessionField];
        // A lost or drawn Beast Hold may be fought again while the boss fight
        // waits: once that battle's loss is on the run, a new battle opens.
        const holdRetry = slot === 'hold' && typeof existing === 'string'
            && authority.activeRun[proofFields('pet', 'hold').lastProofId] === existing
            && authority.activeRun[proofFields('pet', 'hold').lastOutcome] !== 'win';
        // Resuming is read-only admission. A stale tab cannot spend a new pet's
        // kickoff item or turn a settled Hold into a rematch.
        if (resumeSessionId !== undefined && (resumeSessionId !== existing || holdRetry)) {
            return { ok: false as const, status: 409, error: 'That pet battle has changed. Reopen the Dungeon to check the current fight.' };
        }
        if (dungeonPetWasWon(authority.activeRun, slot)) return { ok: true as const, session: null, character, write: false };
        if (typeof existing === 'string' && !holdRetry) {
            const session = await kv.get<DungeonShowdownSession>(keyOf(name, existing));
            if (!session || session.playerName !== name || session.dungeonRun?.runToken !== runToken || slotOf(session.dungeonRun) !== slot) {
                return { ok: false as const, status: 409, error: 'This Dungeon battle has expired. Leave this run before starting another.' };
            }
            return { ok: true as const, session, character, write: false };
        }
        if (authority.activeRun[proofFields('pet', slot).defeated] === true) {
            return { ok: false as const, status: 409, error: slot === 'hold' ? 'The Beast Hold is already broken.' : 'The Rare Beast seal is already complete.' };
        }
        // A new beast hold duel opens only while the boss fight waits on it
        // (owner ruling 2026-12-04), never before the boss is fought.
        if (slot === 'hold' && !(await dungeonHoldDuelOpen(name, runToken, 'pet'))) {
            return { ok: false as const, status: 409, error: 'The Beast Hold has not risen. Fight the boss until it does.' };
        }
        const mine = activeCarriedPets<Pet>(character).find(pet => pet.id === petId);
        if (!mine) return { ok: false as const, status: 409, error: 'Choose a carried pet for the Rare Beast seal.' };
        const busy = showdownBusyIssue(character, [mine]);
        if (busy) return { ok: false as const, status: 409, error: busy };
        // An elemental run meets its element's guardian, which keeps its own
        // species as its look. A run without an element keeps the Earth beast
        // dressed as a random rare, as before.
        const element = isDungeonElement(authority.activeRun.element) ? authority.activeRun.element : undefined;
        const visual = element ? null : buildDungeonSealBeast(name, runToken);
        const beast: Pet = buildDungeonCommandBeast(element);
        const sessionId = randomUUID().replace(/-/g, '');
        const session: DungeonShowdownSession = {
            ...createShowdownSession({ sessionId, playerName: name, format: '1v1', tier: 'champion', seed: randomInt(1, 0x7fffffff), playerPets: [mine], enemyPets: [beast], enemyTeamName: beast.name, rewardEligible: false, rulesetVersion: 'legacy-v2' }),
            dungeonRun: { runToken, petId: mine.id, ...(slot === 'hold' ? { slot: 'hold' as const } : {}) },
        };
        // Presentation identity is assigned only AFTER combat sealing. Passing
        // it into growth/kit normalization would change the fixed boss's stats.
        if (visual?.templateId) session.enemy[0].templateId = visual.templateId;
        // This seal belongs to a rewarding parent run. Its kickoff one-use item
        // is committed even though the battle itself has no arena purse.
        if (session.player[0].consumable) session.player[0].consumableSpent = true;
        const nextCharacter = { ...character, activeDungeonRun: { ...authority.activeRun, [sessionField]: sessionId } };
        return { ok: true as const, session, character: nextCharacter };
    });
    if (!mutation.ok) return { ok: false, error: mutation.error };
    const opened = { ok: true as const, character: mutation.character, _saveVersion: mutation._saveVersion ?? 0 };
    const session = mutation.session;
    if (!session) return { ...opened, completed: true };
    if (session.finished) {
        const recorded = await settleDungeonShowdown(name, session);
        return recorded.ok ? { ...recorded, session } : recorded;
    }
    await publishShowdownPresence(kv, name, session.sessionId);
    return { ...opened, session };
}

export async function dungeonShowdownIsActive(name: string, session: DungeonShowdownSession): Promise<boolean> {
    if (!session.dungeonRun) return true;
    const record = await kv.get<Record<string, unknown>>(`save:${name}`);
    const character = record?.character as Record<string, unknown> | undefined;
    if (!character) return false;
    try {
        const slot = slotOf(session.dungeonRun);
        const authority = resolveDungeonPetAuthority({ character, dungeonRunToken: session.dungeonRun.runToken, slot });
        return session.playerName === name && authority.activeRun[dungeonPetSessionField(slot)] === session.sessionId
            && session.player.length === 1 && session.player[0].id === session.dungeonRun.petId;
    } catch { return false; }
}

/** Only a terminal server session can advance the Rare Beast parent proof. */
export async function settleDungeonShowdown(name: string, session: DungeonShowdownSession): Promise<Commit | Failure> {
    if (!session.dungeonRun || !session.finished || !session.outcome || session.playerName !== name) return { ok: false, error: 'The Dungeon battle is not complete.' };
    const binding = session.dungeonRun;
    const outcome = session.outcome;
    const slot = slotOf(binding);
    const mutation = await retryOnSaveVersionConflict(() => mutatePlayerSave(name, ({ character }) => {
        const run = character.activeDungeonRun as Record<string, unknown> | undefined;
        if (!run || run.token !== binding.runToken || run[dungeonPetSessionField(slot)] !== session.sessionId) return { ok: false as const, status: 409, error: 'This battle does not belong to the active Dungeon run.' };
        const applied = applyDungeonPetTerminal({ character, dungeonRunToken: binding.runToken, proofId: session.sessionId, outcome, petIds: [binding.petId], slot });
        if (!applied.ok) return { ok: false as const, status: 409, error: applied.error };
        if (applied.alreadyApplied) return { ok: true as const, value: null, character, write: false };
        // Retained sessions predate admission spending. Their existing parent
        // settlement remains the owner; new sessions already paid at entry.
        const consumableId = (session as AdmittedShowdown).consumablesCommitted ? undefined : session.player[0].consumable?.id;
        const pets = Array.isArray(applied.character.pets) ? applied.character.pets as Array<Record<string, unknown>> : [];
        const next = consumableId ? { ...applied.character, pets: pets.map(pet => {
            const loadout = pet.loadout as Record<string, unknown> | undefined;
            return pet.id === binding.petId && loadout?.consumable === consumableId
                ? { ...pet, loadout: { ...loadout, consumable: undefined } } : pet;
        }) } : applied.character;
        return { ok: true as const, value: null, character: next };
    }));
    return mutation.ok ? { ok: true, character: mutation.character, _saveVersion: mutation._saveVersion } : { ok: false, error: mutation.error };
}
