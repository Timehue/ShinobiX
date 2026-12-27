/**
 * Schematic gear against the built-in gear it replaces, fought by Rill
 * (scripts/maxed-fighter-fixture.ts) against herself.
 *
 *   node --import tsx scripts/schematic-balance-sim.ts [seeds=40]
 *
 * Both sides are the same fighter, played by the game's own AI in the real
 * party engine (resolveMercBattle). Only the gear differs, and each seed is
 * fought twice with the seats swapped, so neither the first turn nor a seat
 * rule can favour one side. Rolled pieces come from the real build code and are
 * sealed from the save like any forged item. Writes nothing.
 *
 * The party AI swings a weapon only for a hired fighter, so both sides carry
 * that mark here, and it swings only the first equipped item in the sealed bag,
 * so the hand weapon is put first. `swings` counts hand weapon swings only, and
 * the run stops if either side never makes one: every blade would look equal.
 *
 * Win rate alone cannot compare gear here: in a mirror match the seat decides
 * the winner. `edge` is the useful number: the first side's HP left minus the
 * second side's, in percent of max HP, averaged over both seats. 0 is even.
 */
import { buildSchematicItem } from '../api/craft/_schematic.js';
import { resolveMercBattle } from '../api/towers/_merc-fighters.js';
import { sealTowerFighter } from '../api/towers/_seal.js';
import { makeRng } from '../api/towers/_sim.js';
import {
    rollSchematicArmor, rollSchematicWeapon, SCHEMATIC_ARMOR, SCHEMATIC_WEAPONS,
    type SchematicArmorSlot, type SchematicArmorTier, type SchematicRandom, type SchematicTier, type SchematicWeaponStat,
} from '../shared/schematic-roll.js';
import { maxedSave, maxedSaveAtLevel } from './maxed-fighter-fixture.js';

type Save = ReturnType<typeof maxedSave>;
type Gear = { equipment: Record<string, string>; items: Record<string, unknown>[] };
type GearFor = (seed: number) => Gear;

const STAT: SchematicWeaponStat = 'taijutsuOffense';
const BODY_SLOTS: SchematicArmorSlot[] = ['head', 'body', 'waist', 'legs', 'feet'];
const best: SchematicRandom = (n) => n - 1;
const worst: SchematicRandom = () => 0;
const seeded = (seed: number): SchematicRandom => { const rng = makeRng(seed); return (n) => Math.min(n - 1, Math.floor(rng() * n)); };
const merge = (...parts: Gear[]): Gear => ({ equipment: Object.assign({}, ...parts.map((p) => p.equipment)), items: parts.flatMap((p) => p.items) });

/** `quality` fixes the numbers; the effect or special is always the one asked for, so only the numbers are compared. */
type Quality = 'random' | 'best' | 'worst';
const roller = (quality: Quality, seed: number) => quality === 'best' ? best : quality === 'worst' ? worst : seeded(seed);

const builtWeapon = (tier: SchematicTier, effect: string): Gear =>
    ({ equipment: { hand: SCHEMATIC_WEAPONS[tier].effects.find((e) => e.effect === effect)!.looks[0] }, items: [] });
function rolledWeapon(tier: SchematicTier, effect: string, quality: Quality, seed: number, stat: SchematicWeaponStat | null = STAT): Gear {
    const item = buildSchematicItem(rollSchematicWeapon(tier, roller(quality, seed), { effect, stat }));
    return { equipment: { hand: String(item.id) }, items: [item] };
}
function builtArmor(tier: SchematicArmorTier, effect: string | null, slots = BODY_SLOTS): Gear {
    const looks = effect ? SCHEMATIC_ARMOR[tier].specials.find((s) => s.kind === effect)!.looks : SCHEMATIC_ARMOR[tier].looks;
    return { equipment: Object.fromEntries(slots.map((slot) => [slot === 'hand' ? 'gloves' : slot, looks[slot]!])), items: [] };
}
function rolledArmor(tier: SchematicArmorTier, effect: string | null, quality: Quality, seed: number, slots = BODY_SLOTS): Gear {
    const random = roller(quality, seed);
    const pieces = slots.map((slot) => [slot === 'hand' ? 'gloves' : slot, buildSchematicItem(rollSchematicArmor(tier, slot, random, { effect })!)] as const);
    return { equipment: Object.fromEntries(pieces.map(([slot, item]) => [slot, String(item.id)])), items: pieces.map(([, item]) => item) };
}

