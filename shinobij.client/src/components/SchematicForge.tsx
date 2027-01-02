import { useEffect, useRef, useState } from 'react';
import type { Character } from '../types/character';
import type { GameItem } from '../types/combat';
import { SchematicChoice, SchematicOdds } from './SchematicParts';
import { CraftIngredientChecklist } from './CraftIngredientChecklist';
import { craftChecklistRows } from '../lib/craft-ingredient-checklist';
import { buildSchematicServer, pendingSchematicOrder } from '../lib/craft-api';
import { consolidateItemBonuses, equipmentSlotLabel } from '../lib/equipment';
import { formatItemBonus } from '../lib/item-presentation';
import { planSchematicMaterials, SCHEMATIC_BUILD_FEE, schematicIngredients } from '../../../shared/schematic-recipes';
import {
    allSchematicItems, SCHEMATIC_KINDS, SCHEMATIC_LEVEL, SCHEMATIC_TIERS, SCHEMATIC_WEAPON_STATS, STAT_SEAL_ID,
    schematicArmorSlots, schematicItemId, schematicStatLabel,
    type SchematicArmorSlot, type SchematicKind, type SchematicTier, type SchematicWeaponStat,
} from '../../../shared/schematic-roll';

const title = (value: string) => value[0].toUpperCase() + value.slice(1);
const effectLabel = (effect: string) => effect === 'Lifesteal' ? 'Life Steal' : effect;

/** The rolled numbers of a finished piece, one per row. */
function builtRows(item: GameItem): [string, string][] {
    const rows: [string, string][] = [];
    if (item.weaponEffect) {
        rows.push([effectLabel(item.weaponEffect), `${item.weaponEffectValue}${item.weaponEffect === 'Shield' ? '' : '%'}`],
            ['Damage EP', String(item.weaponEp)], ['Range', String(item.weaponRange)]);
    }
    if (item.armorReduction != null) rows.push(['Protection', `${Math.round(item.armorReduction * 1000) / 10}%`]);
    for (const { stat, value } of consolidateItemBonuses(item.bonuses)) rows.push([stat, formatItemBonus(stat, value)]);
    return rows;
}

type Props = {
    kind: SchematicKind;
    character: Character;
    ownedCount: (id: string) => number;
    itemImage: (id?: string) => string;
    itemName: (id: string) => string;
    busy: boolean;
    begin: () => boolean;
    end: () => void;
    /** Commits the server's character and keeps the built item's definition, which the character does not carry. */
    onBuilt: (character: Character, version: unknown, item: GameItem | null) => void;
};

/** Armor worn on the hands is a pair of gloves; the slot's own label is about weapons. */
const pieceLabel = (slot: Parameters<typeof equipmentSlotLabel>[0]) => slot === 'hand' ? 'Gloves' : equipmentSlotLabel(slot);

// Search legal choices, including any just consumed by the build. A refreshed
// save may have no schematic, Stat Seal, or materials left to select.
function pendingBuild(player: string, tier: SchematicTier, kind: SchematicKind) {
    for (const entry of allSchematicItems()) {
        if (entry.tier !== tier || entry.kind !== kind) continue;
        const id = schematicItemId(tier, kind, entry.effect);
        const slots = kind === 'armor' ? schematicArmorSlots(tier, entry.effect) : [null];
        const stats = kind === 'weapon' ? ['', ...SCHEMATIC_WEAPON_STATS] as const : [''] as const;
        for (const slot of slots) for (const stat of stats) {
            const requestId = pendingSchematicOrder(player, id, { slot: slot ?? undefined, stat });
            if (requestId) return { id, slot, stat, requestId };
        }
    }
}

/**
 * The Crafter's schematic builds (owner rulings 2026-12-23). Rare, epic,
 * legendary and mythic gear is built from a schematic, materials and a fee, and
 * the server rolls the result. Every roll is kept. This screen only names the
 * schematic, the armor slot and the Stat Seal's stat; the server reads the
 * rest from the save.
 */
