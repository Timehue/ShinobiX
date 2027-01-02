/*
 * Desktop right-rail navigation menu — the collapsible side menu.
 * Grouped: world (Travel, Tavern) → activities (Missions, Training, Jutsu,
 * Logbook) → character (Character, Inventory, Pets, Profession) → social
 * (Users, Mail) → community (Guides, Discord, Shop) →
 * system (Admin — shown to the protected admin name or any active admin
 * session so you can always get back into the panel, Logout).
 *
 * Pure leaf — `navigate` and `logoutPlayer` callbacks come in as props.
 * Admin-name gate via isProtectedAdminName from constants/game. Tavern jumps
 * straight to the player's home-village tavern from anywhere in the world.
 *
 * Extracted from App.tsx.
 */

import { memo, useRef, useState } from "react";
import type { Profession, Screen } from "../types/core";
import { PROFESSION_LABEL } from "../data/professions";
import { DISCORD_INVITE_URL, isProtectedAdminName } from "../constants/game";
import { LaunchNotice } from "./LaunchNotice";
import { preloadScreen } from "../lib/screen-preload";
import { MailUnreadBadge } from "./MailUnreadBadge";
import { NotificationBar } from "./NotificationBar";
import { PLAYER_MENU_GROUPS } from "./player-menu-groups";
// Compact local game glyphs mirror the mobile nav without a second icon library.
import { GiAdmin, GiDiscord, GiExitDoor, GiOpenBook, GiPremiumShop, GiSettings } from "./icons/LightweightGameIcons";

import { villageReturnArt } from "../lib/village-return-art";

