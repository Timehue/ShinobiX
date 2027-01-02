import { achievementBadgeSrc } from "../lib/achievement-badge";
/*
 * Legacy panel (Profile tab) — the player's identity path at a glance:
 * accepted legacy + stage, the active trial with live objective progress,
 * and a deliberately VAGUE "strongest paths" reading (bucketed tiers from
 * the server — never raw counters or thresholds; the mystery rule).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveCapabilities } from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed } from "../lib/live-capability-admission";
import type { Character } from "../types/character";
import {
    buildChronicleRecordReceipt, fetchLegacyStatus, fetchLegacyDefinitions, trialStart, trialComplete, trialReroll,
    useLegacyAvailability, TRIAL_STAT_LABELS, eraAgeName,
    type LegacyStatusView, type LegacyDefView, type CharacterLegacy,
} from "../lib/legacy";
import { PlayerNameplate } from "../components/PlayerNameplate";
import { GameArtIcon } from "../components/GameArtIcon";
import { gameConfirm } from "../components/GameAlert";
import { LegacyMoment, type LegacyMomentData } from "../components/LegacyMoment";
import { rollEmissarySpawn, emissaryForCategory } from "../lib/legacy-emissaries";
import { rumorLog } from "../lib/legacy-rumors";
import { currentWandererDayBucket, isWanderersEnabled } from "../lib/wanderers";
import { sectorRegionName } from "../data/sectors";
import { LEGACY_JUTSU_BY_ID, LEGACY_JUTSU_ID_BY_LEGACY } from "../data/legacy-jutsu";
import { LEGACY_SIGNATURE_MIN_STAGE, legacySignatureMasteryLevel } from "../lib/legacy-jutsu-slot";
import { legacyTrialHint } from "../lib/legacy-trial-guidance";
import { legacySignatureShape } from "../../../shared/legacy-signature";

// The single legacy accent — a Legacy's rank is owner-only and never shown or
// separated in any player-facing surface, so every legacy uses the same colour.
const LEGACY_ACCENT = "#d0ad6b";

const STAGE_ROMAN = ["", "I", "II", "III", "IV", "V"];
const STAGE_NAMES: Record<number, string> = {
    1: "Path Accepted", 2: "Awakened", 3: "Bound", 4: "Proven", 5: "Mythic",
};
const TRIAL_NAMES: Record<string, string> = {
    awaken: "Trial of Awakening", bind: "Trial of Binding",
    prove: "Trial of Proving", mythic: "The Mythic Trial",
};
// Per-kind card accent: the four trials should not look interchangeable.
const TRIAL_ACCENTS: Record<string, string> = {
    awaken: "var(--sj-spirit-bright)", bind: "var(--green-300)", prove: "var(--sj-gold-bright)", mythic: "#d0ad6b",
};
// current stage → the trial that carries you to the NEXT stage (at stage 1 the
// awaken trial takes you to 2, etc.). Used for the "what's next" beat.
const NEXT_TRIAL_BY_STAGE: Record<number, string> = { 1: "awaken", 2: "bind", 3: "prove", 4: "mythic" };

// The five dated waypoints of a player's own journey — only stages actually
// reached carry a timestamp (server-stamped, permanent). Player-owned facts,
// never rank/rarity.
function stageSaga(l: CharacterLegacy): Array<{ stage: number; ts: number }> {
    return [
        { stage: 1, ts: l.acceptedAt },
        { stage: 2, ts: l.awakenedAt ?? 0 },
        { stage: 3, ts: l.boundAt ?? 0 },
        { stage: 4, ts: l.provenAt ?? 0 },
        { stage: 5, ts: l.mythicAt ?? 0 },
    ].filter((r) => r.ts > 0);
}
// The trial-giver emissary's one-line acknowledgement of WHICH climb this is —
// keyed on the active trial kind (a stage marker), never on rank. Additive.
const STAGE_WITNESS: Record<string, string> = {
    awaken: "This is the first waking of your path. Show me it is real.",
    bind: "Keep proving your chosen path through the work this trial asks of you.",
    prove: "You carry the name already. Complete this trial to advance it.",
    mythic: "This is the last thing the path will ever ask of you. Make it worthy.",
};
// A short relative-age string for a saga/timeline date (render reads Date.now
// once via the caller's nowTs snapshot to stay purity-clean).
function agoLabel(ts: number, now: number): string {
    const days = Math.floor((now - ts) / 86_400_000);
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    if (days < 30) return `${days}d ago`;
    if (days < 365) return `${Math.floor(days / 30)}mo ago`;
    return `${Math.floor(days / 365)}y ago`;
}
// Codex facet chip — category is a gameplay identity axis, never rarity.
function codexChipStyle(active: boolean): React.CSSProperties {
    return {
        padding: "3px 10px", borderRadius: 999, fontSize: ".72rem", cursor: "pointer",
        border: `1px solid ${active ? LEGACY_ACCENT : "rgba(148,163,184,.28)"}`,
        background: active ? `${LEGACY_ACCENT}22` : "transparent",
        color: active ? "#efe1bf" : "#cfc9c0",
    };
}

export function LegacyPanel({ character, onVersionedCharacter }: {
    character: Character;
    /** Applies the authoritative full save snapshot and version. */
    onVersionedCharacter: (character: Character, saveVersion: number) => boolean | void;
}) {
    const enabled = useLegacyAvailability();
    const { mutationAvailability } = useLiveCapabilities();
    const canAct = capabilityAdmissionAllowed(mutationAvailability("legacy"));
    const [status, setStatus] = useState<LegacyStatusView | null>(null);
    const [defs, setDefs] = useState<Map<string, LegacyDefView> | null>();
    const codexRequest = useRef(0);
    const [busy, setBusy] = useState(false);
    // The ceremonial full-screen beat (trial start / stage-up) + inline notes.
    const [moment, setMoment] = useState<LegacyMomentData | null>(null);
    const [trialNote, setTrialNote] = useState<string | null>(null);
    // Mount-time clock for the offer countdown (hour granularity — a render-
    // pure snapshot is plenty; Date.now() in render trips react-hooks/purity).
    const [nowTs] = useState(() => Date.now());
    const [codexQuery, setCodexQuery] = useState("");
    // Codex browse state: an optional category facet. Entries are deliberately
    // NOT openable — the codex names each path and its flavor, never the
    // technique it grants. What a legacy gives is earned, not shopped for (the
    // mystery rule); a browsable reward list would sway the choice it hides.
    const [codexCategory, setCodexCategory] = useState<string | null>(null);
    // Flag-off mounts have nothing to load; they render the null branch below.
    const [loaded, setLoaded] = useState(!enabled);
    const [refreshNeeded, setRefreshNeeded] = useState(false);
    const trialPending = useRef(false);
    const mountedRef = useRef(true);
    const statusRequestRef = useRef(0);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            statusRequestRef.current += 1;
        };
    }, []);

    // App passes a fresh onVersionedCharacter every render. Read it through a
    // ref so `reload` stays stable; otherwise the mount effect below re-fetched
    // legacy status and definitions on every App render.
    const commitRef = useRef(onVersionedCharacter);
    useEffect(() => { commitRef.current = onVersionedCharacter; }, [onVersionedCharacter]);
    const reload = useCallback(() => {
        const request = ++statusRequestRef.current;
        return fetchLegacyStatus(character.name).then((s) => {
            if (!mountedRef.current || request !== statusRequestRef.current) return;
            const onVersionedCharacter = commitRef.current;
            if (s?.character && typeof s._saveVersion === "number"
                && onVersionedCharacter(s.character, s._saveVersion) === false) {
                // The response belongs to this mounted account, but a newer
                // authoritative snapshot already won while it was in flight.
                // Do not render status derived from the rejected older save.
                setRefreshNeeded(true);
                setLoaded(true);
                return;
            }
            setRefreshNeeded(!s);
            if (s) setStatus(s);
            setLoaded(true);
        });
    }, [character.name]);

    const loadCodex = useCallback(async () => {
        const request = ++codexRequest.current;
        const d = await fetchLegacyDefinitions();
        if (mountedRef.current && request === codexRequest.current) {
            setDefs(d ? new Map(d.legacies.map(l => [l.id, l])) : null);
        }
    }, []);
    useEffect(() => {
        if (!enabled) return;
        void reload();
        void loadCodex();
    }, [enabled, reload, loadCodex]);

    if (!enabled) return null;
    if (!loaded) return <p style={{ color: "#cfc9c0", fontSize: ".8rem" }}>Reading the threads of your path…</p>;
    const retry = (
        <div role="status">
            Your Legacy could not be refreshed.{" "}
            <button disabled={busy} onClick={() => void reload()}>Refresh Legacy</button>
        </div>
    );
    if (!status) return retry;

    const def = status.legacy ? defs?.get(status.legacy.legacyId) ?? null : null;

    async function handleTrial(action: "start" | "complete" | "reroll") {
        if (trialPending.current || !status?.legacy || refreshNeeded || !canAct) return;
        trialPending.current = true;
        setBusy(true);
        try {
            if (action === "reroll" && !await gameConfirm("Change this trial's objective? All progress on the current trial will reset.", { title: "Change trial objective", confirmLabel: "Reset progress", danger: true, initialFocus: "cancel" })) return;
            if (!mountedRef.current) return;
            if (!capabilityAdmissionAllowed(mutationAvailability("legacy"))) {
                setTrialNote("Trial changes are temporarily paused.");
                return;
            }
            setTrialNote(null);
            statusRequestRef.current++;
            if (action !== "complete") {
                if (action === "reroll" && !status.trial) return;
                const result = action === "start" ? await trialStart(character.name, status.legacy)
                    : await trialReroll(character.name, status.legacy, status.trial!);
                if (!mountedRef.current) return;
                if (result?.ok && result.trial) {
                    setStatus({ ...status, trial: result.trial, trialIntro: result.intro });
                    if (def) {
                        const em = emissaryForCategory(status.legacyCategory ?? def.category);
                        const reshaped = action === "reroll";
                        setMoment({
                            mode: "trial-start",
                            kindName: reshaped ? "The Trial, Reshaped" : (TRIAL_NAMES[result.trial.kind] ?? "Legacy Trial"),
                            legacyName: def.name,
                            text: reshaped
                                ? "You asked me to set this trial differently, so I have. It is just as hard. The tasks are new."
                                : (result.intro ?? "Walk your path where the world can see it."),
                            ...(em ? { speaker: { name: em.name, portrait: `/portraits/${em.slug}.webp` } } : {}),
                        });
                    }
                } else {
                    setTrialNote(result?.reason === "stale-trial" || result?.reason === "busy"
                        ? "This trial changed elsewhere. Check the current objectives before continuing."
                        : "Could not confirm the change. Check your current trial before trying again.");
                }
            } else {
                const result = await trialComplete(character.name, status?.trial?.id);
                if (!mountedRef.current) return;
                if (result?.ok && result.legacy && result.character && typeof result._saveVersion === "number"
                    && result.legacy.legacyId === status.legacy.legacyId && result.legacy.stage === status.legacy.stage + 1) {
                    onVersionedCharacter(result.character, result._saveVersion);
                    setStatus({ ...status, trial: null, legacy: result.legacy });
                    if (def) {
                        const chronicleRecord = buildChronicleRecordReceipt(result.chronicleCards, "legacy-awakening", def.name);
                        setMoment({
                            mode: "stage-up",
                            stage: result.legacy.stage,
                            stageName: STAGE_NAMES[result.legacy.stage] ?? "Advanced",
                            legacyName: def.name,
                            badge: def.badge,
                            grantedTitle: result.title ?? null,
                            text: result.completion ?? "Your legacy deepens.",
                            ...(chronicleRecord ? { chronicleRecord } : {}),
                        });
                    } else setTrialNote(result.completion ?? "Your legacy deepens.");
                } else if (result?.reason === "incomplete") {
                    setTrialNote("The trial is not finished yet. Complete the objectives below first.");
                } else if (result?.reason === "stale-trial" || result?.reason === "none") {
                    setTrialNote("This trial changed elsewhere. Review your current objectives.");
                } else {
                    // Keep the attempt ID so retry can recover the full committed save.
                    setTrialNote("Could not confirm the result. Check this trial again to recover it.");
                    return;
                }
            }
            await reload();
        } finally {
            trialPending.current = false;
            if (mountedRef.current) setBusy(false);
        }
    }

    return (
        <div style={{ display: "grid", gap: 12 }}>
            {/* ── Nameplate (handoff badge row) ───────────────────────── */}
            <PlayerNameplate
                name={character.name}
                level={character.level}
                customTitle={character.customTitle}
                customTitleStyle={character.customTitleStyle}
                customTitleIcon={character.customTitleIcon}
                legacyTitle={status.legacy?.titles?.[status.legacy.titles.length - 1] ?? null}
                village={character.village}
            />

            {/* ── Accepted legacy ─────────────────────────────────────── */}
            {status.legacy && !def ? (
                // Sealed player whose definitions fetch is slow or failed: never
                // show the pre-acceptance "Path Is Unwritten" card to someone
                // with a sealed path (final-gate finding) — render the essentials
                // from status alone until the codex loads.
                <div className="card" style={{ padding: 14, border: "1px solid rgba(192,132,252,.35)" }}>
                    <h3 style={{ margin: 0, color: "#d0ad6b", textTransform: "capitalize" }}>
                        {status.legacy.legacyId.replace(/-/g, " ")}
                    </h3>
                    <p style={{ margin: "6px 0 0", fontSize: ".78rem", color: "#cfc9c0" }}>
                        Stage {STAGE_ROMAN[status.legacy.stage] ?? status.legacy.stage} — <b style={{ color: "#f4efe4" }}>{STAGE_NAMES[status.legacy.stage]}</b>
                        {status.legacy.titles.length > 0 && <> · Titles: <b style={{ color: "#f4efe4" }}>{status.legacy.titles.join(", ")}</b></>}
                    </p>
                    <p style={{ margin: "6px 0 0", fontSize: ".72rem", color: "#cfc9c0" }}>
                        {defs === undefined ? "Loading the full codex entry…" : "The full codex entry is unavailable."}
                    </p>
                </div>
            ) : status.legacy && def ? (
                <div className="card" style={{ padding: 0, border: `1px solid ${LEGACY_ACCENT}55`, overflow: "hidden" }}>
                    {/* Hero band — the standing home for the player's permanent identity. */}
                    <div style={{ padding: 14, background: "var(--sj-surface-high)", borderBottom: `1px solid ${LEGACY_ACCENT}2b` }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                            {status.legacy.stage >= 2 && def.badge && (
                                // Aura class lives on a wrapper span, not the <img>:
                                // browsers don't render ::before/::after on replaced elements.
                                <span
                                    className={`legacy-aura-s${Math.min(5, status.legacy.stage)}`}
                                    style={{ width: 62, height: 62, borderRadius: 12, display: "inline-block", flexShrink: 0 }}
                                >
                                    <img
                                        src={achievementBadgeSrc("legacy-" + def.badge)} alt=""
                                        style={{ width: "100%", height: "100%", borderRadius: 12, display: "block" }}
                                        onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "none"; }}
                                    />
                                </span>
                            )}
                            <div style={{ minWidth: 0 }}>
                                <h3 style={{ margin: 0, color: LEGACY_ACCENT, fontSize: "1.18rem", lineHeight: 1.12 }}>{def.name}</h3>
                                <p style={{ margin: "3px 0 0", fontSize: ".74rem", color: "#e4ddd3" }}>
                                    Stage {STAGE_ROMAN[status.legacy.stage] ?? status.legacy.stage} — <b style={{ color: "#f4efe4" }}>{STAGE_NAMES[status.legacy.stage]}</b>
                                </p>
                            </div>
                        </div>
                        {/* Stage track I–V — current lit, future dimmed. */}
                        <div style={{ display: "flex", gap: 5, marginTop: 12 }}>
                            {[1, 2, 3, 4, 5].map((s) => {
                                const reached = s <= (status.legacy?.stage ?? 0);
                                return (
                                    <div key={s} style={{ flex: 1, textAlign: "center" }}>
                                        <div style={{ height: 4, borderRadius: 2, background: reached ? LEGACY_ACCENT : "rgba(148,163,184,.18)", boxShadow: reached ? `0 0 6px -1px ${LEGACY_ACCENT}` : "none" }} />
                                        <span style={{ fontSize: ".58rem", letterSpacing: ".08em", color: reached ? "#e4c587" : "#a99f91" }}>{STAGE_ROMAN[s]}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                    <div style={{ padding: 14 }}>
                    <p style={{ margin: "0 0 6px", fontStyle: "italic", fontSize: ".8rem", color: "#e4ddd3" }}>{def.flavor}</p>
                    {status.legacy.titles.length > 0 && (
                        // Titles as an EARNED ladder (base → Proven → Eternal), the
                        // most recent one filled. Order is grant order (server-appended,
                        // dedup-preserving); we never render un-earned titles, which
                        // would leak the stage ceiling.
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", margin: "0 0 8px" }}>
                            <span style={{ fontSize: ".64rem", color: "#a99f91", textTransform: "uppercase", letterSpacing: ".07em" }}>Titles earned</span>
                            {status.legacy.titles.map((t, i) => {
                                const current = i === status.legacy!.titles.length - 1;
                                return (
                                    <span key={t} style={current
                                        ? { padding: "2px 10px", borderRadius: 999, fontSize: ".72rem", fontWeight: 700, color: "#171514", background: LEGACY_ACCENT }
                                        : { padding: "2px 10px", borderRadius: 999, fontSize: ".72rem", color: "#e4c587", border: `1px solid ${LEGACY_ACCENT}55` }}>
                                        «{t}»
                                    </span>
                                );
                            })}
                        </div>
                    )}
                    <p style={{ margin: "6px 0 0", fontSize: ".72rem", color: "#cfc9c0" }}>
                        Your path is sealed forever. Trials may be retried, but a legacy is never exchanged.
                    </p>
                    {eraAgeName(status.legacy.eraBorn) && (
                        // The world era this legacy was taken up in — pins the
                        // accomplishment to the timeline (server-stamped at accept).
                        <p style={{ margin: "6px 0 0", fontSize: ".72rem", color: "#e4c587" }}>
                            <GameArtIcon kind="scroll" size={15} /> Taken up in <b style={{ color: "#f4efe4" }}>{eraAgeName(status.legacy.eraBorn)}</b>.
                        </p>
                    )}
                    {(() => {
                        // The player's own dated saga — every stage they have actually
                        // reached, when it happened. Pure display of server-stamped
                        // timestamps (no new mechanic); older saves with only
                        // acceptedAt render a single row, a fully-missing one nothing.
                        const saga = stageSaga(status.legacy);
                        if (saga.length === 0) return null;
                        return (
                            <div style={{ marginTop: 10, borderTop: `1px solid ${LEGACY_ACCENT}22`, paddingTop: 8 }}>
                                <div style={{ fontSize: ".64rem", color: "#a99f91", textTransform: "uppercase", letterSpacing: ".07em", marginBottom: 4 }}>Your saga</div>
                                <div style={{ display: "grid", gap: 3 }}>
                                    {saga.map((m) => (
                                        <div key={m.stage} style={{ display: "flex", alignItems: "baseline", gap: 8, fontSize: ".72rem" }}>
                                            <span style={{ width: 22, color: "#e4c587", fontWeight: 700 }}>{STAGE_ROMAN[m.stage]}</span>
                                            <span style={{ flex: 1, color: "#e4ddd3" }}>{STAGE_NAMES[m.stage]}</span>
                                            <span style={{ color: "#a99f91", whiteSpace: "nowrap" }} title={new Date(m.ts).toLocaleString()}>
                                                {new Date(m.ts).toLocaleDateString()} · {agoLabel(m.ts, nowTs)}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        );
                    })()}
                    {(() => {
                        // The Legacy signature (dedicated jutsu slot): revealed from
                        // Stage 2 (Awakened); before that, shown as the road ahead.
                        const sigId = LEGACY_JUTSU_ID_BY_LEGACY.get(status.legacy.legacyId);
                        const sig = sigId ? LEGACY_JUTSU_BY_ID.get(sigId) : undefined;
                        if (!sig) return null;
                        const shape = legacySignatureShape(sig);
                        // NB: tag NAMES only, never percents/rank — rank is owner-only.
                        const effectTags = sig.tags.filter((t) => t.name !== "Move");
                        const hideImg = (e: React.SyntheticEvent<HTMLImageElement>) => {
                            e.currentTarget.style.display = "none";
                            const artwork = e.currentTarget.closest<HTMLElement>(".jutsu-signature-art");
                            if (artwork) artwork.style.display = "none";
                        };
                        return status.legacy.stage >= LEGACY_SIGNATURE_MIN_STAGE ? (
                            <div style={{ marginTop: 8, border: `1px solid ${LEGACY_ACCENT}44`, background: `${LEGACY_ACCENT}0f`, borderRadius: 0, padding: 10, display: "flex", gap: 10 }}>
                                {sig.image && <span className="jutsu-signature-art"><img src={sig.image} alt="" onError={hideImg} /></span>}
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: ".58rem", letterSpacing: ".1em", textTransform: "uppercase", color: LEGACY_ACCENT }}>◆ Signature Technique · separate Legacy slot</div>
                                    <b style={{ fontSize: ".86rem", color: "#f4efe4" }}>{sig.name}</b>
                                    <p style={{ margin: "2px 0 0", fontSize: ".67rem", color: "#cfc9c0" }}>
                                        {shape} · {sig.ap} AP · a separate slot outside your regular loadout · mastery {legacySignatureMasteryLevel(status.legacy.stage)}/50 (rises with your stage)
                                    </p>
                                    {effectTags.length > 0 && (
                                        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 5 }}>
                                            {effectTags.map((t) => (
                                                <span key={t.name} style={{ fontSize: ".62rem", padding: "1px 6px", borderRadius: 4, border: `1px solid ${LEGACY_ACCENT}44`, color: "#e4c587" }}>{t.name}</span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : (
                            <div style={{ marginTop: 8, border: "1px dashed rgba(148,163,184,.32)", borderRadius: 0, padding: 10, display: "flex", gap: 10, opacity: 0.75 }}>
                                {sig.image && <span className="jutsu-signature-art is-sealed"><img src={sig.image} alt="" onError={hideImg} /></span>}
                                <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: ".58rem", letterSpacing: ".1em", textTransform: "uppercase", color: "#cfc9c0" }}><GameArtIcon kind="key" size={14} /> Sealed until the {TRIAL_NAMES.awaken}</div>
                                    <b style={{ fontSize: ".86rem", color: "#e4ddd3" }}>{sig.name}</b>
                                    <p style={{ margin: "2px 0 0", fontSize: ".67rem", color: "#cfc9c0" }}>{shape} · reach Stage II (Awakened) and it becomes available in your separate Legacy slot.</p>
                                </div>
                            </div>
                        );
                    })()}
                    {(() => {
                        // Where the player's trial-giver emissary roams this 6h
                        // window (same deterministic roll the world map uses, on
                        // the server clock so the hint and the map agree).
                        if (!isWanderersEnabled()) return null;
                        const spawn = rollEmissarySpawn(character.name, status.level, status.legacyCategory ?? def.category, currentWandererDayBucket());
                        return spawn ? (
                            <p style={{ margin: "6px 0 0", fontSize: ".72rem", color: "#e4c587" }}>
                                <GameArtIcon kind="mission" size={15} /> {spawn.def.name}, keeper of your path, was last seen in <b>{sectorRegionName(spawn.sector)}</b> (sector {spawn.sector}).
                            </p>
                        ) : null;
                    })()}
                    {status.legacy.stage < 5 && !status.trial && (() => {
                        // The road ahead — names the NEXT trial + stage (both already
                        // player-visible via the CTA, so no rank leak) and flags the
                        // stage that awakens the signature. Hidden mid-trial.
                        const kind = NEXT_TRIAL_BY_STAGE[status.legacy.stage];
                        const nextStage = status.legacy.stage + 1;
                        const unlocksSig = nextStage === LEGACY_SIGNATURE_MIN_STAGE;
                        return (
                            <p style={{ margin: "10px 0 0", fontSize: ".72rem", color: "#e4c587" }}>
                                ↗ Next: the <b>{TRIAL_NAMES[kind]}</b>. Passing it carries you to <b>Stage {STAGE_ROMAN[nextStage]} · {STAGE_NAMES[nextStage]}</b>{unlocksSig ? ", where your signature technique awakens" : ""}.
                            </p>
                        );
                    })()}
                    {status.legacy.stage === 5 && (
                        <p style={{ margin: "10px 0 0", fontSize: ".72rem", color: LEGACY_ACCENT, fontStyle: "italic" }}>
                            ✦ The path is complete. There are no more trials to take.
                        </p>
                    )}
                    </div>
                </div>
            ) : (
                <div className="card" style={{ padding: 14 }}>
                    <h3 style={{ margin: "0 0 6px" }}>Your Path Is Unwritten</h3>
                    {status.minLevelReached ? (
                        <p style={{ margin: 0, fontSize: ".8rem", color: "#e4ddd3" }}>
                            You have come far enough for a Legacy. A <b style={{ color: "#d0ad6b" }}>Wandering Sage</b> watches
                            shinobi like you. Keep playing, and he will find you on the world map.
                            {status.offer && (() => {
                                const msLeft = (status.offer.expiresAt ?? 0) - nowTs;
                                const hours = Math.max(0, Math.floor(msLeft / 3_600_000));
                                const left = hours >= 48 ? `${Math.floor(hours / 24)} days` : hours >= 1 ? `${hours}h` : "less than an hour";
                                return (
                                    <> He is <b>waiting in sector {status.offer.sector}</b> right now.
                                    {msLeft > 0 && <> He will not wait forever. <b style={{ color: "#e6c477" }}>About {left}</b> remains.</>}</>
                                );
                            })()}
                        </p>
                    ) : (
                        <p style={{ margin: 0, fontSize: ".8rem", color: "#e4ddd3" }}>
                            Legacies reveal themselves at level 50. Until then, every battle, mission, and
                            discovery is quietly shaping which paths will open to you.
                        </p>
                    )}
                    {(() => {
                        // The rumor arc, accumulated — the whispers heard at level
                        // milestones stay readable instead of evaporating.
                        const log = rumorLog(character.name);
                        return log.length > 0 ? (
                            <details style={{ marginTop: 8 }}>
                                <summary style={{ cursor: "pointer", fontSize: ".74rem", color: "#e4c587" }}>
                                    Rumors you have heard ({log.length})
                                </summary>
                                {log.map((r) => (
                                    <p key={r.milestone} style={{ margin: "6px 0 0", fontSize: ".73rem", color: "#cfc9c0", fontStyle: "italic" }}>
                                        <b style={{ color: "#a99f91" }}>Lv {r.milestone}:</b> “{r.text}”
                                    </p>
                                ))}
                            </details>
                        ) : null;
                    })()}
                </div>
            )}

            {refreshNeeded && retry}
            {status.legacy && status.legacy.stage < 5 && !canAct && <p role="status">Trial changes are temporarily paused. Your objectives are still visible.</p>}
            {trialNote && <p role="status" aria-live="polite" aria-atomic="true" style={{ fontSize: ".8rem", color: "#e6c477", margin: 0 }}>{trialNote}</p>}
            {/* ── Active trial ────────────────────────────────────────── */}
            {status.trial && (() => {
                const kind = status.trial.kind;
                const accent = TRIAL_ACCENTS[kind] ?? "#d0ad6b";
                const isFinal = kind === "mythic";
                // The emissary serving this legacy's category is the actual
                // trial-giver — attribute the charge to them, not the Sage (the
                // ceremony already does; this closes the one-card-below mismatch).
                const em = emissaryForCategory(status.legacyCategory ?? def?.category);
                return (
                <div className="card" style={{ padding: 14, borderLeft: `3px solid ${accent}`, background: isFinal ? "var(--sj-surface-high)" : undefined }}>
                    {isFinal && (
                        <div style={{ fontSize: ".6rem", letterSpacing: ".12em", textTransform: "uppercase", color: LEGACY_ACCENT, marginBottom: 2 }}>◆ The last trial the path will ever ask</div>
                    )}
                    <h4 style={{ margin: "0 0 4px", color: accent }}>
                        {TRIAL_NAMES[kind] ?? "Legacy Trial"}
                        <span style={{ fontSize: ".7rem", color: "#cfc9c0", marginLeft: 8 }}>attempt {status.trial.attempt}</span>
                    </h4>
                    {em && (
                        // The overseer's face + their read of WHICH climb this is
                        // (STAGE_WITNESS keyed on the trial kind, never on rank).
                        <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "0 0 8px" }}>
                            <img src={`/portraits/${em.slug}.webp`} alt="" style={{ width: 34, height: 34, borderRadius: "50%", flexShrink: 0, objectFit: "contain", border: `1px solid color-mix(in srgb, ${accent} 40%, transparent)` }} onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                            <p style={{ margin: 0, fontSize: ".72rem", color: "#e4ddd3", fontStyle: "italic", lineHeight: 1.4 }}>
                                “{STAGE_WITNESS[kind] ?? "Walk it where the world can see."}” <span style={{ color: "#a99f91", fontStyle: "normal" }}>— {em.name}</span>
                            </p>
                        </div>
                    )}
                    {status.trialIntro && (
                        <p style={{ margin: "0 0 10px", fontSize: ".74rem", fontStyle: "italic", color: "#e4ddd3", lineHeight: 1.45 }}>
                            “{status.trialIntro}” <span style={{ color: "#a99f91" }}>— {em?.name ?? "the Sage"}</span>
                        </p>
                    )}
                    {status.trial.objectives.map((o) => (
                        <div key={o.stat} style={{ marginBottom: 8 }}>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: ".75rem", color: o.done ? "var(--green-300)" : "#e4ddd3" }}>
                                <span>{o.done ? "✓ " : ""}{TRIAL_STAT_LABELS[o.stat] ?? o.stat}</span>
                                <span>{o.progress.toLocaleString()} / {o.delta.toLocaleString()}</span>
                            </div>
                            <div style={{ height: 6, borderRadius: 3, background: "rgba(148,163,184,.15)", overflow: "hidden" }}>
                                <div style={{ height: "100%", width: `${Math.min(100, (o.progress / Math.max(1, o.delta)) * 100)}%`, background: o.done ? "var(--sj-success)" : accent }} />
                            </div>
                            <p style={{ margin: "4px 0 0", fontSize: ".7rem", color: "#cfc9c0" }}>{legacyTrialHint(o.stat)}</p>
                        </div>
                    ))}
                    <button disabled={busy || refreshNeeded || !canAct} onClick={() => void handleTrial("complete")} style={{ width: "100%", marginTop: 4 }}>
                        {status.trial.objectives.every((o) => o.done) ? "Complete the trial" : "Check progress"}
                    </button>
                    {!status.trial.objectives.every((o) => o.done) && (
                        <button
                            disabled={busy || refreshNeeded || !canAct}
                            onClick={() => void handleTrial("reroll")}
                            title={`${em?.name ?? "The Sage"} will set the same trial a different way. Your progress resets. The tasks change, but the trial is just as hard.`}
                            style={{ width: "100%", marginTop: 6, background: "transparent", borderColor: "#a99f91", color: "#cfc9c0", fontSize: ".78rem" }}
                        >
                            Change trial objective (progress resets)
                        </button>
                    )}
                </div>
                );
            })()}
            {!status.trial && status.legacy && status.legacy.stage < 5 && (
                <button disabled={busy || refreshNeeded || !canAct} onClick={() => void handleTrial("start")} style={{ width: "100%" }}>
                    {(() => {
                        // "Trial of Awakening" → "Begin the Trial of Awakening",
                        // but "The Mythic Trial" → "Begin the Mythic Trial" (no
                        // doubled article).
                        const name = TRIAL_NAMES[["", "awaken", "bind", "prove", "mythic"][status.legacy.stage] ?? "awaken"] ?? "Trial";
                        return name.startsWith("The ") ? `Begin ${name.replace(/^The /, "the ")}` : `Begin the ${name}`;
                    })()}
                </button>
            )}
            {status.legacy && status.legacy.stage === 5 && (
                <p style={{ margin: 0, fontSize: ".78rem", color: "#d0ad6b", textAlign: "center", fontStyle: "italic" }}>
                    Stage V, Mythic. Your legacy stands complete in the Hall of Legends.
                </p>
            )}

            {/* ── Strongest paths (vague, rumor-tier) ─────────────────── */}
            {status.strongest.length > 0 && !status.legacy && (
                <div className="card" style={{ padding: 14 }}>
                    <h4 style={{ margin: "0 0 6px" }}>Whispers About Your Path</h4>
                    {status.strongest.map((s) => (
                        <p key={s.category} style={{ margin: "2px 0", fontSize: ".78rem", color: "#e4ddd3", fontStyle: "italic" }}>
                            Your <button
                                type="button"
                                onClick={() => { setCodexCategory(s.category); document.getElementById("legacy-codex")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                                style={{ background: "none", border: "none", padding: 0, font: "inherit", color: "#d0ad6b", cursor: "pointer", textTransform: "capitalize", textDecoration: "underline dotted" }}
                                title="See these legacies in the Codex"
                            >{s.category}</button> path is <b style={{ color: "#d0ad6b" }}>{s.tier}</b>.
                        </p>
                    ))}
                    {status.minLevelReached && (() => {
                        const n = status.eligibleCount;
                        return (
                            <p style={{ margin: "6px 0 0", fontSize: ".72rem", color: "#cfc9c0" }}>
                                {n === 1 ? "One legacy would answer you today." : `${n} legacies would answer you today.`}
                            </p>
                        );
                    })()}
                </div>
            )}

            {/* ── The Legacy Codex — all 100 paths, browsable ─────────── */}
            {defs === null && (
                <button onClick={() => { setDefs(undefined); void loadCodex(); }}>Retry loading the Legacy codex</button>
            )}
            {defs && defs.size > 0 && (
                <div id="legacy-codex" className="card" style={{ padding: 14 }}>
                    <h4 style={{ margin: "0 0 4px" }}>The Legacy Codex</h4>
                    <p style={{ margin: "0 0 8px", fontSize: ".72rem", color: "#a99f91" }}>
                        Every recorded path is listed here as an equal. None is ranked above
                        another. What opens each one is not written down. It depends on how you play. {defs.size} recorded.
                    </p>
                    <input
                        type="search"
                        value={codexQuery}
                        onChange={(e) => setCodexQuery(e.target.value)}
                        placeholder="Search legacies…"
                        aria-label="Search the Legacy Codex"
                        style={{ width: "100%", marginBottom: 10, padding: "7px 10px", borderRadius: 8, border: "1px solid rgba(148,163,184,.28)", background: "rgba(15,23,42,.6)", color: "#f4efe4", fontSize: ".8rem" }}
                    />
                    {(() => {
                        // Category facets — a browse convenience along the gameplay
                        // identity axis; legacies are NEVER faceted or coloured by
                        // rarity for players (rank is owner-only).
                        const cats = [...new Set([...defs.values()].map((d) => d.category))].sort();
                        return (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                                <button type="button" onClick={() => setCodexCategory(null)} style={codexChipStyle(codexCategory === null)}>All</button>
                                {cats.map((c) => (
                                    <button key={c} type="button" onClick={() => setCodexCategory(codexCategory === c ? null : c)} style={{ ...codexChipStyle(codexCategory === c), textTransform: "capitalize" }}>{c}</button>
                                ))}
                            </div>
                        );
                    })()}
                    {(() => {
                        // Sorted by name, filtered by the optional category facet and
                        // the search box across name / category / village / flavor.
                        const q = codexQuery.trim().toLowerCase();
                        const all = [...defs.values()]
                            .filter((d) => !codexCategory || d.category === codexCategory)
                            .filter((d) => !q || `${d.name} ${d.category} ${d.villageAffinity ?? ""} ${d.flavor}`.toLowerCase().includes(q))
                            .sort((a, b) => a.name.localeCompare(b.name));
                        if (all.length === 0) return <p style={{ fontSize: ".76rem", color: "#a99f91" }}>No legacies match{codexQuery ? ` "${codexQuery}"` : ""}{codexCategory ? ` in ${codexCategory}` : ""}.</p>;
                        return (
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 8 }}>
                                {all.map((d) => {
                                    const mine = status.legacy?.legacyId === d.id;
                                    return (
                                        // Display-only: a codex entry names the path and its flavor, and
                                        // never opens to reveal the technique it grants (the mystery rule).
                                        <div key={d.id} style={{ textAlign: "left", width: "100%", border: `1px solid ${mine ? `${LEGACY_ACCENT}66` : "rgba(148,163,184,.18)"}`, background: mine ? `${LEGACY_ACCENT}12` : "rgba(15,23,42,.4)", borderRadius: 10, padding: "9px 10px" }}>
                                            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                                                {d.badge && (
                                                    <img
                                                        src={achievementBadgeSrc("legacy-" + d.badge)} alt=""
                                                        style={{ width: 30, height: 30, borderRadius: 6, flexShrink: 0 }}
                                                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                                                    />
                                                )}
                                                <b style={{ fontSize: ".8rem", color: mine ? LEGACY_ACCENT : "#f4efe4", lineHeight: 1.15 }}>{mine ? "★ " : ""}{d.name}</b>
                                            </div>
                                            <p style={{ margin: "5px 0 0", fontSize: ".7rem", color: "#cfc9c0", textTransform: "capitalize" }}>
                                                {d.category}{d.villageAffinity ? ` · ${d.villageAffinity}` : ""}
                                            </p>
                                            <p style={{ margin: "3px 0 0", fontSize: ".72rem", color: "#cfc9c0", fontStyle: "italic", lineHeight: 1.3 }}>{d.flavor}</p>
                                        </div>
                                    );
                                })}
                            </div>
                        );
                    })()}
                </div>
            )}

            {/* Ceremonial trial-start / stage-up moment (replaces alert()s). */}
            {moment && <LegacyMoment moment={moment} onClose={() => setMoment(null)} />}
        </div>
    );
}
