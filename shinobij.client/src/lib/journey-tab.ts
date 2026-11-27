let tab: string | undefined;

/** The road roster and the account heartbeat share this document's visit identity. */
export function journeyTab(screen: string) {
    if (screen === 'firstPact') return tab ??= crypto.randomUUID();
}
