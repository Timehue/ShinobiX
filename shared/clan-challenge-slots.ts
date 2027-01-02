// The two outstanding challenge slots belong to the older HP-based wars.
// Campaign queues track daily participation separately.
export const MAX_PENDING_PER_PLAYER = 2;

type Seat = {
    status: string;
    fromPlayer?: string;
    fromPlayer2?: string;
    acceptedPlayer?: string;
    acceptedPlayer2?: string;
};

export function occupiedChallengeSlots(challenges: readonly Seat[], player: string): number {
    const name = player.trim().toLowerCase();
    if (!name) return 0;
    return challenges.filter(challenge => {
        if (challenge.status !== "pending" && challenge.status !== "queuing" && challenge.status !== "accepted") return false;
        return [challenge.fromPlayer, challenge.fromPlayer2, challenge.acceptedPlayer, challenge.acceptedPlayer2]
            .some(seat => seat?.trim().toLowerCase() === name);
    }).length;
}
