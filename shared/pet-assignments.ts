// Sunscar keeps the selected pet until the race or escort is over. The yard
// and the server consult the same assignments when checking availability.
export function festivalAssignedPetIds(character: Record<string, unknown>): Set<string> {
    const rally = (character.sunscarRally as { current?: { status?: string; pet?: { id?: string } } } | undefined)?.current;
    const caravan = (character.sunscarCaravan as { current?: { result?: unknown; selectedPetId?: string } } | undefined)?.current;
    const ids = new Set<string>();
    if (rally && ['racing', 'between'].includes(rally.status ?? '') && rally.pet?.id) ids.add(rally.pet.id);
    if (caravan && !caravan.result && caravan.selectedPetId) ids.add(caravan.selectedPetId);
    return ids;
}
