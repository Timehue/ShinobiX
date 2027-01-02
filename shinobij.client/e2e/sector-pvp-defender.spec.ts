import { expect, test, type Page, type Route } from "@playwright/test";
import { expectUiAuditBoot, installUiAuditRuntime, uiAuditSave } from "./helpers/ui-audit-runtime";

/*
 * The defender half of an open-world sector raid, in a real browser.
 *
 * This is the half nothing covered. The 2026-08-30 audit found no test anywhere
 * — unit or e2e — that exercised a sector attack reaching its target, which is
 * exactly why a real bug survived in it: the heartbeat was paused on a hidden
 * tab while the socket kept presence fresh, so a backgrounded defender stayed
 * visible and attackable but never drained `pendingChallenges`. The attacker got
 * a session that could neither pay out nor be forfeited.
 *
 * The contract pinned here is the one that failure broke:
 *   the heartbeat delivers a sectorAttack challenge carrying a battleId
 *     → the client routes ITSELF into that battle as p2 (no accept prompt —
 *       a raid is not consensual)
 *     → and sends the `join` handshake, which is what makes the fight
 *       rewardable at all (`pvpSessionMayReward` needs joined.p1 && joined.p2).
 *
 * Stubbed at the network edge like the rest of e2e/: the server side of this
 * flow is proven separately against the real handlers in
 * api/player/world-sector-raid.integration.test.ts.
 */

// The character installUiAuditRuntime boots. The challenge is routed by
// toName === the live character's name, so this must be that name, not ours.
const PLAYER = "AuditNinja";
const RAIDER = "RivalNinja";
const BATTLE_ID = "sectorraid000000000000001";

function json(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

function fighter(name: string, pos: number) {
    return {
        name,
        hp: 500, maxHp: 500,
        chakra: 500, maxChakra: 500,
        stamina: 500, maxStamina: 500,
        shield: 0,
        pos,
        character: { name, level: 30, village: "Stormveil Village" },
        statuses: [],
    };
}

function liveSession() {
    return {
        battleId: BATTLE_ID,
        stateRevision: 1,
        p1: fighter(RAIDER, 10),
        p2: fighter(PLAYER, 30),
        round: 1,
        activePlayer: "p1",
        ap: { p1: 100, p2: 100 },
        actionsThisTurn: 0,
        cooldowns: { p1: {}, p2: {} },
        log: [],
        status: "active",
        winner: null,
        joined: { p1: true, p2: false },
        createdAt: Date.now(),
        turnStartedAt: Date.now(),
        lastMoveAt: Date.now(),
    };
}

/** The challenge api/player/challenge.ts delivers for a sector raid. */
function sectorAttackChallenge() {
    return {
        id: "chal-sector-raid-1",
        fromName: RAIDER,
        toName: PLAYER,
        challenger: { name: RAIDER, level: 30, village: "Stormveil Village" },
        createdAt: Date.now(),
        mode: "standard",
        sectorAttack: true,
        battleId: BATTLE_ID,
    };
}

type Harness = {
    joinCalls: () => string[];
    deliverAttack: () => void;
    beats: () => number;
    snapshot: () => ReturnType<typeof liveSession>;
};

/**
 * Layered ON TOP of installUiAuditRuntime, which already boots the app into an
 * authenticated, capability-answered state. Playwright gives the most recently
 * registered route precedence, so this one wins for the three paths the raid
 * needs and hands everything else back with route.fallback().
 */
async function installRaidDelivery(page: Page): Promise<Harness> {
    let attackIncoming = false;
    const challenge = sectorAttackChallenge();
    let session = liveSession();
    const joinCalls: string[] = [];
    let beats = 0;

    await page.route("**/api/**", async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;

        if (path === "/api/player/heartbeat") {
            beats += 1;
            // The challenge stays in the inbox until the defender acknowledges it.
            return json(route, {
                sectorMates: [],
                allPlayers: [],
                pendingChallenges: attackIncoming ? [challenge] : [],
                pendingAttacker: null,
                serverNow: Date.now(),
                sector: 12,
                traveling: false,
            });
        }

        if (path === "/api/player/challenge" && request.method() === "DELETE") {
            const body = request.postDataJSON();
            if (body?.challengeId === challenge.id && body?.targetName === PLAYER && body?.fromName === RAIDER) {
                attackIncoming = false;
                return json(route, { ok: true });
            }
            return route.fallback();
        }

        if (path === "/api/pvp/session") return json(route, session);

        if (path === "/api/pvp/move") {
            const body = (request.postDataJSON() ?? {}) as Record<string, unknown>;
            if (body.action === "join") {
                joinCalls.push(String(body.role));
                if (!session.joined.p2) {
                    // The attacker has passed by the time the defender joins.
                    session = {
                        ...session, joined: { p1: true, p2: true }, stateRevision: 2,
                        activePlayer: "p2", turnStartedAt: Date.now(), lastMoveAt: Date.now(),
                    };
                }
            }
            if (body.action === "wait" && session.activePlayer === "p2") {
                session = {
                    ...session, stateRevision: 3, round: 2,
                    activePlayer: "p1", turnStartedAt: Date.now(), lastMoveAt: Date.now(),
                };
            }
            return json(route, session);
        }

        return route.fallback();
    });

    return {
        joinCalls: () => [...joinCalls],
        deliverAttack: () => { attackIncoming = true; },
        beats: () => beats,
        snapshot: () => session,
    };
}

