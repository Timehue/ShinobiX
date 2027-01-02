import { GameArtIcon } from "./GameArtIcon";
import React from "react";
import { isImageAvatar } from "../lib/avatar";
import { artBackdropStyle } from "../lib/card-art-backdrop";
import { partitionCombatDisplayStatuses, TEMPO_AP_SWING, type CombatDisplayStatus } from "../lib/combat-action-display";

// These values are effect strength, not a literal change to final damage.
// Different tags share pools, so a per-tag estimate would be misleading.
const POOL_TAGS = new Set([
    "Increase Damage Given", "Increase Damage Taken", "Ignition",
    "Decrease Damage Given", "Decrease Damage Taken",
]);

// Post-damage defensive tags that stack additively and are hard-capped in combat
// (cappedPostDamage in move.ts / combat-math.ts caps the applied % at 60). The
// panel shows the capped total so a stacked Absorb/Reflect/Lifesteal can't read
// as e.g. "90%".
const CAP_SUM_TAGS = new Set(["Absorb", "Reflect", "Lifesteal"]);
// These stored percentages are inputs to flat-bonus diminishing pools, not
// literal percentage multipliers on the fighter's current stats.
const POTENCY_TAGS = new Set(["Increase Generals", "Increase Discipline"]);
const HARD_CAP_PCT = 60;

const STATUS_HELP: Record<string, string> = {
    "Poison": "Spending chakra or stamina on jutsu also costs HP. Basic attacks and free casts do not trigger it.",
    "Wound": "Lose the shown HP at the end of your turn. Cleanse can remove Wound before it ticks.",
    "Drain": "Lose the shown HP and up to that much chakra at the end of your turn.",
    "Absorb": "Restore HP from damage received after shields.",
    "Reflect": "Return a share of damage received after shields to the attacker.",
    "Lifesteal": "Restore HP when your attacks deal damage.",
    "Recoil": "Lose HP when your own attacks deal damage.",
    "Stun": "Your turn has fewer AP.",
    "Lag": `Each action costs ${TEMPO_AP_SWING} more AP.`,
    "Overclock": `Each action costs ${TEMPO_AP_SWING} less AP, with a minimum cost of 1 AP.`,
    "Bloodline Seal": "Suppresses bloodline and temporary general-stat/style-offense bonuses.",
    "Elemental Seal": "Blocks Fire, Water, Wind, Earth, and Lightning jutsu.",
    "Debuff Prevent": "Blocks new negative status effects.",
    "Buff Prevent": "Blocks new buffs.",
    "Cleanse Prevent": "Blocks Cleanse, so negative effects cannot be removed with it.",
    "Clear Prevent": "Prevents the opponent's Clear action from removing your buffs and shield.",
    "Stun Prevent": "Blocks new Stun effects.",
    "Barrier": "This wall tile blocks movement for both sides.",
    "Increase Heal": "Boosts healing from Heal, Siphon, and Lifesteal.",
    "Smoke Bomb": "Blocks direct-hit damage from both fighters.",
    "Attack Pill": "Deal 15% more direct-hit damage.",
    "Defense Pill": "Take 15% less direct-hit damage.",
};

// Short, single-line labels for the verbose damage-modifier tags. The full
// canonical name stays in the hover tooltip; this just keeps "Decrease Damage
// Taken" from wrapping into a tall, hard-to-read column in the side panel.
const SHORT_LABELS: Record<string, string> = {
    "Increase Damage Given": "Damage dealt ↑",
    "Decrease Damage Given": "Damage dealt ↓",
    "Increase Damage Taken": "Damage taken ↑",
    "Decrease Damage Taken": "Damage taken ↓",
    "Increase Generals": "General stats ↑",
    "Increase Discipline": "Style offense ↑",
};

