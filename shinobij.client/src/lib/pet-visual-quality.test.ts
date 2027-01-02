import { test } from "node:test";
import assert from "node:assert/strict";
import { PET_VISUAL_QUALITY_PRESETS, PET_VISUAL_QUALITY_STORAGE_KEY, petVisualQuality, resolvePetVisualQuality, softwareBattleDpr } from "./pet-visual-quality.ts";

test("CPU rasterization defaults to Low, preserves phone pixels and respects both player and query settings", t => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, "window", previous);
        else Reflect.deleteProperty(globalThis, "window");
    });
    let saved: string | null = null;
    const location = { search: "" };
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
        innerWidth: 1366, location, localStorage: { getItem: () => saved },
    } });
    assert.equal(petVisualQuality(false).id, "medium");
    assert.equal(petVisualQuality(true).id, "low");
    saved = "high";
    assert.equal(petVisualQuality(true).id, "high");
    location.search = "?petQuality=medium";
    assert.equal(petVisualQuality(true).id, "medium");
    assert.equal(softwareBattleDpr(390, 844), 1);
    assert.equal(softwareBattleDpr(768, 1024), softwareBattleDpr(1024, 768));
    assert.ok(softwareBattleDpr(768, 1024) < .7);
    assert.equal(softwareBattleDpr(3840, 2160), .625);
});

test("pet visual quality exposes coherent low, medium, and high budgets", () => {
    assert.equal(resolvePetVisualQuality("low"), PET_VISUAL_QUALITY_PRESETS.low);
    assert.equal(resolvePetVisualQuality("HIGH"), PET_VISUAL_QUALITY_PRESETS.high);
    assert.equal(resolvePetVisualQuality("invalid"), PET_VISUAL_QUALITY_PRESETS.medium);
    assert.ok(PET_VISUAL_QUALITY_PRESETS.low.identityParticles < PET_VISUAL_QUALITY_PRESETS.medium.identityParticles);
    assert.ok(PET_VISUAL_QUALITY_PRESETS.low.ambientParticles < PET_VISUAL_QUALITY_PRESETS.medium.ambientParticles);
    assert.ok(PET_VISUAL_QUALITY_PRESETS.medium.ambientParticles < PET_VISUAL_QUALITY_PRESETS.high.ambientParticles);
    assert.ok(PET_VISUAL_QUALITY_PRESETS.medium.setPieceParticles < PET_VISUAL_QUALITY_PRESETS.high.setPieceParticles);
    assert.ok(PET_VISUAL_QUALITY_PRESETS.low.impactDebris < PET_VISUAL_QUALITY_PRESETS.medium.impactDebris);
    assert.ok(PET_VISUAL_QUALITY_PRESETS.medium.impactSparks < PET_VISUAL_QUALITY_PRESETS.high.impactSparks);
    assert.ok(PET_VISUAL_QUALITY_PRESETS.low.aftermathLayers < PET_VISUAL_QUALITY_PRESETS.high.aftermathLayers);
    assert.ok(PET_VISUAL_QUALITY_PRESETS.low.decalLimit < PET_VISUAL_QUALITY_PRESETS.high.decalLimit);
    assert.equal(PET_VISUAL_QUALITY_PRESETS.low.bloomIntensity, 0);
    assert.equal(PET_VISUAL_QUALITY_PRESETS.low.distortion, false);
    assert.equal(PET_VISUAL_QUALITY_PRESETS.medium.distortion, false);
    assert.equal(PET_VISUAL_QUALITY_PRESETS.high.distortion, true);
    assert.equal(PET_VISUAL_QUALITY_STORAGE_KEY, "petVisualQuality");
});
