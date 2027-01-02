import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { setActivePlayer } from "../authFetch";
import { commitAcademyNarrativeAction, type AcademyNarrativeAction } from "./academy-narrative-api";

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const journal = { version: 1, source: "skip", offeredAt: 3, route: "combat" };
const done = { onboardingStep: "done" };
function respond(action: AcademyNarrativeAction, fields: object, extra: object = {}) {
    globalThis.fetch = async () => Response.json({
        ok: true, action, replayed: false, _saveVersion: 9, character: { name: "Rookie", ...fields }, ...extra,
    });
}
const submit = (action: AcademyNarrativeAction) => commitAcademyNarrativeAction("rookie", action,
    action === "trace" ? 7 : undefined, action === "complete" ? "combat" : undefined);

describe("Academy milestone confirmations", () => {
    const sealed = { ...done, academyFieldSeal: true, firstContract: journal };
    const closed = { ...journal, completedAt: 5, acknowledgedAt: 9, returnedAt: 12 };
    const confirmations: Record<AcademyNarrativeAction, object> = {
        incident: { academyIncidentSeen: true },
        trace: { academySectorVisited: true, academyTraceSector: 7 },
        seal: { academyFieldSeal: true },
        logbook: { onboardingStep: "sectorReturn" },
        complete: sealed,
        skip: done,
        combat: { ...done, firstContract: journal },
        discovery: { ...done, firstContract: { ...journal, route: "discovery" } },
        companion: { ...done, firstContract: { ...journal, route: "companion" } },
        "contract-acknowledge": { ...done, firstContract: closed },
        "contract-return": { ...done, firstContract: closed },
    };
    for (const action of Object.keys(confirmations) as AcademyNarrativeAction[]) {
        it(`checks the saved outcome of ${action} on initial and repeated requests`, async () => {
            for (const replayed of [false, true]) {
                respond(action, confirmations[action], { replayed });
                const result = await submit(action);
                assert.equal(result._saveVersion, 9);
                assert.equal(result.character.name, "Rookie");
                respond(action, { onboardingStep: "firstMission" }, { replayed });
                await assert.rejects(submit(action));
            }
        });
    }

    it("rejects the wrong action, player, revision or invalid success envelope", async () => {
        for (const extra of [
            { action: "skip" }, { ok: false }, { replayed: "false" }, { error: "Interrupted." },
            { _saveVersion: 0 }, { _saveVersion: -1 }, { _saveVersion: 1.5 },
            { character: { ...sealed, name: "SomeoneElse" } },
        ]) {
            respond("complete", sealed, extra);
            await assert.rejects(submit("complete"));
        }
    });

    it("never opens an assignment the server did not record", async () => {
        for (const firstContract of [undefined, { ...journal, route: "discovery" }, { ...journal, version: 0 }]) {
            respond("complete", { ...sealed, firstContract }, { replayed: true });
            await assert.rejects(submit("complete"));
            respond("combat", { ...done, firstContract });
            await assert.rejects(submit("combat"));
        }
        respond("complete", { ...done, academyFieldSeal: true, level: 15 });
        await commitAcademyNarrativeAction("rookie", "complete");
    });

    it("distinguishes an earlier trace from recording the wrong location on a new trip", async () => {
        const earlier = { academySectorVisited: true, academyTraceSector: 4 };
        respond("trace", earlier);
        await assert.rejects(submit("trace"));
        respond("trace", earlier, { replayed: true });
        assert.equal((await submit("trace")).character.academyTraceSector, 4);
    });

    it("keeps the journal open for a premature return or incomplete assignments", async () => {
        for (const firstContract of [{ ...journal, completedAt: 3 }, { ...closed, returnedAt: -1 },
            { ...closed, completedRoutes: ["combat"] }]) {
            respond("contract-return", { ...done, firstContract }, { replayed: true });
            await assert.rejects(submit("contract-return"));
        }
    });

    it("preserves server instructions and bounds requests that stop responding", async () => {
        globalThis.fetch = async (_, init) => {
            assert.ok(init?.signal instanceof AbortSignal);
            return Response.json({ error: "Claim your Trial first." }, { status: 409 });
        };
        await assert.rejects(submit("complete"), /Claim your Trial first/);
        globalThis.fetch = async () => { throw new DOMException("slow", "TimeoutError"); };
        await assert.rejects(submit("logbook"), /try again/i);
    });

    it("rejects replies from a previous session even after signing back in", async () => {
        setActivePlayer("Rookie");
        try {
            respond("skip", done);
            const pending = submit("skip");
            setActivePlayer(null);
            setActivePlayer("Rookie");
            await assert.rejects(pending);
        } finally { setActivePlayer(null); }
    });
});
