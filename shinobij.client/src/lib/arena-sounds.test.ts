import assert from "node:assert/strict";
import test from "node:test";
import type { ShowdownEvent } from "../../../shared/pet-showdown-contract";
import { directArenaMove } from "./arena-direction";
import { playArenaHit, playArenaMove } from "./arena-sounds";
import { resetAudioDeliveryProbe } from "./audio-delivery";
import { petImpactGain } from "./pet-combat-sounds";
import { setAudioMuted, setAudioVolume } from "./pet-music";
import { showdownAttackRhythm, showdownCastRelease } from "./pet-showdown-choreography";

type Strike = Extract<ShowdownEvent, { t: "action" }>;

test("a shared palm impact is quieter than the peak of an ultimate", () => {
    assert.ok(petImpactGain("impact-heavy", .86) * .42 < .73 * .32);
    assert.equal(petImpactGain("arena-claw", .73), .73);
    assert.equal(petImpactGain("arena-land", .73), .73);
});

test("battle sounds follow the gesture, then the resolved contact at either speed", t => {
    // Native media goes through the actual mute, rate and cooldown rules.
    // Repeat with delayed completion events so all three voices compete at impact.
    let clock = 10000;
    t.mock.method(performance, "now", () => clock);
    const heard: string[] = [];
    let drawRate = 0;
    let holdEnd = false;
    const active = new Set<Player>();
    class Player {
        src = "";
        playbackRate = 1;
        onended?: () => void;
        play() {
            if (this.src.includes("arena-draw")) drawRate = this.playbackRate;
            heard.push(this.src.split("/").pop()!.split(".")[0]);
            if (holdEnd) active.add(this);
            else this.onended?.();
            return Promise.resolve();
        }
        pause() { active.delete(this); }
    }
    const settings = new Map<string, string>();
    const browser = {
        window: Object.assign(new EventTarget(), { setTimeout, clearTimeout }),
        document: Object.assign(new EventTarget(), { hidden: false }),
        localStorage: {
            getItem: (key: string) => settings.get(key) ?? null,
            setItem: (key: string, value: string) => settings.set(key, value),
        },
        Audio: Player,
    };
    for (const [key, value] of Object.entries(browser)) {
        const before = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { configurable: true, value });
        t.after(() => {
            if (before) Object.defineProperty(globalThis, key, before);
            else Reflect.deleteProperty(globalThis, key);
        });
    }
    resetAudioDeliveryProbe();
    t.after(resetAudioDeliveryProbe);
    setAudioMuted(false);
    setAudioVolume(.6);
    for (const speed of [1, 2.1]) {
        const tails = new Set<string>();
        for (const element of ["Water", "Wind", "Earth", "Lightning", "Fire"]) {
            const target = { id: "first", damage: 120, heal: 0, effectiveness: "neutral", guarded: false, ko: false } as const;
            const hit: Strike = {
                t: "action", actorId: "caster", actorSide: speed === 1 ? "player" : "enemy",
                moveName: "Crest", moveKind: "damage", delivery: "ranged", element, super: true, weight: "heavy",
                targets: [target, { ...target, id: "second", ko: true }], targetId: target.id,
                staminaAfter: 34, meterAfter: 0, overexerted: false,
            };
            const rhythm = showdownAttackRhythm({ delivery: hit.delivery, superMove: true, weight: hit.weight });
            const direction = directArenaMove("starter-" + element.toLowerCase(), element, hit, () => undefined)!;
            const queue: { play: () => void; ms: number }[] = [];
            const start = clock + 4000, duration = 7500 / speed;
            playArenaMove(direction, hit, rhythm, "storm", duration, null);
            assert.deepEqual(heard, [], "preparing the following move cannot start a sound");
            playArenaMove(direction, hit, rhythm, "storm", duration, (play, ms) => queue.push({ play, ms }));
            assert.deepEqual(heard, [], "a cancelled move must be silent");
            for (const { play, ms } of queue.sort((a, b) => a.ms - b.ms)) {
                assert.ok(ms >= 0 && ms < duration * rhythm.contact);
                clock = start + ms;
                play();
            }
            assert.equal(clock, start + duration * showdownCastRelease(rhythm));
            assert.deepEqual(heard.splice(0), ["arena-draw", element === "Wind" ? "arena-wing" : "duel-vanish"]);
            assert.ok(Math.abs((queue[1].ms - queue[0].ms) * drawRate - 765) < .001);
            clock = start + duration * rhythm.contact;
            playArenaHit(hit, true);
            assert.equal(heard.length, 2);
            assert.equal(heard.shift(), "arena-land");
            const material = heard.pop()!;
            assert.equal(material, element === "Wind" ? "arena-gust" : "duel-" + element.toLowerCase());
            tails.add(material);
            // A native decoder may finish the charge without notifying the page
            // until after contact. Its slot must be available for the element.
            const repeat = clock + 4000;
            holdEnd = true;
            for (const { play, ms } of queue) {
                clock = repeat + ms;
                play();
            }
            assert.equal(active.size, 2);
            const [draw, release] = active;
            assert.deepEqual(heard.splice(0), ["arena-draw", element === "Wind" ? "arena-wing" : "duel-vanish"]);
            clock = repeat + duration * rhythm.contact;
            playArenaHit(hit, true);
            assert.deepEqual(heard.splice(0), ["arena-land", material]);
            assert.equal(active.size, 3);
            assert.ok(!active.has(draw) && active.has(release));
            for (const voice of active) voice.onended?.();
            assert.equal(active.size, 0);
            holdEnd = false;
            clock += 2300;
            playArenaHit({ ...hit, targets: [] }, false);
            assert.deepEqual(heard, [], "no impact on a dodged signature");
            playArenaHit({ ...hit, targets: [{ ...target, damage: 0 }] }, false);
            assert.deepEqual(heard.splice(0), ["arena-brace"]);
            clock += 3000;
            setAudioMuted(true);
            for (const { play } of queue) play();
            playArenaHit(hit, true);
            assert.deepEqual(heard, []);
            setAudioMuted(false);
        }
        assert.equal(tails.size, 5, "the struck side keeps the attacking element's character");
    }
    const enemy = { id: "other", damage: 55, heal: 0, effectiveness: "neutral", guarded: false, ko: false } as const;
    const strike: Strike = {
        t: "action", actorId: "local", actorSide: "player", targetId: enemy.id,
        moveName: "Tackle", moveKind: "damage", delivery: "melee", element: "None",
        super: false, weight: "light", targets: [enemy],
        staminaAfter: 35, meterAfter: 12, overexerted: false,
    };
    // At fast speed a completed cast can report its end after the next
    // release. That stale player must not consume one of two light-hit slots.
    holdEnd = true;
    let notifyPrevious: (() => void) | undefined;
    try {
        for (const [id, moveName, actorSide] of [
            ["standard-30", "Brook Newt Weaken", "player"], ["standard-33", "Reed Heron Mist Veil", "enemy"],
        ] as const) {
            const move: Strike = { ...strike, actorSide, delivery: "ranged", moveKind: "debuff", moveName, element: "Water" };
            const direction = directArenaMove(id, move.element, move, () => undefined)!;
            const rhythm = showdownAttackRhythm({ delivery: move.delivery, superMove: false, weight: move.weight });
            const start = clock + 1250;
            playArenaMove(direction, move, rhythm, "grove", 1250, (play, ms) => {
                clock = start + ms;
                play();
            });
            assert.deepEqual(heard.splice(0), ["duel-vanish"]);
            clock = start + 1250 * rhythm.contact;
            playArenaHit(move, false, direction.style);
            assert.deepEqual(heard.splice(0), ["impact-light"], moveName);
            const [release, contact] = active;
            assert.equal(active.size, 2);
            notifyPrevious?.();
            assert.ok(active.has(release) && active.has(contact));
            notifyPrevious = release.onended;
            contact.onended?.();
        }
        notifyPrevious?.();
        assert.equal(active.size, 0);
    } finally {
        for (const voice of active) voice.onended?.();
        holdEnd = false;
    }

    function action(id: string, partial: Partial<Strike>, expectedRelease: string[], contact: string[]) {
        const move = { ...strike, ...partial };
        const profile = directArenaMove(id, move.element, move, () => undefined)!;
        const rhythm = showdownAttackRhythm({ delivery: move.delivery, superMove: move.super, weight: move.weight });
        clock += 5000;
        const start = clock;
        const duration = move.super ? 7500 : 2410;
        playArenaMove(profile, move, rhythm, "grove", duration, (fn, ms) => {
            clock = start + ms;
            fn();
        });
        assert.deepEqual(heard.splice(0), expectedRelease, move.moveName + " motion " + id);
        clock = start + duration * rhythm.contact;
        playArenaHit(move, false, profile.style);
        assert.deepEqual(heard.splice(0), contact, move.moveName + " result " + id);
    }
    const cub = "starter-fire";
    action(cub, {}, [], ["arena-bite"]);
    action("legendary-13", {}, [], ["arena-ram"]);
    action("mythic-15", {}, [], ["arena-claw"]);
    action("mythic-10", {}, ["arena-wing"], ["arena-claw"]);
    action("mythic-10", { targets: [] }, ["arena-wing"], []);
    action("standard-11", {}, ["duel-strike"], ["arena-bite"]);
    action("legendary-20", {}, ["duel-strike"], ["duel-water"]);
    action("starter-lightning-l", { delivery: "ranged", moveName: "Arc Crunch", element: "Lightning" },
        ["arena-bite"], ["duel-lightning"]);
    action("mythic-15", { delivery: "ranged", moveName: "Tempest Roar", element: "Wind" },
        ["arena-snarl"], ["arena-gust"]);
    action("legendary-13", { delivery: "ranged", moveName: "Icefall", element: "Water", moveKind: "freeze" },
        ["duel-vanish"], ["duel-fracture"]);
    action("legendary-1", { delivery: "ranged", moveName: "Tempest Hawk Lightning Snare", element: "Lightning", moveKind: "slow" },
        ["duel-vanish"], ["duel-lightning"]);
    action("legendary-13", { delivery: "ranged", moveName: "Armored Polar Bear Frost Shackle", element: "Water", moveKind: "slow" },
        ["duel-vanish"], ["duel-fracture"]);
    action("mythic-10", { delivery: "ranged", moveName: "Cinder Crown", element: "Fire", moveKind: "mark" },
        ["duel-vanish"], ["impact-light"]);
    action(cub, { targets: [{ ...enemy, coveredBy: "partner", prevented: 55 }] }, [], ["arena-brace"]);
    action(cub, { targets: [{ ...enemy, guarded: true }] }, [], ["arena-brace"]);
    const aid = { ...enemy, damage: 0 };
    const howl = { delivery: "self", moveName: "Oni Rage Howl", element: "Earth", moveKind: "buff", targetId: "local" } as const;
    action("mythic-4", { ...howl, targets: [{ ...aid, id: "local", applied: "buff" }] }, [], ["arena-snarl"]);
    action("mythic-4", { ...howl, targets: [{ ...aid, id: "local", applied: "failed" }] }, [], []);
    action("mythic-14", { ...howl, moveName: "Gravepeak Aura", targets: [{ ...aid, id: "local", applied: "buff" }] }, [], []);
    const cast = (moveKind: string, applied: string, heal: number, cue: string[]) =>
        action(cub, { delivery: "self", moveName: moveKind, moveKind, targets: [{ ...aid, applied, heal }] }, [], cue);
    cast("heal", "heal", 20, ["arena-restore"]);
    cast("heal", "heal", 0, []);
    cast("cleanse", "cleanse", 0, ["arena-restore"]);
    cast("protect", "failed", 0, []);
    cast("rest", "rest", 0, []);
    cast("cover", "cover", 0, ["arena-brace"]);
    cast("barrier", "shield", 0, ["arena-brace"]);
    action(cub, { moveKind: "lifesteal", targets: [enemy, { ...aid, id: "local", heal: 35 }] }, [], ["arena-bite"]);
    action(cub, { moveKind: "lifesteal", targets: [
        { ...enemy, guarded: true }, { ...aid, id: "local", heal: 18 },
    ] }, [], ["arena-brace"]);
});