async function joinRaid(page: Page) {
    test.setTimeout(120_000);
    test.skip(test.info().project.name !== "chromium-desktop",
        "one deterministic Chromium pass is enough — this pins client routing, not layout");

    // Match the raid's live session and heartbeat: the defender is in the field.
    const runtime = await installUiAuditRuntime(page, { ...uiAuditSave(), currentSector: 12 });
    const harness = await installRaidDelivery(page);
    await expectUiAuditBoot(page, runtime, "worldMap");

    // Actually beating before anything is thrown at us. If THIS is what fails,
    // the challenge never had a carrier and every assertion below is noise.
    await expect.poll(harness.beats, { timeout: 60_000 }).toBeGreaterThan(0);

    harness.deliverAttack();

    // 1. The raid must route the defender itself. A sector attack is NOT
    //    consensual: there is no accept prompt to click, and a client that waits
    //    for one leaves the attacker in a battle that can never resolve.
    await expect.poll(
        () => page.locator(".app-shell").getAttribute("data-screen"),
        { timeout: 60_000 },
    ).toBe("pvpBattle");

    // 2. The join handshake is what makes the fight rewardable at all — without
    //    it the server refuses both the payout and the AFK forfeit.
    await expect.poll(harness.joinCalls, { timeout: 30_000 }).toContain("p2");
    return harness;
}

test("an incoming sector raid pulls the defender into the battle and joins it", async ({ page }) => {
    await joinRaid(page);
});

test("the defender retries one turn until the server gives a definite answer", async ({ page }) => {
    const harness = await joinRaid(page);
    const moves: Record<string, unknown>[] = [];
    await page.route("**/api/pvp/move", async (route) => {
        const body = route.request().postDataJSON();
        if (body?.action !== "wait") return route.fallback();
        moves.push(body);
        if (moves.length === 1) return json(route, { error: "Receipt delayed." }, 503);
        if (moves.length === 2) return json(route, { error: "Try again shortly." }, 429);
        if (moves.length <= 4) {
            const session = harness.snapshot();
            return json(route, {
                ...session,
                rejected: {
                    applied: false,
                    reason: moves.length === 3 ? "" : "The defender can choose again.",
                    activePlayer: session.activePlayer,
                    serverRound: session.round,
                },
            });
        }
        return route.fallback();
    });

    const wait = page.getByRole("button", { name: /Wait End turn/i });
    for (const warning of ["Receipt delayed.", "Try again shortly.", "invalid session", "The defender can choose again."]) {
        await wait.click();
        await expect(page.locator("body")).toContainText(warning);
        await expect(wait).toBeEnabled();
    }
    await wait.click();
    await expect(wait).toBeDisabled();
    await expect(page.locator("body")).not.toContainText("The defender can choose again.");
    expect(moves).toHaveLength(5);
    for (const move of moves) {
        expect(move).toMatchObject({ battleId: BATTLE_ID, role: "p2", expectedRevision: 2 });
        expect(move.moveToken).toEqual(expect.any(String));
        expect(move.moveToken).toBeTruthy();
    }
    expect(new Set(moves.slice(0, 4).map(move => move.moveToken)).size).toBe(1);
    expect(moves[4]?.moveToken).not.toBe(moves[0]?.moveToken);
});
