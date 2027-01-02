import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const source = readFileSync(new URL("./PetYard.tsx", import.meta.url), "utf8");
const board = readFileSync(new URL("../components/PetExpeditionBoard.tsx", import.meta.url), "utf8");
const contract = readFileSync(new URL("../../../shared/pet-expedition-contract.ts", import.meta.url), "utf8");
const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
const collectStart = source.indexOf("async function collectExpedition(");
const collectEnd = source.indexOf("async function collectTraining()", collectStart);
const collect = source.slice(collectStart, collectEnd);
const launchStart = source.indexOf("async function startExpedition()");
const launchEnd = source.indexOf("async function collectExpedition(", launchStart);
const launch = source.slice(launchStart, launchEnd);

test("expedition success renders only after an authoritative settled pet is returned", () => {
  const request = collect.indexOf("const response = await fetch('/api/missions/report-pet-event'");
  const success = collect.indexOf("setExpeditionResult({");
  assert.ok(request >= 0 && success > request, "the success ceremony must be created after the server request");
  assert.match(collect, /if \(!data\.character\) throw new Error/);
  assert.match(collect, /if \(!settledPet \|\| settledPet\.expedition\)/);
  assert.match(collect, /authoritativePetExpeditionGains\(expeditionPet, settledPet\)/);
  assert.match(collect, /xp: Math\.max\(0, Number\(data\.petXpEarned \?\? gains\.xp\)\)/);
  assert.doesNotMatch(collect.slice(0, request), /setExpeditionResult\(\{/);
});

test("an expedition failure remains visible and retryable", () => {
  assert.match(collect, /catch \(error\)[\s\S]*?setExpeditionResult\(null\)/);
  assert.match(collect, /Your expedition remains ready; retry when the connection is stable\./);
  assert.match(board, /role="alert">\{error\}<\/p>/);
  assert.match(board, /onCollect\("secure"\)/);
  assert.match(board, /onCollect\("investigate"\)/);
});

test("Pet Yard primary controls and expedition receipt are keyboard accessible", () => {
  assert.match(source, /<button[\s\S]*?className=\{`pet-slot-card/);
  assert.match(source, /aria-pressed=\{selectedPet\?\.id === pet\.id\}/);
  assert.match(source, /expedition ready to claim/);
  assert.doesNotMatch(source, /<span className="pet-ready-tag" onClick=/);

  assert.match(source, /<Modal[\s\S]*?ariaLabelledBy="pet-expedition-result-title"[\s\S]*?ariaDescribedBy="pet-expedition-result-story"/);
  assert.match(source, /backdropClassName="expedition-result-backdrop"/);
  assert.match(source, /const fallbackFocus = selectedPetSlotRef\.current/);
  assert.match(source, /if \(trigger\?\.isConnected\) trigger\.focus\(\);\s*else fallbackFocus\?\.focus\(\)/);
  assert.match(source, /ref=\{selectedPet\?\.id === pet\.id \? selectedPetSlotRef : undefined\}/);
  assert.match(source, /role="progressbar"[\s\S]*?aria-valuenow=\{selectedPetHappiness\}/);
});

test("Pet Yard form labels are programmatically associated", () => {
  for (const id of [
    "pet-nickname-input",
    "pet-pvp-gear",
    "pet-pve-gear",
    "pet-consumable",
    "pet-training-duration",
    "pet-expedition-provision",
  ]) {
    const owner = id === "pet-expedition-provision" ? board : source;
    assert.ok(owner.includes(`htmlFor="${id}"`), `${id} needs an explicit label`);
    assert.ok(owner.includes(`id="${id}"`), `${id} needs the matching control id`);
  }
  assert.doesNotMatch(source, /id="pet-training-type"/, "training focus was removed so XP sources cannot alter stat growth");
  assert.doesNotMatch(
    source,
    /<label htmlFor="pet-pvp-gear">PVP Gear<\/label>\s*\{ownedGear\.length === 0/,
    "the PVP label must not point at a select that is absent in the empty state",
  );
});

test("Growth Point drafts follow the selected pet and latest committed allocation without an effect reset", () => {
  assert.match(source, /const growthDraftBaseKey = `\$\{selectedPet\?\.id \?\? ""\}:\$\{committedGrowth\.vitality\}:\$\{committedGrowth\.power\}:\$\{committedGrowth\.guard\}:\$\{committedGrowth\.agility\}`/);
  assert.match(source, /growthDraftState\.baseKey === growthDraftBaseKey[\s\S]*?growthDraftState\.allocation[\s\S]*?: committedGrowth/);
  assert.match(source, /const activeDraft = current\.baseKey === growthDraftBaseKey[\s\S]*?: \{ \.\.\.committedGrowth \}/);
  assert.doesNotMatch(source, /useEffect\(\(\) => \{\s*setGrowthDraft\(/);
});

test("expedition launch is single-flight, idempotent, and fenced to its mounted account", () => {
  for (const handler of [launch, collect]) {
    assert.match(handler, /const sameSession = capturePlayerSession\(\);/);
    assert.match(handler, /response\.json\(\).*\r?\n\s*if \(!requestIsCurrent\(\) \|\| !sameSession\(\)\) return;/);
  }
  assert.match(launch, /if \(expeditionLaunchBusyRef\.current\) return;/);
  assert.match(launch, /pendingEconomyIntent\('pet-expedition', \[originAccount, selectedPet\.id\]\)/);
  assert.match(launch, /body: JSON\.stringify\(\{[\s\S]*?risk: expeditionRisk,[\s\S]*?provision: expeditionProvision,[\s\S]*?launchId: launch\.requestId \}\)/);
  assert.doesNotMatch(launch, /petLevel:/, "the server must seal the saved pet level");
  assert.match(launch, /const request = \+\+expeditionLaunchRequestRef\.current;/);
  assert.match(launch, /const requestIsCurrent = \(\) => mountedRef\.current && activeAccountRef\.current === originAccount\s*&& expeditionLaunchRequestRef\.current === request;/);
  assert.match(launch, /const trip = response\.ok && savedDeparture\(data, originAccount, selectedPet\.id, launch\.requestId, requested\)/);
  assert.match(launch, /if \(!trip \|\| !data\?\.character\) \{[\s\S]*?return;\s*\}\s*launch\.complete\(\);/);
  assert.match(collect, /const request = \+\+expeditionClaimRequestRef\.current;/);
  assert.match(collect, /activeAccountRef\.current === originAccount\s*&& expeditionClaimRequestRef\.current === request;/);
  assert.ok(collect.indexOf('matchesPetHaul(') > 0 && collect.indexOf('matchesPetHaul(') < collect.indexOf('onVersionedCharacter('));
  assert.match(source, /function retireExpeditionRequests\(\) \{\s*expeditionLaunchRequestRef\.current \+= 1;\s*expeditionClaimRequestRef\.current \+= 1;/);
  assert.match(launch, /if \(expeditionLaunchRequestRef\.current === request\) \{[\s\S]*?expeditionLaunchBusyRef\.current = false;[\s\S]*?if \(requestIsCurrent\(\)\) setExpeditionLaunchBusy\(false\)/);
  assert.match(source, /useLayoutEffect\(\(\) => \{\s*mountedRef\.current = true;\s*activeAccountRef\.current = character\.name\.trim\(\)\.toLowerCase\(\);\s*return \(\) => \{\s*mountedRef\.current = false;\s*evolutionRequestRef\.current \+= 1;\s*retireExpeditionRequests\(\);\s*\};\s*\}, \[character\.name\]\);/);
  assert.match(app, /<PetYard key=\{character\.name\.trim\(\)\.toLowerCase\(\)\}/);
  assert.match(board, /role="radiogroup" aria-label="Expedition route"/);
  assert.match(board, /aria-busy=\{launchBusy\}/);
  assert.match(board, /Launch expedition/);
});

test("Expedition Board exposes caps, real non-Tamer rules, universal risk, and every return choice", () => {
  assert.match(board, /Started today/);
  assert.match(board, /Collected today/);
  assert.match(board, /UTC reset/);
  assert.match(board, /All eligible pets earn ryo, materials, and pet XP\./);
  assert.match(board, /Your 1\.5× profession bonus and purchased expedition perks are included\./);
  assert.match(board, /selectedPet\.level < route\.requiredLevel/);
  assert.match(contract, /label: 'Bold route'/);
  assert.match(board, /Investigate has a 60% enhanced haul and a 40% setback\./);
  assert.doesNotMatch(board, /element|subRole|role affinity/i);
});

test("Active and 2v2 Partner settle on the server before training can read the roster", () => {
  // The two roles lead the training five. As local edits waiting on the
  // debounced autosave, a Start Training pressed right after "Set as Active" was
  // refused, and a pet reply landing first quietly undid the pick.
  assert.match(source, /async function assignRosterRole\(role: "active" \| "partner", assign = true\)[\s\S]*?runPetProgress\(role === "active" \? 'set-active' : 'set-partner', \{ assign \}\)/);
  assert.match(source, /onClick=\{\(\) => void assignRosterRole\("active"\)\}/);
  assert.match(source, /onClick=\{\(\) => void assignRosterRole\("partner", character\.activePetId2v2 !== selectedPet\.id\)\}/);
  assert.doesNotMatch(source, /\bactivePetId(?:2v2)?\s*:/, "Pet Yard must not write a roster role locally");
});
