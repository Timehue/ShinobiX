import { useLayoutEffect, type CSSProperties, type FocusEvent, type ReactNode } from "react";
import type { Screen } from "../../types/core";
import { useFullScaleViewport } from "../../lib/mobile-ui-scale";

type AdaptiveShellStyle = CSSProperties & { "--facility-accent"?: string };

// Screens with a painted map or a set of level-two panels need a page heading.
// A screen with its own level-one heading supplies its own context.
const gameArea: Partial<Record<Screen, string>> = {
    village: "Village", villageHome: "Village", tavern: "Village", clan: "Village",
    bank: "Village services", hospital: "Village services", townHall: "Village services",
    cafeteria: "Village services", shop: "Village services", premiumShop: "Support",
    profile: "Character", inventory: "Inventory", logbook: "Character", professions: "Character",
    bloodlineMaker: "Character", training: "Activities", jutsuTraining: "Activities", missions: "Activities",
    arena: "Arena District", battleArena: "Arena District", catacombs: "Arena District", weeklyBoss: "Arena District",
    arenaDistrict: "Central", grandMarketplace: "Central", hallOfLegends: "Central", shinobiCouncil: "Central",
    messages: "Social", userHub: "Social", userView: "Social", worldMap: "World Map",
    pets: "Companions", eventPetBattle: "Companions", cardClashFreePlay: "Chronicle Showdown",
};

// Native Tab can leave a partly visible card behind the bottom bar, or a
// cropped field at the edge of the desktop panel. Respect the shell's scroll
// padding. On phones the profile editor also has to clear a sticky tab row.
function revealFocusedControl(event: FocusEvent<HTMLDivElement>) {
    const control = event.target;
    if (!control.matches(":focus-visible")) return;
    if (control.matches(".backpack-item, .character-equip-slot, .pet-arena-destination, .pet-home-tabs > button, .combat-hotkey-setting > button")
        || control.matches(window.innerWidth >= 980
            ? ".facility-field :is(input, select)"
            : ".nindo-textarea, .sector-nearby-scroll, .sector-chat-log, #bloodline-lore, " +
              ".screen-battleArena .arena-lobby :is(input, button, select, textarea, summary), .ranked-format-weapon-picker button, " +
              ".premium-offer, .dc-trial-card, .landing-feature-card, .landing-gallery-image, .landing-mobile-scene")) {
        control.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
        return;
    }

    // Reveal cropped tab labels without moving a row on pointer down.
    const row = control.parentElement;
    if (!control.matches("button") || !row?.matches(
        '[role="tablist"], .clan-tabs, .ui-tabs, .profile-mobile-tabs, .hol-tabs, .guides-filters, ' +
        '.town-tabs, .council-tabs, .user-hub-tabs, .pet-arena-mode-toggle, .pet-mentor-curriculum, .sx-categories',
    ) || row.scrollWidth <= row.clientWidth) return;
    const bounds = row.getBoundingClientRect();
    const tab = control.getBoundingClientRect();
    if (tab.left < bounds.left || tab.right > bounds.right) {
        control.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
    }
}

type AdaptiveGameShellProps = {
    children: ReactNode;
    biome: string;
    screen: Screen;
    village?: string;
    facilityAccent?: string;
    artwork: string | undefined;
    uiMode: "noncombat" | "combat";
    sealedFightEngaged?: boolean;
    style?: AdaptiveShellStyle;
};

/**
 * Structural boundary for every normal (non-portaled) game screen.
 *
 * This component owns the root shell identity and background layer. Its CSS
 * grid owns rail/content geometry; individual screens own only their content.
 */
export function AdaptiveGameShell({
    children,
    biome,
    screen,
    village = "",
    facilityAccent,
    artwork,
    uiMode,
    sealedFightEngaged = false,
    style: suppliedStyle,
}: AdaptiveGameShellProps) {
    // Battle screens keep their full-size layout on phones; only menus shrink.
    useFullScaleViewport(uiMode === "combat");
    // Direct restores preload this alongside the map. This also covers a
    // sign-in on a page that originally booted into the guest experience.
    const signedIn = screen !== "start";
    useLayoutEffect(() => {
        if (signedIn) void import("../../styles/signed-in").catch(() => {});
    }, [signedIn]);
    const facility = Boolean(facilityAccent);
    const style: AdaptiveShellStyle = {
        "--facility-accent": facilityAccent,
        backgroundImage: "linear-gradient(rgba(2, 6, 23, 0.38), rgba(2, 6, 23, 0.76))",
        ...suppliedStyle,
    };

    return (
        <div
            className={`app-shell shell-biome-${biome} screen-${screen}${facility ? " screen-facility" : ""}`}
            data-shell="adaptive"
            data-screen={screen}
            data-village={village}
            data-ui-mode={uiMode}
            data-sealed-fight-engaged={sealedFightEngaged}
            onFocusCapture={revealFocusedControl}
            style={style}
        >
            <div className="app-background" style={artwork ? { backgroundImage: `url(${artwork})` } : undefined} />
            {gameArea[screen] && <header className="game-area-heading"><h1>Shinobi Journey · {gameArea[screen]}</h1></header>}
            {children}
        </div>
    );
}
