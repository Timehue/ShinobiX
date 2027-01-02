/**
 * The Academy ambush (owner, 2026-12-07): the first time a new player steps
 * into a numbered sector, a wild Crystal Bear charges them. Their companion
 * fights it 1v1 while it talks them through a pet battle, and the fight cannot
 * be lost. Afterwards the companion tells them to press Explore, and the
 * existing trace beat follows.
 *
 * Pays nothing: the only thing a win does is latch `academyAmbushCleared`, so
 * the bear never comes back. The bear is built here on the server, scaled to
 * the player's own companion; the client sends only turn orders.
 */
import type { Pet } from '../_pet-sim/pet-types.js';
import { createShowdownSession, type ShowdownSession } from '../_pet-showdown/engine.js';
import type { ShowdownCommand } from '../../shared/pet-showdown-contract.js';
import { activeCarriedPets } from '../_entitlements.js';
import { PET_CATALOG } from '../pet/_catalog.js';

export const ACADEMY_AMBUSH_SPECIES = 'legendary-9';
export const ACADEMY_AMBUSH_NAME = 'Crystal Bear';
export const ACADEMY_AMBUSH_TTL_SECONDS = 2 * 60 * 60;
export const academyAmbushKey = (playerName: string) => `academy-ambush:${playerName}`;

/** The bear against this companion: a real threat on screen, but it hits soft
 *  and goes down in a handful of rounds. The engine's playerCannotFall flag is
 *  the guarantee; these numbers only keep the fight short and readable. */
export const ACADEMY_AMBUSH_TUNING = { hp: 0.85, attack: 0.45, defense: 0.6, speed: 0.8 } as const;

type Character = Record<string, unknown>;

export function academyAmbushEligibility(character: Character):
    { ok: true; companion: Pet } | { ok: false; status: number; error: string } {
    if (character.onboardingStep !== 'sectorReturn' || character.academySectorVisited === true) {
        return { ok: false, status: 409, error: 'The ambush only happens on your first trip out of the village.' };
    }
    if (character.academyAmbushCleared === true) {
        return { ok: false, status: 409, error: 'You already drove the bear off.' };
    }
    const carried = activeCarriedPets<Record<string, unknown>>(character);
    const companion = carried.find((pet) => pet.id === character.activePetId) ?? carried[0];
    if (!companion) return { ok: false, status: 409, error: 'You need a companion with you.' };
    return { ok: true, companion: companion as unknown as Pet };
}

export function createAcademyAmbushSession(input: {
    sessionId: string;
    playerName: string;
    companion: Pet;
    seed: number;
}): ShowdownSession {
    const level = Math.max(1, Math.floor(Number(input.companion.level) || 1));
    const bear = {
        ...structuredClone(PET_CATALOG[ACADEMY_AMBUSH_SPECIES]),
        id: `academy-ambush-${input.sessionId}`,
        templateId: ACADEMY_AMBUSH_SPECIES,
        name: ACADEMY_AMBUSH_NAME,
        level,
    } as unknown as Pet;
    const session = createShowdownSession({
        sessionId: input.sessionId,
        playerName: input.playerName,
        format: '1v1',
        tier: 'scrapper',
        seed: input.seed,
        playerPets: [input.companion],
        enemyPets: [bear],
        enemyTeamName: ACADEMY_AMBUSH_NAME,
        rewardEligible: false,
        rulesetVersion: 'progression-v3',
        partnerRules: true,
    });
    session.playerCannotFall = true;
    const mine = session.player[0];
    const foe = session.enemy[0];
    const t = ACADEMY_AMBUSH_TUNING;
    foe.maxHp = foe.hp = Math.max(1, Math.round(mine.maxHp * t.hp));
    foe.attack = Math.max(1, Math.round(mine.attack * t.attack));
    foe.spAttack = Math.max(1, Math.round(mine.spAttack * t.attack));
    foe.defense = Math.max(1, Math.round(mine.defense * t.defense));
    foe.spDefense = Math.max(1, Math.round(mine.spDefense * t.defense));
    foe.speed = Math.max(1, Math.round(mine.speed * t.speed));
    return session;
}

/** The player's one order for this round, rebuilt from trusted ids only. */
export function academyAmbushCommands(session: ShowdownSession, raw: unknown): ShowdownCommand[] {
    const playerId = session.player[0]?.id;
    const targetId = session.enemy[0]?.id;
    const list = Array.isArray(raw) ? raw as Array<Record<string, unknown>> : [];
    return list.slice(0, 1).flatMap<ShowdownCommand>((command) => {
        if (!playerId || !targetId || !command || command.petId !== playerId) return [];
        if (command.kind === 'guard' || command.kind === 'rest') return [{ kind: command.kind, petId: playerId }];
        if (command.kind === 'move' && Number.isSafeInteger(command.moveIndex)) {
            return [{ kind: 'move', petId: playerId, moveIndex: Math.max(0, Math.min(7, Number(command.moveIndex))), targetId }];
        }
        if (command.kind === 'super') return [{ kind: 'super', petId: playerId, targetId }];
        return [];
    });
}
