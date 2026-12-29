import { expect, type Page } from '@playwright/test';
import { hollowGateWandererFriendly, type HollowGateWanderer } from '../../../shared/hollow-gate-wanderers';
import { wonFight } from './mission-player';

/*
 * A one-floor rift, walked on the shrine's own direction pad to its boss.
 *
 * The route keeps to open floor. Doorways are often held by a sentry, so when
 * no open route reaches the boss the player holds near the way in: threat rises
 * with every step, and at its height the boss comes to them. That is the game's
 * own rule for a rift's last floor below level 20 (api/hollow-gate/step.ts).
 */
type Spot = { x: number; y: number };
type Seal = { manifest: { width: number; height: number; walkable: string; nodes: Record<string, string>; spawn: Spot }; floorFeatures?: Array<{ cells: number[] }> | null; wanderers?: HollowGateWanderer[] | null };
type Step = { ok?: boolean; position?: Spot; ambush?: { kind: string } | null; wanderers?: HollowGateWanderer[] | null };
const PAD: Record<string, string> = { '1,0': 'Move right', '-1,0': 'Move left', '0,1': 'Move down', '0,-1': 'Move up' };

/** False when a fight on the way, or the boss, was fairly lost. */
export async function beatTheRiftBoss(page: Page, { manifest, floorFeatures, wanderers }: Seal, shot: (label: string) => Promise<unknown>): Promise<boolean> {
    const { width, height, walkable, nodes } = manifest, shrine = page.locator('.hollow-gate-shrine');
    const solid = new Set((floorFeatures ?? []).flatMap((feature) => feature.cells));
    const augments = page.getByRole('dialog', { name: 'Choose Your Hollow Gate Augment', exact: true });
    const intro = page.locator('dialog.hg-event-dialog[open]').getByRole('button', { name: /^(Next|Enter )/ });
    await expect(async () => {
        if (!await augments.isVisible()) await intro.first().click({ timeout: 2_000 });
        await expect(augments).toBeVisible({ timeout: 1_500 });
    }).toPass({ timeout: 90_000 });
    // Three of six are offered at random. Greedy Pact makes every foe 30% stronger and Treasure Sense helps in
    // no fight, so at least one of these four is always there. Warded Step comes last: it leaves
    // the boss its full health, and with it this player lost three times by 95 HP.
    const picks = await augments.getByRole('button').allTextContents();
    const pick = ['Keen Edge', 'Chain Reaction', "Berserker's Gamble", 'Warded Step'].find((name) => picks.some((label) => label.includes(name)));
    expect(pick, `one of the fighting augments is offered: ${picks.join(', ')}`).toBeTruthy();
    await augments.getByRole('button', { name: pick! }).click();
    await expect(augments).toHaveCount(0, { timeout: 30_000 });
    await shot('1-first-floor');
    console.log(`[rift] on the first floor with ${pick}`);

    let at = manifest.spawn.y * width + manifest.spawn.x, people = wanderers ?? [], last = -1;
    const beside = (tile: number) => ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).flatMap(([dx, dy]) => {
        const x = tile % width + dx, y = Math.floor(tile / width) + dy, next = y * width + x;
        return x < 0 || y < 0 || x >= width || y >= height || walkable[next] !== '1' || solid.has(next) ? [] : [{ next, pad: PAD[`${dx},${dy}`]! }];
    });
    const clear = (tile: number) => (!nodes[String(tile)] || nodes[String(tile)] === 'boss') && !people.some((one) => !one.spent && one.tile === tile && hollowGateWandererFriendly(one));
    /** The next step of the shortest open route to the boss, or null when there is none. */
    const towardBoss = () => {
        const first = new Map<number, string>([[at, '']]), queue = [at];
        while (queue.length) {
            const tile = queue.shift()!;
            if (nodes[String(tile)] === 'boss') return first.get(tile)!;
            for (const { next, pad } of beside(tile)) if (!first.has(next) && clear(next)) { first.set(next, first.get(tile) || pad); queue.push(next); }
        }
        return null;
    };

    for (let step = 0; step < 90; step += 1) {
        const open = beside(at).filter(({ next }) => clear(next));
        const pad = towardBoss() ?? (open.find(({ next }) => next !== last) ?? open[0])!.pad;
        const answer = page.waitForResponse((reply) => reply.url().includes('/api/hollow-gate/step') && reply.request().method() === 'POST', { timeout: 30_000 });
        await shrine.getByRole('button', { name: pad, exact: true }).click({ timeout: 30_000 });
        const reply = await (await answer).json() as Step;
        if (!reply.position) throw new Error(`The step was refused: ${JSON.stringify(reply)}`);
        const here = reply.position.y * width + reply.position.x;
        if (here !== at) last = at;
        at = here;
        people = reply.wanderers ?? people;
        const boss = reply.ambush?.kind === 'boss' || (!reply.ambush && nodes[String(at)] === 'boss');
        if (!reply.ambush && !boss) continue;
        // A player with a ready companion is asked who fights. This one goes in themselves.
        const fight = page.locator('.mission-arena-fight'), alone = page.getByRole('button', { name: 'Fight as shinobi', exact: true });
        await expect(fight.or(alone).first()).toBeVisible({ timeout: 90_000 });
        if (await alone.isVisible()) await alone.click();
        const began = Date.now(), won = await wonFight(page, boss ? (label) => shot(`2-${label}`) : undefined);
        console.log(`[rift] step ${step + 1}: ${boss ? 'the boss' : reply.ambush!.kind} ${won ? 'was beaten' : 'beat the player'} after ${Math.round((Date.now() - began) / 1000)} s`);
        if (!won) return false;
        if (boss) { await expect(page.getByRole('button', { name: 'Leave the Rift', exact: true })).toBeVisible({ timeout: 60_000 }); await shot('3-boss-beaten'); return true; }
        await expect(shrine).toBeVisible({ timeout: 60_000 });
    }
    throw new Error('Ninety steps without meeting the boss.');
}
