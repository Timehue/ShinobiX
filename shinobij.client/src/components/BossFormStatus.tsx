import "../styles/boss-forms.css";
import { lazy, Suspense } from "react";
import type { BossFormView } from "../../../shared/boss-transformations";
import type { BossFormReveal } from "../lib/boss-form-reveal";
import type { SoloPveBossHoldView } from "../lib/boss-hold-view";

const BossFormCutscene = lazy(() => import("./BossFormCutscene"));

/** Current phase, the form's mechanic, and a live charge-break meter. */
/** A quest boss's Hold (api/solo-pve/_boss-hold.ts): while it stands the boss cannot fall. Not a status, so nothing clears it but its tool. */
const holdArt: Record<string, string> = {
    "quest-signal-shard": "smoke-hold",
    "quest-stand-down-order": "oath-guard",
    "quest-lieutenants-writ": "oath-guard",
    "quest-woundroot-vial": "bitter-tide",
    "quest-clouding-ink": "mirror-hold",
    "quest-pact-cutter-snare": "beast-bond",
    "quest-ember-senbon": "rime-lock"
};

export function BossHoldChip({ hold }: { hold: SoloPveBossHoldView | undefined }) {
    if (!hold) return null;
    // A Dungeon boss's Hold answers to a duel, not a quest tool.
    const duel = hold.proof === "card" ? "Card duel" : hold.proof === "pet" ? "beast duel" : "";
    const title = hold.broken ? `The ${hold.name} is broken. They can fall now.`
        : duel ? (hold.raised ? `The fight waits until you win the ${duel}.` : `At ${hold.thresholdPct ?? 0}% health the fight pauses until you win the ${duel}.`)
            : `They cannot fall while the ${hold.name} stands. Use your quest tool to break it.`;
    const label = duel ? (hold.raised ? `Win the ${duel}` : `At ${hold.thresholdPct ?? 0}%`) : "Use your quest tool";
    return (
        <span className="boss-form-chip" role="status" aria-live="polite" title={title}>
            {holdArt[hold.breakerItemId] && <img src={`/combat-vfx/coast-${holdArt[hold.breakerItemId]}${hold.broken ? "-break" : ""}-v1.webp`} width="48" height="48" alt="" />}
            {/* The hint is hidden beside a phase chip, so "broken" belongs to the name. */}
            <strong>{hold.name}{hold.broken && " broken"}</strong>
            {!hold.broken && <span>{label}</span>}
        </span>
    );
}

export function BossFormChip({ view }: { view: BossFormView | undefined }) {
    if (!view) return null;
    const phaseLabel = `Phase ${view.phase + 1}/${view.phaseCount + 1}`;
    const charging = view.charging;
    const breakPct = charging ? Math.min(100, Math.round((charging.damageTaken / Math.max(1, charging.breakAt)) * 100)) : 0;
    const remaining = charging ? Math.max(0, charging.breakAt - charging.damageTaken) : 0;
    return (
        <span className={`boss-form-chip${view.aura ? ` boss-form-chip--${view.aura}` : ""}`} role="status" aria-live="polite"
            title={charging ? `${charging.name} is charging. Deal ${remaining} more damage or stun to break it.`
                : view.mechanic ? `${view.mechanic.name}: ${view.mechanic.tell}` : view.nextAtHpPct !== undefined ? `Transforms at ${view.nextAtHpPct}% health` : undefined}>
            <strong>{phaseLabel}</strong>
            <span>{view.formName ?? (view.nextAtHpPct !== undefined ? `Transforms at ${view.nextAtHpPct}% HP` : "Base form")}</span>
            {charging && (
                <span className="boss-form-charge">
                    Break: {remaining}
                    <i style={{ width: `${breakPct}%` }} aria-hidden="true" />
                </span>
            )}
            {view.staggered && <span className="boss-form-stagger">Staggered</span>}
        </span>
    );
}

/** Plays the pending transformation's cut-scene: the old art first, then the new form. */
export function BossFormCutsceneGate({
    reveal, active, bossName, bossImage, playerName, playerImage, backdrop,
}: {
    reveal: BossFormReveal;
    /** false once the fight has ended: the result screen owns the stage then */
    active: boolean;
    bossName: string;
    /** the art the boss is drawn with before the transformation */
    bossImage: string;
    playerName: string;
    playerImage: string;
    backdrop?: string;
}) {
    const view = reveal.pending;
    if (!view || !active) return null;
    return (
        <Suspense fallback={null}>
            <BossFormCutscene key={view.seq} view={view} bossName={bossName} beforeImage={bossImage} afterImage={view.portrait ?? bossImage}
                playerName={playerName} playerImage={playerImage} backdrop={backdrop} onDone={reveal.finish} />
        </Suspense>
    );
}
