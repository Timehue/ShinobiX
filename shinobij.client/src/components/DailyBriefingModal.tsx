/*
 * Daily Briefing — a once-per-day "notice board" modal shown to level-5+ players
 * when they return for the day. It:
 *   • collects the server-authoritative login-streak reward (ryo daily, +5 Fate
 *     Shards every 7th claim day, +2 on claim days 2 and 3; the streak counts
 *     claim days and never resets) and shows what was granted,
 *   • presents one server-authored four-horizon Activity Spine,
 *   • reports every active war in the world (village + clan), even ones the
 *     player isn't part of, click-through to the relevant screen,
 *   • preserves collective world context without duplicating the Logbook.
 *
 * Dismiss (✕ / backdrop / "Enter the village") hides the automatic popup until
 * the next UTC day via a localStorage date stamp. The profile card's Daily
 * Briefing button can reopen it at any time for eligible players.
 *
 * Hosted by LeftProfileCard (which already has character + training props) and
 * rendered through a portal to <body>, so it shows full-screen on desktop AND
 * mobile regardless of the host's CSS — without touching App.tsx's line budget.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { GameArtIcon } from "./GameArtIcon";
import type { Character } from "../types/character";
import type { Screen } from "../types/core";
import { currentDateKey } from "../lib/utils";
import { normalizeOnboardingStep } from "../lib/onboarding-step";
import { isFirstContractJournalOpen, subscribeFirstContractJournal } from "../lib/first-contract";
import { firstSessionQuiet } from "../lib/first-session-quiet";
import { getCharacterElements } from "../lib/elements";
import { useSharedNow } from "../lib/use-shared-now";
import { claimDailyLoginOutcome, type DailyLoginResult, type DailyLoginCommitFactory } from "../lib/daily-login-api";
import { fetchAnnouncements, fetchEras, fetchLegacyStatus, useLegacyAvailability, type AnnouncementView, type EraView } from "../lib/legacy";
import { briefingWarPriorities, worldReport } from "../lib/daily-briefing";
import { subscribeLiveCrisisFeed } from "../lib/live-crisis-feed";
import { activeWorldCrises, type ActiveWorldCrisis } from "../lib/world-crisis-herald";
import { dailyLoginRyo, loginShardsForClaimDay, STREAK_EARLY_SHARD_DAYS, STREAK_SHARD_INTERVAL, STREAK_SHARD_REWARD } from "../lib/daily-login-preview";
import briefingBg from "../assets/daily-briefing.webp";
import { Modal } from "./ui/Modal";
import { ActivitySpine } from "./ActivitySpine";

const SEEN_KEY = "dailyBriefing.seen.v1";
// Hold the briefing until level 5. Levels 1–4 are the guided tutorial/onboarding
// flow, and popping the full "notice board" over it on the first login buries the
// tutorial and overwhelms brand-new players. By level 5 onboarding has settled and
// the recommendation engine / daily login reward land as intended.
const MIN_LEVEL = 5;

export function DailyBriefingModal({
    character,
    beginDailyLogin,
    activeTraining,
    activeJutsuTraining,
    navigate,
    storyActive,
}: {
    character: Character;
    activeTraining?: { endsAt: number } | null;
    activeJutsuTraining?: { endsAt: number } | null;
    beginDailyLogin: DailyLoginCommitFactory;
    navigate: (s: Screen) => void;
    storyActive: boolean;
}) {
    const now = useSharedNow(); // ticks once a second so the training countdowns stay live
    const legacyAvailable = useLegacyAvailability();
    const today = currentDateKey();
    const [dismissed, setDismissed] = useState(() => {
        try { return localStorage.getItem(SEEN_KEY) === today; } catch { return false; }
    });
    const openerRef = useRef<HTMLElement | null>(null);
    useEffect(() => {
        const reopen = (event: Event) => {
            const opener = (event as CustomEvent<HTMLElement>).detail;
            openerRef.current = opener instanceof HTMLElement ? opener : null;
            setDismissed(false);
        };
        window.addEventListener("shinobix:open-daily-briefing", reopen);
        return () => window.removeEventListener("shinobix:open-daily-briefing", reopen);
    }, []);
    // Held back through the first awakening handoff too: finishing the Academy
    // should lead straight to the Awakening Stone, not another full-screen
    // notice board. The daily reward remains available once the player owns an
    // element, so delaying this presentation does not discard it.
    const tutorialDone = normalizeOnboardingStep(character.onboardingStep) === "done";
    // getCharacterElements, not `elements` alone: an older save carries its one
    // element in the legacy `element` field and must not lose the briefing.
    const hasAwakenedFirstElement = getCharacterElements(character).length > 0;
    // A fresh graduate's first field-journal step comes first (capped at 30 min).
    const quiet = firstSessionQuiet(character, now);
    const journalOpen = useSyncExternalStore(subscribeFirstContractJournal, isFirstContractJournalOpen, () => false);
    const shouldShow = character.level >= MIN_LEVEL && !dismissed && tutorialDone && hasAwakenedFirstElement && !quiet && !storyActive && !journalOpen;

    // The login reward is collected by an explicit Claim button (not auto-granted).
    // `claim` holds the server result once collected this session; the save's
    // lastLoginRewardDate tells us if it was already collected earlier today.
    const [claim, setClaim] = useState<DailyLoginResult | null>(null);
    const [claiming, setClaiming] = useState(false);
    // A failed claim says so beside the button instead of silently re-arming it.
    const [claimFailed, setClaimFailed] = useState(false);
    const claimingRef = useRef(false);
    const aliveRef = useRef(false);
    useEffect(() => {
        aliveRef.current = true;
        return () => { aliveRef.current = false; };
    }, []);

    // World news is a shared live-service feed, not a Legacy-only surface.
    const [worldNews, setWorldNews] = useState<AnnouncementView[]>([]);
    // Era V server-effort strip: world events live or die on ambient
    // visibility (depth-audit finding) — one line of collective progress.
    const [activeEra, setActiveEra] = useState<EraView | null>(null);
    useEffect(() => {
        if (!shouldShow) return;
        let alive = true;
        void fetchAnnouncements(15).then((r) => {
            if (!alive || !r) return;
            setWorldNews(r.announcements.filter((a) => a.importance === "high" || a.importance === "mythic").slice(0, 4));
        });
        if (legacyAvailable) void fetchEras().then((r) => {
            if (!alive || !r) return;
            setActiveEra(r.eras.find((e) => e.status === "milestone_active" && e.milestones.length > 0) ?? null);
        });
        return () => { alive = false; };
    }, [shouldShow, legacyAvailable]);

    // Active world crises. The one-time popup (LiveServiceNotice) points here,
    // so this lists them for as long as they run.
    const [crises, setCrises] = useState<ActiveWorldCrisis[]>([]);
    useEffect(() => {
        if (!shouldShow) return;
        return subscribeLiveCrisisFeed((frame) => setCrises(activeWorldCrises(frame.crisis, frame.reckoning)));
    }, [shouldShow]);

    // Pre-50 rumor: a map-avoider might never open the world map, so the Legacy
    // discovery arc would never reach them. Surface the next unheard milestone
    // here too — the SEEN_KEY dedupes with the world-map whisper, so a player
    // never hears the same beat twice across surfaces.
    const [rumor, setRumor] = useState<{ milestone: number; text: string } | null>(null);
    useEffect(() => {
        if (!shouldShow || !legacyAvailable) return;
        if (character.legacy) return;
        let alive = true;
        // Other menus mount the briefing host too. Load the story lines only
        // while an eligible briefing is visible.
        void import("../lib/legacy-rumors").then(async stories => {
            if (!alive) return;
            const milestone = stories.nextUnseenRumorMilestone(character.level, character.name);
            if (milestone == null) return;
            const status = await fetchLegacyStatus(character.name);
            if (!alive || !status || status.legacy) return;
            const top = status.strongest?.[0];
            const category = stories.rememberedRumorCategory(character.name, top?.category);
            const text = stories.rumorForCategory(category, milestone, { playerName: character.name, tier: top?.tier });
            setRumor({ milestone, text });
            stories.markLevelRumorSeen(character.name, milestone);
            stories.recordRumorHeard(character.name, milestone, text);
        }).catch(() => { /* The rest of the briefing remains usable offline. */ });
        return () => { alive = false; };
    }, [shouldShow, legacyAvailable, character.level, character.name, character.legacy]);

    if (!shouldShow) return null;

    const alreadyClaimedToday = character.lastLoginRewardDate === today;

    const claimReward = () => {
        if (claimingRef.current || claim || alreadyClaimedToday) return;
        claimingRef.current = true;
        setClaiming(true);
        setClaimFailed(false);
        void claimDailyLoginOutcome(character.name, beginDailyLogin, () => aliveRef.current).then((outcome) => {
            if (!aliveRef.current) return;
            setClaiming(false);
            if (outcome.status !== "claimed") {
                claimingRef.current = false; // let the player retry
                setClaimFailed(outcome.status === "failed");
                return;
            }
            setClaim(outcome.result);
        });
    };

    // Only burn the day's SEEN_KEY once the login reward is actually settled.
    // Marking it seen on any close meant a player who dismissed the briefing
    // before hitting Claim never got another chance that day — and a missed day
    // is a lost claim day (the day's ryo, and one step toward the shard bonus).
    // An unclaimed close now dismisses for THIS session only, so the briefing
    // (and the claim) comes back on the next load.
    const rewardSettled = alreadyClaimedToday || Boolean(claim);
    const close = () => {
        if (rewardSettled) {
            try { localStorage.setItem(SEEN_KEY, today); } catch { /* ignore */ }
        }
        setDismissed(true);
        window.dispatchEvent(new CustomEvent("shinobix:daily-briefing-closed"));
    };
    const go = (screen: Screen) => { close(); navigate(screen); };

    const previewRyo = dailyLoginRyo(character.level);
    const streak = claim?.streak ?? character.loginStreak ?? 0;
    const shardCountdown = claim
        ? claim.daysUntilShardBonus
        : (STREAK_SHARD_INTERVAL - (streak % STREAK_SHARD_INTERVAL)) % STREAK_SHARD_INTERVAL;
    // Before today's claim this is today's claim day; after it, the next one.
    const nextClaimShards = loginShardsForClaimDay(streak + 1);

    const { featured: wars, remaining: otherWars } = briefingWarPriorities(worldReport(now), character.village, character.clan ?? "");

    return (
        <Modal open={shouldShow} onClose={close} bare ariaLabel="Daily Briefing" size="lg" className="daily-briefing-modal-shell" returnFocusRef={openerRef}>
            <div
                className="daily-briefing-card"
                style={{ backgroundImage: `linear-gradient(180deg, rgba(8,12,24,0.42), rgba(8,12,24,0.86) 46%, rgba(8,12,24,0.95)), url(${briefingBg})` }}
            >
                <div className="daily-briefing-header">
                    <div className="daily-briefing-titles">
                        <h2>Daily Briefing</h2>
                        <p>Welcome back, {character.name} · Lv {character.level} {character.rankTitle}</p>
                    </div>
                    <button className="daily-briefing-close" aria-label="Close briefing" onClick={close}>✕</button>
                </div>

                <div className="daily-briefing-body">
                            {/* ── Login reward ──────────────────────────────── */}
                            <div className="db-reward">
                                <div className="db-reward-main">
                                    {claim && (claim.granted.ryo || claim.granted.fateShards) ? (
                                        <>
                                            <span className="db-reward-amt"><GameArtIcon kind="ryo" size={17} /> +{claim.granted.ryo.toLocaleString()} ryo</span>
                                            {claim.granted.fateShards > 0 && (
                                                <span className="db-reward-shards">+{claim.granted.fateShards} Fate Shards!</span>
                                            )}
                                            <span className="db-reward-sub">Daily login reward collected</span>
                                        </>
                                    ) : claim || alreadyClaimedToday ? (
                                        <span className="db-reward-sub">✓ Today's login reward already collected</span>
                                    ) : (
                                        <>
                                            <button type="button" className="db-claim-btn" onClick={claimReward} disabled={claiming}>
                                                {claiming ? "Claiming…" : <><GameArtIcon kind="ryo" size={17} /> Claim +{previewRyo.toLocaleString()} ryo</>}
                                            </button>
                                            {claimFailed && !claiming && (
                                                <span className="db-reward-sub" role="status" style={{ flexBasis: "100%", color: "var(--red-300)" }}>
                                                    The reward could not be collected just now. Nothing was lost, and you can try again in a moment.
                                                </span>
                                            )}
                                        </>
                                    )}
                                </div>
                                <div className="db-streak">
                                    <span className="db-streak-flame"><GameArtIcon kind="elementFire" size={17} /> {streak > 0 ? `${streak}-day streak` : "Start your streak"}</span>
                                    <span className="db-streak-next">
                                        {claim && shardCountdown === 0
                                            ? `+${STREAK_SHARD_REWARD} Fate Shards today!`
                                            : (claim || alreadyClaimedToday)
                                                ? STREAK_EARLY_SHARD_DAYS.includes(streak + 1)
                                                    ? `+${nextClaimShards} Fate Shards on your next claim`
                                                    : `${shardCountdown} claim day${shardCountdown === 1 ? "" : "s"} to ${STREAK_SHARD_REWARD} Fate Shards`
                                                : nextClaimShards > 0
                                                    ? `Claim for +${nextClaimShards} Fate Shards`
                                                    : "Claim to extend your streak"}
                                    </span>
                                </div>
                            </div>

                            <ActivitySpine character={character} onNavigate={go} trainingState={JSON.stringify([activeTraining?.endsAt, !!activeTraining && now >= activeTraining.endsAt, activeJutsuTraining?.endsAt, !!activeJutsuTraining && now >= activeJutsuTraining.endsAt])} />

                            {/* ── World crisis (announced once by popup, kept here) ── */}
                            {crises.length > 0 && (
                                <section className="db-section">
                                    <h3>World crisis</h3>
                                    <ul className="db-wars">
                                        {crises.map((entry) => (
                                            <li key={entry.runId}>
                                                <button
                                                    type="button" className="db-war"
                                                    onClick={() => {
                                                        try { window.sessionStorage?.setItem("hall.initialTab", "news"); } catch { /* best-effort */ }
                                                        go("hallOfLegends");
                                                    }}
                                                >
                                                    <span className="db-war-tag db-war-village">Lv {entry.level}</span>
                                                    <span className="db-war-vs">{entry.title}</span>
                                                    <span className="db-war-note">Awakened by {entry.awakenedBy}. {entry.summary}</span>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            )}

                            {/* ── Era effort strip (server-wide progress at a glance) ── */}
                            {legacyAvailable && activeEra && (() => {
                                const total = activeEra.milestones.reduce((s, m) => s + m.required, 0);
                                const done = activeEra.milestones.reduce((s, m) => s + Math.min(m.current, m.required), 0);
                                const pct = Math.min(100, Math.round((done / Math.max(1, total)) * 100));
                                const nextUp = activeEra.milestones.find((m) => !m.done);
                                return (
                                    <section className="db-section">
                                        <h3>{activeEra.name}</h3>
                                        <button
                                            type="button" className="db-war"
                                            onClick={() => {
                                                try { window.sessionStorage?.setItem("hall.initialTab", "eras"); } catch { /* best-effort */ }
                                                go("hallOfLegends");
                                            }}
                                        >
                                            <span className="db-war-tag db-war-clan">{pct}%</span>
                                            <span className="db-war-vs">Progress toward the next age</span>
                                            <span className="db-war-note">
                                                {nextUp
                                                    ? `${nextUp.label}: ${nextUp.current.toLocaleString()} / ${nextUp.required.toLocaleString()}`
                                                    : "All milestones are complete. Waiting for the final trigger."}
                                            </span>
                                        </button>
                                    </section>
                                );
                            })()}

                            {/* ── World news (shared high/mythic moments) ── */}
                            {worldNews.length > 0 && (
                                <section className="db-section">
                                    <h3>World news</h3>
                                    <ul className="db-wars">
                                        {worldNews.map((n) => (
                                            <li key={n.id}>
                                                <button
                                                    type="button" className="db-war"
                                                    onClick={() => {
                                                        // Land on the News tab, not the Ranked table
                                                        // (one-shot hint read by HallOfLegends).
                                                        try { window.sessionStorage?.setItem("hall.initialTab", "news"); } catch { /* best-effort */ }
                                                        go("hallOfLegends");
                                                    }}
                                                >
                                                    <span className={`db-war-tag db-war-${n.importance === "mythic" ? "clan" : "village"}`}>
                                                        {n.importance === "mythic" ? "Mythic" : "News"}
                                                    </span>
                                                    <span className="db-war-vs">{n.title}</span>
                                                    <span className="db-war-note">{n.message.length > 90 ? `${n.message.slice(0, 90).replace(/\s+\S*$/, "")}…` : n.message}</span>
                                                </button>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            )}

                            {/* ── Legacy rumor (pre-50 discovery arc, map-avoider safety) ── */}
                            {legacyAvailable && rumor && (
                                <section className="db-section">
                                    <h3>A whisper on the wind</h3>
                                    <p style={{ margin: 0, fontSize: ".84rem", color: "var(--sj-gold-bright)", fontStyle: "italic", lineHeight: 1.5 }}>
                                        “{rumor.text}”
                                    </p>
                                    <p style={{ margin: "5px 0 0", fontSize: ".72rem", color: "var(--sj-text-secondary)" }}>
                                        Reach level 50 and one of these paths may open to you.
                                    </p>
                                </section>
                            )}

                            {/* ── World report ──────────────────────────────── */}
                            <section className="db-section">
                                <h3>World report</h3>
                                {wars.length ? (
                                    <>
                                        <ul className="db-wars">
                                            {wars.map((w) => (
                                                <li key={w.id}>
                                                    <button type="button" className="db-war" onClick={() => go(w.kind === "clan" ? "clan" : "villageWar")}>
                                                        <span className={`db-war-tag db-war-${w.kind}`}>{w.kind === "clan" ? "Clan War" : "Village War"}</span>
                                                        <span className="db-war-vs">{w.left} <em>vs</em> {w.right}</span>
                                                        {w.note && <span className="db-war-note">{w.note}</span>}
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                        {otherWars > 0 && <p className="db-empty">{otherWars} more active conflict{otherWars === 1 ? "" : "s"} in the world.</p>}
                                    </>
                                ) : (
                                    <p className="db-empty">No wars are being fought right now.</p>
                                )}
                            </section>
                </div>

                <div className="daily-briefing-footer">
                    <button type="button" className="db-dismiss" onClick={close}>Enter the village →</button>
                </div>
            </div>
        </Modal>
    );
}
