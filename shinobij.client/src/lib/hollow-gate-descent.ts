import type { HollowGateTileCtx } from './hollow-gate-tile';
import type { Character, HollowGateShrineRun } from '../types/character';
import { loadHollowGateGenerator } from './hollow-gate-generator-loader';
import { descendHollowGateStair, HollowGateDescentError, type HollowGateStairResult } from './hollow-gate-combat-api';
import { sealHollowGateFloor } from './hollow-gate-event-api';
import { applyAttunementToRun } from './hollow-gate-attunement';
import { hollowGateRunMaxFloor } from './hollow-gate-variant';
import { hollowGateClawBackPreview } from './hollow-gate-run';
import {
    HOLLOW_GATE_DEPTH_MILESTONES, HOLLOW_GATE_STAIR_TORCH, hollowGateAffixById, hollowGateIsBossFloor, hollowGateNextDepthCap,
} from '../../../shared/hollow-gate-depth';

const defaults = { loadGenerator: loadHollowGateGenerator, descend: descendHollowGateStair as (...args: Parameters<typeof descendHollowGateStair>) => Promise<HollowGateStairResult | number>, seal: sealHollowGateFloor };

/** The depth cap a deep stair from this run's block floor opens, or null. */
export function hollowGateDeepStairCap(run: HollowGateShrineRun): number | null {
    return hollowGateNextDepthCap({ floorDepth: hollowGateRunMaxFloor(run), variantId: run.variant?.id });
}

/** "Safe / at risk / next floor adds" for the staircase prompt. */
export function hollowGateStairStakes(character: Character, run: HollowGateShrineRun, nextFloor: number, nextCap: number): string {
    const lost = hollowGateClawBackPreview(character, run);
    const risk = [
        lost.ryo ? `${lost.ryo.toLocaleString()} ryo` : '',
        lost.hollowShards ? `${lost.hollowShards.toLocaleString()} Hollow Shards` : '',
        lost.fateShards ? `${lost.fateShards.toLocaleString()} Fate Shards` : '',
    ].filter(Boolean);
    const adds = [`Floor ${nextFloor} hits harder than this one.`];
    if (hollowGateIsBossFloor(nextFloor) && nextFloor === nextCap) adds.push(`A boss guards Floor ${nextFloor}.`);
    else if (nextCap > nextFloor) adds.push(`The next boss waits on Floor ${nextCap}.`);
    const milestone = HOLLOW_GATE_DEPTH_MILESTONES[nextFloor];
    if (milestone && !(character.hollowGateDepthMilestones ?? []).includes(nextFloor)) {
        adds.push(`First arrival pays ${milestone.fateShards} Fate Shards and ${milestone.hollowShards} Hollow Shards, kept even if you fall.`);
    }
    const affix = hollowGateAffixById(run.weeklyAffixId);
    if (affix) adds.push(`This week: ${affix.name}. ${affix.blurb}`);
    return [
        'SAFE: everything you brought in, plus the XP, fragments and veils you have earned.',
        `AT RISK if you fall: ${risk.length ? `${risk.join(' and ')} of this run's haul` : "none of this run's haul yet"}.`,
        `NEXT FLOOR: ${adds.join(' ')}`,
    ].join('\n');
}