// Tiny labels for the compact mobile strip (full name lives in the chip tooltip).
const TINY_LABELS: Record<string, string> = {
    "Increase Damage Given": "DMG↑",
    "Decrease Damage Given": "DMG↓",
    "Increase Damage Taken": "TKN↑",
    "Decrease Damage Taken": "TKN↓",
    "Increase Generals": "GEN↑",
    "Increase Discipline": "STY↑",
    "Lifesteal": "Steal",
    "Absorb": "Absorb",
    "Reflect": "Reflect",
    "Ignition": "Burn",
    "Smoke Bomb": "Smoke",
};
function tinyStatusLabel(name: string): string {
    return TINY_LABELS[name] ?? (name.length > 8 ? name.slice(0, 8) : name);
}

type GroupedStatus = { name: string; count: number; percent?: number; amount?: number; rounds: number };
export type CombatHudStatus = CombatDisplayStatus & {
    rounds: number;
    kind: "positive" | "negative";
};
type HudStatusInput = { name: string; rounds: number; amount?: number; percent?: number; source?: string };

// Group duplicate stacking statuses into one entry with a ×count, summing raw
// percent/amount. Shared by the desktop panel and the mobile strip so both read
// identically.
function groupStatuses(statuses: readonly HudStatusInput[]): GroupedStatus[] {
    const grouped: GroupedStatus[] = [];
    for (const s of statuses) {
        const name = s.source === "item-smoke-bomb" ? "Smoke Bomb"
            : s.source === "item-attack-pill" ? "Attack Pill"
                : s.source === "item-defense-pill" ? "Defense Pill" : s.name;
        const g = grouped.find((x) => x.name === name);
        if (g) {
            g.count += 1;
            g.rounds = Math.max(g.rounds, s.rounds);
            if (s.percent != null) g.percent = (g.percent ?? 0) + s.percent;
            if (s.amount != null) g.amount = (g.amount ?? 0) + s.amount;
        } else {
            grouped.push({ name, count: 1, percent: s.percent, amount: s.amount, rounds: s.rounds });
        }
    }
    return grouped;
}

// The displayed value: effect strength for pooled tags and stat bonuses,
// the 60%-capped total for Absorb/Reflect/Lifesteal,
// the flat AP swing for Lag/Overclock (their stored % is never read), else the
// raw rounded %/amount (a Wound/Drain tick lands in full). Shared by panel + strip.
function statusValueText(s: GroupedStatus): string {
    if (s.name === "Lag") return `+${TEMPO_AP_SWING} AP`;
    if (s.name === "Overclock") return `−${TEMPO_AP_SWING} AP`;
    // A Barrier's amount is the hex it walls off, not a magnitude.
    if (s.name === "Barrier") return "wall";
    const pooled = s.percent != null && POOL_TAGS.has(s.name);
    const capped = s.percent != null && CAP_SUM_TAGS.has(s.name);
    const potency = s.percent != null && POTENCY_TAGS.has(s.name);
    const rawPct = s.percent != null ? Math.round(s.percent) : null;
    const cappedPct = capped ? Math.min(rawPct ?? 0, HARD_CAP_PCT) : null;
    return s.percent != null
        ? (pooled || potency || s.name === "Poison" ? `${rawPct}% strength` : capped ? `${cappedPct}%` : `${rawPct}%`)
        : s.amount != null ? `${Math.round(s.amount)}` : "active";
}

function progressProps(label: string, value: number, max: number) {
    return {
        role: "progressbar" as const,
        "aria-label": label,
        "aria-valuemax": max,
        "aria-valuenow": Math.max(0, Math.min(value, max)),
    };
}

