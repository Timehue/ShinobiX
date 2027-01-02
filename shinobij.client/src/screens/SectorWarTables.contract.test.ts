import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";

/*
 * Wiring contracts for the Sector War Card / Pet / Garrison screens. They pull
 * in stylesheets and the 3D arena, which node tests cannot load, so the
 * decisions live in lib/sector-war-tables.ts and lib/sector-war-garrison-api.ts
 * (tested there) and this file pins that the screens actually use them — and
 * that the screens they share with Clan War and Free Play stay as they were.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const garrison = read("./SectorWarGarrisonAssault.tsx");
const cardScreen = read("./SectorWarCardBattle.tsx");
const duel = read("./ClanWarTileCardDuel.tsx");
const freePlay = read("./CardClashFreePlay.tsx");
const petScreen = read("./SectorWarPetBattle.tsx");
const clanPet = read("./ClanWarPetBattle.tsx");
const petShell = read("../components/PetDuelReplayScreen.tsx");

test("war battle hosts forward shared portraits to their card and pet renderers", () => {
    const app = read("../App.tsx");
    for (const host of ["SectorWarCardBattle", "SectorWarPetBattle", "ClanWarPetBattle"]) {
        assert.match(app, new RegExp(`<${host}[^>]*sharedImages=\\{sharedImages\\}`));
    }
    for (const host of [petScreen, clanPet]) assert.match(host, /<PetDuelReplayScreen[^>]*>[\s\S]*?sharedImages=\{sharedImages\}|sharedImages=\{sharedImages\}/);
    assert.match(petShell, /<PetShowdownReplay[^>]*sharedImages=\{sharedImages\}/);
});

test("a finished assault always reaches its result screen, even under a newer save", () => {
    // `if (... && !onVersionedCharacter(...)) return r;` left the player on
    // "Reporting the outcome…" for good whenever a newer save was installed.
    assert.doesNotMatch(garrison, /!onVersionedCharacter\(/);
    const adopt = garrison.slice(garrison.indexOf("function adoptResult("), garrison.indexOf("const adoptResultFromMount"));
    assert.match(adopt, /onVersionedCharacter\(r\.character, r\._saveVersion\);/);
    assert.match(adopt, /setPhase\("result"\)/);
});

test("a remount shows a finished assault's result instead of starting another", () => {
    assert.match(garrison, /const plan = garrisonMountPlan\(stashed\);/);
    assert.match(garrison, /plan\.kind === "show-result"/);
    assert.match(garrison, /done: true/, "the result marks the hand-off finished");
    assert.match(garrison, /res\.settledPrevious/, "an unreported earlier assault is shown, not resumed");
    assert.match(garrison, /GARRISON_IDLE_LAPSE_MINUTES/, "the idle limit is on screen");
});

test("the Sector War card table seats a defender who arrived first — and only it does", () => {
    assert.match(cardScreen, /joinWhenSeatOpens: true/);
    assert.match(cardScreen, /waitingNote: sectorCardWaitingNote/);
    assert.match(cardScreen, /sectorTableBackLabel\(backScreen\)/, "Back says where it goes");
    assert.match(duel, /if \(!config\.joinWhenSeatOpens \|\| !seatOpen \|\| view \|\| seatJoinInFlight\.current\) return;/);
    assert.match(duel, /config\.doneNote\(won, draw, warResult\)/);
    // The hosts that share the screen set none of it, so they behave as before.
    const clanConfig = duel.slice(duel.indexOf("const CLAN_WAR_DUEL_CONFIG"), duel.indexOf("export function CardClashDuelScreen"));
    assert.ok(clanConfig.length > 0);
    assert.doesNotMatch(clanConfig, /\bjoinWhenSeatOpens\b|\bwaitingNote\b/);
    // Free play names its join-window countdown, but never seats from a poll.
    assert.doesNotMatch(freePlay, /\bjoinWhenSeatOpens\b/);
});

test("the Sector War pet table hands the defender a picker and offers the next duel", () => {
    assert.match(petScreen, /waiting: \(s\) => sectorPetWaiting\(s, me\)/);
    // An open-world battle (an `engageId` in the stash) was not fought at the
    // table, so it offers no next duel there. Every table duel still does.
    assert.match(petScreen, /nextDuel: \(s\) => \(engageId \? null : sectorPetNextDuelLabel\(s, garrison\)\)/);
    assert.match(petShell, /nextDuel\?: \(session: S\) => string \| null;/, "optional: unset keeps the old shell");
    assert.match(petShell, /onExit=\{replayFromCard \? \(\) => setArrivedDecided\(true\) : onBack\}/);
    assert.doesNotMatch(clanPet, /nextDuel/, "the Clan War pet challenge is unchanged");
});

test("an open-world Sector War battle opens the war's own screen, without the table's controls", () => {
    // Pet: the battle was decided before the screen opened, so there is no pet
    // to pick. Only the open battle sets it; the shell's picker is untouched.
    assert.match(petScreen, /const engageId = stashedOpenBattleId\("sectorWarPet\.v1"\);/);
    assert.match(petScreen, /\.\.\.\(engageId \? \{ pickerless: SECTOR_PET_OPEN_BATTLE_STATUS \} : \{\}\)/);
    assert.match(petScreen, /sectorPetState\(character\.name, sectorWarId, garrison, engageId\)/);
    assert.match(petScreen, /sectorPetWatch\(character\.name, sectorWarId, garrison, engageId\)/);
    assert.match(petShell, /pickerless\?: \{ loading: string; missing: string \};/);
    assert.doesNotMatch(clanPet, /pickerless/, "the Clan War pet challenge is unchanged");
    // Card: both seats are named, so nobody is seated from a poll; a called-off
    // duel stops polling; the challenger leaving before it starts calls it off.
    const open = cardScreen.slice(cardScreen.indexOf("...(openDuel ? {"));
    assert.match(open, /joinWhenSeatOpens: false/);
    assert.match(open, /waitingEnded: sectorCardWaitEnded/);
    assert.match(open, /cancelOnLeave: true/);
    assert.match(duel, /\} else if \(config\.cancelOnLeave && !view && !waitEnded\) \{/);
    assert.match(duel, /if \(!stash \|\| !pageVisible \|\| busy \|\| waitEnded\) return;/);
    const clanConfig = duel.slice(duel.indexOf("const CLAN_WAR_DUEL_CONFIG"), duel.indexOf("export function CardClashDuelScreen"));
    assert.doesNotMatch(clanConfig, /\bwaitingEnded\b|\bcancelOnLeave\b/, "the Clan War host behaves as before");
    // Free play has a 90 s join window too: a lapsed table stops polling, and
    // leaving the waiting screen calls it off.
    assert.match(freePlay, /waitingEnded: freePlayWaitEnded/);
    assert.match(freePlay, /cancelOnLeave: true/);
});

test("a battle drawn onto a contest screen that is already showing remounts it", () => {
    // App keeps the screen mounted when asked to show it again, so each screen
    // keys its battle on the stash's generation (lib/use-open-sector-battle.ts).
    assert.match(petScreen, /const generation = useOpenSectorBattleGeneration\("sectorWarPet\.v1"\);/);
    assert.match(petScreen, /<SectorWarPetBattleView key=\{JSON\.stringify\(\[props\.character\.name, generation\]\)\} \{\.\.\.props\} \/>/);
    assert.match(duel, /JSON\.stringify\(\[props\.character\.name, props\.config\.endpoint, props\.config\.stashKey, props\.context\]\)/);
    assert.match(duel, /<DuelTable key=\{key\} \{\.\.\.props\} \/>/);
    assert.match(cardScreen, /const generation = useOpenSectorBattleGeneration\(SECTOR_CARD_CONFIG\.stashKey\);/);
    assert.match(cardScreen, /<SectorWarCardTable key=\{generation\} \{\.\.\.props\} \/>/);
});
