import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8");

describe("unchanged poll replies do not re-render", () => {
    it("Pet Arena skips a repeated room reply but still corrects a drifted clock", () => {
        const arena = read("../components/PetTacticsArena.tsx");
        assert.match(arena, /JSON\.stringify\(\{ \.\.\.next, serverNow: 0 \}\)/);
        // A cleared room (leaveResult) must accept the same reply again.
        assert.match(arena, /if \(live\.current && latest\.key === applied\.current\.key && Math\.abs\(latest\.offset - applied\.current\.offset\) < 300\) return;/);
        assert.match(arena, /setOffset\(latest\.offset\); setClock\(receivedAt\);/);
        assert.match(arena, /window\.setTimeout\(poll, 1500\)/);
    });

    it("Clan Boss keeps the party state when only clocks and heartbeats moved", () => {
        const boss = read("../screens/ClanBoss.tsx");
        const partyApi = read("./clan-boss-api.ts");
        assert.match(boss, /applyClanBossPoll\(current, next\)/);
        const pattern = /\/\^\((serverNow\|lastSeenAt\|updatedAt)\)\$\//.exec(partyApi);
        assert.ok(pattern);
        assert.match(partyApi, /shown\(current\) === shown\(next\) \? current : next/);
        assert.match(boss, /visiblePoll\(poll, 4_000\)/);
        const ignored = new RegExp(`^(${pattern[1]})$`);
        const shown = (reply: unknown) => JSON.stringify(reply, (key, value) => ignored.test(key) ? undefined : value);
        const reply = (at: number, connection: string) => ({ serverNow: at, party: { version: 1, updatedAt: at, members: [{ lastSeenAt: at, connection }] } });
        assert.equal(shown(reply(1, "online")), shown(reply(2, "online")));
        assert.notEqual(shown(reply(1, "online")), shown(reply(2, "stale")));
    });
});
