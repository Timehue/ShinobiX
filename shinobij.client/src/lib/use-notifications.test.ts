import { test } from "node:test";
import assert from "node:assert/strict";
import type { Screen } from "../types/core";
import { activateGameNotification } from "./use-notifications";
import { buildNotifications } from "./notifications-core";
import { computeNotifications } from "./notifications";
import { hydrateSharedGameState } from "./world-state";

function withSessionStorage<T>(run: (store: Map<string, string>) => T): T {
    const store = new Map<string, string>();
    const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
    Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
    });
    try {
        return run(store);
    } finally {
        if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
        else delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
    }
}

const chipFor = (battle: Screen) => buildNotifications({ battle, territoryBreach: null, clanWar: null, villageWar: null, tournament: null })[0];

test("clicking the in-battle chip navigates back to the fight", () => {
    withSessionStorage((store) => {
        const visited: Screen[] = [];
        activateGameNotification(chipFor("hollowGateShrine"), (screen) => visited.push(screen));
        assert.deepEqual(visited, ["hollowGateShrine"]);
        assert.equal(store.has("worldCrisis.focus"), false);
    });
});

test("a World Crisis chip opens the Level 80 tab that resumes the fight", () => {
    withSessionStorage((store) => {
        const visited: Screen[] = [];
        activateGameNotification(chipFor("worldCrisis"), (screen) => visited.push(screen));
        assert.deepEqual(visited, ["worldCrisis"]);
        // WorldCrisis.tsx reads this once on mount to pick the "80" chronicle.
        assert.equal(store.get("worldCrisis.focus"), "80");
    });
});

test("the live tournament reminder targets the right account's bracket and retires on close", () => {
    withSessionStorage(store => {
        const schedule = { status: "signup" as const, signupEndsAt: 2000, endsAt: 5000 };
        const notices = (now: number) => computeNotifications({ screen: "centralHub", now })
            .filter(n => n.id === "tournament");
        const visited: Screen[] = [];
        try {
            hydrateSharedGameState({ tournamentSchedule: schedule });
            const [note] = notices(1000);
            assert.equal(note?.label, "Tournament signup");
            store.set("arenaTab.v1:brook:district", "clanWar");
            store.set("arenaTab.v1:rill:district", "ranked");
            activateGameNotification(note, screen => visited.push(screen), "Rill");
            assert.deepEqual(visited, ["arenaDistrict"]);
            assert.equal(store.get("arenaTab.v1:rill:district"), "tournaments");
            assert.equal(store.get("arenaTab.v1:brook:district"), "clanWar");
            assert.equal(notices(2000)[0]?.label, "Tournament live");
            assert.deepEqual(notices(5000), []);
            for (const status of ["complete", "cancelled"] as const) {
                hydrateSharedGameState({ tournamentSchedule: { ...schedule, status } });
                assert.deepEqual(notices(1500), []);
            }
        } finally {
            hydrateSharedGameState({});
        }
    });
});
