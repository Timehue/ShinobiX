/**
 * Desktop Safari: the WebKit engine on a pointer-only computer, not an iPhone,
 * an iPad or another browser that reports WebKit. Its compositor stops drawing
 * frames once the Moonshadow mist canvas runs inside an open creator panel, so
 * that one effect is left out there. Phones keep it.
 */
export function isDesktopSafari(nav: Pick<Navigator, "userAgent" | "maxTouchPoints"> = navigator): boolean {
    const agent = nav.userAgent;
    return /AppleWebKit\//.test(agent) && /Safari\//.test(agent)
        && !/(Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg|OPR|Android|iPhone|iPad|iPod)/.test(agent)
        && !(nav.maxTouchPoints > 0);
}
