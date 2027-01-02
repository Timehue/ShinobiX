// Display preference only. Both views open the same character and services.
export type VillageView = 'menu' | 'walk';
const key = 'villageView.v1';
let sessionChoice: VillageView | undefined;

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
