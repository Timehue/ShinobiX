/*
 * The default (starter) avatar must stay a static path.
 *
 * Every new player leaves the creator with one of the two starter presets — a
 * .webp that ships in the client bundle. The publish step used to swap that path
 * for the base64 copy it uploads to the shared bucket, which meant the DEFAULT
 * avatar (the one nearly everyone has) was served through /api/img + a Postgres
 * read instead of the bundled file, and the save clamp then stripped it because
 * a data URL is not an allowlisted preset. Result: initials whenever the shared-
 * image manifest was slow or failed.
 *
 * The bucket still receives the data URL — that is how OTHER players resolve the
 * portrait by name — but the character keeps the path.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Character } from "../../types/character";
import { characterForFirstSave, keepsPresetPath } from "./starterAvatarSave";
import { publishStarterAvatarForCharacter } from "./starterAvatarPublish";
import { STARTER_AVATARS } from "./characterCreatorCopy";
import { isPresetAvatar } from "../../lib/entitlements";

describe("starter avatar path retention", () => {
    it("keeps every avatar the creator can actually offer", () => {
        assert.ok(STARTER_AVATARS.length > 0);
        for (const avatar of STARTER_AVATARS) {
            assert.equal(keepsPresetPath(avatar.image), true, `${avatar.id} (${avatar.image})`);
        }
    });

    // The load-bearing coupling: anything we keep as a path MUST also be
    // recognised by the entitlement allowlist, or the save clamp reverts it and
    // the default avatar is stripped all over again.
    it("only keeps paths the save clamp will accept from a non-subscriber", () => {
        for (const avatar of STARTER_AVATARS) {
            assert.equal(isPresetAvatar(avatar.image), true, `${avatar.id} (${avatar.image})`);
        }
    });

    it("adopts the published copy for a custom (non-preset) source", () => {
        assert.equal(keepsPresetPath("data:image/webp;base64,AAAA"), false);
        assert.equal(keepsPresetPath("/api/img?id=avatar%3Asloth"), false);
        assert.equal(keepsPresetPath(""), false);
    });
});

describe("first save and portrait publication", () => {
    const preset = { name: "Reed", avatarImage: STARTER_AVATARS[0].image } as Character;
    const custom = { name: "Reed", avatarImage: "data:image/gif;base64,AAAA" } as Character;

    it("saves a preset before a pending upload settles and handles a late rejection", async context => {
        const warning = context.mock.method(console, "warn", () => {});
        let reject!: (reason: Error) => void;
        const stalled = new Promise<Character>((_, fail) => { reject = fail; });
        const first = await Promise.race([characterForFirstSave(preset, stalled), Promise.resolve(null)]);
        assert.equal(first, preset);
        reject(new Error("upload interrupted"));
        await Promise.resolve();
        assert.equal(warning.mock.calls.length, 1);
    });

    it("keeps a successful custom image and bounds the wait for a stalled one", async context => {
        context.mock.timers.enable({ apis: ["setTimeout"] });
        const compact = { ...custom, avatarImage: "data:image/webp;base64,BBBB" };
        assert.equal(await characterForFirstSave(custom, Promise.resolve(compact)), compact);
        const pending = characterForFirstSave(custom, new Promise<Character>(() => {}));
        context.mock.timers.tick(12_000);
        assert.equal(await pending, custom);
    });

    it("does not upload or apply an obsolete character's portrait", async context => {
        let current = false;
        const request = context.mock.method(globalThis, "fetch", async () => {
            current = false;
            return new Response(null, { status: 204 });
        });
        const published = context.mock.fn();
        await publishStarterAvatarForCharacter(custom, published, () => current);
        assert.equal(request.mock.calls.length, 0);
        current = true;
        await publishStarterAvatarForCharacter(custom, published, () => current);
        assert.equal(request.mock.calls.length, 1);
        assert.equal(published.mock.calls.length, 0);
    });
});
