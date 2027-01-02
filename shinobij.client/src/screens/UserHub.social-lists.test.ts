import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SmallPortrait } from "../components/SmallPortrait";

const source = readFileSync(new URL("./UserHub.tsx", import.meta.url), "utf8");

test("User Hub exposes distinct Following, Friends, and Blocked lists", () => {
    assert.match(source, /★ Following/);
    assert.match(source, /♥ Friends/);
    assert.match(source, /⊘ Blocked/);
    assert.match(source, /Add a friend by player name/);
    assert.match(source, /Block a player by name/);
    assert.match(source, /Enter exact player name/);
});

test("Friends and Blocked rows expose reversible list actions", () => {
    assert.match(source, />Remove<\/button>/);
    assert.match(source, />Unblock<\/button>/);
    assert.match(source, /addFriend\(currentName, target\)/);
    assert.match(source, /usePlayerBlocks\(\)/);
    assert.match(source, /await updateBlock\(\{ target: cleanTarget, blocked: value \}\)/);
    const blocks = readFileSync(new URL("../lib/use-player-blocks.ts", import.meta.url), "utf8");
    assert.match(blocks, /\/api\/player\/blocks/);
});

test("a Cinderhold row offers no follow star, as its profile offers no follow", () => {
    // The star used to be pressable and then refused ("You can't challenge or follow NPCs.").
    assert.match(source, /isNpcVillage\(p\.village\) && !isFollowed \? null : \(/);
    assert.match(source, /import \{ isNpcVillage \} from "\.\.\/\.\.\/\.\.\/shared\/npc-village";/);
});

test("directory avatars load lazily so opening Users does not fetch every player's art", () => {
    // Measured live on 2026-11-04: 186 eager avatars (some 0.7-2 MB GIFs shown at
    // 46px) made the Users page a ~10 MB download with only ~52 rows on screen.
    const row = source.slice(source.indexOf("function UserHubRow("));
    assert.match(row, /<SmallPortrait src=\{avatar\} name=\{p\.name\}\s*\/>/);
    const original = Object.getOwnPropertyDescriptor(globalThis, "React");
    try {
        Object.defineProperty(globalThis, "React", { configurable: true, value: React });
        const render = (loading?: "lazy" | "eager") => renderToStaticMarkup(
            React.createElement(SmallPortrait, { src: "/test.webp", name: "Reed", loading }),
        );
        const avatarImg = render().match(/<img\s[^>]*>/)?.[0];
        assert.ok(avatarImg, "directory should render the supplied image");
        assert.match(avatarImg, /src="\/test\.webp"/);
        assert.match(avatarImg, /loading="lazy"/);
        assert.match(avatarImg, /decoding="async"/);
        assert.match(render("eager"), /<img\s[^>]*loading="eager"/);
    } finally {
        if (original) Object.defineProperty(globalThis, "React", original);
        else Reflect.deleteProperty(globalThis, "React");
    }
});