export function CombatSideHud({
    name,
    avatar,
    hp,
    maxHp,
    unlimitedHealth = false,
    chakra,
    maxChakra,
    stamina,
    maxStamina,
    shield,
    village,
    turn,
    statuses,
    isActive,
    finished,
    level,
    power,
    currentRound,
    className = "",
}: {
    name: string;
    avatar: string;
    hp: number;
    maxHp: number;
    unlimitedHealth?: boolean;
    chakra: number;
    maxChakra: number;
    stamina: number;
    maxStamina: number;
    shield: number;
    village: string;
    turn: number;
    statuses: readonly CombatHudStatus[];
    isActive?: boolean;
    finished?: boolean;
    /** Optional dossier footer stats (level star + power). Omitted callers render no footer. */
    level?: number;
    power?: number;
    /** Authoritative combat round used to separate deferred statuses from live effects. */
    currentRound?: number;
    /** Extra classes on the dossier (a transformed boss's aura). */
    className?: string;
}) {
    const displayedStatuses = partitionCombatDisplayStatuses(statuses, currentRound);
    const hpPct = unlimitedHealth ? 100 : Math.max(0, Math.min(100, (hp / Math.max(1, maxHp)) * 100));
    const chakraPct = Math.max(0, Math.min(100, (chakra / Math.max(1, maxChakra)) * 100));
    const staminaPct = Math.max(0, Math.min(100, (stamina / Math.max(1, maxStamina)) * 100));
    const shieldMax = 1500;
    const shieldPct = Math.max(0, Math.min(100, (shield / shieldMax) * 100));
    const hpColor = hpPct > 50 ? "var(--success)" : hpPct > 25 ? "var(--gold-2)" : "var(--danger)";
    return (
        <aside
            className={`combat-side-hud${isActive ? " combat-side-hud--active" : ""}${className ? ` ${className.trim()}` : ""}`}
            aria-label={`${name} combat status`}
            tabIndex={0}
        >
            <div className="combat-hud-header">
                {/* A long title takes two smaller lines inside the same one-line box (battle-skin.css). */}
                {name.length > 9 && name.includes(" ") ? <h3 className="combat-name-long"><span>{name}</span></h3> : <h3>{name}</h3>}
                {village && <span className="combat-hud-village">{village}</span>}
                <span className={`combat-hud-turn-badge${isActive ? " turn-badge-active" : " turn-badge-waiting"}`}>
                    {finished ? "Finished" : isActive ? "Acting" : "Waiting"}
                </span>
            </div>

            {/* The 2:3 portrait is fitted whole into the round frame; `art-backdrop`
                fills the crescents either side with the same art, blurred. */}
            <div className="combat-avatar art-backdrop" style={artBackdropStyle(isImageAvatar(avatar) ? avatar : undefined)}>
                {isImageAvatar(avatar) ? (
                    <>
                        <img src={avatar} alt={name} fetchPriority="high" />
                    </>
                ) : (
                    <GameArtIcon kind="roleDefender" size={32} />
                )}
            </div>

            {/* `resource-line--hp` lets the mobile combat CSS hide JUST the HP row
                (chakra/stamina share `.resource-line`) once HP is shown on the
                board via FighterHpBadge — chakra/stamina/shield stay visible. */}
            <div className="resource-line resource-line--hp">
                <span className="resource-label">HP <small>{unlimitedHealth ? "∞ Unlimited" : `${hp} / ${maxHp}`}</small></span>
                <div
                    className="hud-bar hp-bar"
                    {...(unlimitedHealth ? { role: "img", "aria-label": `${name} health: unlimited` } : progressProps(`${name} health`, hp, maxHp))}
                >
                    <span style={{ width: `${hpPct}%`, background: hpColor }} />
                </div>
            </div>

            <div className="resource-line resource-line--chakra">
                <span className="resource-label">Chakra <small>{chakra} / {maxChakra}</small></span>
                <div
                    className="hud-bar chakra-bar"
                    {...progressProps(`${name} chakra`, chakra, maxChakra)}
                >
                    <span style={{ width: `${chakraPct}%` }} />
                </div>
            </div>

            <div className="resource-line resource-line--stamina">
                <span className="resource-label">Stamina <small>{stamina} / {maxStamina}</small></span>
                <div
                    className="hud-bar stamina-bar"
                    {...progressProps(`${name} stamina`, stamina, maxStamina)}
                >
                    <span style={{ width: `${staminaPct}%` }} />
                </div>
            </div>

            {shield > 0 && (
                <div className="resource-line resource-line--shield">
                    <span className="resource-label">Shield <small>{shield}</small></span>
                    <div
                        className="hud-bar shield-bar"
                        {...progressProps(`${name} shield`, shield, shieldMax)}
                    >
                        <span style={{ width: `${shieldPct}%` }} />
                    </div>
                </div>
            )}

            {/* Compact glanceable buff/debuff strip — sits BELOW the resource bars
                (HP/Chakra/Stamina/Shield) on mobile so the stat block reads as one
                unit with its effects underneath. The ONLY effects readout on mobile
                (the verbose Buffs/Debuffs columns below are hidden there); desktop
                hides this strip and shows the columns instead. */}
            <MobileEffectsStrip statuses={displayedStatuses.active} />
            <PendingEffectsStrip statuses={displayedStatuses.pending} />

            <div className="combat-hud-meta">
                <span>Round {turn}</span>
            </div>

            <CombatEffectsPanel title="Buffs" tone="positive" statuses={displayedStatuses.active.filter((s) => s.kind === "positive")} />
            <CombatEffectsPanel title="Debuffs" tone="negative" statuses={displayedStatuses.active.filter((s) => s.kind === "negative")} />

            {/* Dossier footer — level + accumulated power, the two numbers that
                frame "how big is this fighter" at a glance. Rendered only when a
                caller supplies them so Towers/legacy consumers are unchanged. */}
            {(level != null || power != null) && (
                <div className="combat-hud-stats">
                    {level != null && (
                        <span className="chs-stat" title="Level">
                            <i className="chs-icon chs-icon--level" aria-hidden="true" />
                            {level}
                        </span>
                    )}
                    {power != null && (
                        <span className="chs-stat" title="Power">
                            <i className="chs-icon chs-icon--power" aria-hidden="true" />
                            {power.toLocaleString()}
                        </span>
                    )}
                </div>
            )}
        </aside>
    );
}

