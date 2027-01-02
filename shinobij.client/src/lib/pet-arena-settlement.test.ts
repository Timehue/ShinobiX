import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
    isPetArenaPlayerScopeActive,
    normalizePetArenaVersionDecision,
    parseWarfrontRewardSeal,
    petBattleSettlementBlocksExit,
    responseBelongsToPetArenaPlayer,
} from "./pet-arena-settlement";

const appSource = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const arenaSource = readFileSync(new URL("../screens/PetArena.tsx", import.meta.url), "utf8");

test("an ordinary pet duel never reports a result for a saved clan challenge", () => {
    assert.doesNotMatch(appSource + arenaSource, /onClanWarBattleEnd|\/api\/clan\/war\/report/);
    assert.match(arenaSource, /battleSeal\.reportKey/);
});

test("Pet Arena keeps its lobby Back action separate from a battle-result dismissal", () => {
    assert.match(arenaSource, /className="pet-arena-return"[\s\S]{0,150}onClick=\{leavePetArena\}/);
    assert.match(arenaSource, /const leavePetArena = \(\) => \{\s*if \(canLeaveCurrentPetBattle\(\)\) setScreen\(returnScreen\)/);
    const resultExit = arenaSource.slice(arenaSource.indexOf('const leaveCurrentPetBattle ='), arenaSource.indexOf('const leavePetArena ='));
    assert.match(resultExit, /setBattleReady\(false\)/);
    assert.match(resultExit, /if \(forcedReturnScreen\) setScreen\(forcedReturnScreen\)/);
    assert.doesNotMatch(resultExit, /setScreen\(returnScreen\)/);
    assert.match(arenaSource, /onExit=\{leaveCurrentPetBattle\}/);
});

test("Pet Arena settlement scope expires on unmount or an in-place account swap", () => {
    const origin = { playerName: "Kaito", generation: 4 };

    assert.equal(isPetArenaPlayerScopeActive(origin, origin, true), true);
    assert.equal(isPetArenaPlayerScopeActive(origin, { playerName: "Kaede", generation: 5 }, true), false);
    assert.equal(isPetArenaPlayerScopeActive(origin, origin, false), false);
});

test("stale same-account snapshots remain distinct from foreign-account responses", () => {
    assert.equal(normalizePetArenaVersionDecision(false), "stale");
    assert.equal(normalizePetArenaVersionDecision("stale"), "stale");
    assert.equal(normalizePetArenaVersionDecision("foreign"), "foreign");
    assert.equal(normalizePetArenaVersionDecision(true), "accepted");
    assert.equal(normalizePetArenaVersionDecision(undefined), "accepted");
});

test("authoritative character receipts cannot cross player identities", () => {
    const origin = { playerName: "Kaito", generation: 2 };

    assert.equal(responseBelongsToPetArenaPlayer(origin, "kAiTo"), true);
    assert.equal(responseBelongsToPetArenaPlayer(origin), true);
    assert.equal(responseBelongsToPetArenaPlayer(origin, "Rill"), false);
});

test("Warfront proofs bind the token and report identity to the server-minted seed", () => {
    const now = 1_000_000;
    const canonicalConfig = {
        theme: "forest",
        stance: "balanced",
        doctrine: "none",
        buyPolicy: "balanced",
        opponentBuyPolicy: "balanced",
        opponentStance: "balanced",
        opponentDoctrine: "vanguard",
    } as const;
    const bluePets = Array.from({ length: 4 }, (_, index) => ({
        id: `pet-${index}`,
        name: `Pet ${index}`,
        rarity: "standard",
        level: 20,
        xp: 0,
        maxLevel: 100,
        hp: 300,
        attack: 50,
        defense: 40,
        speed: 30,
        jutsus: [],
        unlockedForPve: true,
    }));
    const authority = {
        ...canonicalConfig,
        bluePets,
        redPets: bluePets.map((pet, index) => ({ ...pet, id: `rival-${index}`, name: `Rival ${index}` })),
        expiresAt: now + 30 * 60_000,
        matchDurationMs: 10 * 60_000,
        settleAfter: now + 10 * 60_000,
        safePlaybackForMs: 30 * 60_000,
    };
    assert.deepEqual(
        parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, ...authority }),
        { token: "sealed-proof", seed: 7301, reportKey: "7301:tactical", ...authority },
    );
    assert.deepEqual(
        parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, reportKey: "7301:tactical", ...authority }),
        { token: "sealed-proof", seed: 7301, reportKey: "7301:tactical", ...authority },
    );
    assert.equal(parseWarfrontRewardSeal({ token: "sealed-proof", seed: "7301", ...authority }), null);
    assert.equal(parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, reportKey: "1:tactical", ...authority }), null);
    assert.equal(parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, ...authority, theme: "ocean" }), null);
    assert.equal(parseWarfrontRewardSeal({ token: "", seed: 7301, ...authority }), null);
    assert.equal(parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301 }), null);
    assert.equal(parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, ...authority, opponentStance: "adaptive", opponentDoctrine: "none" }), null);
    assert.equal(parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, ...authority, bluePets: bluePets.slice(0, 3) }), null);
    assert.equal(parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, ...authority, redPets: authority.redPets.slice(0, 3) }), null);
    assert.equal(parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, ...authority, safePlaybackForMs: 19 * 60_000 }), null);

    const realDateNow = Date.now;
    Date.now = () => now + 24 * 60 * 60_000;
    try {
        assert.ok(parseWarfrontRewardSeal({ token: "sealed-proof", seed: 7301, ...authority }), "a fast device clock must not reject server-relative playback authority");
    } finally {
        Date.now = realDateNow;
    }
});

