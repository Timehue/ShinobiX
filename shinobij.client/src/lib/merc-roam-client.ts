/*
 * Roaming-merc client glue (Phase 5 — roaming rebuild). Fetches the server roster
 * of mercs hostile to the player in a sector and synthesizes wanderer-shaped NPCs
 * so they render with the existing <SectorWanderer> (they "look like the wandering
 * NPCs"). The fight itself is resolved SERVER-SIDE via the engage call — the client
 * only triggers + displays it.
 *
 * Pure where it matters (synthMercWanderer + helpers are deterministic from the
 * merc id, so a merc doesn't teleport between roster polls); the two fetch wrappers
 * are the only IO. Kept out of merc-ai.ts so it stays node-testable (merc-ai.ts
 * imports .webp portraits, which break outside Vite).
 */
import type { Wanderer } from "./wanderers";
import type { SectorWarContestView } from "./sector-war-engagement";

export interface RoamingMercView {
    id: string;            // merc-<villageSlug>-<tierId>-<index>
    village: string;       // the band's own village (hostile to the viewer)
    tierId: string;
    level: number;
    /** "sector": a DEFENDING village's band in its contested Combat sector — the
     *  viewer is one of the attackers (owner redesign 2026-10-08). "village": a
     *  band of the all-out village war, which follows the viewer anywhere. */
    context: "sector" | "village";
}

export interface MercEngageResult {
    ok?: boolean;
    context?: "sector" | "village";
    winner?: "merc" | "player" | "stall";
    /** Sector context: the war's kill-point tallies after this engagement. */
    attackerPoints?: number;
    defenderPoints?: number;
    enemyWarHp?: number | null;
    mercsRemaining?: number;
    error?: string;
}

// ── fetch wrappers (auth rides the globally-patched window.fetch, like the rest
//    of the war-map). roster is read-only; engage is server-authoritative. ──
export interface SectorRosterView {
    mercs: RoamingMercView[];
    /** The sector war running here, if any — what decides whether an attack opens
     *  a shinobi fight, a card duel or a pet duel (lib/sector-war-engagement.ts). */
    contest: SectorWarContestView | null;
}

function named(value: unknown): value is string {
    return typeof value === "string" && !!value.trim();
}

const mercContext = (value: unknown) => value === "village" || value === "sector";

function validMerc(m: RoamingMercView): boolean {
    return named(m?.id) && /^merc-[a-z0-9]+-[a-z0-9]+(?:-[a-z0-9]+)*-\d+$/.test(m.id)
        && named(m.tierId) && named(m.village) && Number.isSafeInteger(m.level) && m.level > 0 && mercContext(m.context);
}

function validContest(c: SectorWarContestView | null, sector: number): boolean {
    return !!c && c.sector === sector && named(c.id) && Number.isFinite(c.endsAt)
        && ["combat", "card", "pet"].includes(c.winCondition)
        && named(c.attackerVillage) && named(c.defenderVillage) && c.attackerVillage !== c.defenderVillage
        && (c.garrisonReady === undefined || typeof c.garrisonReady === "boolean");
}

function mercRequest(body: object) {
    return fetch("/api/sector/merc-roam", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
    });
}

/** A bad row should hide only that fighter, never the whole sector or its contest. */
export async function fetchSectorRoster(playerName: string, village: string, sector: number): Promise<SectorRosterView> {
    try {
        const r = await mercRequest({ action: "roster", playerName, village, sector });
        const data = r.ok ? await r.json() as SectorRosterView & { ok?: boolean } : null;
        if (data && data.ok !== false) return {
            mercs: Array.isArray(data.mercs) ? data.mercs.filter(validMerc) : [],
            contest: validContest(data.contest, sector) ? data.contest : null,
        };
    } catch { /* A later poll can recover the sector. */ }
    return { mercs: [], contest: null };
}

const UNCONFIRMED = "The clash with the mercenary could not be confirmed. Check the patrol again in a moment.";

/** What the player reads after a roaming-merc clash. A sector band belongs to
 *  the village DEFENDING that sector, so the reader is an attacker there: a
 *  merc win scores the defence; cutting it down scores the attack a little. */
