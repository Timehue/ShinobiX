import { useLayoutEffect, type CSSProperties, type ReactNode } from "react";
import type { Screen } from "../../types/core";
import { useFullScaleViewport } from "../../lib/mobile-ui-scale";

type AdaptiveShellStyle = CSSProperties & { "--facility-accent"?: string };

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
            style={style}
        >
            <div className="app-background" style={artwork ? { backgroundImage: `url(${artwork})` } : undefined} />
            {children}
        </div>
    );
}
