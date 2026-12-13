import { jutsuArtSrc } from "../lib/jutsu-art";
import { useEffect, useState } from "react";
import { CLAN_JUTSU_DEF, CLAN_SCROLL_USES } from "../../../shared/clan-jutsu";
import { CLAN_SPIRIT_SCROLL_ID, CLAN_SPIRIT_SCROLL_NAME } from "../../../shared/clan-spirits";
import { CLAN_SPIRIT_SCROLL_IMAGE } from "../../../shared/clan-spirit-art";
import type { Character, VersionedCharacterCommit } from "../types/character";

/*
 * The inventory's Scroll slot. It holds one clan scroll at a time:
 * - the Forbidden Scroll, from the Recover a Forbidden Scroll objective. Its
 *   jutsu joins the wearer's party PvE fights.
 * - the Summoning Contract, from the Summoning Contract objective. Its wearer can
 *   call a clan spirit in party PvE fights (owner ruling 2026-12-03).
 * Neither is an owned item. Each gives CLAN_SCROLL_USES uses per clan win (a jutsu
 * cast or a spirit call) and ends when they run out or the grant does. Both work in
 * towers, clan boss, world boss and clan finales, never PvP. The server alone
 * writes the slot (POST /api/clan/objective scroll-equip).
 *
 * A click moves to the next scroll the clan holds, then back to empty, so a
 * member holding both can swap without a new panel.
 */
type Status = { until: number | null; contractUntil?: number | null; uses?: Record<string, number>; at?: number };
const stamp = (scroll: Status): Status => ({ ...scroll, at: Date.now() });
const API = "/api/clan/objective";
const DAY_MS = 86_400_000;

const SCROLLS = [
    { id: CLAN_JUTSU_DEF.id, name: CLAN_JUTSU_DEF.name, image: jutsuArtSrc(CLAN_JUTSU_DEF.id, CLAN_JUTSU_DEF.image), use: "its jutsu joins your party PvE fights", until: (s: Status | null) => s?.until ?? null },
    { id: CLAN_SPIRIT_SCROLL_ID, name: CLAN_SPIRIT_SCROLL_NAME, image: CLAN_SPIRIT_SCROLL_IMAGE, use: "you can call a clan spirit in party PvE fights", until: (s: Status | null) => s?.contractUntil ?? null },
] as const;

const daysLeft = (until: number, at: number) => Math.max(1, Math.ceil((until - at) / DAY_MS));
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

export function ClanScrollSlot({ character, onVersionedCharacter }: { character: Character; onVersionedCharacter: VersionedCharacterCommit }) {
    const wornId = character.equipment.scroll;
    const worn = SCROLLS.find((scroll) => scroll.id === wornId) ?? null;
    const [status, setStatus] = useState<Status | null>(null);
    const [busy, setBusy] = useState(false);
    const clan = String(character.clan ?? "");

    useEffect(() => {
        if (!clan) return;
        let alive = true;
        fetch(`${API}?scroll=1`, { cache: "no-store" })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => { if (alive && data?.scroll) setStatus(stamp(data.scroll)); })
            .catch(() => undefined);
        return () => { alive = false; };
    }, [clan, wornId]);

    // `at` is when the server answered; the slot never outlives one inventory visit.
    const at = status?.at ?? 0;
    const untilOf = (scroll: (typeof SCROLLS)[number]) => {
        const until = clan ? scroll.until(status) : null;
        return until !== null && until > at ? until : null;
    };
    const live = SCROLLS.filter((scroll) => untilOf(scroll) !== null);
    const wornUntil = worn ? untilOf(worn) : null;
    const usesOf = (scroll: (typeof SCROLLS)[number]) => status?.uses?.[scroll.id] ?? CLAN_SCROLL_USES;
    const active = worn !== null && wornUntil !== null;
    // The next scroll a click wears: the first live one after the worn one, else empty.
    const wornIndex = worn ? SCROLLS.indexOf(worn) : -1;
    const next = live.find((scroll) => SCROLLS.indexOf(scroll) > wornIndex) ?? null;

    // Until the server answers, nothing is known to have run out.
    const loading = !!clan && !status;

    async function step() {
        if (busy || loading) return;
        if (!worn && !next) {
            alert(clan
                ? "Your clan holds no clan scroll right now. Win a Forbidden Scroll or a Summoning Contract from the clan objective board."
                : "Join a clan to earn a clan scroll.");
            return;
        }
        setBusy(true);
        try {
            const res = await fetch(API, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(next ? { action: "scroll-equip", scrollId: next.id } : { action: "scroll-unequip" }),
            });
            const data = await res.json().catch(() => ({}));
            if (data.character) onVersionedCharacter(data.character, data._saveVersion);
            if (data.scroll) setStatus(stamp(data.scroll));
            if (!res.ok) alert(data.error ?? "The scroll could not change. Try again.");
        } catch {
            alert("The scroll could not change. Try again.");
        } finally {
            setBusy(false);
        }
    }

    const then = next ? ` Click to wear ${next.name} instead.` : " Click to take it off.";
    const state = loading
        ? "Checking your clan scrolls."
        : !clan
            ? `You are not in a clan.${worn ? ` ${worn.name} does nothing without one.` : " Join a clan to earn a clan scroll."}`
            : active
                ? `${worn.name}, ${usesOf(worn)} of ${CLAN_SCROLL_USES} uses left for ${days(daysLeft(wornUntil, at))}: ${worn.use}.${then}`
                : worn
                    ? `${worn.name} has run out.${then}`
                    : next
                        ? `Your clan holds ${live.map((scroll) => `${scroll.name} (${usesOf(scroll)} uses)`).join(" and ")}. Click to equip ${next.name}.`
                        : "Empty. A clan earns a Forbidden Scroll or a Summoning Contract from its objective board.";

    return (
        <button
            type="button"
            className={`character-equip-slot slot-scroll${active ? " filled rarity-legendary" : ""}${!worn && next ? " slot-filter-active" : ""}`}
            onClick={step}
            disabled={busy}
            aria-label={`Scroll equipment slot. ${state}`}
            title={state}
        >
            {worn && <img src={worn.image} alt="" className={active || loading ? undefined : "spent"} />}
            <span className="equip-slot-label">Scroll</span>
            {active && <span className="equip-slot-count">{usesOf(worn)}/{CLAN_SCROLL_USES}</span>}
        </button>
    );
}
