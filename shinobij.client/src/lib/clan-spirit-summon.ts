/*
 * Client side of the clan spirits (shared/clan-spirits.ts). The server marks a
 * fighter whose clan won a Summoning Contract with `clanSpiritsUntil`, and
 * `clanSpiritCalled` once they have called their spirit for the fight. Each
 * summon carries `summonerId`, so a fighter's own pet or spirit is found by it.
 * It also seals `clanScrollCharges`: the uses left of the worn clan scroll.
 */
import { CLAN_SPIRIT_SUMMON_AP, clanSpiritFromVisual } from "../../../shared/clan-spirits";
import { clanSpiritArtFor } from "../../../shared/clan-spirit-art";

type ActorLike = { id: string; name: string; hp: number; character?: Record<string, unknown> };

/** Shown when the worn clan scroll is used up. */
export const SCROLL_OUT = "Your clan scroll has no uses left.";

/** Uses left of the fighter's worn clan scroll, or null when none is sealed. */
export function clanScrollCharges(me: ActorLike | null | undefined): number | null {
    const n = me?.character?.clanScrollCharges;
    return typeof n === "number" ? Math.max(0, Math.floor(n)) : null;
}

/** The painted art for a summon whose `visual` names a clan spirit, or null for a pet. */
export function clanSpiritArtForVisual(visual: unknown): { name: string; portrait: string; sprite: string; summon: string } | null {
    const spirit = clanSpiritFromVisual(visual);
    return spirit ? { name: spirit.name, ...clanSpiritArtFor(spirit.id) } : null;
}

/** The fighter's own pet or spirit on the board (one per player). */
export function ownSummonOnField<T extends ActorLike>(actors: readonly T[], me: ActorLike | null | undefined): T | undefined {
    if (!me) return undefined;
    return actors.find(a => a.hp > 0 && a.character?.companion === true && a.character?.summonerId === me.id);
}

/** Whether to show the spirit cards, and whether they can be used right now. */
export function clanSpiritState<T extends ActorLike>(actors: readonly T[], me: ActorLike | null | undefined, activeAp: number) {
    const granted = Number(me?.character?.clanSpiritsUntil ?? 0) > 0;
    const called = me?.character?.clanSpiritCalled === true;
    const onField = ownSummonOnField(actors, me);
    const out = clanScrollCharges(me) === 0;
    return {
        granted,
        called,
        onField,
        out,
        usable: granted && !called && !out && !onField && activeAp >= CLAN_SPIRIT_SUMMON_AP,
    };
}