/** Deferred server-authored effects remain visible without being counted as live. */
export function PendingEffectsStrip({ statuses }: { statuses: readonly (CombatDisplayStatus & { rounds: number })[] }) {
    const grouped = groupStatuses(statuses);
    if (grouped.length === 0) return null;
    return (
        <div className="combat-pending-effects" role="group" aria-label="Effects activating next round">
            <strong>Next round</strong>
            <div>
                {grouped.map((status) => (
                    <span className="pending-effect-pill" key={status.name} title={`${status.name} activates next round. ${STATUS_HELP[status.name] ?? ""} Lasts ${status.rounds} rounds.`}>
                        {tinyStatusLabel(status.name)}{status.count > 1 ? <b>×{status.count}</b> : null}
                        <small>{statusValueText(status)} · {status.rounds}r</small>
                    </span>
                ))}
            </div>
        </div>
    );
}

export function CombatEffectsPanel({
    title,
    statuses,
    tone = "positive",
}: {
    title: string;
    statuses: readonly HudStatusInput[];
    tone?: "positive" | "negative";
}) {
    // Group duplicate stacking statuses (e.g. three "Increase Damage Given")
    // into one pill with a ×count, summing the raw percent. For soft-cap pool
    // tags we also show the approximate effective % in a tooltip so players see
    // that stacks diminish rather than add linearly.
    const grouped = groupStatuses(statuses);
    return (
        <div className={`combat-effect-panel ${tone === "negative" ? "effects-debuff" : "effects-buff"}`}>
            <h4>{title}</h4>
            {grouped.length === 0 ? (
                <p className="empty-effects">No active effects</p>
            ) : (
                grouped.map((s, i) => {
                    // Always label pooled strength, even for one stack: its raw
                    // percentage is never a literal final-damage multiplier.
                    const pooled = s.percent != null && POOL_TAGS.has(s.name);
                    const capped = s.percent != null && CAP_SUM_TAGS.has(s.name);
                    const potency = s.percent != null && POTENCY_TAGS.has(s.name);
                    const rawPct = s.percent != null ? Math.round(s.percent) : null;
                    const valueText = statusValueText(s);
                    const label = SHORT_LABELS[s.name] ?? s.name;
                    const title = pooled
                        ? `${s.name}: ${rawPct}% effect strength across ${s.count} stack${s.count > 1 ? "s" : ""}. This is not the final damage change: bonuses have diminishing returns and combine with other damage modifiers.`
                        : capped
                            ? `${s.name}: ${s.count} stack${s.count > 1 ? "s" : ""} · ${rawPct}% total${(rawPct ?? 0) > HARD_CAP_PCT ? `, capped at ${HARD_CAP_PCT}%` : ""}. ${STATUS_HELP[s.name] ?? ""}`
                            : potency
                                ? `${s.name}: ${rawPct}% effect strength. Adds a flat stat bonus with diminishing returns; it is not a percentage increase to your current stats.`
                            : `${s.name}. ${STATUS_HELP[s.name] ?? ""}`;
                    return (
                        <div key={i} className="effect-pill" title={title}>
                            <span>{label}{s.count > 1 ? <span className="effect-stack"> ×{s.count}</span> : null}</span>
                            <small>{valueText} · {s.rounds}r</small>
                        </div>
                    );
                })
            )}
        </div>
    );
}