test("Pet Arena's App boundary reports foreign and stale responses separately", () => {
    assert.match(appSource, /screen === "petArena"[\s\S]*onServerVersion=\{acceptExternalSaveVersion\}/);
    assert.match(appSource, /onVersionedCharacter=\{\(next, version, origin\) => saveConflictAccountKey\(next\.name\) === saveConflictAccountKey\(origin\)/);
    assert.match(appSource, /commitVersionedCharacter\(next, version\) \? "accepted" : "stale"\) : "foreign"/);
    assert.match(arenaSource, /if \(decision === "foreign"\)[\s\S]*return false;/);
    assert.match(arenaSource, /if \(decision === "stale"\) return true;\s*if \(!onVersionedCharacter\) updateCharacter/);
    assert.doesNotMatch(arenaSource, /clearSpentConsumables|clearPetBattleConsumables/);
});

test("every authoritative Pet Arena result exposes an idempotent retry receipt", () => {
    // Only these two settle under a literal kind; "party" and "casual" come from
    // the one ternary asserted a few lines below, not from separate call sites.
    for (const kind of ["tactical", "ranked"] as const) {
        assert.match(arenaSource, new RegExp(`kind: "${kind}"`));
    }
    // A player challenge settles as "party" or "casual" depending on the format
    // the two sides agreed to. Both come from ONE settlement now, because both
    // are the same thing: a server-sealed duel this screen only watched.
    assert.match(arenaSource, /kind: isParty \? "party" : "casual"/);
    assert.match(arenaSource, /onClick=\{retryPetSettlement\}>Try again</);
    // No duel this screen starts freezes an input log any more, because none of
    // them is fought here: a challenge is resolved when it is accepted, a
    // wanderer at mint, ranked at its token. An input log proves which buttons
    // a LOCAL fight pressed, and there is no local fight left to prove.
    assert.doesNotMatch(arenaSource, /livePartyDuel/);
    assert.doesNotMatch(arenaSource, /inputLog/);
    // The legacy engine is gone from this screen entirely — the real guarantee
    // behind all of the above. Matched as a closing import specifier (`…live"`)
    // rather than a bare substring, because `pet-duel-live-roster` is a
    // DIFFERENT module that shares the prefix: it is the fail-closed 2v2 roster
    // guard this screen is required to keep, and a substring match would read
    // that guard as the legacy engine and fail.
    // Plain substring checks rather than a built RegExp. The escaping this used
    // to do (`replace(/-/g, "\\-")`) was both pointless — `-` carries no meaning
    // outside a character class — and the exact hand-rolled-sanitizer shape
    // CodeQL flags, since it never escaped a backslash. There is nothing here a
    // regex buys: the needle is a literal module name followed by the quote that
    // closes its import specifier.
    for (const legacy of ["pet-duel-sim", "pet-duel-cinematic", "pet-duel-live"]) {
        for (const quote of ['"', "'"]) {
            assert.equal(arenaSource.includes(`${legacy}${quote}`), false,
                `${legacy} is the retired engine and must not be imported here`);
        }
    }
    assert.doesNotMatch(arenaSource, /unrewarded:\$\{/);
    assert.match(arenaSource, /const canLeaveCurrentPetBattle = \(blocksExit = petSettlementBlocksExit\)[\s\S]*if \(blocksExit\)/);
    const receiptSource = readFileSync(new URL("./pet-battle-receipt.ts", import.meta.url), "utf8");
    assert.match(receiptSource, /response\.status === 425[\s\S]*PetSettlementRetryError/,
        "a legitimate early Warfront settlement must preserve the server retry interval");
    assert.match(arenaSource, /window\.setTimeout\(\(\) => \{[\s\S]*runPetSettlementAttempt\(attempt\)/,
        "the pending authoritative receipt must retry automatically instead of stranding the result screen");
});

test("rewarded Warfront exit waits only until its exact receipt is recoverable", () => {
    assert.equal(petBattleSettlementBlocksExit(null), false, "ordinary screens do not invent a missing receipt");
    assert.equal(petBattleSettlementBlocksExit(null, true), true, "a rewarded terminal frame waits for its receipt attempt");
    assert.equal(petBattleSettlementBlocksExit("pending", true), true);
    assert.equal(petBattleSettlementBlocksExit("error", true), true, "recoverable failure keeps the receipt on screen");
    assert.equal(petBattleSettlementBlocksExit("settled", true), false);
    assert.match(arenaSource, /settlementPending=\{warfrontSettlementPending\}/);
    assert.match(arenaSource, /canLeaveCurrentPetBattle\(warfrontSettlementBlocksExit\)/);
    assert.match(arenaSource, /warfrontSettlementPending && !warfrontReceiptQueued/);
    const exitGuard = arenaSource.slice(arenaSource.indexOf("const warfrontSettlementBlocksExit"), arenaSource.indexOf("const warfrontResultActionsLocked"));
    assert.doesNotMatch(exitGuard, /vsAi/, "deployment and unfinished playback must not require a nonexistent result receipt");
});

test("a rewarded Warfront keeps authoritative Witness progress and its final Chronicle ceremony on the result screen", () => {
    const warfront = readFileSync(new URL("../components/PetWarfrontRite.tsx", import.meta.url), "utf8");
    assert.match(arenaSource, /resultSupplement=\{chronicleProgress \|\| chronicleCeremony \? \([\s\S]*chronicleProgress \? <PetChronicleProgress receipt=\{chronicleProgress\} \/> : null[\s\S]*chronicleCeremony \? \([\s\S]*<PetChronicleCeremony/);
    assert.match(arenaSource, /resultActionsLocked=\{warfrontResultActionsLocked\}/);
    assert.match(arenaSource, /petBattleSettlementBlocksExit\([\s\S]*Boolean\(arenaMatch\?\.vsAi\)/);
    assert.match(warfront, /\{resultSupplement\}/);
    assert.match(warfront, /disabled=\{resultActionsLocked\}/);
    assert.match(warfront, /\{settlementPending \?/);
    // Fight Again survives only on the WARFRONT result screen, which is what
    // this test is about. The duel screen no longer offers it at all: every
    // fight it starts is spent when it resolves (a challenge is consumed, a
    // ranked pairing is consumed, a wanderer is cooled down on the World Map),
    // and the replay player it now renders has no such control to withhold.
    assert.doesNotMatch(arenaSource, /onFightAgain/);
});

test("rewarded Warfronts render and settle only the server-minted seed", () => {
    const mintStart = arenaSource.indexOf("function mintWarfrontToken");
    const reportStart = arenaSource.indexOf("function reportTacticalArenaResult", mintStart);
    const queueStart = arenaSource.indexOf("function queueSealedWarfront");
    const startMatchStart = arenaSource.indexOf("async function startArenaMatch", queueStart);
    assert.ok(mintStart >= 0 && reportStart > mintStart);
    assert.ok(queueStart >= 0 && startMatchStart > queueStart);
    const mintSource = arenaSource.slice(mintStart, reportStart);
    const queueSource = arenaSource.slice(queueStart, startMatchStart);

    assert.doesNotMatch(mintSource, /\bseed\b/);
    assert.doesNotMatch(mintSource, /\breportKey\b/);
    assert.match(arenaSource, /const sealRequest = mintWarfrontToken\(blue\.slice\(0, n\), scope, matchConfig\)/);
    assert.match(arenaSource, /const blue = seal\.bluePets\.map/);
    assert.match(arenaSource, /const red = seal\.redPets\.map/);
    assert.match(arenaSource, /localPetsById\.get\(pet\.id\)[\s\S]*cosmetic\?\.image[\s\S]*cosmetic\?\.bodyImage/);
    assert.match(queueSource, /blue: autoRoleTeam\(blue, blue\.length\)[\s\S]*red: autoRoleTeam\(red, red\.length\)[\s\S]*seed: seal\.seed[\s\S]*theme: seal\.theme[\s\S]*buyPolicy: seal\.buyPolicy/);
    assert.doesNotMatch(queueSource, /Math\.random|Date\.now|seed\s*=/,
        "the queued rewarded replay must freeze the server seal's seed without local derivation or mutation");
    assert.match(arenaSource, /startArenaMatch\(selectedTacticalPets, \[\], [^\n]+true\)/);
    assert.match(arenaSource, /playerPetIds: bluePets\.map\(\(p\) => p\.id\),[\s\S]*stance: config\.stance/);
    // The Rite is decided by the sealed bands + the sealed seed + the plan the
    // player commits (deployment and re-form locks). The renderer therefore takes
    // the seed and the two bands and nothing else that could shift the outcome.
    assert.match(arenaSource, /<PetWarfrontRite\b/);
    assert.match(arenaSource, /blue=\{arenaMatch\.blue\} red=\{arenaMatch\.red\} seed=\{arenaMatch\.seed\}/);
    assert.match(arenaSource, /const matchConfig = sealedPlans[\s\S]*theme: "central" as WfTheme/,
        "shared PvP replays must not derive different gameplay hazards from each participant's village");
    assert.doesNotMatch(arenaSource, /allowReseed=/);
    assert.match(arenaSource, /seal\.seed !== m\.seed[\s\S]*seal\.theme !== m\.theme[\s\S]*seal\.reportKey !== reportKey[\s\S]*seal\.stance !== m\.stance[\s\S]*seal\.doctrine !== m\.doctrine[\s\S]*seal\.buyPolicy !== m\.buyPolicy[\s\S]*seal\.opponentBuyPolicy !== m\.opponentBuyPolicy[\s\S]*seal\.opponentStance !== m\.opponentStance/);
    assert.match(arenaSource, /seal\.redPets\.map\(\(pet\) => pet\.id\)[\s\S]*rivalPetIds/);
    assert.match(arenaSource, /battleToken: seal\.token/);
    // The whole client-side transcript: the deployment plus all re-form locks. The
    // server re-runs the duel chain from it and pays from ITS OWN winner, so no
    // outcome, reward or duel result may appear in this payload.
    assert.match(arenaSource, /warfrontPlan: \{[\s\S]*formation: plan\.formation,[\s\S]*deployment: plan\.deployment,[\s\S]*reformAfterClash: plan\.reformAfterClash,[\s\S]*reformDeployment: plan\.reformDeployment \?\? null,[\s\S]*reforms: plan\.reforms \?\? \[\]/);
    assert.match(arenaSource, /if \(!r\.ok\)[\s\S]*payload\?\.error[\s\S]*Retry-After[\s\S]*warfrontSetupErrorRef\.current/);
    assert.match(arenaSource, /Retry to recover any existing battle seal safely/);
    assert.match(arenaSource, /resumeOnly: true/);
    const emptyResume = arenaSource.match(/if \(response\.status === 204\) \{([^{}]*)\}\s*if \(!response\.ok\)/)?.[1] ?? "";
    assert.match(emptyResume, /if \(requestedSpar\.current && playerAuthorityIsActive\(scope\)\) sendDirectPetChallenge\(requestedSpar\.current\);\s*return null;\s*$/,
        "only the current viewer's invitation can open the picker after the server confirms no active seal");
    assert.doesNotMatch(emptyResume, /response\.json|mintWarfrontToken|startArenaMatch|fetch\(/);
    assert.match(arenaSource, /warfrontResumeProbeScopeRef[\s\S]*void resumeOwnedWarfront\(scope\)/);
    assert.match(arenaSource, />Warfront needs attention</);

    // The lobby must describe the mode the player is about to play. Pin the
    // Beastbound Warfront rules here so retired lane-war and sequential-duel copy cannot
    // drift back onto the screen where the player commits their formation.
    const setupSource = arenaSource.slice(arenaSource.indexOf("BATTLE LAWS"), arenaSource.indexOf("Full-screen game-mode overlays"));
    assert.doesNotMatch(setupSource, /War Council|Auto-Attack|Auto-Guard|coin shop/);
    assert.doesNotMatch(setupSource, /THREE LANES|Ward Tower|Gate Warden|Hollow Omen/i,
        "the lobby must not advertise the retired three-lane mode");
    assert.match(setupSource, /BEASTBOUND WARFRONT · FORMATION COMBAT/);
    // The laws shown must be the laws FOUGHT: four freely deployed pets, ten
    // tactical cells, terrain-aware formation combat, and ordered re-form locks.
    assert.match(setupSource, /Deploy all four/, "the lobby must explain that the full band is deployed");
    assert.match(setupSource, /four of ten cells/, "the lobby must advertise the real deployment freedom");
    assert.match(setupSource, /shoji, cover, smoke, range, and roles/i,
        "the lobby must explain why this is tactical rather than a collision brawl");
    assert.match(setupSource, /Best of three/, "the match is best-of-three clashes");
    assert.match(setupSource, /RE-FORM/, "the one mid-match decision must be advertised");
    assert.doesNotMatch(setupSource, /once per Rite/i,
        "a re-form is offered after every clash that does not end the Rite, not once per match");
    const retiredSequentialCopy = /Winner stays in|stays in wounded|one duel at a time|SWAP TOKEN|batting order/i;
    assert.doesNotMatch(setupSource, retiredSequentialCopy,
        "that is the retired sequential design — the Rite fights all eight at once");
    // The Battle Plan panel renders in this lobby, but its tips are defined in
    // BattlePlan near the top of the file, outside the slice above. Scan that
    // component too. The line-ending match tolerates a CRLF checkout. The guard
    // needs the tip TEXT inside the slice, not just its container: tips moved to
    // a constant or a child component would otherwise pass this ban unscanned.
    const battlePlanSource = arenaSource.match(/function BattlePlan\([\s\S]*?\n\}\r?\n/)?.[0] ?? "";
    assert.match(battlePlanSource, /className="bp-tips">\s*<div>(?:<GameArtIcon [^>]*\/>\s*)?[^<{]+<\/div>/,
        "the scan must reach the Battle Plan tip text the lobby renders — if the tips move, move this scan with them");
    assert.doesNotMatch(battlePlanSource, retiredSequentialCopy,
        "the Battle Plan tips describe the retired sequential design — the Rite fights all eight at once");
    // Composition is the player's call (owner ruling 2026-09-01): the lobby must
    // not advertise an element requirement that no longer exists.
    assert.doesNotMatch(setupSource, /needs \d+ different elements|three or more elements/i,
        "there is no element requirement — do not re-advertise one");
});

test("a paced Warfront kickoff waits on its button, keeps its sealed band, and resets with the account", () => {
    const mintStart = arenaSource.indexOf("function mintWarfrontToken");
    const reportStart = arenaSource.indexOf("function reportTacticalArenaResult", mintStart);
    assert.ok(mintStart >= 0 && reportStart > mintStart);
    const mintSource = arenaSource.slice(mintStart, reportStart);
    // One resend, and only for the server's own kickoff-pace refusal.
    assert.match(mintSource, /if \(r\.status !== 429 \|\| attempt > 0\) break;/);
    assert.match(mintSource, /pace\?\.code !== "WARFRONT_KICKOFF_PACE"/);
    assert.match(mintSource, /if \(!await waitOutWarfrontPace\(/);
    // The countdown belongs to one player: an in-place account swap purges it
    // with the rest of the battle-owned state.
    const purgeStart = arenaSource.indexOf("every battle-owned value so the incoming player");
    const purgeEnd = arenaSource.indexOf("}, [character.name]);", purgeStart);
    assert.ok(purgeStart >= 0 && purgeEnd > purgeStart);
    const purge = arenaSource.slice(purgeStart, purgeEnd);
    assert.match(arenaSource, /const needsWarfrontCheck = !pendingPetBattleOpponent && !pendingArenaMatch && !pendingArenaResponse;/);
    assert.match(arenaSource, /\[warfrontSetupPending, setWarfrontSetupPending\] = useState\(needsWarfrontCheck\)/);
    assert.match(purge, /setWarfrontSetupPending\(needsWarfrontCheck\);/);
    assert.match(purge, /warfrontSetupInFlightRef\.current = null/);
    assert.match(purge, /resetPetSettlement\(\)/);
    assert.match(purge, /setWarfrontPaceSeconds\(null\);/);
    // The waiting kickoff already carries its four pets, so the grid may not
    // show a different band while it waits.
    assert.match(arenaSource, /pickGrid\(tacticalPicks, setTacticalPicks, tacticalSize, warfrontPaceSeconds !== null\)/);
    assert.match(arenaSource, /disabled=\{atMax \|\| locked\}/);
});

test("the retired lane war is unreachable from anything a player can open", () => {
    // Arena, co-op, and the offline ranked ladder all use the Rite now. Retained
    // lane-war implementation files must not expose another player-facing mode.
    const coop = readFileSync(new URL("../components/ArenaCoopLobby.tsx", import.meta.url), "utf8");
    for (const source of [arenaSource, coop]) {
        assert.equal(source.includes("PetWarfrontMatch"), false,
            "the lane-war renderer must not be reachable from the arena or co-op");
    }
    assert.match(arenaSource, /PetWarfrontRite/);
    assert.match(coop, /PetWarfrontRite/);
    // Co-op is a SHARED replay: it must take no per-client decisions, or the two
    // machines render different matches from the same seed.
    assert.match(coop, /<PetWarfrontRite[^>]*spectator/);
});

test("a Warfront challenge lets each participant command their own roster against the sealed rival defense", () => {
    const challenge = readFileSync(new URL("./arena-challenge.ts", import.meta.url), "utf8");

    assert.match(arenaSource, /challengerWarfrontPlan,[\s\S]*fetch\('\/api\/player\/challenge'/);
    assert.match(arenaSource, /responderWarfrontPlan: responderPlan/);
    assert.match(arenaSource, /acceptedMatch = parseAcceptedWarfrontMatch\(payload\?\.warfrontMatch\)/);
    assert.match(arenaSource, /if \(!acceptedMatch\) \{[\s\S]*return;[\s\S]*startArenaMatch\(acceptedMatch\.red, acceptedMatch\.blue, acceptedMatch\.seed, false,[\s\S]*\{ blue: acceptedMatch\.plans\.red, red: acceptedMatch\.plans\.blue \}/,
        "the responder must replay the server-accepted roster, seed, and plans in their own orientation");
    assert.doesNotMatch(arenaSource, /startArenaMatch\(myTeam, blue,/,
        "mutable local pets must not replace the accepted server snapshots");
    assert.match(arenaSource, /if \(!response\.ok\)[\s\S]*The Warfront challenge acceptance could not be confirmed[\s\S]*Reopen the invitation to check for an active battle/);
    assert.doesNotMatch(arenaSource, /Network error accepting the Warfront challenge\. Nothing was started/,
        "a lost acceptance response must not promise the server started no battle");
    assert.match(arenaSource, /startArenaMatch\(pendingArenaMatch\.blue,[\s\S]*pendingArenaMatch\.plans\)/);
    assert.match(challenge, /plans: \{ blue: bluePlan, red: redPlan \}/);
    assert.match(arenaSource, /<PetWarfrontRite[\s\S]*red=\{arenaMatch\.red\}/,
        "each participant commands their own band against the sealed rival one");
});
