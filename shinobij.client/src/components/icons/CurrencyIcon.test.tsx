import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

test("currency plates keep their 52% glyphs and fetch copies sized for the mark", async () => {
    const { ShinobiCurrencyIcon } = await import("./GameIcon");
    for (const [name, art] of [["ryo", "ryo"], ["medal", "crown"]] as const) {
        const glyph = (size: number) => renderToStaticMarkup(<ShinobiCurrencyIcon name={name} size={size} />);
        assert.ok(glyph(19).includes(`/ui/icon-96/${art}.webp`));
        assert.match(glyph(19), /width:52%;height:52%/);
        assert.ok(!glyph(132).includes("/ui/icon-96/"));
    }
});
