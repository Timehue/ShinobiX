export type ResidencePreference = 'sound' | 'cinematic';
const key = (option: ResidencePreference) => 'shinobij:residence:' + option;

export function residencePreference(option: ResidencePreference) {
    try { return localStorage.getItem(key(option)) === '1'; }
    catch { return false; }
}

export function setResidencePreference(option: ResidencePreference, value: boolean) {
    try { localStorage.setItem(key(option), value ? '1' : '0'); }
    catch { /* Device storage is unavailable in some private sessions. */ }
}
