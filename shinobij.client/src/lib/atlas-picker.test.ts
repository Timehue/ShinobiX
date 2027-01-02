import assert from "node:assert/strict";
import test from "node:test";
import { atlasTileAt, isAtlasSettings } from "./atlas-picker";

test("atlas coordinates skip gutters and partial tiles even when zoomed or offset", () => {
    const sheet = { w: 492, h: 305, tileSize: 16, gap: 1 };
    const bounds = { left: -10, top: 12, width: sheet.w * 3, height: sheet.h * 3 };
    const point = (x: number, y: number) => atlasTileAt(sheet, bounds, bounds.left + x * 3, bounds.top + y * 3);
    assert.deepEqual(point(0, 0), { x: 0, y: 0 });
    assert.deepEqual(point(17, 34), { x: 1, y: 2 });
    assert.deepEqual(point(491.75, 304.5), { x: 28, y: 17 });
    for (const [x, y] of [[-1, 0], [0, -1], [16, 0], [0, 16.5], [492, 1], [1, 305]]) {
        assert.equal(point(x, y), null);
    }
    assert.equal(atlasTileAt({ ...sheet, h: 304 }, bounds, -7, 920), null);
    assert.equal(atlasTileAt(sheet, { ...bounds, width: 0 }, 0, 12), null);
    assert.deepEqual(atlasTileAt({ ...sheet, gap: 0 }, bounds, 38, 60), { x: 1, y: 1 });
});

test("stored atlas settings need a usable source and whole pixel sizes within the editor limits", () => {
    const saved = { url: "/assets/dungeon/tilemap.png", tileSize: 16, gap: 1 };
    assert.equal(isAtlasSettings(saved), true);
    assert.equal(isAtlasSettings({ ...saved, tileSize: 64, gap: 0 }), true);
    assert.equal(isAtlasSettings({ ...saved, tileSize: 4, gap: 8 }), true);
    for (const patch of [{ url: " " }, { url: 1 }, { tileSize: 0 }, { tileSize: 4.5 }, { tileSize: 65 },
        { gap: undefined }, { gap: 9 }, { gap: -1 }, { gap: 0.5 }]) {
        assert.equal(isAtlasSettings({ ...saved, ...patch }), false);
    }
    assert.equal(isAtlasSettings(null), false);
});
