import type { TowerPartyBinding, TowerPartyEnvelope, TowerPartyView } from "./towers-api";

const validText = (v: unknown): v is string => typeof v === "string" && !!v.trim();
const positive = (v: number) => Number.isSafeInteger(v) && v > 0;
const validBinding = (value: TowerPartyBinding) => value?.mode === "story"
    ? positive(value.floor) : value?.mode === "spire" && positive(value.ascensionTier);

export function validTowerRoom(party: TowerPartyView | null | undefined): party is TowerPartyView {
    if (!party || !validText(party.id) || !positive(party.version) || !validBinding(party.binding)
        || !["forming", "launching", "active", "closed"].includes(party.status)) return false;
    if (party.status === "closed") return true;
    const limits = party.sizeRequirements;
    return !!limits && positive(limits.max) && positive(limits.min) && limits.max >= limits.min
        && (limits.required == null || positive(limits.required))
        && Array.isArray(party.members) && party.members.length > 0 && party.members.length <= limits.max
        && party.members.every(member => validText(member?.slug) && validText(member.displayName) && typeof member.ready === "boolean")
        && party.members.some(member => member.slug === party.hostSlug)
        && Array.isArray(party.invitedSlugs) && party.invitedSlugs.every(validText)
        && validText(party.inviteCode) && typeof party.canLaunch === "boolean"
        && typeof party.aiPolicy?.allowed === "boolean" && Number.isInteger(party.aiPolicy.max)
        && Number.isFinite(party.expiresAt)
        && Number.isInteger(party.aiMemberCount) && Number.isInteger(party.liveMemberCount);
}

export function validTowerRoomReply(data: TowerPartyEnvelope | null): data is TowerPartyEnvelope {
    return !!data && (data.party === null || validTowerRoom(data.party))
        && Array.isArray(data.invitations) && data.invitations.every(item =>
            validText(item?.partyId) && validText(item.hostSlug) && validBinding(item.binding)
            && (item.hostDisplayName == null || validText(item.hostDisplayName))
            && Number.isInteger(item.memberCount));
}

/** A conflict may include a preview of the squad that declined the request.
 * Only the active roster, with the signed-in member still present, can replace it. */
export function towerRoomConflict(current: TowerPartyEnvelope, party: TowerPartyView | null, slug: string) {
    if (!validTowerRoom(party) || !current.party || party.id !== current.party.id
        || party.version < current.party.version) return current;
    const joined = party.status !== "closed" && party.members.some(member => !member.ai && member.slug === slug);
    return reconcileTowerRoomEnvelope(current, { ...current, party: joined ? party : null });
}

export type TowerRoomResultMode = "adopt" | "drop" | "preserve";

export function isTowerRoomResponseCurrent(startedEpoch: number, currentEpoch: number): boolean {
    return startedEpoch === currentEpoch;
}

/** A room mutation owns membership ordering until its authoritative response is adopted. */
export function canStartTowerRoomPoll(alive: boolean, pollInFlight: boolean, mutationInFlight: boolean): boolean {
    return alive && !pollInFlight && !mutationInFlight;
}

function normalizeTowerRoomEnvelope(envelope: TowerPartyEnvelope): TowerPartyEnvelope {
    const invitationsValid = Array.isArray(envelope.invitations);
    const roomClosed = envelope.party?.status === "closed";
    if (invitationsValid && !roomClosed) return envelope;
    return {
        ...envelope,
        ...(roomClosed ? { party: null } : {}),
        invitations: invitationsValid ? envelope.invitations : [],
    };
}

function towerRoomEnvelopeSnapshot(envelope: TowerPartyEnvelope): string {
    const party = envelope.party;
    const invitations = (Array.isArray(envelope.invitations) ? envelope.invitations : []).map(invitation => [
        invitation.partyId,
        invitation.hostDisplayName ?? invitation.hostSlug,
        invitation.hostSlug,
        invitation.memberCount,
        invitation.expiresAt,
    ].join(":"));
    return [party?.id ?? "", party?.version ?? -1, party?.status ?? "", invitations.join("|")].join(";");
}

/** Keep roster/readiness monotonic when a slower mutation response arrives after a newer poll. */
export function reconcileTowerRoomEnvelope(
    current: TowerPartyEnvelope,
    incoming: TowerPartyEnvelope,
    resultMode: TowerRoomResultMode = "adopt",
): TowerPartyEnvelope {
    const normalizedCurrent = normalizeTowerRoomEnvelope(current);
    const normalized = normalizeTowerRoomEnvelope(incoming);
    const party = resultMode === "drop" ? null
        : resultMode === "preserve" ? normalizedCurrent.party
        : !normalized.party || !normalizedCurrent.party || normalized.party.id !== normalizedCurrent.party.id || normalized.party.version >= normalizedCurrent.party.version
            ? normalized.party
            : normalizedCurrent.party;
    const next = { ...normalized, party };
    return towerRoomEnvelopeSnapshot(normalizedCurrent) === towerRoomEnvelopeSnapshot(next) ? normalizedCurrent : next;
}
