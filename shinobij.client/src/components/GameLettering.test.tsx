import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GameLettering } from "./GameLettering";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

function lettering(text: string, compact = false) {
    return renderToStaticMarkup(<GameLettering text={text} compact={compact} />);
}

test("each painted destination keeps a text label and ships its selected WebP", () => {
    const headings = [
        "Town Hall", "Mission Hall", "Bank", "Shop", "Clan Hall", "Logbook", "Story Hall", "Settings",
        "Village overview", "Village priorities", "Training Grounds", "Jutsu Training Hall", "Messages",
        "Jutsu Loadout", "Battle Arena", "Celestial Tower", "Weekly Boss", "Arena District", "Hall of Legends",
        "Premium Shop", "Shinobi Council Hall", "Grand Marketplace", "Battle Towers", "Endless Tower",
        "Users", "Village War", "Sector War Map", "The Catacombs", "Shinobi Outpost", "Your Companions",
        "Bloodline Awakening", "Sunscar Festival", "The Fourfold Breach", "The Hollow Gate Reckoning",
        "A Place to Rest", "A New Generation",
        "Echoes of War", "Pet Colosseum", "The Colosseum", "Pet Yard", "Tavern", "Hospital", "Noodle Den",
    ];
    const labels = [
        "Battle Arena", "Story Hall", "Town Hall", "Bank", "Shop", "Clan Hall", "Hospital", "Mission Hall",
        "Noodle Den", "Tavern", "Stat Training", "Jutsu Training", "World Map", "Pet Home", "Home", "Card Hall",
    ];

    for (const compact of [false, true]) {
        const images = new Set<string>();
        for (const title of compact ? labels : headings) {
            const markup = lettering(title, compact);
            assert.ok(markup.includes(`<span class="ink-lettering-text">${title}</span>`), title);
            assert.match(markup, /<img alt=""/);
            const src = markup.match(/<img [^>]*src="(\/ui\/ink\/[a-z-]+\.webp)"/)?.[1];
            assert.ok(src, title);
            assert.equal(images.has(src), false, title);
            images.add(src);
            const bytes = readFileSync(new URL(`../../public${src}`, import.meta.url));
            assert.equal(bytes.toString("ascii", 8, 12), "WEBP", src);
        }
    }
});

test("village headings reuse shared ink while preserving the full village and unknown names", () => {
    for (const name of ["Tavern", "Hospital"]) {
        const markup = lettering(`Stormveil ${name}`);
        assert.ok(markup.includes(`>Stormveil ${name}</span>`));
        assert.ok(markup.includes(`/ui/ink/${name.toLowerCase()}.webp`));
    }
    assert.ok(lettering("Battle Arena").includes("battle-arena-title.webp"));
    assert.ok(lettering("Battle Arena", true).includes("/battle-arena.webp"));
    assert.equal(lettering("New & Unpainted"), "New &amp; Unpainted");
    assert.equal(lettering("Hall of Legends", true), "Hall of Legends");
});