/** One visible, retryable request for this account/run/floor's staircase. */
export function openHollowGateDescent(ctx: HollowGateTileCtx, flavor: string, overrides: Partial<typeof defaults> = {}): void {
    const run = ctx.hollowGateRun, character = ctx.character;
    if (!run || !character) return;
    const deps = { ...defaults, ...overrides }, id = crypto.randomUUID();
    const current = () => ctx.isCurrentRun?.() !== false;
    let inFlight = false;
    const patch = (pending: boolean, error?: string) => ctx.setHollowGateEvent(previous =>
        previous?.interactionId === id ? { ...previous, pending, ...(pending || error !== undefined ? { error } : {}) } : previous);
    const fail = (message: string) => { if (current()) { ctx.pushHollowGateLog(message); patch(false, message); } };
    const close = () => ctx.setHollowGateEvent(previous => previous?.interactionId === id ? null : previous);
    const atBlockFloor = run.floor >= hollowGateRunMaxFloor(run);
    const deepCap = atBlockFloor ? hollowGateDeepStairCap(run) : null;
    const bossDown = Boolean(run.completed) || run.tiles.some(t => t.kind === 'boss' && t.resolved);
    if (atBlockFloor && (deepCap === null || !bossDown)) {
        ctx.setHollowGateEvent({ title: 'Bottomless Staircase', body: deepCap === null ? 'This is the deepest floor.' : 'The floor boss still guards the stair below.', kind: 'descend',
            choices: [{ label: 'Continue', onSelect: () => ctx.setHollowGateEvent(null), tone: 'primary' }] });
        return;
    }
    const nextFloor = run.floor + 1;
    const stakes = hollowGateStairStakes(character, run, nextFloor, deepCap ?? hollowGateRunMaxFloor(run));
    const torchGain = hollowGateAffixById(run.weeklyAffixId)?.stairTorch ?? HOLLOW_GATE_STAIR_TORCH;
    ctx.setHollowGateEvent({ title: deepCap ? 'The Deep Stair' : 'Descend the Staircase', interactionId: id,
        body: `${flavor}\n\nDescend to Floor ${nextFloor}? You carry your keys and torch forward, with a small Reiki refill.\n\n${stakes}`,
        kind: 'descend', choices: [
            { label: 'Descend deeper', tone: 'primary', onSelect: async () => {
                if (inFlight || !current()) return;
                if (!run.runToken) return fail('The staircase has no secure run seal. Reload to recover the run.');
                inFlight = true; patch(true);
                try {
                    // Load before committing. A lost committed reply can replay the same fromFloor safely.
                    const generator = await deps.loadGenerator();
                    if (!current()) return;
                    const raw = await deps.descend({ playerName: character.name, token: run.runToken, fromFloor: run.floor }, ctx.onVersionedCharacter);
                    const result: HollowGateStairResult = typeof raw === 'number' ? { floor: raw } : raw;
                    const floor = result.floor;
                    if (!current()) return;
                    // A replayed stair omits floorDepth: the block it reached is still known.
                    const depthCap = result.floorDepth ?? (deepCap && floor > hollowGateRunMaxFloor(run) ? deepCap : run.depthCap);
                    const shape = { ...(depthCap ? { depthCap } : {}), ...(run.weeklyAffixId ? { affixId: run.weeklyAffixId } : {}) };
                    let next = applyAttunementToRun(generator.generateHollowGateShrineRun(floor, run.variant, run.serverSeed, false, true, "auto", { width: run.width, height: run.height }, shape), character, false);
                    let sealed = await deps.seal(character.name, run.runToken, next);
                    if (!current()) return;
                    // A floor sealed by an earlier generator (a descent replayed
                    // across a deploy) is redrawn the way it was sealed.
                    for (const { secrets, layout } of generator.HOLLOW_GATE_BOARD_GENERATIONS?.slice(1) ?? []) {
                        if (sealed.ok || !/already sealed/i.test(sealed.error ?? '')) break;
                        const earlier = applyAttunementToRun(generator.generateHollowGateShrineRun(floor, run.variant, run.serverSeed, false, secrets, layout, { width: run.width, height: run.height }, shape), character, false);
                        const retry = await deps.seal(character.name, run.runToken, earlier);
                        if (!current()) return;
                        if (retry.ok) { next = earlier; sealed = retry; }
                    }
                    if (!sealed.ok) return fail(sealed.error || 'The next floor could not be saved. Try the staircase again.');
                    // A milestone is protected income: count it as brought in, not as run loot at risk.
                    const m = result.milestone, entry = run.entryCurrencies;
                    const entryCurrencies = m && entry ? { ...entry, fateShards: (entry.fateShards ?? 0) + m.fateShards, hollowShards: (entry.hollowShards ?? 0) + m.hollowShards } : entry;
                    ctx.setHollowGateRun({ ...next, keys: run.keys, torch: Math.min(10, run.torch + torchGain),
                        entryCurrencies, runToken: run.runToken, serverSeed: run.serverSeed,
                        riftDistortionId: run.riftDistortionId, ...(run.riftConditionId ? { riftConditionId: run.riftConditionId, stepVersion: run.stepVersion } : {}), augmentOffers: run.augmentOffers, chosenAugment: run.chosenAugment,
                        secondWindArmed: run.secondWindArmed, earnedXp: run.earnedXp, earnedFragments: run.earnedFragments, earnedVeils: run.earnedVeils,
                        detourTileIndex: sealed.detour?.tileIndex, detourExtraSteps: sealed.detour?.extraSteps,
                        riftSignalTileIndex: sealed.riftSignal?.tileIndex, wanderers: sealed.wanderers,
                        floorFeatures: sealed.floorFeatures, floorFeaturesVersion: sealed.floorFeatures ? 1 : undefined,
                        ...(depthCap ? { depthCap } : {}), ...(run.weeklyAffixId ? { weeklyAffixId: run.weeklyAffixId } : {}) });
                    ctx.pushHollowGateLog(`You descend to Floor ${floor}. Torch flares: +${torchGain}.`);
                    if (result.milestone) {
                        ctx.pushHollowGateLog(`Depth milestone, Floor ${result.milestone.floor}: +${result.milestone.fateShards} Fate Shards and +${result.milestone.hollowShards} Hollow Shards. They are yours even if you fall.`);
                    }
                    close();
                } catch (error) {
                    if (!current()) return;
                    if (error instanceof HollowGateDescentError && error.pendingAmbush && ctx.onPendingAmbush) {
                        ctx.pushHollowGateLog(error.message); close(); ctx.onPendingAmbush(error.pendingAmbush);
                    } else fail(error instanceof Error ? error.message : 'The staircase could not open. Retry when connected.');
                } finally { inFlight = false; if (current()) patch(false); }
            } },
            { label: 'Hold position', onSelect: close },
        ] });
}
