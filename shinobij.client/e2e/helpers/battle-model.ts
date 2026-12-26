import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import sharp from "sharp";
import { MODEL_WEAPONS, type ModelWeapon } from "../../../shared/model-medallions";

/** Exercise the real immutable-object loader with the game's public artwork.
 * Delay the seal page until halfway through the windup. */
export async function installBattleModel(page: Page, corruptGuard = false, combatWeapon?: ModelWeapon) {
    const files = new Map<string, Buffer>();
    const put = (data: Buffer, suffix = ".webp") => {
        const key = createHash("sha256").update(data).digest("hex") + suffix;
        files.set(key, data);
        return key;
    };
    const activity = async (row: number) => {
        const layers = await Promise.all(["practice", "reactions"].map(async (name, i) => ({
            input: await sharp("public/residence/" + name + ".webp")
                .extract({ left: 0, top: row * 192, width: 768, height: 192 }).png().toBuffer(),
            left: 0, top: i * 192,
        })));
        return put(await sharp({ create: { width: 768, height: 384, channels: 4, background: "#00000000" } })
            .composite(layers).webp().toBuffer());
    };
    const assetId = "af".repeat(16);
    const guide = combatWeapon && await sharp("../workers/avatar-model/weapon-poses-v1.webp")
        .extract({ left: 0, top: MODEL_WEAPONS.indexOf(combatWeapon) * 512, width: 1024, height: 512 })
        .resize(768, 384).webp({quality:90}).toBuffer();
    const home = { vanguard: guide ? put(guide) : await activity(3), jutsu: await activity(5) };
    // A valid image served at the wrong digest must never replace the guard.
    if (corruptGuard) files.set(home.vanguard, files.get(home.jutsu)!);
    const battleSprite = put(guide ? await sharp(guide).extract({left:0,top:0,width:192,height:192}).webp().toBuffer()
        : await readFile("public/combat-actors/starters/starter-one-idle.webp"));
    const revision = put(Buffer.from(JSON.stringify({ format: "sector-motion-v2", battleSprite, home, combatWeapon })), ".json");
    const base = "/fixture-art";
    let deliver!: () => void;
    const pending = new Promise<void>(resolve => { deliver = resolve; });
    await page.route("**" + base + "/players/" + assetId + "/*", async route => {
        const filename = new URL(route.request().url()).pathname.split("/").pop()!;
        const body = files.get(filename);
        if (!body) return route.abort();
        if (filename === home.jutsu) await pending;
        return route.fulfill({ body, contentType: filename === revision ? "application/json" : "image/webp" });
    });
    return { model: { assetId, version: revision.slice(0, 64) }, base, deliver };
}