// Memo'd — `navigate`/`logoutPlayer` are stable callbacks from App's
// useCallback hooks (or the navigate wrapper). All other props are
// primitive (strings/booleans). Shallow compare safely skips the
// re-render whenever the side rail's props are unchanged.
export const RightMenu = memo(function RightMenu({
    navigate,
    adminLoggedIn,
    logoutPlayer,
    characterName,
    characterVillage,
    storyVillage,
    characterClan,
    profession,
    screen,
    currentSector,
    openWorldMapOverview,
    savedRun = null,
    mobileShell = false,
}: {
    navigate: (screen: Screen) => void;
    adminLoggedIn: boolean;
    logoutPlayer: () => void;
    characterName: string;
    characterVillage: string;
    storyVillage: string;
    characterClan: string;
    profession: Profession | null;
    screen: Screen;
    currentSector: number;
    openWorldMapOverview: () => void;
    /** savedRunScreen() of the save, so the "In battle" chip can lead back to it. */
    savedRun?: Screen | null;
    mobileShell?: boolean;
}) {
    const [menuOpen, setMenuOpen] = useState(true);
    // Menu screens only change the panel, not the player's town. Preserve which
    // town hub they came from so its return artwork stays visible on those screens.
    const townHubRef = useRef<"village" | "centralHub">(screen === "centralHub" ? "centralHub" : "village");
    if (screen === "village" || screen === "centralHub") townHubRef.current = screen;
    const navLockUntilRef = useRef(0);
    const lastNavigationRef = useRef<Screen | null>(null);
    // Preserve the current hub and collapsed state across resizes. Only the
    // active menu should subscribe to notifications or request its artwork.
    if (mobileShell) return null;
    const isAdminAccount = isProtectedAdminName(characterName);
    const guardedNavigate = (next: Screen) => {
        const now = Date.now();
        if (next === lastNavigationRef.current && now < navLockUntilRef.current) return;
        lastNavigationRef.current = next;
        navLockUntilRef.current = now + 300;
        if (next === "worldMap") openWorldMapOverview();
        else navigate(next);
    };

    return (
        <aside
            className={`right-menu-panel ${menuOpen ? "open" : "closed"}`}
        >
            <NotificationBar
                characterName={characterName}
                navigate={guardedNavigate}
                screen={screen}
                clan={characterClan}
                village={characterVillage}
                savedRun={savedRun}
                compact={!menuOpen}
            />

            {/* The collapsed rail is 74px wide, too narrow for the notice. */}
            {menuOpen && <LaunchNotice />}

            <div className="right-menu-header-row">
                <button onClick={() => setMenuOpen((open) => !open)}>
                    {menuOpen ? "Hide menu" : "Menu"}
                </button>
            </div>

            {menuOpen && (
                <>
                    <h3>Main Menu</h3>

                    {/* onPointerDown warms the destination screen's lazy chunk on
                        press (before onClick's guardedNavigate fires) — see
                        lib/screen-preload. onClick behaviour is unchanged; the preload
                        is best-effort and side-effect-free. */}
                    <div className="right-menu-buttons">
                        {PLAYER_MENU_GROUPS.map((group) => (
                            <section className={`right-menu-section right-menu-section--${group.id}`} aria-labelledby={`right-menu-${group.id}`} key={group.id}>
                                <h4 id={`right-menu-${group.id}`}><span>{group.label}</span><small aria-hidden="true">{String(group.items.length).padStart(2, "0")}</small></h4>
                                <div className="right-menu-section-grid">
                                    {group.items.map(([target, label, Icon]) => (
                                        <button key={target} aria-current={screen === target ? "page" : undefined} onClick={() => guardedNavigate(target)} onPointerDown={() => preloadScreen(target, storyVillage)} title={target === "tavern" ? `Enter the ${characterVillage} tavern from anywhere` : target === "professions" ? (profession ? `${PROFESSION_LABEL[profession]} profession hub` : "View the three professions") : undefined}>
                                            <span className="right-menu-action-icon"><Icon size={16} /></span><span className="right-menu-action-label">{target === "worldMap" ? "World Map" : target === "professions" && profession ? PROFESSION_LABEL[profession] : label}</span>{target === "messages" ? <MailUnreadBadge /> : null}
                                        </button>
                                    ))}
                                </div>
                            </section>
                        ))}
                        <section className="right-menu-section right-menu-section--support" aria-labelledby="right-menu-support">
                            <h4 id="right-menu-support"><span>Support</span><small aria-hidden="true">03</small></h4>
                            <div className="right-menu-section-grid">
                                <button aria-current={screen === "guides" ? "page" : undefined} onClick={() => guardedNavigate("guides")} onPointerDown={() => preloadScreen("guides")}><span className="right-menu-action-icon"><GiOpenBook size={16} /></span><span className="right-menu-action-label">Guides</span></button>
                                <button onClick={() => window.open(DISCORD_INVITE_URL, "_blank", "noopener,noreferrer")}><span className="right-menu-action-icon"><GiDiscord size={16} /></span><span className="right-menu-action-label">Discord</span></button>
                                <button aria-current={screen === "premiumShop" ? "page" : undefined} onClick={() => guardedNavigate("premiumShop")} onPointerDown={() => preloadScreen("premiumShop")} title="Buy Fate Shards and Shinobi Supporter with real money. The village Shop trades in ryo."><span className="right-menu-action-icon"><GiPremiumShop size={16} /></span><span className="right-menu-action-label">Premium Shop</span></button>
                            </div>
                        </section>
                        <section className="right-menu-section right-menu-section--system" aria-labelledby="right-menu-system">
                            <h4 id="right-menu-system"><span>System</span><small aria-hidden="true">{isAdminAccount || adminLoggedIn ? "03" : "02"}</small></h4>
                            <div className="right-menu-section-grid">
                                {(isAdminAccount || adminLoggedIn) && <button onClick={() => guardedNavigate(adminLoggedIn ? "adminPanel" : "adminLogin")} onPointerDown={() => preloadScreen(adminLoggedIn ? "adminPanel" : "adminLogin")}><span className="right-menu-action-icon"><GiAdmin size={16} /></span><span className="right-menu-action-label">Admin</span></button>}
                                <button aria-current={screen === "settings" ? "page" : undefined} onClick={() => guardedNavigate("settings")} onPointerDown={() => preloadScreen("settings")}><span className="right-menu-action-icon"><GiSettings size={16} /></span><span className="right-menu-action-label">Settings</span></button>
                                <button className="right-menu-logout" onClick={logoutPlayer} title="Save progress and return to sign in"><span className="right-menu-action-icon"><GiExitDoor size={16} /></span><span className="right-menu-action-label">Logout</span></button>
                            </div>
                        </section>
                    </div>
                    {currentSector === 0 && screen !== "sunscarFestival" && (
                        <button
                            type="button"
                            className="realm-wayfinder"
                            onClick={() => guardedNavigate("village")}
                            aria-label={screen === "centralHub" ? "Return to your village" : `Return to ${characterVillage || "your village"} home`}
                            title={screen === "centralHub" ? "Return to your village" : `Return to ${characterVillage || "your village"} home`}
                        >
                            <img
                                src={townHubRef.current === "centralHub" ? "/ui/menu-v1/return-central.webp" : villageReturnArt(characterVillage)}
                                alt=""
                                aria-hidden="true"
                            />
                            <span className="realm-wayfinder__label">Village</span>
                        </button>
                    )}
                </>
            )}
        </aside>
    );
});
