import { AvatarBannerFrame } from "./AvatarBannerFrame";
import { SmallPortrait } from "./SmallPortrait";
import { useSharedNow } from "../lib/use-shared-now";
import { exploreActionsToday, resourceAttemptsToday, DAILY_RESOURCE_ATTEMPT_LIMIT, DAILY_SECTOR_EXPLORE_LIMIT, RESOURCE_ACTIVITIES, RESOURCE_ACTIVITY_INFO } from '../../../shared/resource-gathering';
import { petTrainingOptions } from "../data/pet-config";
import { getActiveAuraSphereBonuses } from "../lib/aura-sphere";
import { dailyMissionsCompleted, dailyHuntsCompleted, dailyHuntCap } from "../lib/character-progress";
/*
 * Desktop left-rail profile card — avatar + name/rank + HP/Chakra/Stamina
 * + core currencies + daily caps + XP bar + in-flight timers.
 *
 * The visual body lives in ProfileCardBody (exported below) so it can be
 * reused verbatim by the mobile "You" sheet (MobileProfileSheet) — desktop
 * CSS-hides the .left-profile-card rail, so mobile players get the same card
 * via that sheet. LeftProfileCard is just the desktop host: the <aside> shell
 * plus the three self-gating login modals, which must NOT be double-mounted in
 * the mobile sheet.
 *
 * ProfileCardBody subscribes to the shared "now" ticker (useSharedNow) so the
 * timer rows update every second without local intervals. Most game-state
 * helpers arrive via "../App" re-exports.
 *
 * Pure leaves — props give them character + sector + active training; they
 * only read them, never mutate closure state.
 *
 * Extracted from App.tsx.
 */

import { memo, type ReactNode } from "react";
import { serverNow } from "../lib/server-clock";
import { useBlackMarketUsage, utcDay, BLACK_MARKET_DAILY_CAP } from "../lib/black-market";
import { formatCompact, formatExact } from "../lib/format-number";

import { levelProgress } from "../lib/character-progress";
import { useOwnAvatar } from "../lib/own-avatar";
import { useLiveVitals } from "../lib/idle-vitals-store";
import { useCatacombsRunHealth } from "../lib/catacombs-run-health";
import type { Character } from "../types/character";
import type { DailyLoginCommitFactory } from "../lib/daily-login-api";
import type { Biome, Screen } from "../types/core";
import type { ActiveTraining, ActiveJutsuTraining } from "../types/combat";
import { DAILY_MISSION_LIMIT, MAX_LEVEL } from "../constants/game";
import { formatPetTimer } from "../lib/utils";
import { petDisplayName } from "../lib/pet";
import { GameIcon, ShinobiCurrencyIcon } from "./icons/GameIcon";
import { GameArtIcon } from "./GameArtIcon";
import type { ShinobiCurrencyIconName } from "./icons/GameIcon";
import { DailyBriefingModal } from "./DailyBriefingModal";
import { RankUpCelebration } from "./RankUpCelebration";
import { PatchNotesModal } from "./PatchNotesModal";
import { RankBadge } from "./RankBadge";
import { NextGoalPin } from "./NextGoalPin";
import { openPetExpedition } from "../lib/pet-expedition-navigation";
import { isCoastSector } from "../../../shared/world-maps";
import { SectorSkyForecast } from "./SectorSkyForecast";
import { normalizeOnboardingStep } from "../lib/onboarding-step";
import { getCharacterElements } from "../lib/elements";

// The shared prop shape for the card body + its desktop host. Both read the
// same slice of App state; keeping one type keeps the two call-sites in sync.
type ProfileCardProps = {
    character: Character;
    updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>;
    currentSector: number;
    currentBiome: Biome;
    setScreen: (s: Screen) => void;
    /** The screen on show, so the Next Goal strip hides a "Go" to where the player already is. */
    currentScreen?: Screen;
    activeTraining: ActiveTraining | null;
    activeJutsuTraining: ActiveJutsuTraining | null;
    onOpenDailyBriefing?: (opener: HTMLButtonElement) => void;
};

