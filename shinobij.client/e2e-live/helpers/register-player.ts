import { test, type APIRequestContext } from '@playwright/test';

/**
 * Register a player, waiting out the server's own sign-up limit. Every live
 * spec registers from one address, so a long run can meet that limit through
 * no fault of the test it lands on. The wait is added to that test's time.
 */
export async function registerPlayer(request: APIRequestContext, name: string, password: string) {
    for (let attempt = 0; ; attempt += 1) {
        const reply = await request.post('/api/player-auth', { data: { action: 'register', name, password } });
        if (reply.status() !== 429 || attempt >= 2) return reply;
        const wait = (Number((await reply.json().catch(() => ({}))).retryAfterMs) || 30_000) + 1_000;
        test.setTimeout(test.info().timeout + wait);
        await new Promise(resolve => setTimeout(resolve, wait));
    }
}