// Compact one-row status strip for mobile combat. Both PvP + PvE hide the
// verbose CombatEffectsPanel columns on phones (they overflow the clamped side
// HUD), so this keeps active buffs/debuffs — name, ×stacks, the value that
// actually fires, and rounds left — glanceable where turns are decided. Capped
// with a "+N" chip so a heavily-affected fighter can't overflow the strip.
// Hidden on desktop via CSS (.combat-mobile-effects { display:none }).
export function MobileEffectsStrip({
    statuses,
    max = 6,
}: {
    statuses: readonly { name: string; rounds: number; amount?: number; percent?: number; source?: string; kind: "positive" | "negative" }[];
    max?: number;
}) {
    const entries = [
        ...groupStatuses(statuses.filter((s) => s.kind === "positive")).map((g) => ({ g, tone: "positive" as const })),
        ...groupStatuses(statuses.filter((s) => s.kind === "negative")).map((g) => ({ g, tone: "negative" as const })),
    ].sort((a, b) => Number(b.g.name === "Smoke Bomb") - Number(a.g.name === "Smoke Bomb"));
    if (entries.length === 0) return null;
    const shown = entries.slice(0, max);
    const overflow = entries.length - shown.length;
    return (
        <div className="combat-mobile-effects" role="group" aria-label="Active effects">
            {shown.map(({ g, tone }, i) => {
                const value = statusValueText(g);
                return (
                    <span
                        key={i}
                        className={`cme-chip ${tone === "negative" ? "cme-neg" : "cme-pos"}`}
                        title={`${g.name}${g.count > 1 ? ` ×${g.count}` : ""} · ${value} · ${g.rounds} rounds. ${STATUS_HELP[g.name] ?? (POOL_TAGS.has(g.name) ? "Effect strength has diminishing returns; it is not the final damage percentage." : "")}`}
                    >
                        {tinyStatusLabel(g.name)}{g.count > 1 ? <b>×{g.count}</b> : null}
                        <small>{value !== "active" ? `${value} ` : ""}{g.rounds}r</small>
                    </span>
                );
            })}
            {overflow > 0 && <span className="cme-chip cme-more" title={`${overflow} more active effect${overflow > 1 ? "s" : ""}`}>+{overflow}</span>}
        </div>
    );
}
