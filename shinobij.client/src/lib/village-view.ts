// Display preference only. Both views open the same character and services.
export type VillageView = 'menu' | 'walk';
const key = 'villageView.v1';
let sessionChoice: VillageView | undefined;

// A transient camera cue after using a gate. Only the existing game travel
// flow can mount the destination or admit the player.
let incoming: { player: string; place: string; time: number } | undefined;
export function markVillageEntrance(player: string, place: string) {
    incoming = { player, place, time: performance.now() };
}

export function takeVillageEntrance(player: string, place: string): boolean {
    const gate = incoming;
    incoming = undefined;
    return !!gate && gate.player === player && gate.place === place && performance.now() - gate.time < 45_000;
}

export function getVillageView(): VillageView {
    if (sessionChoice) return sessionChoice;
    try { return localStorage.getItem(key) === 'menu' ? 'menu' : 'walk'; }
    catch { return 'walk'; }
}

export function setVillageView(view: VillageView): void {
    try {
        localStorage.setItem(key, view);
        sessionChoice = undefined;
    } catch {
        // Keep the switch usable for this session if device storage is full or blocked.
        sessionChoice = view;
    }
}
