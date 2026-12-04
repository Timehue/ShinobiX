import type { Request } from '@playwright/test';

/**
 * A read of the player's world cursor: the peers' GET, or the map's startup `adopt` POST
 * (one request that replaced a GET followed by an adopting POST). A fixture that pins the
 * player's position on GET has to answer both, with `adopted: true`.
 */
export function isWorldPositionRead(request: Request) {
    if (request.method() === 'GET') return true;
    if (request.method() !== 'POST') return false;
    try { return (request.postDataJSON() as { action?: unknown } | null)?.action === 'adopt'; } catch { return false; }
}