// Wrapped in React.memo so the every-second useSharedNow re-render is the
// ONLY scheduled refresh — parent (App) state churn no longer triggers a
// repaint of the left rail when the props are referentially unchanged.
// `character`, `activeTraining`, `activeJutsuTraining` are all replaced
// immutably from App so the shallow prop compare still catches real
// changes (hp swap, training start/end, sector hop, etc).
export const LeftProfileCard = memo(function LeftProfileCard({
    character,
    updateCharacter,
    beginDailyLogin,
    currentSector,
    currentBiome,
    setScreen,
    currentScreen,
    activeTraining,
    activeJutsuTraining,
    storyActive,
    mobileShell = false,
}: ProfileCardProps & { beginDailyLogin: DailyLoginCommitFactory; storyActive: boolean; mobileShell?: boolean }) {
    return (
        <aside className="left-profile-card" aria-label="Player status">
            {/* Daily Briefing — once-per-day login notice board. Self-gating
                (level 5+, once per UTC day) and portal-rendered to <body>, so it
                appears full-screen on desktop AND mobile even though this host
                card is CSS-hidden on mobile. */}
            <DailyBriefingModal
                key={character.name.trim().toLowerCase()}
                character={character}
                beginDailyLogin={beginDailyLogin}
                activeTraining={activeTraining}
                activeJutsuTraining={activeJutsuTraining}
                navigate={setScreen}
                storyActive={storyActive}
            />
            {/* Global progression overlays — both portal to <body>, so they show
                full-screen on desktop AND mobile even though this host card is
                CSS-hidden on mobile. Hosted here (not App.tsx) to stay within the
                App.tsx line budget, same pattern as DailyBriefingModal above. */}
            <RankUpCelebration character={character} />
            <PatchNotesModal character={character} storyActive={storyActive} />
            {/* The phone's You sheet mounts its own live body when opened. */}
            {!mobileShell && <ProfileCardBody
                character={character}
                updateCharacter={updateCharacter}
                currentSector={currentSector}
                currentBiome={currentBiome}
                setScreen={setScreen}
                currentScreen={currentScreen}
                activeTraining={activeTraining}
                activeJutsuTraining={activeJutsuTraining}
            />}
        </aside>
    );
});

function ProfileVital({ label, value, max }: { label: "HP" | "Chakra" | "Stamina"; value: number; max: number }) {
    const percent = Math.min(100, Math.max(0, value / Math.max(1, max) * 100));
    return (
        <div className="left-profile-stat" data-vital={label} title={`${label} ${formatExact(value)}/${formatExact(max)}`}>
            <span>{label} </span><strong>{value}/{max}</strong>
            <i aria-hidden="true" style={{ width: `${percent}%` }} />
        </div>
    );
}