/** Rill at `level` (her own maxed save at 100) wearing exactly this gear and no other. */
function fighter(level: number, gear: Gear): Record<string, unknown> {
    const save: Save = level >= 100 ? maxedSave(false) : maxedSaveAtLevel(level, false, 'Taijutsu');
    const worn = save.character.equipment as Record<string, string>;
    save.character.equipment = { ...(worn.aura ? { aura: worn.aura } : {}), thrown: worn.thrown, ...gear.equipment };
    save.creatorItems = [...(save.creatorItems as unknown[] ?? []), ...gear.items];
    const sealed = sealTowerFighter(save.character, save, {}, null);
    const held = new Set((sealed.pvpItems as { id: string }[]).map((item) => item.id));
    for (const id of Object.values(gear.equipment)) if (!held.has(id)) throw new Error(`${id} was not sealed at level ${level}`);
    sealed.warMercenaryProfile = { classification: 'special-npc' };
    const hand = gear.equipment.hand;
    sealed.pvpItems = [...(sealed.pvpItems as { id: string }[])].sort((a, b) => Number(b.id === hand) - Number(a.id === hand));
    return sealed;
}

function compare(level: number, a: GearFor, b: GearFor, seeds: number) {
    let swings = 0, otherSwings = 0, won = 0, lost = 0, drawn = 0, rounds = 0, edge = 0;
    const pct = (side: { hp: number; maxHp: number }) => Math.max(0, side.hp) / side.maxHp * 100;
    for (let i = 0; i < seeds; i++) for (const swap of [false, true]) {
        const seed = 1009 + i * 7919;
        const left = fighter(level, a(seed)), right = fighter(level, b(seed + 1));
        const out = resolveMercBattle({
            playerName: 'Rill', playerSlug: null as unknown as string, playerSealedChar: swap ? right : left, mercLevel: level, seed, now: 0,
            mercSealed: { name: 'Rival Rill', character: swap ? left : right },
        });
        rounds += out.rounds;
        const hits = out.log.filter((line) => line.includes(' strikes with ') && !line.includes('strikes with Shuriken'));
        const rival = hits.filter((line) => line.startsWith('Rival Rill')).length;
        swings += swap ? rival : hits.length - rival;
        otherSwings += swap ? hits.length - rival : rival;
        const margin = pct(out.vitals!.player) - pct(out.vitals!.merc);
        edge += swap ? -margin : margin;
        if (out.winner === 'stall') drawn++;
        else if ((out.winner === 'player') !== swap) won++;
        else lost++;
    }
    const fights = seeds * 2;
    if (!swings || !otherSwings) throw new Error(`level ${level}: a side never swung its weapon (${swings} and ${otherSwings} swings)`);
    return { edge: Number((edge / fights).toFixed(1)), won: `${Math.round(won / fights * 100)}%`, lost: `${Math.round(lost / fights * 100)}%`, drawn: `${Math.round(drawn / fights * 100)}%`, rounds: (rounds / fights).toFixed(1), swings: `${(swings / fights).toFixed(1)}/${(otherSwings / fights).toFixed(1)}`, fights };
}

const named: GearFor = () => {
    const { aura: _aura, thrown: _thrown, ...equipment } = maxedSave(false).character.equipment as Record<string, string>;
    return { equipment, items: [] };
};

const seeds = Number(process.argv[2]) || 40;
const only = process.argv[3];
const rows: Record<string, unknown>[] = [];
const run = (level: number, label: string, a: GearFor, b: GearFor) => {
    if (only && !label.includes(only)) return;
    rows.push({ level, 'first against second': label, ...compare(level, a, b, seeds) });
    console.error(JSON.stringify(rows.at(-1)));
};

