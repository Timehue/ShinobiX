// Opening a Logbook should not initialize the private hideout maps.
function compactJournalKey(name: string) {
    return 'compact-case:' + name.toLowerCase();
}
export function rememberCompactJournal(name: string, open: boolean) {
    try {
        if (open) sessionStorage.setItem(compactJournalKey(name), 'open');
        else sessionStorage.removeItem(compactJournalKey(name));
    } catch { /* The server case stays available without storage. */ }
}
export function returningToCompact(name: string) {
    try { return sessionStorage.getItem(compactJournalKey(name)) === 'open'; } catch { return false; }
}
