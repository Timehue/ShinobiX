// A road traveler can receive account notifications without publishing a world location.
const worldFields = ['sector', 'tile', 'enterTown', 'continuousWorld', 'travelingUntil'] as const;

export function presenceForTransport<T extends { journeyTab?: string }>(frame: T) {
    if (!frame.journeyTab) return frame;
    const account = { ...frame, accountOnly: true };
    delete account.journeyTab;
    for (const field of worldFields) Reflect.deleteProperty(account, field);
    return account;
}

export function isAccountOnlyPresence(frame: object): boolean {
    return !!frame && typeof frame === 'object' && 'accountOnly' in frame && frame.accountOnly === true && worldFields.every(field => !(field in frame));
}