// Each effect is the one whose built-in trains Taijutsu, so the stat roll is compared like for like.
const TIERS = [
    { level: 45, weapon: 'rare', armor: 'rare', effect: 'Decrease Damage Given', special: null },
    { level: 60, weapon: 'epic', armor: 'epic', effect: 'Decrease Damage Taken', special: null },
    { level: 75, weapon: 'legendary', armor: 'legendary', effect: 'Shield', special: 'Absorb' },
    { level: 100, weapon: 'mythic', armor: 'legendary', effect: 'Shield', special: 'Absorb' },
] as const;

for (const t of TIERS) {
    const built = () => merge(builtWeapon(t.weapon, t.effect), builtArmor(t.armor, t.special));
    const rolled = (quality: Quality): GearFor => (seed) => merge(rolledWeapon(t.weapon, t.effect, quality, seed), rolledArmor(t.armor, t.special, quality, seed));
    run(t.level, `${t.weapon}: built-in against itself`, built, built);
    run(t.level, `${t.weapon}: random rolls against built-in`, rolled('random'), built);
    run(t.level, `${t.weapon}: best rolls against built-in`, rolled('best'), built);
    run(t.level, `${t.weapon}: worst rolls against built-in`, rolled('worst'), built);
}
// Every legendary special and mythic effect against the Absorb build, all at random rolls.
for (const special of SCHEMATIC_ARMOR.legendary.specials.filter((s) => !s.inscribedOnly && s.kind !== 'Absorb').map((s) => s.kind)) {
    run(100, `special: ${special} armor against Absorb armor`,
        (seed) => merge(rolledWeapon('mythic', 'Absorb', 'random', seed), rolledArmor('legendary', special, 'random', seed)),
        (seed) => merge(rolledWeapon('mythic', 'Absorb', 'random', seed), rolledArmor('legendary', 'Absorb', 'random', seed)));
}
for (const effect of SCHEMATIC_WEAPONS.mythic.effects.filter((e) => e.effect !== 'Absorb').map((e) => e.effect)) {
    run(100, `effect: ${effect} weapon against Absorb weapon`,
        (seed) => merge(rolledWeapon('mythic', effect, 'random', seed), rolledArmor('legendary', 'Absorb', 'random', seed)),
        (seed) => merge(rolledWeapon('mythic', 'Absorb', 'random', seed), rolledArmor('legendary', 'Absorb', 'random', seed)));
}
// The same effects on the built-in weapons, so a gap the old gear already had is not blamed on the rolls.
for (const tier of ['legendary', 'mythic'] as const) for (const effect of SCHEMATIC_WEAPONS[tier].effects.filter((e) => e.effect !== 'Absorb').map((e) => e.effect)) {
    const level = tier === 'mythic' ? 100 : 75;
    run(level, `old ${tier}: built-in ${effect} weapon against built-in Absorb weapon`,
        () => merge(builtWeapon(tier, effect), builtArmor('legendary', 'Absorb')), () => merge(builtWeapon(tier, 'Absorb'), builtArmor('legendary', 'Absorb')));
    if (tier === 'legendary') run(level, `new ${tier}: rolled ${effect} weapon against rolled Absorb weapon`,
        (seed) => merge(rolledWeapon(tier, effect, 'random', seed), rolledArmor('legendary', 'Absorb', 'random', seed)),
        (seed) => merge(rolledWeapon(tier, 'Absorb', 'random', seed), rolledArmor('legendary', 'Absorb', 'random', seed)));
}
run(100, "typical: Rill's named gear against random rolls with gloves", named,
    (seed) => merge(rolledWeapon('mythic', 'Absorb', 'random', seed), rolledArmor('legendary', 'Absorb', 'random', seed, [...BODY_SLOTS, 'hand'])));
// Named gear must stay ahead of the best a schematic can roll.
run(100, "named: Rill's named gear against best rolls with gloves", named,
    (seed) => merge(rolledWeapon('mythic', 'Absorb', 'best', seed), rolledArmor('legendary', 'Absorb', 'best', seed, [...BODY_SLOTS, 'hand'])));
console.table(rows);
