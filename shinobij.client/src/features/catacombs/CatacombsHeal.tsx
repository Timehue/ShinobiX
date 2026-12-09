/*
 * A Healer's between-fight heal buttons, shown in the run's action row (owner
 * ruling 2026-12-06): themselves, and any wounded teammate in the same room.
 * The server decides what is restored and what it costs (api/catacombs/_heal.ts).
 */
import { CATACOMBS_HEAL_HP_PER_CHAKRA } from "../../../../shared/catacombs-professions";
import type { CatacombsRunView } from "../../lib/catacombs-api";

type Tile = { roomId?: number | null };

export function CatacombsHeal({ run, mySlug, floor, x, y, width, tiles, maxHp, maxChakra, onHeal }: {
    run: CatacombsRunView; mySlug: string; floor: number; x: number; y: number; width: number; tiles: readonly Tile[];
    maxHp: number; maxChakra: number; onHeal: (target?: string) => void;
}) {
    const chakraLeft = Math.max(0, Math.floor(maxChakra) - (run.you?.healChakraSpent ?? 0));
    const room = tiles[y * width + x]?.roomId;
    const near = (mate: { floor: number; x: number; y: number }) => mate.floor === floor
        && ((room != null && room >= 0 && tiles[mate.y * width + mate.x]?.roomId === room) || Math.abs(mate.x - x) + Math.abs(mate.y - y) <= 1);
    const wounded = run.members.filter((mate) => mate.slug !== mySlug && !mate.left && mate.hp != null && near(mate));
    const hurt = run.you?.hp != null && run.you.hp < maxHp;
    if (!hurt && wounded.length === 0) return null;
    const price = `1◆/${CATACOMBS_HEAL_HP_PER_CHAKRA} HP`;
    return (<>
        {hurt && <button className="secondary" data-testid="catacombs-heal-self" disabled={chakraLeft < 1} onClick={() => onHeal()}>Heal yourself ({price})</button>}
        {wounded.map((mate) => (
            <button key={mate.slug} className="secondary" data-testid="catacombs-heal-mate" disabled={chakraLeft < 1} onClick={() => onHeal(mate.slug)}>Heal {mate.displayName} ({price})</button>
        ))}
        <span className="catacombs-muted" data-testid="catacombs-heal-chakra">Healing chakra {chakraLeft.toLocaleString()}</span>
    </>);
}
