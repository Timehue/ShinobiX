import assert from "node:assert/strict";
import test from "node:test";
import { readCoastWhistleView, type CoastWhistleView } from "./coast-whistle-api";

const region = { region: 1, name: "Shore", open: true, species: [{ id: "otter", name: "Otter", rarity: "standard", element: "" }] };
const trail = {
    id: "whistle-one", requestId: "whistle_two", species: "crane", name: "Crane", rarity: "legendary", element: "water",
    region: 1, regionName: "Shore", sector: 103, sectorName: "Still Water", expiresAt: 18000, found: true,
};
const book: CoastWhistleView = { regionOpen: 1, regions: [region], whistles: 0, serverNow: 20000, trail };

test("a discovered legendary can outlive the deadline and need not be on the regional list", () => {
    assert.equal(readCoastWhistleView(book), book);
    const locked = { regionOpen: 0, regions: [{ ...region, open: false }], whistles: 1, trail: null };
    assert.equal(readCoastWhistleView(locked), locked, "unopened Coast and older servers without a timestamp");
});

test("a partial reply cannot confirm a spend or point the hunter outside the Coast", () => {
    for (const invalid of [
        null, {}, { ...book, regionOpen: -1 }, { ...book, serverNow: "now" }, { ...book, whistles: -1 },
        { ...book, regions: [region, region] }, { ...book, regions: [{ ...region, open: false }] },
        { ...book, regions: [{ ...region, species: [{ ...region.species[0], id: "" }] }] },
        { ...book, trail: undefined },
        ...[{ sector: 1 }, { found: 1 }, { region: 5 }, { species: "" }, { requestId: "" }, { expiresAt: Number.MAX_SAFE_INTEGER }]
            .map(patch => ({ ...book, trail: { ...trail, ...patch } })),
    ]) assert.equal(readCoastWhistleView(invalid), null, JSON.stringify(invalid));
});