// The card's visual body — avatar/name/rank/vitals/core currencies/daily-caps/XP/
// timers. Shared verbatim between the desktop left rail (LeftProfileCard) and
// the mobile "You" sheet (MobileProfileSheet). Deliberately holds NO self-
// gating modals (those live on the desktop host) so mounting it inside the
// mobile sheet never double-fires the daily briefing / rank-up / patch notes.
// Memo'd + owns the useSharedNow tick so the timer rows refresh once a second.
export const ProfileCardBody = memo(function ProfileCardBody({
    character: committedCharacter,
    currentSector,
    currentBiome,
    setScreen,
    currentScreen,
    activeTraining,
    activeJutsuTraining,
    onOpenDailyBriefing = (opener) => window.dispatchEvent(new CustomEvent("shinobix:open-daily-briefing", { detail: opener })),
}: ProfileCardProps) {
    useSharedNow(); // sync to global timer so mobile timers match desktop
    // Idle regen ticks reach the vitals rows here, without re-rendering App (lib/idle-vitals-store).
    const character = useLiveVitals(committedCharacter);
    // In a Catacombs run the card shows the health the run carries, as the run's own readout does.
    const shownHp = useCatacombsRunHealth() ?? character.hp;
    // Falls back to the name-keyed shared image when the character field hasn't
    // hydrated yet, so the rail never shows initials to a player who has a
    // portrait everyone else can see (lib/own-avatar.ts).
    const avatarSrc = useOwnAvatar(character);
    const now = serverNow();
    const fieldActions = exploreActionsToday(character, now);
    const trainingReady = activeTraining !== null && now >= activeTraining.endsAt;
    const jutsuTrainingReady = activeJutsuTraining !== null && now >= activeJutsuTraining.endsAt;
    // Today's Broker crates at the Sunscar Festival; null until the count loads.
    const sealedCrates = useBlackMarketUsage(character.name, utcDay(now));

    return (
        <>
            <div className="left-profile-avatar-wrap">
                <AvatarBannerFrame id={character.avatarBanner}>
                    <button
                        className={`left-profile-avatar ${getActiveAuraSphereBonuses(character).avatarAura ? "aura-sphere-avatar" : ""}`}
                        onClick={() => setScreen("profile")}
                        aria-label="View character profile"
                        title="View character profile"
                    >
                        <SmallPortrait src={avatarSrc} name={character.accountName || character.name} loading="eager"
                            alt={`Character avatar for ${character.accountName || character.name}`} />
                    </button>
                </AvatarBannerFrame>
            </div>

            <div className="left-profile-name">{(character.accountName || character.name)}</div>
            <div className="left-profile-rank">{character.rankTitle}</div>
            {((character.rankedWins ?? 0) + (character.rankedLosses ?? 0)) > 0 && (
                <div className="left-profile-rank" style={{ marginTop: 2 }}>
                    <RankBadge rating={character.rankedRating ?? 1000} showRating size="xs" />
                </div>
            )}
            <ProfileVital label="HP" value={shownHp} max={character.maxHp} />
            <ProfileVital label="Chakra" value={character.chakra} max={character.maxChakra} />
            <ProfileVital label="Stamina" value={character.stamina} max={character.maxStamina} />
            <div className="left-profile-stat">Sector <strong>{currentSector}</strong></div>
            {!isCoastSector(currentSector) && <div className="left-profile-stat">Weather <strong><SectorSkyForecast sector={currentSector} biome={currentBiome} variant="name" /></strong></div>}

            {/* Core currencies — bloodline materials live on the character page. */}
            <div className="left-currencies">
                {([
                    { icon: "ryo",     label: "Ryo",          value: character.ryo },
                    { icon: "medal",   label: "Honor Seals",  value: character.honorSeals,  valueColor: "var(--gold)" },
                    { icon: "shard",   label: "Fate Shards",  value: character.fateShards,  valueColor: "#ce93d8" },
                ] as { icon: ShinobiCurrencyIconName; label: string; value: number; valueColor?: string }[]).map((c) => (
                    <div className="left-currency-row" key={c.label}>
                        <span className="left-currency-icon">
                            <ShinobiCurrencyIcon name={c.icon} size={19} />
                        </span>
                        <span className="left-currency-label">{c.label}</span>
                        <span className="left-currency-value" title={formatExact(c.value)} style={c.valueColor ? { color: c.valueColor } : undefined}>{formatCompact(c.value)}</span>
                    </div>
                ))}
            </div>

            {/* Daily caps */}
            <div className="left-daily-caps">
                <div className="left-caps-grid">
                    <div className="left-caps-cell left-caps-field" title={`${DAILY_SECTOR_EXPLORE_LIMIT} explores per UTC day`}>
                        <span className="left-caps-label"><GameIcon name="map" size={13} style={{ verticalAlign: "-2px", marginRight: 3, color: "var(--gold-400)" }} />Explores</span>
                        <span className="left-caps-value" style={{ color: fieldActions >= DAILY_SECTOR_EXPLORE_LIMIT ? "var(--danger)" : "var(--gold-400)" }}>{fieldActions}/{DAILY_SECTOR_EXPLORE_LIMIT}</span>
                    </div>
                    <div className="left-caps-cell">
                        <span className="left-caps-label"><GameIcon name="scroll" size={13} style={{ verticalAlign: "-2px", marginRight: 3, color: "var(--gold-400)" }} />Missions</span>
                        <span className="left-caps-value" style={{ color: dailyMissionsCompleted(character) >= DAILY_MISSION_LIMIT ? "var(--danger)" : "var(--gold-400)" }}>{dailyMissionsCompleted(character)}/{DAILY_MISSION_LIMIT}</span>
                    </div>
                    {RESOURCE_ACTIVITIES.map(activity => {
                        const used = resourceAttemptsToday(character, activity, now);
                        return <div key={activity} className="left-caps-cell" title={`${DAILY_RESOURCE_ATTEMPT_LIMIT} ${activity} attempts per UTC day`}>
                            <span className="left-caps-label"><GameArtIcon kind={activity} size={13} />{RESOURCE_ACTIVITY_INFO[activity].skill}</span>
                            <span className="left-caps-value" style={{ color: used >= DAILY_RESOURCE_ATTEMPT_LIMIT ? "var(--danger)" : "var(--gold-400)" }}>{used}/{DAILY_RESOURCE_ATTEMPT_LIMIT}</span>
                        </div>;
                    })}
                    <div className="left-caps-cell">
                        <span className="left-caps-label"><GameIcon name="target" size={13} style={{ verticalAlign: "-2px", marginRight: 3, color: "var(--gold-400)" }} />Hunts</span>
                        <span className="left-caps-value" style={{ color: dailyHuntsCompleted(character) >= dailyHuntCap(character) ? "var(--danger)" : "var(--gold-400)" }}>{dailyHuntsCompleted(character)}/{dailyHuntCap(character)}</span>
                    </div>
                    <div className="left-caps-cell">
                        <span className="left-caps-label"><GameIcon name="clock" size={13} style={{ verticalAlign: "-2px", marginRight: 3, color: "var(--text-dim)" }} />Reset In</span>
                        <span className="left-caps-value" style={{ color: "var(--text-dim)" }}>{(() => { const date = new Date(now); const ms = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)).getTime() - now; const h = Math.floor(ms / 3600000); const m = Math.floor((ms % 3600000) / 60000); const s = Math.floor((ms % 60000) / 1000); return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`; })()}</span>
                    </div>
                    <div className="left-caps-cell" title="Sealed crates bought from the Broker at the Sunscar Festival today">
                        <span className="left-caps-label"><GameIcon name="gift" size={13} style={{ verticalAlign: "-2px", marginRight: 3, color: "var(--sj-gold-bright)" }} />Sealed Crates</span>
                        <span className="left-caps-value" style={{ color: (sealedCrates ?? 0) >= BLACK_MARKET_DAILY_CAP ? "var(--danger)" : "var(--sj-gold-bright)" }}>{sealedCrates ?? "–"}/{BLACK_MARKET_DAILY_CAP}</span>
                    </div>
                </div>
            </div>

            {/* Level progress bar — earned stat points toward the next level
                (XP is retired; levels derive from training + daily growth). */}
            <div className="left-xp-section">
                {character.level >= MAX_LEVEL ? (
                    <div className="left-xp-label">Lv {character.level} (MAX)</div>
                ) : (() => {
                    const progress = levelProgress(character);
                    return (
                        <>
                            <div
                                className="left-xp-label"
                                title={progress.heldBy
                                    ? `Level ${character.level + 1} is held until you pass the ${progress.heldBy}. Points you earn now are banked.`
                                    : "Stat points earned toward your next level from training, daily missions, PvE wins, and PvP wins."}
                            >
                                Lv {character.level} &nbsp;·&nbsp; {progress.label}
                            </div>
                            <div className="left-xp-bar-track">
                                <div className="left-xp-bar-fill" style={{ width: `${progress.percent}%` }} />
                            </div>
                            {progress.heldBy && (
                                <div className="left-xp-held">Held for the {progress.heldBy}</div>
                            )}
                        </>
                    );
                })()}
            </div>
            {character.level >= 5 && normalizeOnboardingStep(character.onboardingStep) === "done" && getCharacterElements(character).length > 0 && (
                <button
                    type="button"
                    className="left-daily-briefing-button"
                    aria-haspopup="dialog"
                    onClick={(event) => {
                        event.currentTarget.focus();
                        onOpenDailyBriefing(event.currentTarget);
                    }}
                >
                    Daily Briefing
                </button>
            )}

            {/* "What's next" breadcrumb, tucked under the XP bar (desktop rail).
                The full hub-top banner is CSS-hidden on desktop so this is the only
                copy there; mobile (no left rail) still gets the hub-top banner. */}
            <NextGoalPin character={character} navigate={setScreen} currentScreen={currentScreen} compact />

            {/* Active training timers */}
            {(activeTraining ||
              activeJutsuTraining ||
              (character.pets ?? []).some(
                  (p) => Boolean(p.training || p.expedition)
              )) && (
                <div className="left-active-timers">
                    {activeTraining && (
                        <div className="left-timer-bar">
                            <div className="left-timer-row">
                                <span className="left-timer-icon"><GameIcon name="dumbbell" size={13} style={{ display: "block", color: "var(--red-400)" }} /></span>
                                <span className="left-timer-label">{activeTraining.label}</span>
                                <span
                                    className="left-timer-value"
                                    style={trainingReady ? { color: "var(--green-400)" } : undefined}
                                >
                                    {trainingReady
                                        ? "Ready"
                                        : formatPetTimer(activeTraining.endsAt - now)}
                                </span>
                            </div>
                        </div>
                    )}
                    {activeJutsuTraining && (
                        <div className="left-timer-bar">
                            <div className="left-timer-row">
                                <span className="left-timer-icon"><GameIcon name="chakra" size={13} style={{ display: "block", color: "var(--sj-gold-bright)" }} /></span>
                                <span className="left-timer-label">{activeJutsuTraining.label}</span>
                                <span
                                    className="left-timer-value"
                                    style={jutsuTrainingReady ? { color: "var(--green-400)" } : undefined}
                                >
                                    {jutsuTrainingReady
                                        ? "Ready"
                                        : formatPetTimer(activeJutsuTraining.endsAt - now)}
                                </span>
                            </div>
                        </div>
                    )}
                    {(character.pets ?? []).map((pet) => {
                        const rows: ReactNode[] = [];
                        if (pet.training) {
                            const petTrainingReady = now >= pet.training.endsAt;
                            const label = petTrainingOptions.find((o) => o.type === pet.training!.type)?.label ?? pet.training.type;
                            rows.push(
                                <div key={`pt-${pet.id}`} className="left-timer-bar">
                                    <div className="left-timer-row">
                                        <span className="left-timer-icon"><GameIcon name="paw" size={13} style={{ display: "block", color: "var(--green-300)" }} /></span>
                                        <span className="left-timer-label">{petDisplayName(pet)} · {label}</span>
                                        <span
                                            className="left-timer-value"
                                            style={petTrainingReady ? { color: "var(--green-400)" } : undefined}
                                        >
                                            {petTrainingReady ? "Ready" : formatPetTimer(pet.training.endsAt - now)}
                                        </span>
                                    </div>
                                </div>,
                            );
                        }
                        if (pet.expedition && now < pet.expedition.endsAt) {
                            rows.push(
                                <div key={`pe-${pet.id}`} className="left-timer-bar">
                                    <button type="button" className="left-timer-row left-timer-link" onClick={() => openPetExpedition(pet.id, setScreen)} title="Open this expedition">
                                        <span className="left-timer-icon"><GameIcon name="map" size={13} style={{ display: "block", color: "var(--blue-300)" }} /></span>
                                        <span className="left-timer-label">{petDisplayName(pet)} · Expedition</span>
                                        <span className="left-timer-value">{formatPetTimer(pet.expedition.endsAt - now)}</span>
                                    </button>
                                </div>,
                            );
                        } else if (pet.expedition) {
                            rows.push(
                                <div key={`pe-${pet.id}`} className="left-timer-bar">
                                    <button type="button" className="left-timer-row left-timer-link" onClick={() => openPetExpedition(pet.id, setScreen)} title="Choose this expedition's return outcome">
                                        <span className="left-timer-icon"><GameIcon name="gift" size={13} style={{ display: "block", color: "var(--green-400)" }} /></span>
                                        <span className="left-timer-label">{petDisplayName(pet)} · Expedition</span>
                                        <span className="left-timer-value" style={{ color: "var(--green-400)" }}>Ready!</span>
                                    </button>
                                </div>,
                            );
                        }
                        return rows;
                    })}
                </div>
            )}
        </>
    );
});