export function mercEngageMessage(r: MercEngageResult): string {
    if (r.error) return r.error;
    if (r.winner === "player") {
        return r.context === "sector" ? "You cut the mercenary down. Your siege gains a little ground." : "You cut the mercenary down.";
    }
    if (r.winner === "merc") {
        return r.context === "village"
            ? "The mercenary overwhelmed you. Your village pays for it."
            : "The mercenary overwhelmed you. The defenders gain ground in this sector.";
    }
    return r.winner === "stall" ? "You traded blows; the mercenary broke off." : UNCONFIRMED;
}

/** Resolve an encounter with a roaming merc SERVER-SIDE. Never throws on a normal
 *  rejection (cooldown / no-longer-there) — those come back as { error } so the UI
 *  can show them plainly. */
export async function engageMerc(playerName: string, village: string, sector: number, mercId: string): Promise<MercEngageResult> {
    try {
        const r = await mercRequest({ action: "engage", playerName, village, sector, mercId });
        const data = await r.json() as MercEngageResult;
        if (named(data?.error)) return { error: data.error };
        if (r.ok && data?.ok === true && mercContext(data.context)
            && (data.winner === "player" || data.winner === "merc" || data.winner === "stall")) return data;
    } catch { /* The fight may have settled. Refresh without replaying the attack. */ }
    return { error: UNCONFIRMED };
}

/** A visit owns its polls and at most one attack. A response from before the
 * attack or from a previous visit must never put the old patrol back on the map. */
export function createSectorPatrol(player: string, village: string, sector: number, show: (roster: SectorRosterView) => void) {
    let active = true, version = 0;
    let fighting: string | null = null;
    async function refresh() {
        if (!active || fighting !== null) return;
        const read = ++version;
        const roster = await fetchSectorRoster(player, village, sector);
        if (active && read === version) show(roster);
    }
    return {
        refresh,
        get pendingId() { return active ? fighting : null; },
        engage(id: string) {
            if (!active || fighting !== null) return;
            fighting = id;
            ++version;
            return engageMerc(player, village, sector, id).finally(() => {
                fighting = null;
                void refresh();
            });
        },
        close() { active = false; },
    };
}

// ── deterministic NPC synthesis ───────────────────────────────────────────────
const MERC_TIER_NAMES: Record<string, string> = {
    ronin: "Rōnin Blade",
    reaver: "Border Reaver",
    shadow: "Shadow Blade",
    oni: "Oni Mercenary",
    warlord: "Mercenary Warlord",
};
export function mercTierName(tierId: string): string {
    // Accept both the WR tier id ("merc-ronin") and the short key ("ronin").
    return MERC_TIER_NAMES[tierId.replace(/^merc-/, "")] ?? "Mercenary";
}

const MERC_TAUNTS = [
    "You're a long way from home, leaf. The contract says you don't get back.",
    "Hired blade. Nothing personal. I'm just paid to end you.",
    "Wrong territory to wander into.",
    "The coin says you fall here.",
];

function hashStr(s: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

// An interior tile of the 12×12 sector board (cols/rows 2..9), away from the chrome.
function mercTile(seed: number): number {
    const col = 2 + (seed % 8);
    const row = 2 + (Math.floor(seed / 8) % 8);
    return row * 12 + col;
}

/** A wanderer-shaped, hostile, attacking NPC for a roaming merc — rendered by the
 *  existing <SectorWanderer> (bandit visuals, crimson tell). Placement is
 *  deterministic from the merc id so it doesn't jump around between roster polls.
 *  The id (merc-…) is what the engage call + isMercAiId() key off. */
export function synthMercWanderer(merc: RoamingMercView): Wanderer {
    const h = hashStr(merc.id);
    const home = mercTile(h);
    const waypoints = Array.from(new Set([home, mercTile(h >>> 3), mercTile(h >>> 6)]));
    return {
        id: merc.id,
        name: mercTierName(merc.tierId),
        archetype: "bandit",
        verb: "attack",
        level: merc.level,
        homeTile: home,
        waypoints,
        movement: "pursue",
        greeting: MERC_TAUNTS[h % MERC_TAUNTS.length],
        tellTint: "#b91c1c", // merc crimson — distinct from the bandit orange-red
        avatarKey: "bandit",
    };
}