export function SchematicForge({ kind, character, ownedCount, itemImage, itemName, busy, begin, end, onBuilt }: Props) {
    const [picked, setPicked] = useState<Partial<Record<SchematicTier, string>>>({});
    const [slots, setSlots] = useState<Partial<Record<SchematicTier, SchematicArmorSlot>>>({});
    const [stats, setStats] = useState<Partial<Record<SchematicTier, SchematicWeaponStat | ''>>>({});
    const [built, setBuilt] = useState<GameItem | null>(null);
    const [replayed, setReplayed] = useState(false);
    const [error, setError] = useState('');
    // The card that was pressed can sit far below the result, so bring the result to the player.
    const report = useRef<HTMLDivElement>(null);
    useEffect(() => { if (built || error) report.current?.scrollIntoView({ block: 'start' }); }, [built, error]);
    const seals = ownedCount(STAT_SEAL_ID);
    const level = Math.max(1, Math.floor(Number(character.level) || 1));

    async function build(schematicId: string, slot: SchematicArmorSlot | null, stat: SchematicWeaponStat | '', retryId?: string) {
        if (!begin()) return;
        setError('');
        setBuilt(null);
        try {
            const result = await buildSchematicServer(character.name, schematicId, { ...(slot ? { slot } : {}), ...(stat ? { stat } : {}) }, retryId);
            if (!result.character) { setError(result.error || 'The build failed.'); return; }
            onBuilt(result.character, result._saveVersion, result.item ?? null);
            setReplayed(Boolean(result.replayed));
            setBuilt(result.item ?? null);
            if (!result.item) setError('Your last build had already finished. Nothing was spent this time.');
        } finally {
            end();
        }
    }

    const tiers = SCHEMATIC_TIERS.filter(tier => SCHEMATIC_KINDS[tier].includes(kind));
    return (
        <div className="sf" data-testid={`schematic-forge-${kind}`}>
            <div role="status" aria-live="polite" ref={report}>
                {error && <p className="sf-error" data-testid="schematic-error">{error}</p>}
                {built && (
                    <div className="sf-built" data-testid="schematic-result">
                        <img src={itemImage(built.lookId)} alt="" />
                        <div>
                            <p>{title(built.rarity)} {built.id.includes('-weapon-') ? 'weapon' : pieceLabel(built.slot).toLowerCase()}, level {built.levelReq ?? 1}</p>
                            <strong>{built.name}</strong>
                            {replayed && <p data-testid="schematic-replayed">Your last build had already made this piece. Nothing was spent this time.</p>}
                        </div>
                        <dl>{builtRows(built).map(([label, value]) => <div key={label}><dt>{label}</dt> <dd>{value}</dd></div>)}</dl>
                    </div>
                )}
            </div>
            <p className="cf-sub">
                {kind === 'weapon' ? 'A basic schematic rolls its effect, its numbers and its stat.' : 'You choose the piece, and the schematic rolls its numbers.'} An
                Inscribed schematic always carries the effect it names. Every roll is yours to keep.
            </p>
            <div className="cf-grid">
                {tiers.map((tier) => {
                    const pending = pendingBuild(character.name, tier, kind);
                    if (pending) return (
                        <div key={tier} className="cf-card" data-rarity={tier} data-testid={`schematic-card-${tier}`}>
                            <strong className="sf-name">{itemName(pending.id)}</strong>
                            <p>{pending.slot ? pieceLabel(pending.slot) : pending.stat ? schematicStatLabel(pending.stat) + ' · Stat Seal' : 'Random stat'}</p>
                            <p>The forge hasn’t confirmed this build. Retrying uses the original order. A finished piece costs nothing more.</p>
                            <div className="sf-build">
                                <p className="sf-fee"><span>Original fee</span><b>{SCHEMATIC_BUILD_FEE[tier].toLocaleString()} ryo</b></p>
                                <button disabled={busy} onClick={() => build(pending.id, pending.slot, pending.stat, pending.requestId)}>
                                    {busy ? 'Building…' : 'Retry build'}
                                </button>
                            </div>
                        </div>
                    );
                    const owned = allSchematicItems()
                        .filter(entry => entry.tier === tier && entry.kind === kind)
                        .map(entry => ({ ...entry, id: schematicItemId(tier, kind, entry.effect) }))
                        .map(entry => ({ ...entry, count: ownedCount(entry.id) }))
                        .filter(entry => entry.count > 0);
                    const chosen = owned.find(entry => entry.id === picked[tier]) ?? owned[0];
                    const slotChoices = kind === 'armor' ? schematicArmorSlots(tier, chosen?.effect) : [];
                    const slot = kind === 'armor' ? (slotChoices.includes(slots[tier]!) ? slots[tier]! : slotChoices[0] ?? null) : null;
                    const stat = kind === 'weapon' && seals > 0 ? stats[tier] ?? '' : '';
                    const ingredients = schematicIngredients(tier, kind, slot);
                    const rows = craftChecklistRows(ingredients, ownedCount, 1);
                    const fee = SCHEMATIC_BUILD_FEE[tier];
                    const basicId = schematicItemId(tier, kind);
                    const label = level < SCHEMATIC_LEVEL[tier] ? `Level ${SCHEMATIC_LEVEL[tier]} required`
                        : !chosen ? 'No schematic'
                            : character.ryo < fee ? 'Not enough ryo'
                                : !planSchematicMaterials(tier, kind, slot, ownedCount) ? 'Missing materials' : 'Build';
                    return (
                        <div key={tier} className="cf-card" data-rarity={tier} data-testid={`schematic-card-${tier}`}>
                            <div className="sf-head">
                                <img src={itemImage(chosen?.id ?? basicId)} alt="" width={104} height={104} loading="lazy" />
                                <div>
                                    <strong className="sf-name">{itemName(basicId)}</strong>
                                    <p><span className="sf-tier">{title(tier)}</span>, builds at level {SCHEMATIC_LEVEL[tier]}</p>
                                    {!chosen && <p>You hold none. The shops, the Catacombs, chests, bosses and clan caches give them.</p>}
                                </div>
                            </div>
                            {chosen && (
                                <SchematicChoice legend="Schematic" value={chosen.id} onChange={value => setPicked({ ...picked, [tier]: value })}
                                    options={owned.map(entry => ({ value: entry.id, label: entry.effect ? `Inscribed: ${effectLabel(entry.effect)}` : 'Basic', note: `×${entry.count}` }))} />
                            )}
                            {chosen && slot && (
                                <SchematicChoice legend="Piece" value={slot} onChange={value => setSlots({ ...slots, [tier]: value as SchematicArmorSlot })}
                                    options={slotChoices.map(choice => ({ value: choice, label: pieceLabel(choice) }))} />
                            )}
                            {chosen && kind === 'weapon' && seals > 0 && (
                                <SchematicChoice legend="Stat" hint={`Choosing one spends a Stat Seal. You hold ${seals}.`} value={stat}
                                    onChange={value => setStats({ ...stats, [tier]: value as SchematicWeaponStat | '' })}
                                    options={[{ value: '', label: 'Random' }, ...SCHEMATIC_WEAPON_STATS.map(option => ({ value: option, label: schematicStatLabel(option) }))]} />
                            )}
                            <CraftIngredientChecklist rows={rows} art={itemImage} />
                            <details className="sf-odds">
                                <summary>Roll odds</summary>
                                <SchematicOdds tier={tier} kind={kind} effect={chosen?.effect} slot={slot} stat={stat || null} />
                            </details>
                            <div className="sf-build">
                                <p className="sf-fee"><span>Build fee</span><b>{fee.toLocaleString()} ryo</b></p>
                                <button disabled={label !== 'Build' || busy} onClick={() => chosen && build(chosen.id, slot, stat)}>
                                    {busy ? 'Building…' : label}
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
