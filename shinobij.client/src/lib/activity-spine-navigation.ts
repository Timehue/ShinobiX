import type { AvatarBannerId } from '../../../shared/avatar-banners';
import { ACTIVITY_SCREENS, type ActivityScreen, type ActivitySpineItem } from '../../../shared/activity-spine';
import type { Screen } from '../types/core';

export const ACTIVITY_SECTION_EVENT = 'shinobix:activity-section';

// Compile-time checked against the actual router; untrusted response strings
// must also pass this small allowlist before they can reach onNavigate.
const DESTINATIONS = ACTIVITY_SCREENS satisfies readonly Screen[];
const DESTINATION_SET = new Set<string>(DESTINATIONS);

export function activityDestination(value: string): Screen | null {
    return DESTINATION_SET.has(value) ? value as ActivityScreen : null;
}

export function openActivityDestination(activity: ActivitySpineItem, navigate: (screen: Screen) => void): boolean {
    const screen = activityDestination(activity.screen);
    if (!screen) return false;
    const section = activity.section ?? (activity.context === 'clan-boss' ? 'clan-boss' : undefined);
    const hint = section === 'clan-boss' && screen === 'clan' ? ['clan.initialView', 'boss']
        : section === 'clan-goals' && screen === 'clan' ? ['clan.initialView', 'missions']
        : section === 'legacy' && screen === 'profile' ? ['profile.initialTab', 'legacy']
        : section === 'stats' && screen === 'profile' ? ['profile.initialTab', 'stats']
        : section === 'card-deck' && screen === 'shinobiTiles' ? ['cardHall.initialTab', 'deck']
        : section === 'card-play' && screen === 'shinobiTiles' ? ['cardHall.initialTab', 'play']
        : section === 'crafter' && screen === 'centralHub' ? ['centralHub.initialPanel', 'crafter'] : null;
    if (section && !hint) return false;
    if (hint) {
        try { sessionStorage.setItem(hint[0], hint[1]); } catch { return false; }
        // Initial hints cover a newly mounted destination; this notification
        // also handles a briefing opened over a destination already on screen.
        if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ACTIVITY_SECTION_EVENT, {
            detail: { key: hint[0], section: hint[1] },
        }));
    }
    navigate(screen);
    return true;
}

/**
 * Open the Awakening Stone panel on Central Hub from anywhere. A plain
 * navigate("centralHub") does nothing visible when the player is already on
 * Central, so the panel request rides the same section channel as the Crafter:
 * the hint covers a fresh mount, the event covers a hub already on screen.
 */
export function openAwakeningStone(navigate: GoalNavigate): void {
    requestSection(navigate, 'centralHub', 'centralHub.initialPanel', 'awakening');
}

export const bannerSection = (id: AvatarBannerId) => `banners/${id}` as const;

export function openAvatarBanners(navigate: GoalNavigate, preview?: AvatarBannerId): void {
    requestSection(navigate, 'profile', 'profile.initialTab', preview ? bannerSection(preview) : 'banners');
}

/** App's navigate returns false when it refuses the move (a fight, the hospital). */
type GoalNavigate = (screen: Screen) => unknown;

/** A goal button that names a panel inside a screen, not the screen itself. */
export type GoalIntent = 'openAwakening' | 'openJutsuLoadout';

/**
 * Run a goal button. With an intent it opens the named panel (and works when
 * the player is already on that screen); without one it navigates as before.
 */
export function openGoal(navigate: GoalNavigate, screen: Screen, intent?: GoalIntent): void {
    if (intent === 'openAwakening') return openAwakeningStone(navigate);
    if (intent === 'openJutsuLoadout') return requestSection(navigate, screen, 'profile.initialTab', 'jutsu');
    navigate(screen);
}

function requestSection(navigate: GoalNavigate, screen: Screen, key: string, section: string): void {
    try { sessionStorage.setItem(key, section); } catch { /* the event below still opens a mounted screen */ }
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(ACTIVITY_SECTION_EVENT, {
        detail: { key, section },
    }));
    // A refused move must not leave the request behind, or the panel pops open
    // later, the next time the player reaches that screen for another reason.
    if (navigate(screen) === false) try { sessionStorage.removeItem(key); } catch { /* optional storage */ }
}

export function readActivitySection<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
    try {
        const hint = sessionStorage.getItem(key);
        return allowed.find(value => value === hint) ?? fallback;
    } catch { return fallback; }
}
