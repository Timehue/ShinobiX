import residentStrides from '../data/cinderhold-standing-ids.json';

// These account names are reserved for the village residents. Scouting and
// sleeping presence can omit both the equipped model and the portrait.
export function peerStandingKind(name: string, kind: string) {
    const id = name.trim().toLowerCase();
    if ((kind === 'starter-one' || kind === 'starter-two') && Object.hasOwn(residentStrides, id)) {
        return 'cinderhold-' + id;
    }
    return kind;
}
