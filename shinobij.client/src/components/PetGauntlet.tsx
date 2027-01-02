/*
 * PetGauntlet — the Pet Gauntlet run mode UI (a 3rd tab in the Pet Coliseum page,
 * next to the Tactical Pet Arena).
 *
 * Self-contained: it owns its GauntletRun state (lib/pet-gauntlet.ts) and its own
 * full-screen fight via PetBoardArena. Rewarded runs use a server-issued
 * token and a replayable record of drafts, purchases and formations.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Pet } from "../types/pet";
import type { Character } from "../types/character";
import { runPetGridBattle, BOARD_COLS, BOARD_ROWS_PER_SIDE, type BoardResult, type GridUnit } from "../lib/pet-board-sim";
import {
    startGauntletRun, buyOffer, buyItem, buyRelic, buyPremium, premiumUnlocked, rerollShop, releasePet, fieldedPets,
    enemySquadForRound, enemyStatMultForRound, beginFight, applyRoundResult, gauntletFightSeed, applyGauntletBuffs, relicDef, hasFreeReroll, boardModsFromRelics,
    petStar, wouldMerge, offerCost,
    GAUNTLET_REROLL_COST, GAUNTLET_ITEMS, GAUNTLET_RELICS, GAUNTLET_START_HEARTS, GAUNTLET_SHARD_COST, GAUNTLET_CHARM_COST, GAUNTLET_SPIKE_ROUND, itemCost,
    type GauntletRun, type GauntletBuffs,
} from "../lib/pet-gauntlet";
import { startGauntlet, drawGauntlet, reportGauntlet, pendingGauntlet, rememberGauntlet, clearGauntletReport, type GauntletQuote, type GauntletReward, type GauntletAction } from "../lib/pet-gauntlet-api";
import { gauntletFightReady, revealedGauntletRun } from "../lib/pet-gauntlet-rolls";
import { gauntletRecruitReserve, gauntletGoodsLimit, gauntletResultTitle } from "../lib/pet-gauntlet-presentation";
import { gauntletEntryFeeToday, gauntletNewRunFee } from "../lib/entry-fee";
import { petGauntletRyoSchedule } from "../../../shared/pet-gauntlet-economy";
import { resolveSynergies, applySynergiesToSquad } from "../lib/pet-synergies";
import { teamStatTotals, elementalEdge, type TeamStatTotals } from "../lib/pet-gauntlet-stats";
import { petScenicPortraitImage as petCardImage } from "../lib/pet-scenic-portrait";
import { ROLE_META, derivePetRole, type PetRole } from "../lib/pet-roles";
import { PetBoardArena } from "./PetBoardArena";
import { gameConfirm } from "./GameAlert";
import "../styles/pet-battle-theme.css";
import { GameArtIcon, type GameArtIconKind } from "./GameArtIcon";
import gauntletHero from "../assets/coliseum/gauntlet-hero.webp";
import gauntletBoard from "../assets/coliseum/gauntlet-board.webp";

// Relic icon art (gpt-image-1, transparent). Auto-resolved by filename
// (`<relicId>.webp`); unknown / missing files use matching Shinobi art.
const nativePresentationStyle0 = { display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 } satisfies import('react').CSSProperties;
const nativePresentationStyle1 = { display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 } satisfies import('react').CSSProperties;
const nativePresentationStyle2 = { position: "absolute", bottom: 0, left: 2, filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.95))" } satisfies import('react').CSSProperties;
const nativePresentationStyle3 = { display: "flex", gap: 8, flexWrap: "wrap" } satisfies import('react').CSSProperties;
const nativePresentationStyle4 = { fontWeight: 400, fontSize: "0.74rem" } satisfies import('react').CSSProperties;
const nativePresentationStyle5 = { margin: "3px 0 6px", fontSize: "0.7rem", minHeight: 28 } satisfies import('react').CSSProperties;
const RELIC_ART = import.meta.glob<{ default: string }>("../assets/coliseum/relics/*.webp", { eager: true });
const relicArt = (id: string): string | null => RELIC_ART[`../assets/coliseum/relics/${id}.webp`]?.default ?? null;
const RELIC_FALLBACK_ART: Record<string, GameArtIconKind> = {
    titan_heart: "vitality", razor_fang: "attack", aegis_plating: "guard", swift_wind: "elementWind",
    merchant_charm: "ryo", lucky_coin: "dice", beast_bond: "petTamer", stoneward: "biomeCentral",
    phoenix_plume: "elementFire", bramble_mail: "biomeForest", chain_charm: "elementLightning", vampiric_fang: "attack",
};
const ITEM_ART: Record<string, GameArtIconKind> = {
    mend: "vitality", whetstone: "attack", bulwark: "guard", vigor: "vitality",
};
const relicFallback = (id: string) => RELIC_FALLBACK_ART[id] ?? "reward";
// Shopkeeper banner art (gpt-image-1). Optional — the shop still renders without it.
const SHOP_ART = import.meta.glob<{ default: string }>("../assets/coliseum/gauntlet-shop.webp", { eager: true });
const gauntletShop = SHOP_ART["../assets/coliseum/gauntlet-shop.webp"]?.default ?? null;
// The shopkeeper's rotating greeting (deterministic per round → no flicker).
const NPC_LINES = [
    "Welcome, challenger! Spend your Valor wisely. The Gauntlet spares no one.",
    "Fresh recruits and rare relics, straight off the caravan.",
    "One hero won't carry this run. Build a squad.",
    "Relics rotate each round. Give the shelf a reroll if nothing catches your eye.",
    "Low on hearts? A Field Medic never goes to waste.",
    "Stack your synergies and the board all but wins itself.",
    "Survive deep enough and the Ryo flows. Now, what'll it be?",
];

const ELEMENT_COLOR: Record<string, string> = {
    Fire: "var(--sj-warning)", Water: "var(--sj-spirit-bright)", Wind: "var(--green-300)", Lightning: "var(--sj-gold-bright)", Earth: "#a3a380",
};
const elColor = (el?: string | null) => (el && ELEMENT_COLOR[el]) || "var(--sj-text-secondary)";
const roleOf = (p: Pet): PetRole => (p.role as PetRole | undefined) ?? derivePetRole(p).role;
const ROLE_ART_KIND: Record<PetRole, "roleDefender" | "roleTracker" | "roleAssassin" | "roleSage"> = {
    defender: "roleDefender", tracker: "roleTracker", assassin: "roleAssassin", sage: "roleSage",
};
const ELEMENT_ART_KIND: Record<string, "elementFire" | "elementWater" | "elementWind" | "elementEarth" | "elementLightning"> = {
    Fire: "elementFire", Water: "elementWater", Wind: "elementWind", Earth: "elementEarth", Lightning: "elementLightning",
};
const synergyArtKind = (kind: "element" | "role", match: string) => kind === "element"
    ? ELEMENT_ART_KIND[match] ?? "elementWind"
    : ROLE_ART_KIND[match as PetRole] ?? "roleTracker";

function PetMiniCard({ pet, footer, sharedImages = {}, badge }: { pet: Pet; footer?: React.ReactNode; sharedImages?: Record<string, string>; badge?: string }) {
    const role = roleOf(pet);
    return (
        <div style={{ position: "relative", border: `1px solid color-mix(in srgb, ${elColor(pet.element)} 40%, transparent)`, borderRadius: 10, background: "var(--sj-surface-low)", padding: "8px 10px", minWidth: 132 }}>
            {badge && <span style={{ position: "absolute", top: 5, right: 5, zIndex: 2, padding: "1px 7px", borderRadius: 999, background: "rgba(252,211,77,0.95)", color: "#3b2f0b", fontWeight: 900, fontSize: "0.66rem", boxShadow: "0 1px 4px rgba(0,0,0,0.6)" }}>{badge}</span>}
            {(() => { const img = petCardImage(pet, sharedImages); return img ? <img src={img} alt="" style={{ display: "block", width: "100%", height: 70, objectFit: "contain", marginBottom: 4, filter: "drop-shadow(0 3px 5px rgba(0,0,0,0.5))" }} /> : null; })()}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <strong style={{ fontSize: "0.86rem", color: "var(--sj-text-secondary)" }}>{pet.name}</strong>
                <span title={ROLE_META[role].label}><GameArtIcon kind={ROLE_ART_KIND[role]} size={19} /></span>
            </div>
            <div style={{ display: "flex", gap: 6, alignItems: "center", margin: "3px 0 5px" }}>
                <span style={{ fontSize: "0.7rem", fontWeight: 700, color: elColor(pet.element) }}>{pet.element ?? "—"}</span>
                <span style={{ fontSize: "0.68rem", color: "var(--sj-text-secondary)", textTransform: "capitalize" }}>· {pet.rarity}</span>
            </div>
            <div style={{ display: "flex", gap: 7, alignItems: "center", fontSize: "0.68rem", color: "var(--sj-text-secondary)" }}>
                <span title="HP"><GameArtIcon kind="vitality" size={15} /> {pet.hp}</span><span title="Attack"><GameArtIcon kind="attack" size={15} /> {pet.attack}</span><span title="Defense"><GameArtIcon kind="guard" size={15} /> {pet.defense}</span><span title="Speed"><GameArtIcon kind="speed" size={15} /> {pet.speed}</span>
            </div>
            {footer && <div style={{ marginTop: 6 }}>{footer}</div>}
        </div>
    );
}

const btn = (bg: string, disabled = false): React.CSSProperties => ({
    padding: "7px 12px", minHeight: 44, borderRadius: 3, border: "1px solid", borderColor: disabled ? "var(--sj-border-soft)" : bg, background: disabled ? "var(--sj-surface-low)" : "var(--sj-surface-high)",
    color: disabled ? "var(--sj-text-secondary)" : "#f0ede5", fontWeight: 600, fontSize: "0.78rem", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.6 : 1,
});

// Compact stat-art parts for the run-wide buffs (Quartermaster items + stat relics).
const buffParts = (b: GauntletBuffs): { kind: "attack" | "guard" | "vitality" | "speed"; value: string }[] => [
    b.atk ? { kind: "attack", value: `+${Math.round(b.atk * 100)}%` } : null,
    b.def ? { kind: "guard", value: `+${Math.round(b.def * 100)}%` } : null,
    b.hp ? { kind: "vitality", value: `+${Math.round(b.hp * 100)}%` } : null,
    b.spd ? { kind: "speed", value: `+${Math.round(b.spd * 100)}%` } : null,
].filter((part): part is { kind: "attack" | "guard" | "vitality" | "speed"; value: string } => part !== null);

// One side of the pre-fight team stat column: pooled power, element spread, and the
// net elemental edge vs the other squad (mirrors the board sim's element cycle).
// `footer` carries the side-specific extras — the player's synergies/relics/boosts,
// or the enemy's round scaling.
function TeamStatCard({ title, accent, totals, edge, footer }: { title: string; accent: string; totals: TeamStatTotals; edge: number; footer?: React.ReactNode }) {
    const edgePct = Math.round((edge - 1) * 100);
    const edgeColor = edgePct > 0 ? "var(--green-300)" : edgePct < 0 ? "var(--red-300)" : "var(--sj-text-secondary)";
    return (
        <div style={{ border: `1px solid color-mix(in srgb, ${accent} 33%, transparent)`, borderRadius: 10, background: "var(--sj-surface-low)", padding: "9px 11px", display: "grid", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 6 }}>
                <strong style={{ color: accent, fontSize: "0.78rem", letterSpacing: "0.05em" }}>{title}</strong>
                <span style={{ fontSize: "0.64rem", color: "var(--sj-text-secondary)" }}>{totals.count} pet{totals.count === 1 ? "" : "s"}</span>
            </div>
            {totals.count === 0 ? (
                <div style={{ fontSize: "0.66rem", color: "var(--sj-text-secondary)" }}>No pets fielded yet.</div>
            ) : (
                <>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "3px 10px", fontSize: "0.72rem", color: "var(--sj-text-secondary)" }}>
                        <span title="Team HP pool (after bonuses)"><GameArtIcon kind="vitality" size={17} /> {totals.hp.toLocaleString()}</span>
                        <span title="Team attack pool (after bonuses)"><GameArtIcon kind="attack" size={17} /> {totals.attack.toLocaleString()}</span>
                        <span title="Average defense per pet"><GameArtIcon kind="guard" size={17} /> {totals.defenseAvg}</span>
                        <span title="Average speed per pet"><GameArtIcon kind="speed" size={17} /> {totals.speedAvg}</span>
                    </div>
                    {totals.elements.length > 0 && (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: "0.72rem", fontWeight: 700 }}>
                            {totals.elements.map((e) => (
                                <span key={e.element} title={`${e.count}× ${e.element}`} style={{ display: "inline-flex", alignItems: "center", gap: 3, color: elColor(e.element) }}><GameArtIcon kind={ELEMENT_ART_KIND[e.element] ?? "elementWind"} size={17} /> {e.count}</span>
                            ))}
                        </div>
                    )}
                    <div title="Average element damage multiplier this squad deals to the other (the board sim's Fire→Wind→Lightning→Earth→Water cycle)" style={{ fontSize: "0.7rem", fontWeight: 700, color: edgeColor }}>
                        <GameArtIcon kind="attack" size={15} /> Elemental {edgePct === 0 ? "even" : `${edgePct > 0 ? "+" : ""}${edgePct}%`} <span style={{ color: "var(--sj-text-secondary)", fontWeight: 400 }}>×{edge.toFixed(2)}</span>
                    </div>
                </>
            )}
            {footer}
        </div>
    );
}

export function PetGauntlet({ sharedImages = {}, character, updateCharacter, onVersionedCharacter }: { sharedImages?: Record<string, string>; character: Character; updateCharacter: (c: Character) => void; onVersionedCharacter?: (c: Character, version: number) => void }) {
    const [pending] = useState(() => pendingGauntlet(character.name));
    const dialogScope = useRef<AbortController | null>(null);
    useEffect(() => {
        const scope = new AbortController();
        dialogScope.current = scope;
        return () => scope.abort();
    }, [character.name]);
    // run is null until the server hands back the weekly seed + run token.
    const [run, setRun] = useState<GauntletRun | null>(pending?.run ?? null);
    const [meta, setMeta] = useState<{ token: string; weekKey: string; rewardEligible: boolean } | null>(pending?.meta ?? null);
    const [reward, setReward] = useState<GauntletReward | null>(null);   // shown on the end screen
    const reportedRef = useRef(false);                                   // report the finished run exactly once
    const [reportError, setReportError] = useState(false);
    const [reportProblem, setReportProblem] = useState<"expired" | "locked" | null>(null);
    const [reportAttempt, setReportAttempt] = useState(0);
    // The player's decision transcript (drafts / rerolls / items / relics / premium
    // buys / per-fight placement), in order — replayed server-side to re-simulate the
    // run. Fight outcomes are NOT recorded (the server re-fights each round). Reset on
    // each new run; a run-changing action is recorded next to its setRun call.
    const transcriptRef = useRef<GauntletAction[]>(pending?.transcript ?? []);
    const record = (a: GauntletAction) => { transcriptRef.current.push(a); };
    // A rewarded run fetches each roll (a reroll's shop, a fight) from the server
    // after locking in the moves before it. While one is on its way, or failed,
    // no other move is taken, so the moves stay in the order the server saw.
    const [rolling, setRolling] = useState(false);
    const [rollProblem, setRollProblem] = useState<null | "retry" | "ended">(null);
    const retryRollRef = useRef<(() => void) | null>(null);
    const rollBusy = rolling || rollProblem !== null;
    const [shopOpen, setShopOpen] = useState(false);                     // the relic bazaar overlay (opened on demand)
    // The active fight: the precomputed board result the board renderer plays.
    const [fight, setFight] = useState<{ result: BoardResult; key: number } | null>(null);
    // Latest character for the (single, async) reward credit — avoids a stale closure.
    const charRef = useRef(character);
    useEffect(() => { charRef.current = character; }, [character]);
    const updateCharacterRef = useRef(updateCharacter);
    useEffect(() => { updateCharacterRef.current = updateCharacter; }, [updateCharacter]);
    const versionedRef = useRef(onVersionedCharacter);
    useEffect(() => { versionedRef.current = onVersionedCharacter; }, [onVersionedCharacter]);

    const fielded = useMemo(() => (run ? fieldedPets(run) : []), [run]);
    const synergies = useMemo(() => resolveSynergies(fielded), [fielded]);

    // Pre-fight team power, for the side stat columns. These use the EFFECTIVE pets
    // the fight will actually run — player squad with synergies + item/relic buffs
    // baked in (same transform as startRound), enemy squad already round-scaled — so
    // the pooled stats, element spread, and elemental edge all match the real fight.
    const playerEffective = useMemo(
        () => (run && fielded.length ? applySynergiesToSquad(applyGauntletBuffs(fielded, run.buffs)) : []),
        [run, fielded],
    );
    const enemyEffective = useMemo(() => (run ? enemySquadForRound(run) : []), [run]);
    // Warm the exact render assets while the player arranges their formation.
    // Placement/stat changes reuse the loader cache instead of downloading again.
    useEffect(() => {
        if (!playerEffective.length) return;
        void import("../lib/pet-gauntlet-preload")
            .then(({ preloadGauntletPets }) => preloadGauntletPets([...playerEffective, ...enemyEffective]))
            .catch(() => undefined); // The arena owns visible loading/recovery.
    }, [playerEffective, enemyEffective]);
    const playerTotals = useMemo(() => teamStatTotals(playerEffective), [playerEffective]);
    const enemyTotals = useMemo(() => teamStatTotals(enemyEffective), [enemyEffective]);
    const playerEdge = useMemo(() => elementalEdge(playerEffective, enemyEffective), [playerEffective, enemyEffective]);
    const enemyEdge = useMemo(() => elementalEdge(enemyEffective, playerEffective), [enemyEffective, playerEffective]);

    // Placement: each pet sits on a cell of YOUR grid (row 0 = front line that
    // soaks the enemy melee … back row = protected). Click a pet, then a cell, to
    // move it. `cells` holds the player's explicit moves; `placement` fills in any
    // un-placed pet automatically (defenders front, everyone else back).
    const [cells, setCells] = useState<Record<string, { row: number; col: number }>>({});
    const [selId, setSelId] = useState<string | null>(null);
    const placement = useMemo(() => {
        const next: Record<string, { row: number; col: number }> = {};
        const taken = new Set<string>();
        const roster = run?.roster ?? [];
        for (const p of roster) { const c = cells[p.id]; if (c) { next[p.id] = c; taken.add(`${c.row},${c.col}`); } }
        for (const p of roster) {
            if (next[p.id]) continue;
            const order = roleOf(p) === "defender" ? [0, 1, 2] : [2, 1, 0];
            let done = false;
            for (const r of order) { for (let c = 0; c < BOARD_COLS && !done; c++) if (!taken.has(`${r},${c}`)) { next[p.id] = { row: r, col: c }; taken.add(`${r},${c}`); done = true; } if (done) break; }
        }
        return next;
    }, [cells, run]);

    // Opening a tab can resume a lost reply or use a free run. Only an explicit
    // price selection permits a debit. A null limit selects local practice.
    const [entry, setEntry] = useState<{ maxChargeRyo: number | null } | null>(null);
    const [quote, setQuote] = useState<GauntletQuote | null>(null);
    const enter = (maxChargeRyo: number | null) => {
        setQuote(null);
        setEntry({ maxChargeRyo });
    };
    useEffect(() => {
        if (pending && !entry) return;
        let alive = true;
        void (async () => {
            const s = await (entry?.maxChargeRyo === null ? Promise.resolve(null)
                : startGauntlet(charRef.current.name, entry?.maxChargeRyo ?? 0));
            if (!alive) return;
            if (s && "requiredRyo" in s) {
                setQuote(s);
                return;
            }
            if (s?.character) {
                if (versionedRef.current && Number.isSafeInteger(s._saveVersion)) versionedRef.current(s.character, s._saveVersion!);
                else updateCharacterRef.current(s.character);
            }
            setMeta(s ? { token: s.runToken, weekKey: s.weekKey, rewardEligible: s.rewardEligible } : null);
            setCells({});
            setSelId(null);
            setFight(null);
            setReward(null);
            setReportError(false);
            setReportProblem(null);
            reportedRef.current = false;
            transcriptRef.current = [];
            // Seed the run with the SERVER-MINTED per-run seed so the server can
            // replay it (the reward path is server-authoritative). Offline / no token
            // → an unrewarded local random seed keeps the mode playable.
            setRolling(false);
            setRollProblem(null);
            retryRollRef.current = null;
            const practiceSeed = ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) & 0x7fffffff) >>> 0;
            setRun(startGauntletRun(!s ? practiceSeed : Number.isSafeInteger(s.legacySeed) ? s.legacySeed! >>> 0 : s.draws));
        })();
        return () => { alive = false; };
    }, [entry, pending]);

    // When a run ends, report it once → the server pays Ryo (sealed schedule) and
    // returns the credited amount + weekly rank, which we mirror onto the local
    // character (reconcile pattern). No-op (no rewards) when offline / no token.
    useEffect(() => {
        if (!run || !meta || reportedRef.current) return;
        if (run.status !== "won" && run.status !== "lost") return;
        reportedRef.current = true;
        const { token } = meta;
        const transcript = transcriptRef.current;
        rememberGauntlet({ player: character.name, run, meta, transcript });
        let alive = true;
        void (async () => {
            const rep = await reportGauntlet(token, transcript, character.name);
            if (!alive) return;
            if (!rep) { setReportError(true); return; }
            if ('expired' in rep || 'locked' in rep) { setReportProblem('locked' in rep ? "locked" : "expired"); return; }
            if (rep.character) {
                if (versionedRef.current && Number.isSafeInteger(rep._saveVersion)) versionedRef.current(rep.character, rep._saveVersion!);
                else updateCharacterRef.current(rep.character);
            }
            clearGauntletReport(character.name, token);
            setReward(rep);
        })();
        return () => { alive = false; reportedRef.current = false; };
    }, [run, meta, character.name, reportAttempt]);

    if (quote) {
        const short = quote.availableRyo < quote.requiredRyo;
        return <section className="summary-box" style={{ padding: "1.5rem", textAlign: "center" }}>
            <h3>Pet Gauntlet</h3>
            <p>Your free run for this UTC day has been used. You have {quote.availableRyo.toLocaleString()} Ryo.</p>
            {!quote.rewardEligible && <p className="hint">Daily Ryo limit reached. Rare Goods and leaderboard scores still count.</p>}
            {short && <p role="status">You need {(quote.requiredRyo - quote.availableRyo).toLocaleString()} more Ryo for this entry.</p>}
            <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                <button type="button" style={btn("var(--sj-gold)", short)} disabled={short} onClick={() => enter(quote.requiredRyo)}>Enter for {quote.requiredRyo.toLocaleString()} Ryo</button>
                <button type="button" style={btn("var(--sj-text-secondary)")} onClick={() => enter(null)}>Practice for free</button>
            </div>
            <p className="hint">Practice runs give no rewards or weekly score.</p>
        </section>;
    }
    if (!run) {
        return <section className="summary-box" style={{ padding: "2rem", textAlign: "center", color: "var(--sj-text-secondary)" }}>Entering the weekly Gauntlet…</section>;
    }
    // Non-null alias: TS keeps the guard's narrowing here at top level, but not
    // inside the nested function declarations below — close over `activeRun`.
    const activeRun: GauntletRun = run;

    // A move that needs no new roll.
    function act(move: GauntletAction, apply: () => void) {
        if (rollBusy) return;
        record(move);
        apply();
    }
    // A move that needs a new roll. A practice run (or one sealed before
    // 2026-12-17) rolls locally from its seed; a rewarded run asks the server.
    function lockInThen(move: Extract<GauntletAction, { k: "fight" | "reroll" }>, apply: (rolled: GauntletRun) => void | false) {
        if (rollBusy) return;
        record(move);
        const base = activeRun;
        if (!meta || typeof base.seed === "number") { apply(base); return; }
        const token = meta.token;
        const transcript = transcriptRef.current;
        const attempt = async () => {
            if (transcript !== transcriptRef.current) return;
            retryRollRef.current = null;
            setRolling(true);
            setRollProblem(null);
            for (let tries = 0; tries < 3; tries++) {
                if (tries) await new Promise((done) => setTimeout(done, 700 * tries));
                if (transcript !== transcriptRef.current) return;
                const reply = await drawGauntlet(token, transcript);
                if (transcript !== transcriptRef.current) return;
                if (!reply) continue;
                if (!("draws" in reply)) {
                    setRolling(false);
                    setRollProblem("ended");
                    return;
                }
                const rolled = revealedGauntletRun(base, move.k, reply.draws);
                if (!rolled || apply(rolled) === false) continue;
                setRolling(false);
                return;
            }
            setRolling(false);
            retryRollRef.current = () => void attempt();
            setRollProblem("retry");
        };
        void attempt();
    }

    function clickCell(r: number, c: number) {
        const occupant = activeRun.roster.find((p) => placement[p.id]?.row === r && placement[p.id]?.col === c) ?? null;
        if (selId && selId !== occupant?.id) {
            const from = placement[selId];
            setCells((prev) => { const n = { ...prev, [selId]: { row: r, col: c } }; if (occupant && from) n[occupant.id] = from; return n; });
            setSelId(null);
        } else if (occupant) {
            setSelId((prev) => (prev === occupant.id ? null : occupant.id));
        } else {
            setSelId(null);
        }
    }
    // Enemies auto-form a spread, CENTERED formation (so they stand on separate
    // cells instead of piling into the corner): defenders to the front line,
    // assassins/trackers to the back, everyone else mid — and each row's pets are
    // centered across the columns.
    const enemyUnits = (pets: Pet[]): GridUnit[] => {
        const rows: Pet[][] = [[], [], []];   // 0 front · 1 mid · 2 back
        for (const pet of pets) {
            const r = roleOf(pet);
            rows[r === "defender" ? 0 : r === "assassin" || r === "tracker" ? 2 : 1].push(pet);
        }
        const units: GridUnit[] = [];
        rows.forEach((rowPets, row) => {
            const start = Math.max(0, Math.round((BOARD_COLS - rowPets.length) / 2));   // centre the row
            rowPets.forEach((pet, i) => units.push({ pet, row, col: Math.min(BOARD_COLS - 1, start + i) }));
        });
        return units;
    };
    // The next opponent's formation, shown across the top of the placement board so
    // you can counter-position (deterministic per round; the real fight uses it too).
    const enemyPreview = enemyUnits(enemySquadForRound(activeRun));

    function startRound() {
        const squad = applySynergiesToSquad(applyGauntletBuffs(fielded, activeRun.buffs));
        const enemy = enemySquadForRound(activeRun);
        if (!squad.length || !enemy.length) return;
        const playerUnits: GridUnit[] = squad.map((pet) => ({ pet, row: placement[pet.id]?.row ?? 2, col: placement[pet.id]?.col ?? 0 }));
        // Record the fight with the placement used (parallel to the fielded order),
        // so the server re-fights this round with the same positioning. The fight's
        // roll is revealed only once this formation is locked in.
        lockInThen({ k: "fight", place: playerUnits.map((u) => ({ row: u.row, col: u.col })) }, (rolled) => {
            // accuracy:false pins the fight deterministic so the server re-sim agrees
            // regardless of the per-device accuracy flag.
            const result = runPetGridBattle(playerUnits, enemyUnits(enemy), gauntletFightSeed(rolled), { playerMods: boardModsFromRelics(rolled.relics), accuracy: false });
            if (!gauntletFightReady(rolled, result.result === "win")) return false;
            setRun(beginFight(rolled));
            setFight({ result, key: rolled.round });
        });
    }

    // Watched the board fight → bank the result and return to drafting (or end the run).
    function resolveFight() {
        if (!fight) return;
        const won = fight.result.result === "win";
        setRun((r) => (r ? applyRoundResult(r, won) : r));
        setFight(null);
    }

    const newRun = async () => {
        if (rolling || (over && meta && !reward)) return;
        // An empty practice board can be the fallback for a lost entry reply.
        // Its retry must reuse that entry without asking to discard a draft.
        if (!over && (meta || transcriptRef.current.length > 0)) {
            const leave = await gameConfirm("You’ll lose this squad and all progress in this run. You can check the next entry fee before spending Ryo.", {
                title: "Leave this Gauntlet run?", danger: true, cancelLabel: "Keep playing", confirmLabel: "Leave run",
                signal: dialogScope.current?.signal,
            });
            if (!leave) return;
        }
        // Recheck the price on the server even if the last known balance was
        // too low. The price panel still lets that player practice for free.
        transcriptRef.current = [];
        setShopOpen(false);
        setRun(null);
        enter(0);
    };

    const quotedFee = gauntletEntryFeeToday(character);
    const entryLabel = quotedFee ? `${quotedFee.toLocaleString()} Ryo` : "free";
    const reserve = gauntletRecruitReserve(run);
    const spendable = run.valor - reserve;
    const rosterFull = run.roster.length >= 5;
    const over = run.status === "won" || run.status === "lost";
    // A preview only: the server seals the same level-scaled schedule at start.
    const ryoSchedule = petGauntletRyoSchedule(character.level);
    const rerollCost = hasFreeReroll(run.relics) && run.rerolls === 0 ? 0 : GAUNTLET_REROLL_COST;

    return (
        <section className="summary-box pet-battle-theme pet-battle-lobby" style={{ marginTop: "0.2rem", display: "grid", gap: "0.9rem" }}>
            {/* Hero header — generated banner (fal Flux) under a dark gradient for text legibility. */}
            <div style={{ borderRadius: 12, padding: "22px 20px", border: "1px solid #3b2f55", backgroundImage: `linear-gradient(105deg, rgba(8,11,22,0.86), rgba(8,11,22,0.4) 70%), url(${gauntletHero})`, backgroundSize: "cover", backgroundPosition: "center 38%" }}>
                <h3 style={{ display: "flex", alignItems: "center", gap: 7, margin: 0, font: "800 1.15rem var(--font-display)", color: "var(--sj-gold-bright)" }}><GameArtIcon kind="attack" size={30} /> Pet Gauntlet</h3>
                <p className="hint" style={{ margin: "4px 0 0" }}>
                    Draft a run-only squad from a <strong style={{ color: "var(--sj-gold-bright)" }}>randomized</strong> shop, chase element &amp; role synergies, and survive {run.maxRounds} escalating rounds.
                    Drafted pets vanish when the run ends, but clearing rounds pays <strong style={{ color: "var(--sj-gold-bright)" }}>Ryo</strong> ({ryoSchedule.perRound.toLocaleString()} a round
                    and {ryoSchedule.clearBonus.toLocaleString()} for a full clear at your level, on your first three runs that win a round each UTC day), and the deepest clears
                    climb the weekly <strong style={{ color: "var(--sj-gold-bright)" }}>Hall of Legends</strong> board.
                    {meta && !meta.rewardEligible && <em style={{ color: "var(--red-300)" }}> · Daily Ryo limit reached. Rare Goods and leaderboard scores still count.</em>}
                    {!meta && <em> · {entry?.maxChargeRyo !== null && "Entry not confirmed. "}Practice run. No rewards or weekly score.</em>}
                </p>
            </div>

            {/* Run status bar */}
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", padding: "8px 14px", background: "var(--sj-surface-low)", border: "1px solid var(--sj-border-soft)", borderRadius: 10, fontWeight: 800 }}>
                <span aria-label={`${run.hearts} of ${GAUNTLET_START_HEARTS} hearts remaining`} style={{ display: "inline-flex", gap: 2 }}>
                    {Array.from({ length: Math.max(0, run.hearts) }, (_, index) => <GameArtIcon key={`life-${index}`} kind="vitality" size={18} />)}
                    {Array.from({ length: Math.max(0, GAUNTLET_START_HEARTS - run.hearts) }, (_, index) => <span key={`lost-${index}`} style={{ opacity: 0.25, filter: "grayscale(1)" }}><GameArtIcon kind="vitality" size={18} /></span>)}
                </span>
                <span title="Valor: the Gauntlet's run-only shop currency (not your Ryo)" style={{ color: "var(--sj-gold-bright)" }}>✦ {run.valor} Valor</span>
                <span style={{ color: "var(--sj-spirit-bright)" }}>Round {Math.min(run.round, run.maxRounds)} / {run.maxRounds}</span>
                <span style={{ marginLeft: "auto", display: "inline-flex", gap: 8 }}>
                    {!over && <button type="button" style={btn("var(--sj-gold)")} onClick={() => setShopOpen(true)}><GameArtIcon kind="shop" size={18} /> Shop</button>}
                    <button type="button" style={btn("var(--sj-text-secondary)")} disabled={rolling || (over && !!meta && !reward)} onClick={newRun}>{meta ? `↻ New run (${entryLabel})` : `Retry entry (up to ${gauntletNewRunFee(character).toLocaleString()} Ryo)`}</button>
                </span>
            </div>

            {over ? (
                <div style={{ textAlign: "center", padding: "1.4rem" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, font: "900 2rem 'Source Sans 3', sans-serif", color: run.status === "won" ? "var(--green-300)" : "var(--red-300)" }}>
                        {run.status === "won" && <GameArtIcon kind="crown" size={34} />} {gauntletResultTitle(run)}
                    </div>
                    <p className="hint">{run.log[run.log.length - 1]}</p>
                    <p className="hint" style={{ margin: "2px 0 10px" }}>Cleared {run.roundsCleared} / {run.maxRounds} rounds.{run.status === "won" && run.roundsCleared < run.maxRounds && ` The full clear bonus requires all ${run.maxRounds} wins.`}</p>
                    {reward ? (
                        <div style={{ display: "inline-flex", flexDirection: "column", gap: 4, padding: "10px 18px", margin: "0 auto 12px", borderRadius: 12, background: "rgba(120,53,15,0.3)", border: "1px solid rgba(230, 196, 119, 0.5)" }}>
                            <span style={{ font: "800 1.1rem 'Source Sans 3', sans-serif", color: "var(--sj-gold-bright)" }}>{reward.ryo > 0 ? `+${reward.ryo.toLocaleString()} Ryo` : "No Ryo this run"}</span>
                            {(reward.fateShards > 0 || reward.boneCharms > 0) && (
                                <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, font: "800 0.92rem 'Source Sans 3', sans-serif", color: "var(--sj-gold-bright)" }}>
                                    {reward.fateShards > 0 && <><GameArtIcon kind="fateShard" size={22} /> +{reward.fateShards} Fate Shard{reward.fateShards === 1 ? "" : "s"}</>}
                                    {reward.fateShards > 0 && reward.boneCharms > 0 ? " · " : ""}
                                    {reward.boneCharms > 0 && <><GameArtIcon kind="boneCharm" size={22} /> +{reward.boneCharms} Bone Charm{reward.boneCharms === 1 ? "" : "s"}</>}
                                </span>
                            )}
                            <span className="hint" style={{ fontSize: "0.78rem" }}>{reward.score === null ? 'Saved reward receipt recovered' : `Weekly score ${reward.score.toLocaleString()}${reward.rank ? ` · rank #${reward.rank}` : ''}`} · see the Hall of Legends → Gauntlet board</span>
                        </div>
                    ) : (
                        reportProblem ? <div role="alert"><p>{reportProblem === "locked"
                            ? "This report differs from the moves recorded for this run. Check any other open Gauntlet tab before dismissing it."
                            : "This report has expired, and no saved reward receipt is available."}</p>
                            {meta && <button type="button" onClick={() => { clearGauntletReport(character.name, meta.token); setMeta(null); }}>Dismiss {reportProblem === "locked" ? "conflicting" : "expired"} report</button>}
                        </div> : !meta ? <p className="hint">Practice run complete. No rewards.</p> : reportError ? <div role="alert">
                            <p>Your Gauntlet result could not be confirmed. Your report is saved for retry.</p>
                            <button type="button" onClick={() => { reportedRef.current = false; setReportError(false); setReportAttempt(value => value + 1); }}>Retry Gauntlet result</button>
                        </div> : <p className="hint" role="status">Tallying the result…</p>
                    )}
                    <div><button type="button" disabled={!!meta && !reward} style={{ ...btn("var(--sj-gold)"), padding: "8px 18px", fontSize: "0.9rem" }} onClick={newRun}>Run the weekly Gauntlet again ({entryLabel})</button></div>
                </div>
            ) : (
                <>
                    {/* Latest event — surfaces the round result (incl. a loss → retry + consolation Valor). */}
                    <p className="hint" style={{ margin: "-2px 0 4px", fontSize: "0.76rem", color: run.log[run.log.length - 1]?.includes("lost") ? "var(--red-300)" : "var(--sj-text-secondary)" }}>{run.log[run.log.length - 1]}</p>
                    {rolling && <p className="hint" role="status" style={{ margin: 0 }}>Rolling…</p>}
                    {rollProblem === "retry" && <div role="alert" className="hint" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>That move is waiting for the server to confirm its rolls. <button type="button" style={btn("var(--sj-gold)")} onClick={() => retryRollRef.current?.()}>Try again</button></div>}
                    {rollProblem === "ended" && <p role="alert" className="hint" style={{ margin: 0, color: "var(--red-300)" }}>This run can no longer be rewarded. Start a new run.</p>}
                    {/* Fielded squad + active synergies */}
                    <div>
                        <div style={nativePresentationStyle0}>
                            <h4 style={{ margin: 0, color: "var(--sj-text-secondary)" }}>Your Formation ({fielded.length}/5)</h4>
                            <button type="button" style={btn("var(--sj-gold)", fielded.length === 0 || rollBusy)} disabled={fielded.length === 0 || rollBusy} onClick={startRound}><GameArtIcon kind="attack" size={18} /> Fight round {run.round}</button>
                        </div>
                        {synergies.length > 0 ? (
                            <div style={nativePresentationStyle1}>
                                {synergies.map((s) => (
                                    <span key={s.def.key} title={`${s.def.flavor}: ${s.tier.note}`} style={{ display: "inline-flex", gap: 5, alignItems: "center", padding: "3px 9px", borderRadius: 999, background: `${s.def.color}22`, border: `1px solid ${s.def.color}`, color: s.def.color, fontWeight: 700, fontSize: "0.74rem" }}>
                                        <GameArtIcon kind={synergyArtKind(s.def.kind, s.def.match)} size={20} />{s.def.label} ×{s.count} <span style={{ opacity: 0.85 }}>· {s.tier.note}</span>
                                    </span>
                                ))}
                            </div>
                        ) : (
                            <p className="hint" style={{ margin: "0 0 8px" }}>Draft pets that share an element or role to activate a synergy.</p>
                        )}
                        {run.roster.length === 0
                            ? <p className="hint">Recruit pets from the shop below to build your squad. Then click a pet and a cell to position it here.</p>
                            : (
                                <div>
                                    <p className="hint" style={{ margin: "0 0 6px", fontSize: "0.74rem" }}>Click a pet, then a cell on <strong style={{ color: "var(--sj-spirit-bright)" }}>your side</strong> (bottom), to position it. This is the board you'll fight on. Your front line meets the enemy's in the middle.</p>
                                    <details style={{ margin: "0 0 8px", fontSize: "0.72rem" }}>
                                        <summary style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", color: "var(--sj-gold-bright)", fontWeight: 700 }}><GameArtIcon kind="attack" size={18} /> How combat works: roles &amp; position</summary>
                                        <div style={{ display: "grid", gap: 3, margin: "5px 0 0", padding: "7px 10px", borderRadius: 8, background: "var(--sj-surface-low)", border: "1px solid var(--sj-border-soft)", color: "var(--sj-text-secondary)", lineHeight: 1.45 }}>
                                            <div><span style={{ display: "inline-flex", alignItems: "center", color: "var(--sj-spirit-bright)" }}><GameArtIcon kind="roleDefender" size={18} /> Defender</span>: a tank in your <strong>front row taunts</strong>: enemy melee must hit it before your squishier pets.</div>
                                            <div><span style={{ display: "inline-flex", alignItems: "center", color: "var(--red-300)" }}><GameArtIcon kind="roleAssassin" size={18} /> Assassin</span>: <strong>dives the back row</strong>, hunting the enemy <span style={{ color: "var(--green-300)" }}>Sage</span> (healer) first.</div>
                                            <div><span style={{ display: "inline-flex", alignItems: "center", color: "#e6c477" }}><GameArtIcon kind="roleTracker" size={18} /> Tracker</span>: ranged; <strong>snipes the lowest-HP foe</strong> anywhere, and hunts enemy Sages.</div>
                                            <div><span style={{ color: "var(--green-300)" }}>✚ Sage</span>: heals &amp; shields your most-wounded pet. Keep it protected, because enemies target it.</div>
                                            <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 2, color: "var(--sj-text-secondary)" }}><GameArtIcon kind="mission" size={17} /> <strong>Position:</strong> melee can't reach the back until the front falls. <span style={{ color: "var(--sj-gold-bright)" }}>Front row +12% damage</span>; <span style={{ color: "var(--sj-spirit-bright)" }}>back row takes −18% melee</span> (cover).</div>
                                        </div>
                                    </details>
                                    <div style={{ display: "flex", gap: 10, alignItems: "stretch", justifyContent: "center", flexWrap: "wrap" }}>
                                    <div style={{ flex: "1 1 360px", maxWidth: 560, borderRadius: 12, border: "1px solid #3b2f55", padding: 7, backgroundImage: `linear-gradient(rgba(8,11,20,0.32), rgba(8,11,20,0.32)), url(${gauntletBoard})`, backgroundSize: "cover", backgroundPosition: "center" }}>
                                        <div style={{ fontSize: "0.64rem", fontWeight: 700, color: "var(--red-300)", letterSpacing: "0.08em", margin: "0 0 3px 2px" }}>ENEMY</div>
                                        <div style={{ display: "grid", gridTemplateColumns: `repeat(${BOARD_COLS}, 1fr)`, gap: 5 }}>
                                            {Array.from({ length: BOARD_ROWS_PER_SIDE * 2 }).flatMap((_, gr) =>
                                                Array.from({ length: BOARD_COLS }).map((_, c) => {
                                                    if (gr < BOARD_ROWS_PER_SIDE) {
                                                        // Enemy half (top): front toward centre = bottom of this block.
                                                        const eu = enemyPreview.find((u) => u.row === (BOARD_ROWS_PER_SIDE - 1 - gr) && u.col === c);
                                                        const eimg = eu ? petCardImage(eu.pet, sharedImages) : "";
                                                        return (
                                                            <div key={`e${gr}-${c}`} style={{ aspectRatio: "1", borderRadius: 6, border: "1px solid rgba(220,90,90,0.26)", background: "rgba(80,25,25,0.22)", position: "relative", display: "grid", placeItems: "center", opacity: 0.72 }}>
                                                                {eu && eimg ? <img src={eimg} alt="" draggable={false} style={{ maxWidth: "100%", maxHeight: "82%", objectFit: "contain", transform: "scaleX(-1)" }} /> : null}
                                                                {eu?.pet.element && ELEMENT_ART_KIND[eu.pet.element] && <span title={eu.pet.element} style={nativePresentationStyle2}><GameArtIcon kind={ELEMENT_ART_KIND[eu.pet.element]} size={14} /></span>}
                                                            </div>
                                                        );
                                                    }
                                                    // Your half (bottom): front toward centre = top of this block.
                                                    const pRow = gr - BOARD_ROWS_PER_SIDE;
                                                    const pet = run.roster.find((p) => placement[p.id]?.row === pRow && placement[p.id]?.col === c) ?? null;
                                                    const sel = !!pet && selId === pet.id;
                                                    const img = pet ? petCardImage(pet, sharedImages) : "";
                                                    return (
                                                        <button key={`p${gr}-${c}`} type="button" disabled={rollBusy} onClick={() => clickCell(pRow, c)} title={pRow === 0 ? "Front line" : pRow === BOARD_ROWS_PER_SIDE - 1 ? "Back line" : "Mid line"}
                                                            style={{ aspectRatio: "1", borderRadius: 6, border: `1px solid ${sel ? "#e6c477" : "var(--sj-border-soft)"}`, background: pet ? "var(--sj-surface-low)" : "var(--sj-surface)", cursor: "pointer", padding: 2, position: "relative", display: "grid", placeItems: "center", boxShadow: sel ? "0 0 10px rgba(230, 196, 119, 0.7)" : "none" }}>
                                                            {pet && img ? <img src={img} alt={pet.name} draggable={false} style={{ maxWidth: "100%", maxHeight: "82%", objectFit: "contain" }} /> : null}
                                                            {pet && petStar(run, pet.id) > 1 && <span title={`Merged ★${petStar(run, pet.id)}`} style={{ position: "absolute", top: 1, left: 3, fontSize: "0.56rem", fontWeight: 900, color: "var(--sj-gold-bright)", textShadow: "0 1px 2px rgba(0,0,0,0.9)" }}>★{petStar(run, pet.id)}</span>}
                                                            {pet?.element && ELEMENT_ART_KIND[pet.element] && <span title={pet.element} style={nativePresentationStyle2}><GameArtIcon kind={ELEMENT_ART_KIND[pet.element]} size={14} /></span>}
                                                            {pet && <span title={ROLE_META[roleOf(pet)].label} style={{ position: "absolute", bottom: 1, right: 3, filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.95))" }}><GameArtIcon kind={ROLE_ART_KIND[roleOf(pet)]} size={14} /></span>}
                                                        </button>
                                                    );
                                                }),
                                            )}
                                        </div>
                                        <div style={{ fontSize: "0.64rem", fontWeight: 700, color: "var(--sj-spirit-bright)", letterSpacing: "0.08em", margin: "3px 0 0 2px", textAlign: "right" }}>YOU</div>
                                    </div>
                                    {/* Team stat column — pooled power, element spread + elemental edge,
                                        and (for you) the synergies / relics / boosts you've drafted. Stacked
                                        to mirror the board halves: enemy on top, you on the bottom. */}
                                    <div style={{ flex: "1 1 208px", maxWidth: 272, minWidth: 184, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 8 }}>
                                        <TeamStatCard title="ENEMY SQUAD" accent="var(--red-300)" totals={enemyTotals} edge={enemyEdge} footer={
                                            <div style={{ fontSize: "0.64rem", color: "var(--red-300)" }} title="Per-round stat multiplier applied to every enemy pet this round">Round scaling <strong>×{enemyStatMultForRound(run.round).toFixed(2)}</strong></div>
                                        } />
                                        <TeamStatCard title="YOUR SQUAD" accent="var(--sj-spirit-bright)" totals={playerTotals} edge={playerEdge} footer={
                                            (synergies.length > 0 || run.relics.length > 0 || buffParts(run.buffs).length > 0) ? (
                                                <div style={{ display: "grid", gap: 5 }}>
                                                    {buffParts(run.buffs).length > 0 && (
                                                        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.64rem", color: "var(--sj-gold-bright)" }} title="Run-wide boosts folded in from Quartermaster items + stat relics">Boosts: {buffParts(run.buffs).map((part) => <span key={part.kind} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}><GameArtIcon kind={part.kind} size={14} /> {part.value}</span>)}</div>
                                                    )}
                                                    {synergies.length > 0 && (
                                                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                                            {synergies.map((s) => (
                                                                <span key={s.def.key} title={`${s.def.label} ×${s.count}: ${s.tier.note}`} style={{ display: "inline-flex", gap: 3, alignItems: "center", padding: "1px 6px", borderRadius: 999, background: `${s.def.color}22`, border: `1px solid ${s.def.color}`, color: s.def.color, fontWeight: 700, fontSize: "0.62rem" }}><GameArtIcon kind={synergyArtKind(s.def.kind, s.def.match)} size={16} /> {s.def.label} ×{s.count}</span>
                                                            ))}
                                                        </div>
                                                    )}
                                                    {run.relics.length > 0 && (
                                                        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                                            {run.relics.map((id) => { const d = relicDef(id); const art = relicArt(id); return (
                                                                <span key={id} title={d.blurb} style={{ display: "inline-flex", gap: 3, alignItems: "center", padding: "1px 6px", borderRadius: 999, background: "rgba(168,85,247,0.16)", border: "1px solid var(--sj-gold)", color: "var(--sj-gold-bright)", fontWeight: 700, fontSize: "0.62rem" }}>
                                                                    {art ? <img src={art} alt="" style={{ width: 12, height: 12, objectFit: "contain" }} /> : <GameArtIcon kind={relicFallback(id)} size={12} />}{d.name}
                                                                </span>
                                                            ); })}
                                                        </div>
                                                    )}
                                                </div>
                                            ) : (
                                                <div style={{ fontSize: "0.62rem", color: "var(--sj-text-secondary)" }}>Draft pets that share an element or role for synergies, and shop relics, to boost your squad.</div>
                                            )
                                        } />
                                    </div>
                                    </div>
                                    {selId && <div style={{ textAlign: "center", marginTop: 6 }}><button type="button" style={btn("var(--red-300)")} disabled={rollBusy || run.roster.length <= 1} onClick={() => act({ k: "release", id: selId }, () => { setRun(releasePet(run, selId)); setSelId(null); })}>{run.roster.length <= 1 ? "Keep one pet in your squad" : "✕ Release selected"}</button></div>}
                                </div>
                            )}
                    </div>

                    {/* Next opponent preview (board view) */}
                    <p className="hint" style={{ margin: 0 }}>
                        Next: {enemySquadForRound(run).map((e) => e.name).join(" + ")} ({enemySquadForRound(run)[0]?.rarity}).
                        {run.round >= GAUNTLET_SPIKE_ROUND
                            ? <strong style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--red-300)" }}><GameArtIcon kind="warning" size={17} /> Elite round. Enemies are far tougher from here, so tune your squad.</strong>
                            : run.round === GAUNTLET_SPIKE_ROUND - 1
                                ? <strong style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "#e6c477" }}><GameArtIcon kind="warning" size={17} /> The gauntlet hardens next round ({GAUNTLET_SPIKE_ROUND}). Gear up.</strong>
                                : null}
                    </p>

                    {/* Recruit Shop + Quartermaster stay on the main page; only the
                        relic bazaar (below) sits behind the shopkeeper overlay. */}
                    {/* Shop */}
                    <div>
                        <div style={nativePresentationStyle0}>
                            <h4 style={{ margin: 0, color: "var(--sj-text-secondary)" }}>Recruit Shop</h4>
                            <button type="button" style={btn("var(--sj-gold)", spendable < rerollCost)} disabled={spendable < rerollCost || rollBusy} onClick={() => lockInThen({ k: "reroll" }, (rolled) => setRun(rerollShop(rolled)))}>
                                <GameArtIcon kind="dice" size={18} /> Reroll ({rerollCost === 0 ? "free" : `${rerollCost}✦`})
                            </button>
                        </div>
                        <p className="hint" style={{ margin: "0 0 6px" }}>{reserve > 0 && `Keep ${reserve} Valor for your first recruit. `}Recruit a pet you already own to <strong style={{ color: "var(--sj-gold-bright)" }}>merge</strong> it. The copy levels up (★) with a stat boost instead of taking a roster slot.</p>
                        <div style={nativePresentationStyle3}>
                            {run.shop.length === 0
                                ? <p className="hint">Sold out. Reroll for new recruits.</p>
                                : run.shop.map((offer, i) => {
                                    // Already own this pet? Recruiting MERGES into it (levels it up)
                                    // instead of adding a slot — so a full roster doesn't block it.
                                    const merges = wouldMerge(run, offer.pet);
                                    const owned = run.roster.find((p) => p.id.replace(/-\d{10,}$/, "") === offer.pet.id);
                                    const nextStar = owned ? petStar(run, owned.id) + 1 : 1;
                                    const cost = offerCost(run, offer);   // discounted when it's a merge (Beast Bond)
                                    const blocked = rollBusy || run.valor < cost || (rosterFull && !merges);
                                    return (
                                        <PetMiniCard key={`${offer.pet.id}-${i}`} pet={offer.pet} sharedImages={sharedImages} badge={merges ? `★${nextStar}` : undefined} footer={
                                            <button type="button" style={btn(merges ? "var(--sj-gold)" : "var(--green-300)", blocked)} disabled={blocked} onClick={() => act({ k: "buy", i }, () => setRun(buyOffer(run, i)))}>
                                                {merges ? `Merge ★${nextStar} · ${cost}✦` : rosterFull ? "Roster full" : `Recruit · ${cost}✦`}
                                            </button>
                                        } />
                                    );
                                })}
                        </div>
                    </div>

                    {/* ── Shop overlay — the shopkeeper scene IS the panel backdrop;
                        holds the Quartermaster items + the relic shelf.

                        z-index 1000000 is the house value for full-screen overlays. At its
                        previous 1200 this cleared the mobile bottom nav (1000) but still sat
                        under the desktop nav rail (999999), which punched through the shop's
                        right edge and stayed clickable. ── */}
                    {shopOpen && !fight && (
                    <div onClick={() => setShopOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 1000000, background: "rgba(2,4,10,0.8)", display: "grid", placeItems: "center", padding: 12 }}>
                        <div onClick={(e) => e.stopPropagation()} style={{ width: "min(840px, 96vw)", maxHeight: "94vh", display: "flex", flexDirection: "column", borderRadius: 14, border: "1px solid var(--sj-gold)", boxShadow: "0 24px 70px rgba(0,0,0,0.7)", overflow: "hidden", backgroundColor: "#0a0914", backgroundImage: gauntletShop ? `linear-gradient(rgba(8,6,16,0.46) 0%, rgba(8,6,16,0.88) 32%, rgba(8,6,16,0.96) 100%), url(${gauntletShop})` : "none", backgroundSize: "cover", backgroundPosition: "center top", backgroundRepeat: "no-repeat" }}>
                            {/* Title bar (transparent — the panel backdrop shows the shopkeeper) */}
                            <div style={{ position: "relative", padding: "16px 20px 10px", flexShrink: 0 }}>
                                <button type="button" onClick={() => setShopOpen(false)} aria-label="Close shop" style={{ position: "absolute", top: 8, right: 10, width: 30, height: 30, borderRadius: 8, border: "1px solid var(--sj-border-soft)", background: "var(--sj-surface-low)", color: "var(--sj-text-secondary)", fontWeight: 800, fontSize: "0.9rem", cursor: "pointer" }}>✕</button>
                                <strong style={{ display: "inline-flex", alignItems: "center", gap: 7, color: "var(--sj-gold-bright)", font: "800 1.15rem var(--font-display)", textShadow: "0 2px 6px rgba(0,0,0,0.95)" }}><GameArtIcon kind="shop" size={26} /> The Beastmaster's Bazaar</strong>
                                <p className="hint" style={{ margin: "4px 0 8px", fontStyle: "italic", color: "#f1e7c6", maxWidth: 460, textShadow: "0 1px 5px rgba(0,0,0,0.95)" }}>“{NPC_LINES[(run.round - 1) % NPC_LINES.length]}”</p>
                                <span title="Valor: the run-only shop currency (not your Ryo)" style={{ display: "inline-block", padding: "3px 10px", borderRadius: 999, background: "rgba(0,0,0,0.6)", border: "1px solid rgba(252,211,77,0.5)", color: "var(--sj-gold-bright)", fontWeight: 800 }}>✦ {run.valor} Valor</span>
                            </div>
                            {/* Scrollable shop body (transparent so the backdrop shows through) */}
                            <div style={{ padding: "6px 18px 18px", display: "grid", gap: "0.9rem", overflowY: "auto" }}>

                    {/* Item shop — Valor consumables that buff the whole run */}
                    <div>
                        <h4 style={{ margin: "0 0 6px", color: "var(--sj-text-secondary)" }}>Quartermaster <span className="hint" style={nativePresentationStyle4}>· run-wide upgrades</span></h4>
                        <div style={nativePresentationStyle3}>
                            {GAUNTLET_ITEMS.map((def) => {
                                const owned = run.itemsBought[def.id] ?? 0;
                                const maxed = owned >= def.max;
                                const atFullHearts = def.id === "mend" && run.hearts >= GAUNTLET_START_HEARTS;
                                const cost = itemCost(def, owned);
                                const blocked = rollBusy || maxed || atFullHearts || spendable < cost;
                                const label = maxed ? "Maxed" : atFullHearts ? "Full HP" : `Buy · ${cost}✦`;
                                return (
                                    <div key={def.id} style={{ border: "1px solid var(--sj-border-soft)", borderRadius: 10, background: "var(--sj-surface-low)", padding: "8px 10px", width: 150 }}>
                                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                            <strong style={{ display: "flex", alignItems: "center", gap: 5, fontSize: "0.84rem", color: "var(--sj-text-secondary)" }}><GameArtIcon kind={ITEM_ART[def.id] ?? "reward"} size={18} /> {def.name}</strong>
                                            {def.max > 1 && <span style={{ fontSize: "0.64rem", color: "var(--sj-text-secondary)" }}>{owned}/{def.max}</span>}
                                        </div>
                                        <p className="hint" style={nativePresentationStyle5}>{def.blurb}</p>
                                        <button type="button" style={btn("var(--sj-gold)", blocked)} disabled={blocked} onClick={() => act({ k: "item", id: def.id }, () => setRun(buyItem(run, def.id)))}>{label}</button>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Relics — run-long blessings, bought with Valor (rolled shelf + owned strip) */}
                    <div>
                        <h4 style={{ margin: "0 0 6px", color: "var(--sj-text-secondary)" }}>Relics <span className="hint" style={nativePresentationStyle4}>· lasting blessings for this run · each round offers a fresh choice from {GAUNTLET_RELICS.length} relics (reroll for more)</span></h4>
                        {run.relics.length > 0 && (
                            <div style={nativePresentationStyle1}>
                                {run.relics.map((id) => { const d = relicDef(id); const art = relicArt(id); return (
                                    <span key={id} title={d.blurb} style={{ display: "inline-flex", gap: 5, alignItems: "center", padding: "3px 9px", borderRadius: 999, background: "rgba(168,85,247,0.16)", border: "1px solid var(--sj-gold)", color: "var(--sj-gold-bright)", fontWeight: 700, fontSize: "0.74rem" }}>
                                        {art ? <img src={art} alt="" style={{ width: 16, height: 16, objectFit: "contain" }} /> : <GameArtIcon kind={relicFallback(id)} size={16} />}{d.name}
                                    </span>
                                ); })}
                            </div>
                        )}
                        <div style={nativePresentationStyle3}>
                            {run.relicShop.length === 0
                                ? <p className="hint">No relics on offer. Reroll for new ones.</p>
                                : run.relicShop.map((id) => { const d = relicDef(id); const blocked = rollBusy || spendable < d.cost; const art = relicArt(id); return (
                                    <div key={id} style={{ border: "1px solid var(--sj-gold)", borderRadius: 10, background: "rgba(30,18,52,0.6)", padding: "8px 10px", width: 170 }}>
                                        <strong style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.84rem", color: "var(--sj-gold-bright)" }}>
                                            {art ? <img src={art} alt="" style={{ width: 28, height: 28, objectFit: "contain", filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.5))" }} /> : <GameArtIcon kind={relicFallback(id)} size={28} />}
                                            {d.name}
                                        </strong>
                                        <p className="hint" style={nativePresentationStyle5}>{d.blurb}</p>
                                        <button type="button" style={btn("var(--sj-gold)", blocked)} disabled={blocked} onClick={() => act({ k: "relic", id }, () => setRun(buyRelic(run, id)))}>Buy · {d.cost}✦</button>
                                    </div>
                                ); })}
                        </div>
                    </div>

                    {/* Rare Goods — Valor → persistent premium currency. Unlocks only
                        after clearing round 9; the grant is server-side + capped to
                        once per day each (so Valor can't mint unlimited currency). */}
                    {premiumUnlocked(run) && (
                        <div>
                            <h4 style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", margin: "0 0 6px", color: "var(--sj-gold-bright)" }}><GameArtIcon kind="crown" size={22} /> Rare Goods <span className="hint" style={nativePresentationStyle4}>{meta ? "· awarded at run end, once each per UTC day" : "· unavailable in practice"}</span></h4>
                            <div style={nativePresentationStyle3}>
                                {[
                                    { kind: "fateShard" as const, name: "Fate Shard", cost: GAUNTLET_SHARD_COST, bought: run.boughtFateShard },
                                    { kind: "boneCharm" as const, name: "Bone Charm", cost: GAUNTLET_CHARM_COST, bought: run.boughtBoneCharm },
                                ].map((p) => {
                                    const limit = gauntletGoodsLimit(character, p.kind, !!meta);
                                    const blocked = rollBusy || p.bought || !!limit || run.valor < p.cost;
                                    return (
                                        <div key={p.kind} style={{ border: "1px solid var(--sj-gold)", borderRadius: 10, background: "rgba(67,40,8,0.5)", padding: "8px 10px", width: 162 }}>
                                            <strong style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: "0.84rem", color: "var(--sj-gold-bright)" }}><GameArtIcon kind={p.kind} size={25} /> {p.name}</strong>
                                            <p className="hint" style={nativePresentationStyle5}>Bank 1 {p.name} to your account when the run ends.</p>
                                            <button type="button" style={btn("var(--sj-gold)", blocked)} disabled={blocked} onClick={() => act({ k: "premium", kind: p.kind }, () => setRun(buyPremium(run, p.kind)))}>{p.bought ? "Queued ✓" : limit ?? `Buy · ${p.cost}✦`}</button>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                                <div style={{ textAlign: "center", marginTop: 4 }}><button type="button" style={{ ...btn("var(--sj-text-secondary)"), padding: "7px 18px" }} onClick={() => setShopOpen(false)}>Done shopping →</button></div>
                            </div>
                        </div>
                    </div>
                    )}
                </>
            )}

            {/* The round fight — full-screen board auto-battle; Continue banks the result. */}
            {fight && (
                <PetBoardArena key={fight.key} result={fight.result} sharedImages={sharedImages} stars={activeRun.stars} onDone={resolveFight} />
            )}
        </section>
    );
}
