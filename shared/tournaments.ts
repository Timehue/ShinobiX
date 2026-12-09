export const TOURNAMENT_MODES = ['pet', '2v2', 'ranked', 'standard', 'card'] as const;
export type TournamentMode = typeof TOURNAMENT_MODES[number];
export const TOURNAMENT_LABELS: Record<TournamentMode, string> = {
    pet: 'Pet Colosseum PvP', '2v2': '2v2 PvP', ranked: 'Ranked PvP', standard: 'Standard PvP', card: 'Tile-Card Duels',
};
export const TOURNAMENT_WINDOW_MS = 60 * 60_000;
/** `faction` labels a coast bracket entrant with their pledge (docs/coast-of-exiles-plan.md, 10.1). */
export type TournamentMember = { id: string; name: string; accepted: boolean; faction?: string };
export type TournamentEntry = { id: string; members: TournamentMember[] };
export type TournamentMatch = {
    id: string; round: number; a: string | null; b: string | null;
    ready: string[]; readyEndsAt: number; endsAt: number;
    battleId: string; status: 'waiting' | 'active' | 'done';
    winner: string | null; reason?: string;
    /** A 'card' round's Chronicle showdown id (api/card-clash/_tournament-duel.ts), set when it opens. */
    cardMatchId?: string;
};
export type Tournament = {
    id: string; name: string; mode: TournamentMode; notes: string;
    createdAt: number; signupEndsAt: number; endsAt: number;
    status: 'signup' | 'live' | 'complete' | 'cancelled';
    maxEntries: number; readySeconds: number; petFormat: '1v1' | '2v2';
    entries: TournamentEntry[]; matches: TournamentMatch[]; round: number; rounds: number;
    champion: string | null; message?: string; cancelRequested?: boolean;
    /** A coast bracket: pledged entrants only, labelled by faction, 8 entries, cancelled below 4. */
    coast?: boolean;
};

/** Coast brackets (plan 10.1): 8 entries, cancelled below 4 at signup close. */
export const COAST_BRACKET_ENTRIES = 8;
export const COAST_BRACKET_MIN_ENTRIES = 4;
/** Shinobi duels, pet bouts and tile cards. */
export const COAST_BRACKET_MODES: readonly TournamentMode[] = ['standard', 'pet', 'card'];
/** Who must enter before a bracket opens. */
export const tournamentMinEntries = (event: Pick<Tournament, 'coast'>) => (event.coast ? COAST_BRACKET_MIN_ENTRIES : 2);
export type TournamentResponse = { event: Tournament | null; serverNow: number; playerId: string };
export function tournamentEntryReady(entry: TournamentEntry, mode: TournamentMode): boolean {
    return entry.members.length === (mode === '2v2' ? 2 : 1) && entry.members.every(m => m.accepted);
}
export function tournamentRules(event: Pick<Tournament, 'mode' | 'petFormat' | 'readySeconds' | 'coast'>): string {
    const mode = event.mode === 'card' ? '1v1 Chronicle tile-card duels with your own saved deck and the usual turn clock; a duelist who lets two turns run out in a row forfeits. Open the duel any time in the round.'
        : event.mode === 'pet' ? `${event.petFormat === '2v2' ? 'Two pets' : 'One pet'} per owner; Colosseum auto-battles with capped pet stats and equipped gear.`
        : event.mode === 'standard' ? '1v1 with your own stats, gear and equipped techniques.'
            : `${event.mode === '2v2' ? 'Pre-made pairs, both players must accept. 2v2' : '1v1'} with Ranked Format stats and neutral gear.`;
    const lock = event.mode === 'card' ? ' No rewards, Chronicle Points or ladder rating changes.' : ' Loadouts lock when you sign up. No consumable spending or ladder rating changes.';
    const deadline = event.mode === 'card' ? 'At the round deadline, the duelist with more life points wins; a duelist who never opened the duel loses to one who did' : 'At the round deadline, remaining health percentage decides';
    return `${mode}${lock} Random single-elimination bracket; byes advance automatically. Each round has a deadline within the one-hour window. Ready within ${event.readySeconds} seconds: a fully ready side advances over a missing side; two missing sides are eliminated. ${deadline}; exact ties use the original random bracket seed.${event.coast ? ` A coast bracket: only players pledged to a coast faction may enter, each entry shows its faction, and it needs ${COAST_BRACKET_MIN_ENTRIES} entrants to start. The champion picks two of this week's broker goods and the runner-up one; every member of the champion's faction gets one free broker restock within 24 hours.` : ''}`;
}
