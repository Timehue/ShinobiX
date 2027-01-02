import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const app = source("../App.tsx");
const arena = source("../screens/Arena.tsx");
const petArena = source("../screens/PetArena.tsx");
const dungeon = source("../screens/Dungeon.tsx");
const coop = source("../components/ArenaCoopLobby.tsx");
const clanWar = source("../screens/ClanWarPetBattle.tsx");
const sectorWar = source("../screens/SectorWarPetBattle.tsx");
const petLadder = source("../screens/PetLadder.tsx");

test("outgoing and public Arena pet challenges consume entitlement-projected pets", () => {
    assert.match(arena, /const combatEligiblePets = activeCarriedPets<Pet>\(character\)/);

    const challenge = arena.slice(arena.indexOf("async function challengePlayer"), arena.indexOf("function sendLobbyChallenge"));
    assert.match(challenge, /sendDuel\(\{ fromName: character\.name, toName, mode: "standard" \}\)/);
    assert.match(challenge, /challenger: \{ \.\.\.character, pets: combatEligiblePets \}/);

    // The lobby hands off only the opponent. The player confirms a legal
    // four-companion squad in the picker even for a named invitation.
    const roster = source("./pet-ranked-roster.ts");
    const picker = source("../components/PetTacticsArena.tsx");
    const lobby = source("../features/arena/components/BattleArenaLobby.tsx");
    assert.match(arena, /arenaCarriedRoster\(character, breedingParents\)\.filter\(entry => !entry\.unavailable\)\.length/);
    assert.match(arena, /onInvitePetSpar=\{\(name\) => openPetSpar\(character\.name, name, setScreen\)\}/);
    assert.equal(lobby.match(/disabled=\{availablePetCount < 4 \|\| challengeBusy\}/g)?.length, 2);
    assert.doesNotMatch(lobby, /player\.character\.pets/);
    assert.match(roster, /return activeCarriedPets\(character\)\.map[\s\S]*pet\.expedition[\s\S]*breeding\.has\(pet\.id\)/);
    assert.match(petArena, /<PetTacticsArena\b[^>]*inviteTarget=\{inviteTarget\}/);
    assert.match(picker, /const roster = arenaCarriedRoster\(character, breeding\)/);
    assert.match(picker, /const squad = picked\.filter\(id => roster\.some\(entry => entry\.pet\.id === id && !entry\.unavailable\)\)/);
    assert.match(picker, /const squadReady = squad\.length === 4/);
    assert.match(picker, /canSend=\{squadReady\}\s*send=\{name => void run\('create', \{ petIds: squad, target: name \}\)/);

    assert.match(petArena, /const combatEligiblePets = activeCarriedPets<Pet>\(character\)/);
    assert.match(petArena, /publicEligiblePets\(targetRecord\)/);
    // The roster-wide opponent PET list (`publicEligiblePets(player).filter`)
    // is gone: the Pet Arena no longer offers a pick-a-pet-to-fight list of its
    // own, so there is nothing left to project. What remains is the challenge
    // target check above, which is still the entitlement projection and not the
    // raw save.
    assert.doesNotMatch(petArena, /player\.pets/);
});

test("shared pet combat entry points consume the active carried projection", () => {
    assert.match(dungeon, /const eligiblePets = activeCarriedPets<Pet>\(character\)/);
    assert.doesNotMatch(dungeon, /character\.pets/);
    assert.match(coop, /activeCarriedPets\(character\)\.filter/);
    assert.match(clanWar, /pets=\{activeCarriedPets\(character\)\}/);
    assert.match(sectorWar, /pets=\{activeCarriedPets\(character\)\}/);
    assert.match(petLadder, /const carried = activeCarriedPets<Pet>\(character\);\s*const available = carried\.filter\(\(pet\) => isPetAvailableForWarfront\(pet, breedingPetIds\)\)/);
});

test("global pet challenge acceptance never selects from raw ownership", () => {
    const accept = app.slice(app.indexOf("function acceptPetChallengeGlobal"), app.indexOf("// Fetch full server player list"));
    assert.match(accept, /const myEligiblePets = activeCarriedPets<Pet>\(character\)/);
    assert.match(accept, /availableWarfrontPetCount\(myEligiblePets, activeClientBreedingParentIds\(character\)\)/);
    assert.doesNotMatch(accept, /character\.pets\.(?:find|filter)/);
});
