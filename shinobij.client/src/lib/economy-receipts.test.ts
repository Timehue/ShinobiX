import assert from "node:assert/strict";
import test from "node:test";
import { placeBounty } from "./pvp-bounty";
import { offerAtShrine } from "./sector-traces";
import { postClanTreasuryDonation, postHollowGateUnlock, postKageChallengeDeclare, postVillageTreasuryDonation } from "./player-api";
import { postSealDistribution, postSealDonation } from "./clan-seal-pool-api";
import { cwDeclareWar } from "./clan-war-actions";

const player = "Meadow";
const group = "Cloudbank";
const donation = { currency: "ryo", amount: 2000 } as const;
const save = { ok: true, character: { name: player, ryo: 0 }, _saveVersion: 21 };
const treasury = { ...save, treasury: { ryo: 2000 } };
const unknownDonor = { ...treasury, character: { name: "SomeoneElse" } };

const offering = { id: "cedar", name: "Cedar", region: "Grove", lore: "A grove.", blessing: "Rest",
    tier: 0, total: 2000, weekTotal: 2000, topWeek: [] };
type Case = [string, () => Promise<boolean>, object, object];
const cases: Case[] = [
    ["bounty stake", async () => (await placeBounty(player, "Marsh", 2000)).ok,
        { ok: true, bounties: [], balances: { ryo: 0 }, _saveVersion: 21 },
        { ok: true, bounties: [], balances: { ryo: -1 }, _saveVersion: 21 }],
    ["shrine offering", async () => (await offerAtShrine(player, "cedar", 2000)).ok,
        { ok: true, shrine: offering, ryo: 0, _saveVersion: 21 },
        { ok: true, shrine: { ...offering, id: "other" }, ryo: 0, _saveVersion: 21 }],
    ["village treasury", async () => !!await postVillageTreasuryDonation(player, group, donation), treasury, unknownDonor],
    ["clan treasury", async () => !!await postClanTreasuryDonation(player, group, donation),
        { ...treasury, xp: 10, level: 2 }, { ...unknownDonor, xp: 10, level: 2 }],
    ["Hollow Gate", async () => (await postHollowGateUnlock(player, group)).ok,
        { ...save, hollowGateUnlockedUntil: 1000 }, { ...unknownDonor, hollowGateUnlockedUntil: 1000 }],
    ["Kage challenge", async () => (await postKageChallengeDeclare(player, group)).ok,
        { ...save, challenge: { challengeId: "stake", challenger: player } }, { ...save, challenge: {} }],
    ["clan seal gift", async () => (await postSealDistribution(player, group, "Twig", 5)).ok,
        { ok: true, distributed: 5, recipient: "twig", poolBalance: 0 },
        { ok: true, distributed: 5, recipient: "ash", poolBalance: 0 }],
    ["clan seal donation", async () => (await postSealDonation(player, group, 5)).ok,
        { ok: true, donated: 5, honorSealsRemaining: 0, dailyDonatedToday: 5, dailyDonationDate: "2026-12-26", _saveVersion: 2 },
        { ok: true, donated: 5, honorSealsRemaining: 0 }],
    ["clan war", async () => (await cwDeclareWar("Lighthouse", player, "pool")).ok,
        { ...save, war: { id: "war", declaredBy: player, clans:[group,"Lighthouse"], startedAt:1, updatedAt:2, hp:{}, pendingChallenges:[], completedChallenges:[] } }, { ...save, war: {} }],
];

for (const [label, send, valid, mismatched] of cases) {
    test(label + " keeps one payment through broken receipts, then allows a new one", async t => {
        const sent: string[] = [];
        const original = globalThis.alert;
        globalThis.alert = () => {};
        t.after(() => { if (original === undefined) Reflect.deleteProperty(globalThis, "alert"); else globalThis.alert = original; });
        const answers = [
            new Response("{"), Response.json(null), Response.json({ ok: true }), Response.json(mismatched),
            Response.json(valid, { status: 503 }), Response.json(valid), Response.json(valid),
        ];
        t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
            sent.push(JSON.parse(String(init.body)).requestId);
            const answer = answers.shift()!;
            if (label !== "bounty stake" || sent.length < 4) return answer;
            return Response.json({ ...await answer.json(), requestId: sent.at(-1), playerName: player.toLowerCase(), stake: 2000 }, { status: answer.status });
        });
        const accepted: boolean[] = [];
        for (let i = 0; i < 7; i++) accepted.push(await send());
        assert.ok(sent[0]);
        assert.equal(new Set(sent.slice(0, 6)).size, 1, "unconfirmed requests must all retry the original payment");
        assert.notEqual(sent[6], sent[0], "a later deliberate payment uses a new id");
        assert.deepEqual(accepted, [false, false, false, false, false, true, true]);
    });
}
