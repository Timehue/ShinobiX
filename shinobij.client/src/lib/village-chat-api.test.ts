import assert from "node:assert/strict";
import { test } from "node:test";
import {
    isTavernTranscript, postTavernMessage, receiptAlreadySeen, UNKNOWN_CHAT_DELIVERY,
} from "./village-chat-api";

const writer = { name: "Rook" };
const sent = { author: "Rook", text: "Gather at the gate.", ts: 250 };
const reply = { author: "Reed", text: "On the way.", ts: 251 };

test("a quiet room is a valid read but not proof of a sent message", async t => {
    assert.ok(isTavernTranscript([]));
    const invalid = [[], null, { ok: true }, [reply], [{ ...sent, text: "" }],
        [{ ...sent, system: true }], [{ ...sent, customTitle: {} }], [{ ...sent, replyTo: "bad" }]];
    let index = 0;
    t.mock.method(globalThis, "fetch", async () => Response.json(invalid[index++]));
    for (let attempt = 0; attempt < invalid.length; attempt++) {
        await assert.rejects(postTavernMessage("Global", writer, sent.text), { message: UNKNOWN_CHAT_DELIVERY });
    }
    assert.equal(index, invalid.length);
});

test("send only identity, text and the quoted excerpt and accept server-formatted text", async t => {
    let payload: RequestInit | undefined;
    let url: string | undefined;
    const confirmed = { ...sent, text: "Gather at the gate…", customTitle: "Stormbreaker", avatarBanner: "lantern" };
    t.mock.method(globalThis, "fetch", async (request: string, init: RequestInit) => {
        url = request;
        payload = init;
        return Response.json([reply, confirmed]);
    });
    const result = await postTavernMessage("Stormveil Village", writer, sent.text, reply);
    assert.equal(url, "/api/village/chat?village=Stormveil%20Village");
    assert.equal(payload?.method, "POST");
    assert.deepEqual(JSON.parse(String(payload?.body)), {
        author: writer.name, text: sent.text, replyTo: { author: reply.author, text: reply.text },
    });
    assert.deepEqual(result, [reply, confirmed]);
});

test("a refusal keeps the service message and a transport failure discourages a blind retry", async t => {
    let first = true;
    t.mock.method(globalThis, "fetch", async () => {
        if (!first) throw new TypeError("offline");
        first = false;
        return Response.json({ error: "Try again shortly." }, { status: 429 });
    });
    await assert.rejects(postTavernMessage("Global", writer, sent.text), { message: "Try again shortly." });
    await assert.rejects(postTavernMessage("Global", writer, sent.text), { message: UNKNOWN_CHAT_DELIVERY });
});

test("a full room can gain a reply and drop its oldest entry while the send receipt is in flight", () => {
    const receipt = [{ ...reply, ts: 129 }, sent];
    assert.equal(receiptAlreadySeen([sent, reply], receipt), true);
    assert.equal(receiptAlreadySeen([sent], receipt), false);
    assert.equal(receiptAlreadySeen([{ ...sent, author: reply.author }, reply], receipt), false);
    assert.equal(receiptAlreadySeen([{ ...sent, text: "Another message." }, reply], receipt), false);
    assert.equal(receiptAlreadySeen(undefined, receipt), false);
});
