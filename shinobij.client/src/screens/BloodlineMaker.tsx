/* eslint-disable react-hooks/set-state-in-effect */
import { GameLettering } from "../components/GameLettering";
import "../styles/jutsu-frames.css";
import { useState, useEffect, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import bloodlineForgeHero from "../assets/facilities/bloodline-forge-hero.webp";
import { GameArtIcon } from "../components/GameArtIcon";
import { gameToast } from "../components/GameToast";
import type { Character } from "../types/character";
import type { Jutsu, JutsuTag, SavedBloodline } from "../types/combat";
import type { JutsuElement, JutsuMethod, JutsuTarget, JutsuType, Rank } from "../types/core";
import { JUTSU_MAX_LEVEL, COMBAT_RESOURCES_V2 } from "../constants/game";
import { allTags, bloodlineUniqueTags, hasFixedEffectPower, normalizeJutsuTags } from "../lib/tags";
import { bloodlineCreatorPercentPolicy, bloodlinePoints, jutsuPoints, jutsuPointBreakdown, jutsuCountForRank, normalizeBloodlineCreatorTagPercent, pointBudgetForRank } from "../lib/jutsu-points";
import { describeJutsuEffects } from "../lib/jutsu-effects";
import { bloodlineArchetypes, bloodlineTemplateJutsus } from "../lib/bloodline-templates";
import { compactImage, compressDataUrl, publishSharedImage, readImageFile } from "../lib/shared-images";
import { formatJutsuResourcePercent, jutsuResourceBackingCost, lockJutsuResourceCosts } from "../lib/jutsu-scaling";
import { maxStoredBloodlines, isPatreonSubscriber } from "../lib/entitlements";
import { gameConfirm } from "../components/GameAlert";
import { normalizeJutsu, blankJutsu } from "../lib/jutsu";
import { bloodlineCreatorDraftOffense, normalizeCreatorDraftJutsu } from "../lib/bloodline-creator-draft";
import { bloodlineCreatorMethodAllowsTag, bloodlineCreatorMethodForTags, bloodlineCreatorRangeForTarget, bloodlineCreatorTargetForMethod, instantEffectCreatorTags, instantEffectFamily, instantEffectOfferedTags, instantEffectTagBlockReason, normalizeBloodlineCreatorMethodTags } from "../lib/bloodline-creator-methods";
import { makeId } from "../lib/utils";
import { equipOwnedBloodline } from "../lib/bloodline-swap";
import { bloodlineWizardStepCount, bloodlineWizardStepKind, bloodlineWizardJutsuIndex, bloodlineWizardStepLabel, canLeaveBloodlineDetails, clampBloodlineWizardStep } from "../lib/bloodline-wizard";
import { specialties, jutsuElements, bloodlineJutsuMethods, fortyApBlockedBloodlineTags, instantEffectGroundTags, jutsuTargets, starterSavedBloodlines } from "../data/jutsu";
import { AiImagePrompt } from "../components/AiImagePrompt";
import { TagPicker } from "../components/TagPicker";
import { JUTSU_VISUAL_EFFECT_OPTIONS, isJutsuVisualEffect, jutsuVisualEffectLabel } from "../lib/jutsu-visuals";
import { combatVfxAssetFor } from "../lib/combat-vfx-assets";
import "../styles/bloodline-awakening.css";
import "../styles/bloodline-maker-contrast.css";

// The five base elements that interact with the weather system. A bloodline's
// special element can behave as one of these (weather buff/debuff) or as "None".
const BASE_WEATHER_ELEMENTS = ["Earth", "Wind", "Lightning", "Fire", "Water"];
const JUTSU_VISUAL_EFFECT_GROUPS = [...new Set(JUTSU_VISUAL_EFFECT_OPTIONS.map((option) => option.group))];

// Default weather affinity for a bloodline: the saved choice if present, else
// the special element when it's a real base element (preserves legacy behavior,
// where the special-element text WAS the combat element), else "None".
function defaultWeatherElement(bloodline: SavedBloodline | null | undefined, special: string): JutsuElement {
    if (bloodline?.weatherElement) return bloodline.weatherElement;
    const source = (bloodline?.specialElement ?? special ?? "").trim();
    return (BASE_WEATHER_ELEMENTS.includes(source) ? source : "None") as JutsuElement;
}

export function BloodlineMaker({ initialRank, initialSpecialElement, character, updateCharacter, savedBloodlines, setSavedBloodlines, lockedRank, editingBloodline, onSaveBloodlines, onClose, onOpenAwakening, onAwakenComplete }: { initialRank: Rank; initialSpecialElement?: string; character: Character; updateCharacter: Dispatch<SetStateAction<Character | null>>; savedBloodlines: SavedBloodline[]; setSavedBloodlines: (bloodlines: SavedBloodline[]) => void; lockedRank?: boolean; editingBloodline?: SavedBloodline | null; onSaveBloodlines?: (bloodlines: SavedBloodline[], character?: Character) => void | Promise<void>; onClose?: () => void; onOpenAwakening?: () => void; onAwakenComplete?: () => void }) {
    const [rank, setRank] = useState<Rank>(editingBloodline?.rank ?? initialRank);
    const [bloodlineName, setBloodlineName] = useState(editingBloodline?.name ?? "Custom Bloodline");
    const [bloodlineLore, setBloodlineLore] = useState(editingBloodline?.lore ?? "");
    const [bloodlineImage, setBloodlineImage] = useState(editingBloodline?.image ?? "");
    const [specialElement, setSpecialElement] = useState(editingBloodline?.specialElement ?? initialSpecialElement ?? "");
    const [weatherElement, setWeatherElement] = useState<JutsuElement>(defaultWeatherElement(editingBloodline, initialSpecialElement ?? ""));
    const [bloodlineOffense, setBloodlineOffense] = useState<JutsuType>(bloodlineCreatorDraftOffense(editingBloodline?.jutsus ?? []));
    const [jutsus, setJutsus] = useState<Jutsu[]>(
        editingBloodline?.jutsus.map((jutsu) => normalizeCreatorDraftJutsu(jutsu, editingBloodline.rank, bloodlineOffense))
        ?? Array.from({ length: jutsuCountForRank(initialRank) }).map((_, i) => blankJutsu(i, initialRank)),
    );
    // Wizard step: 0 = details, 1..N = one jutsu each, final = review & save.
    const [step, setStep] = useState(0);
    const [templateMsg, setTemplateMsg] = useState("");
    const [persisting, setPersisting] = useState(false);
    // Idle regen replaces `character` every second while a vital is below max.
    // Both saves below await first (a confirm, the image uploads), so they build
    // on the latest character rather than the one this render captured.
    const latestCharacterRef = useRef(character);
    useLayoutEffect(() => { latestCharacterRef.current = character; }, [character]);
    const recommendedMax = pointBudgetForRank(rank);
    const elementSuggestions = ["Crystal", "Lava", "Storm", "Shadow Flame", "Ice", "Sand", "Steel", "Blood", "Magnet", "Light"];

    useEffect(() => {
        setStep(0);
        setWeatherElement(defaultWeatherElement(editingBloodline, initialSpecialElement ?? ""));
        if (editingBloodline) {
            setRank(editingBloodline.rank);
            setBloodlineName(editingBloodline.name);
            setBloodlineLore(editingBloodline.lore ?? "");
            setBloodlineImage(editingBloodline.image ?? "");
            setSpecialElement(editingBloodline.specialElement ?? "");
            const offense = bloodlineCreatorDraftOffense(editingBloodline.jutsus);
            setBloodlineOffense(offense);
            setJutsus(editingBloodline.jutsus.map((j0) => {
                // AOE Movement (ground nova) is locked to 60 AP — correct any
                // legacy 40-AP entry on load so the editor shows the real state.
                const j = j0.method === "AOE_SPIRAL" && j0.ap !== 60 ? { ...j0, ap: 60 as const } : j0;
                const corrected = j.ap === 40
                    ? { ...j, effectPower: 0 }
                    // Fixed-effect 60-AP jutsu deal standard damage (40) — clamp away
                    // any legacy EP-100 sentinel so the editor shows the real value.
                    : hasFixedEffectPower(j)
                    ? { ...j, effectPower: 40 }
                    : j.ap === 60 && ![40, 50].includes(j.effectPower)
                    ? { ...j, effectPower: 40 }
                    : j;
                return normalizeCreatorDraftJutsu(corrected, editingBloodline.rank, offense);
            }));
            return;
        }
        setRank(initialRank);
        setSpecialElement(initialSpecialElement ?? "");
        setJutsus(Array.from({ length: jutsuCountForRank(initialRank) }).map((_, i) => normalizeJutsu({
            ...blankJutsu(i, initialRank),
            element: (initialSpecialElement || "Fire") as JutsuElement,
        })));
    }, [initialRank, initialSpecialElement, editingBloodline]);

    function changeRank(newRank: Rank) {
        setRank(newRank);
        setStep((s) => clampBloodlineWizardStep(s, newRank));
        setJutsus(Array.from({ length: jutsuCountForRank(newRank) }).map((_, i) => normalizeCreatorDraftJutsu({
            ...blankJutsu(i, newRank),
            element: (specialElement || "Fire") as JutsuElement,
        }, newRank, bloodlineOffense)));
    }
    // Load a balanced starter set for an archetype, themed to the current
    // element + offense. Behavior-preserving: only pre-fills editable jutsu,
    // always within budget (guaranteed by bloodline-templates.test.ts).
    async function applyTemplate(key: string) {
        const hasContent = jutsus.some((jutsu) => jutsu.tags.some((tag) => tag.name));
        if (hasContent && !(await gameConfirm("Replace your current jutsu with this template? Your name, lore, element and image are kept."))) return;
        const generated = bloodlineTemplateJutsus(key, rank, specialElement || "Fire", bloodlineOffense);
        setJutsus(generated.map((jutsu) => normalizeCreatorDraftJutsu(jutsu, rank, bloodlineOffense)));
        const arch = bloodlineArchetypes.find((a) => a.key === key);
        setTemplateMsg(`Loaded ${arch?.name ?? "template"} and created ${generated.length} jutsu. Rename and adjust them in the next steps.`);
    }
    const totalPoints = bloodlinePoints(jutsus, rank);
    function setBloodlineSpecialElement(value: string) {
        setSpecialElement(value);
        setJutsus((current) => current.map((jutsu) => normalizeJutsu({ ...jutsu, element: (value.trim() || "Fire") as JutsuElement })));
    }
    function setBloodlineOffenseChoice(value: JutsuType) {
        setBloodlineOffense(value);
        setJutsus((current) => current.map((jutsu) => normalizeJutsu({ ...jutsu, type: value })));
    }
    function updateJutsu(index: number, updated: Partial<Jutsu>) {
        setJutsus((current) => current.map((jutsu, i) => {
            if (i !== index) return jutsu;
            const merged = { ...jutsu, ...updated };
            const wasGroundZone = jutsu.method === "INSTANT_EFFECT" || jutsu.method === "AOE_SPIRAL";
            const becomesGroundZone = merged.method === "INSTANT_EFFECT" || merged.method === "AOE_SPIRAL";
            if (updated.method && wasGroundZone !== becomesGroundZone && updated.range === undefined) {
                // Switching method keeps the selected reach unless the new method's cap requires clamping it.
                merged.range = bloodlineCreatorRangeForTarget("OPPONENT", jutsu.range, merged.method);
                if (becomesGroundZone) merged.groundRangeVersion = 2;
            }
            // AOE Movement (ground nova) is locked to the 60-AP damage tier — it
            // can never be a 40-AP utility. Force the AP before deriving resource
            // costs so chakra/stamina backing and effect power resolve at 60-AP.
            // AOE_SPIRAL (ground nova) and AOE_BURST (target-centred blast) are both
            // locked to the 60-AP damage tier — force AP before deriving resource costs.
            if (merged.method === "AOE_SPIRAL" || merged.method === "AOE_BURST") merged.ap = 60;
            // Choosing SINGLE on a damaging cast drops Move, or the draft would
            // snap straight back to Circle Movement and the method could never change.
            if (updated.method === "SINGLE" && merged.ap > 40) merged.tags = merged.tags.filter((tag) => tag.name !== "Move");
            const next = normalizeCreatorDraftJutsu(lockJutsuResourceCosts({ ...merged, bloodlineRank: rank }), rank, bloodlineOffense);
            if (!bloodlineJutsuMethods.includes(next.method)) next.method = "SINGLE";
            if (next.method === "INSTANT_EFFECT") next.target = "EMPTY_GROUND";
            // AOE_BURST is a direct-target nuke (not a ground zone): lock it to OPPONENT
            // so switching from a ground method doesn't strand it on EMPTY_GROUND.
            if (next.method === "AOE_BURST") next.target = "OPPONENT";
            next.range = bloodlineCreatorRangeForTarget(next.target, next.range, next.method);
            next.cooldown = 7;
            if (next.ap === 40) next.effectPower = 0;
            // Fixed-effect (control/movement) jutsu deal STANDARD 60-AP damage (40)
            // plus their always-on effect — not the old EP-100 (~3200) sentinel.
            if (next.ap === 60 && hasFixedEffectPower(next)) next.effectPower = 40;
            // Strip "Increase Damage Taken" tag if the move targets the ground
            if (next.target === "EMPTY_GROUND") {
                next.tags = next.tags.filter((t) => t.name !== "Increase Damage Taken");
            }
            // AOE_CIRCLE method requires Move tag in the first slot — they are tied
            if (next.method === "AOE_CIRCLE") {
                const hasMoveTag = next.tags.some((t) => t.name === "Move");
                if (!hasMoveTag) {
                    const slots = next.tags.filter((t) => t.name !== "Move");
                    next.tags = [{ name: "Move", percent: 0 }, ...slots].slice(0, next.ap === 60 ? 2 : 3);
                }
                next.target = "EMPTY_GROUND";
            }
            if (next.method === "INSTANT_EFFECT") {
                next.tags = instantEffectCreatorTags(next.tags, next.ap);
            }
            // AOE_SPIRAL — tied to BOTH movement (Move tag, slot 0) and the
            // instant-effect ground tags: you dash to a tile and erupt a spiral
            // ground nova. Lock target to GROUND, force Move into slot 0, and keep
            // only the ground tags in the remaining slots.
            if (next.method === "AOE_SPIRAL") {
                next.target = "EMPTY_GROUND";
                const groundTags = next.tags.filter((t) => t.name !== "Move" && instantEffectGroundTags.includes(t.name));
                next.tags = [{ name: "Move", percent: 0 }, ...groundTags].slice(0, next.ap === 60 ? 2 : 3);
            }
            if (next.ap === 40) {
                next.tags = next.tags.filter((t) => !fortyApBlockedBloodlineTags.includes(t.name));
            }
            if (next.ap !== 60 || next.target === "SELF") {
                next.visualEffect = undefined;
            }
            return next;
        }));
    }
    function updateJutsuAp(index: number, ap: 40 | 60) {
        const currentJutsu = jutsus[index];
        const fixedEffectPower = currentJutsu ? hasFixedEffectPower(currentJutsu) : false;
        updateJutsu(index, {
            ap,
            chakraCost: jutsuResourceBackingCost({ ap }),
            staminaCost: jutsuResourceBackingCost({ ap }),
            chakraCostReducePerLvl: 0,
            staminaCostReducePerLvl: 0,
            tags: (currentJutsu?.tags ?? []).filter((tag) => ap === 60 || !fortyApBlockedBloodlineTags.includes(tag.name)).slice(0, ap === 60 ? 2 : 3),
            effectPower: fixedEffectPower ? (ap === 60 ? 40 : 0) : ap === 60 ? ([40, 50].includes(currentJutsu?.effectPower ?? 0) ? currentJutsu!.effectPower : 40) : 0,
            visualEffect: ap === 60 ? currentJutsu?.visualEffect : undefined,
        });
    }
    function updateTag(jutsuIndex: number, tagIndex: number, updated: Partial<JutsuTag>) {
        setJutsus((current) => current.map((jutsu, i) => {
            if (i !== jutsuIndex) return jutsu;
            // Circle Movement owns this slot. Replacing Move would let the
            // server restore it and silently evict another authored tag.
            if (jutsu.method === "AOE_CIRCLE" && jutsu.tags[tagIndex]?.name === "Move") return jutsu;
            const tags = [...jutsu.tags];
            const merged = { ...tags[tagIndex], ...updated };
            if (merged.name) {
                const duplicateOnJutsu = tags.some((tag, index) => index !== tagIndex && tag.name === merged.name);
                const duplicateOnBloodline = bloodlineUniqueTags.includes(merged.name) && current.some((candidate, candidateIndex) =>
                    candidateIndex !== jutsuIndex && candidate.tags.some((tag) => tag.name === merged.name)
                );
                if (duplicateOnJutsu || duplicateOnBloodline) return jutsu;
            }
            // When the tag name changes, auto-set percent to the correct value for that tag type.
            if ('name' in updated) merged.percent = bloodlineCreatorPercentPolicy(merged.name ?? "", rank).defaultPercent;
            tags[tagIndex] = merged;
            const next = normalizeCreatorDraftJutsu({ ...jutsu, bloodlineRank: rank, tags: normalizeJutsuTags(tags) }, rank, bloodlineOffense);
            if (next.method === "INSTANT_EFFECT") {
                next.tags = instantEffectCreatorTags(next.tags, next.ap);
            }
            if (next.method === "AOE_SPIRAL") {
                const groundTags = next.tags.filter((tag) => tag.name !== "Move" && instantEffectGroundTags.includes(tag.name));
                next.tags = [{ name: "Move", percent: 0 }, ...groundTags].slice(0, next.ap === 60 ? 2 : 3);
            }
            if (next.ap === 40) {
                next.tags = next.tags.filter((tag) => !fortyApBlockedBloodlineTags.includes(tag.name));
            }
            return hasFixedEffectPower(next) ? { ...next, effectPower: next.ap === 60 ? 40 : 0 } : next;
        }));
    }
    const currentTotalPoints = bloodlinePoints(jutsus, rank);
    const pointLimit = pointBudgetForRank(rank);
    const overLimit = currentTotalPoints > pointLimit;

    async function saveBloodline() {
        if (persisting) return;
        // A new bloodline must be entered through the Awakening Stone purchase
        // flow, which sets lockedRank after the server issues a one-use forge
        // entitlement. The right-menu Bloodline screen is still useful for
        // viewing/swapping/editing, but must never optimistically replace a
        // player's existing bloodline with an unpurchased draft.
        if (!editingBloodline && !lockedRank) {
            alert("Begin a Bloodline Awakening ritual at the Awakening Stone before creating a new bloodline. Your current bloodline was not changed.");
            return;
        }
        const finalElement = (specialElement.trim() || "Fire") as JutsuElement;
        const usedUniqueTags = new Set<string>();
        const finalizedJutsus = jutsus.map((jutsu) => {
            const seenJutsuTags = new Set<string>();
            const finalMethod = bloodlineCreatorMethodForTags(bloodlineJutsuMethods.includes(jutsu.method) ? jutsu.method : "SINGLE", jutsu.ap, jutsu.tags);
            const normalizedTags = normalizeJutsuTags(jutsu.tags).map((tag) => ({
                ...tag,
                percent: normalizeBloodlineCreatorTagPercent(tag.name, tag.percent, rank),
            }));
            const creatorTags = normalizeBloodlineCreatorMethodTags(normalizedTags, finalMethod);
            const methodTags = finalMethod === "INSTANT_EFFECT" ? instantEffectCreatorTags(creatorTags, jutsu.ap) : creatorTags;
            const tags = methodTags.filter((tag) => {
                if (finalMethod === "AOE_SPIRAL" && tag.name !== "Move" && !instantEffectGroundTags.includes(tag.name)) return false;
                if (jutsu.ap === 40 && fortyApBlockedBloodlineTags.includes(tag.name)) return false;
                if (seenJutsuTags.has(tag.name)) return false;
                seenJutsuTags.add(tag.name);
                if (bloodlineUniqueTags.includes(tag.name)) {
                    if (usedUniqueTags.has(tag.name)) return false;
                    usedUniqueTags.add(tag.name);
                }
                return true;
            });
            // Both creator AOE methods are locked to the 60-AP damage tier;
            // force them here too so a legacy 40-AP entry is corrected on save.
            const finalAp = finalMethod === "AOE_SPIRAL" || finalMethod === "AOE_BURST" ? 60 : jutsu.ap;
            const finalTarget = bloodlineCreatorTargetForMethod(finalMethod, jutsu.target, { ap: finalAp, tags });
            const normalized = normalizeJutsu({
                ...lockJutsuResourceCosts({ ...jutsu, ap: finalAp }),
                bloodlineRank: rank,
                type: bloodlineOffense,
                element: finalElement,
                // Mechanical weather affinity — chosen on the details step, stamped on
                // every jutsu so the weather system reads it (the cosmetic `element`
                // above stays the special-element flavor name).
                weatherElement,
                method: finalMethod,
                target: finalTarget,
                range: bloodlineCreatorRangeForTarget(finalTarget, jutsu.range, finalMethod),
                ...(finalMethod === "INSTANT_EFFECT" || finalMethod === "AOE_SPIRAL" ? { groundRangeVersion: 2 as const } : {}),
                cooldown: 7,
                effectPower: finalAp === 40 ? 0 : hasFixedEffectPower({ tags }) ? 40 : finalAp === 60 ? (jutsu.effectPower === 50 ? 50 : 40) : jutsu.effectPower,
                tags,
            });
            return finalTarget === "SELF" ? { ...normalized, range: 0 } : normalized;
        });
        // Enforce point limit before doing any async work.
        const finalPoints = bloodlinePoints(finalizedJutsus, rank);
        const finalLimit = pointBudgetForRank(rank);
        if (finalPoints > finalLimit) {
            alert(`${bloodlineName} is over the ${rank} point limit (${finalPoints}/${finalLimit} points). Remove or simplify jutsu tags before saving.`);
            return;
        }
        const finalId = editingBloodline?.id ?? makeId();
        // Publish bloodline image and jutsu images to shared KV so they survive
        // stripImages on save and are restored for all players via hydrateImages.
        const imageResults = await Promise.all([
            bloodlineImage ? publishSharedImage('bloodline:' + finalId, bloodlineImage) : Promise.resolve(),
            ...finalizedJutsus.map((jutsu) => jutsu.image ? publishSharedImage('jutsu:' + jutsu.id, jutsu.image) : Promise.resolve()),
        ]);
        const imageSaveFailed = imageResults.some((result) => result === false);
        const newBloodline = { id: finalId, name: bloodlineName, rank, image: bloodlineImage, specialElement: specialElement.trim(), weatherElement, lore: bloodlineLore.trim(), jutsus: finalizedJutsus, totalPoints: bloodlinePoints(finalizedJutsus, rank) };
        // The uploads above can take seconds; build on the character as it is now.
        const latest = latestCharacterRef.current;
        // When creating a NEW bloodline (not editing), keep up to the player's
        // stored-bloodline cap — Supporter perk: 1 for the base tier, 2 for
        // subscribers — newest first, dropping the oldest beyond the cap. The new
        // one auto-equips below via equipOwnedBloodline; a second stored
        // bloodline can be swapped in from the Saved list. Editing replaces the
        // existing entry in place, preserving the previous id.
        const nextBloodlines = editingBloodline
            ? savedBloodlines.map((b) => b.id === finalId ? newBloodline : b)
            : [newBloodline, ...savedBloodlines].slice(0, maxStoredBloodlines(latest));
        // equipOwnedBloodline swaps the kit and auto-grants level-1 mastery to the
        // new bloodline's jutsu so they are immediately equippable + usable.
        // Existing mastery is deliberately preserved; only genuinely new technique
        // ids receive the baseline row, so editing or swapping can never reset
        // trained progress. The server independently grants the same baseline
        // after validating ownership and the purchased rank entitlement.
        const nextCharacter = equipOwnedBloodline(latest, newBloodline, savedBloodlines);
        // The server save is the ownership boundary consumed by every combat
        // loader. Do not show/equip the draft locally until that authoritative
        // write acknowledges it; otherwise a rejected entitlement or network
        // failure leaves the UI advertising a bloodline combat will correctly
        // refuse after reload.
        setPersisting(true);
        try {
            await onSaveBloodlines?.(nextBloodlines, nextCharacter);
        } catch (error) {
            const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
            alert(`${bloodlineName} was not saved.${detail} Your current bloodline is unchanged.`);
            return;
        } finally {
            setPersisting(false);
        }
        setSavedBloodlines(nextBloodlines);
        // Re-apply to the newest state so regen earned during the save is kept.
        updateCharacter((prev) => prev && prev.name === latest.name ? equipOwnedBloodline(prev, newBloodline, savedBloodlines) : prev);
        if (!editingBloodline && onAwakenComplete) {
            gameToast(imageSaveFailed
                ? `${bloodlineName} awakened and saved. One or more images did not upload to shared storage.`
                : `${bloodlineName} awakened and saved.`);
            onAwakenComplete();
        } else {
            alert(imageSaveFailed ? `${bloodlineName} saved, but one or more images did not upload to shared storage.` : `${bloodlineName} saved.`);
        }
    }
    // Switch the single active bloodline. Stored kits keep their jutsu mastery,
    // but only the selected kit can occupy loadout slots.
    // The target's jutsu get level-1 mastery only the first time (when unmastered).
    // gameConfirm, not window.confirm: the native dialog renders raw browser chrome
    // over the game (and on mobile is attributed to the site, which reads as a phishing
    // prompt). GameAlert's themed confirm has a focus trap, scroll lock and Escape
    // handling, and every other confirmation in the game already uses it.
    async function equipStoredBloodline(target: SavedBloodline) {
        if (persisting || target.id === character.equippedBloodlineId) return;
        if (!await gameConfirm(`Equip ${target.name}? Your other bloodline keeps its jutsu mastery for when you swap back.`, { title: "Swap bloodline", confirmLabel: "Equip" })) return;
        const latest = latestCharacterRef.current;
        setPersisting(true);
        try {
            await onSaveBloodlines?.(savedBloodlines, equipOwnedBloodline(latest, target, savedBloodlines));
        } catch (error) {
            const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
            alert(`${target.name} was not equipped.${detail} Your current bloodline is unchanged.`);
            return;
        } finally {
            setPersisting(false);
        }
        // Re-apply to the newest state so regen earned during the save is kept.
        updateCharacter((prev) => prev && prev.name === latest.name ? equipOwnedBloodline(prev, target, savedBloodlines) : prev);
    }
    const stepCount = bloodlineWizardStepCount(rank);
    const stepKind = bloodlineWizardStepKind(step, rank);
    const activeJutsuIndex = bloodlineWizardJutsuIndex(step, rank);
    const jutsuCount = jutsuCountForRank(rank);
    const storageLimit = maxStoredBloodlines(character);
    const starterBloodlineName = character.bloodline === "Blue Blade Eyes" ? "Ashen Eyes" : character.bloodline;
    const starterBloodline = starterSavedBloodlines.find((bloodline) => bloodline.name === starterBloodlineName);
    const equippedBloodline = [...savedBloodlines, ...starterSavedBloodlines]
        .find((bloodline) => bloodline.id === character.equippedBloodlineId) ?? starterBloodline;
    const pointProgress = Math.min(100, Math.round((currentTotalPoints / Math.max(1, pointLimit)) * 100));
    const awakeningStatus = editingBloodline ? "Legacy refinement" : lockedRank ? "Ritual attuned" : "Archive access";

    function renderPointTotal() {
        return (
            <div className="bloodline-awakening-point-total" data-over={overLimit || undefined} role="status">
                <span><small>Bloodline load</small><strong>{currentTotalPoints} / {pointLimit} points</strong></span>
                <i aria-hidden="true"><b style={{ width: `${pointProgress}%` }} /></i>
                <span>{overLimit ? `Over the ${rank} limit. Simplify a technique to continue.` : `${pointLimit - currentTotalPoints} points remain for this ritual grade.`}</span>
            </div>
        );
    }

    // The per-jutsu editor card (one shown per wizard step). Behavior-preserving
    // verbatim move of the former jutsus.map() body — same handlers, same rules.
    function renderJutsuCard(jutsu: Jutsu, jutsuIndex: number) {
        const selectedVisualOption = JUTSU_VISUAL_EFFECT_OPTIONS.find((option) => option.key === jutsu.visualEffect);
        const selectedVisualAsset = selectedVisualOption ? combatVfxAssetFor(selectedVisualOption.key) : null;
        const directCopyMirrorTargetLocked = jutsu.ap >= 60
            && jutsu.tags.some((tag) => tag.name === "Copy" || tag.name === "Mirror")
            && bloodlineCreatorTargetForMethod(jutsu.method, "SELF", { ap: jutsu.ap, tags: jutsu.tags }) === "OPPONENT";
        return (
                <div className="jutsu-card maker-card" key={jutsu.id}>
                    <h3 className="bloodline-technique-name">{jutsu.name}</h3>
                    <label htmlFor={`technique-name-${jutsuIndex}`}>Name</label><input id={`technique-name-${jutsuIndex}`} value={jutsu.name} onChange={(e) => updateJutsu(jutsuIndex, { name: e.target.value })} />
                    <label htmlFor={`technique-description-${jutsuIndex}`}>Battle Description</label><textarea id={`technique-description-${jutsuIndex}`} rows={2} value={jutsu.battleDescription} onChange={(e) => updateJutsu(jutsuIndex, { battleDescription: e.target.value, description: e.target.value })} />
                    <small>Use %user for the caster, %target for the target, and %tag1 or %tag2 for each effect's current percentage (includes %). Percentages update with mastery.</small>
                    <label htmlFor={`technique-image-${jutsuIndex}`}>Jutsu Image</label><input id={`technique-image-${jutsuIndex}`} className="bloodline-image-file" type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) readImageFile(file, (image) => updateJutsu(jutsuIndex, { image }), 100); }} />
                    <AiImagePrompt label="Jutsu Image" suggestedPrompt={`${jutsu.name}, ${specialElement || jutsu.element} ${jutsu.ap === 40 ? "Any" : bloodlineOffense} bloodline technique`} onImage={async (image) => updateJutsu(jutsuIndex, { image: await compressDataUrl(image, 512, 0.82) })} />
                    {jutsu.image && <div className="admin-jutsu-preview jutsu-art-frame"><img src={jutsu.image} alt={jutsu.name} /></div>}
                    <div className="bloodline-technique-foundation" role="group" aria-label="Technique foundation">
                        <span><small>Offense</small><strong>{jutsu.ap === 40 ? "Any · Utility" : bloodlineOffense}</strong></span>
                        <span><small>Element</small><strong>{specialElement.trim() || "Unbound"}</strong></span>
                    </div>
                    <label>Target / Method</label>
                    <div className="inline-grid">
                        <select aria-label="Jutsu target" value={jutsu.target} disabled={directCopyMirrorTargetLocked} title={directCopyMirrorTargetLocked ? "Direct Copy and Mirror casts target an opponent" : undefined} onChange={(e) => updateJutsu(jutsuIndex, { target: e.target.value as JutsuTarget })}>{jutsuTargets.map((target) => <option key={target} value={target}>{target === "EMPTY_GROUND" ? "GROUND" : target}</option>)}</select>
                        <select aria-label="Jutsu method" value={bloodlineJutsuMethods.includes(jutsu.method) ? jutsu.method : "SINGLE"} onChange={(e) => updateJutsu(jutsuIndex, { method: e.target.value as JutsuMethod })}>
                            {bloodlineJutsuMethods.map((method) => <option key={method} value={method}>{method === "AOE_CIRCLE" ? "Circle Movement (Ring Damage)" : method === "INSTANT_EFFECT" ? "Instant Effect (Range Field or Buff Tile)" : method === "AOE_SPIRAL" ? "AOE Movement (Ground Nova)" : method === "AOE_BURST" ? "AOE Burst (Area Damage)" : method}</option>)}
                        </select>
                    </div>
                    {directCopyMirrorTargetLocked && <small className="tag-effect-help">Direct Copy and Mirror casts are locked to OPPONENT. Movement methods still target the ground.</small>}
                    {jutsu.method === "AOE_CIRCLE" && <div className="summary-box bloodline-element-lock">Circle Movement: you move to a chosen tile, then deal damage to every hex surrounding your destination. Move tag is required and auto-added. If the opponent is adjacent to your landing tile, they take the hit.</div>}
                    {jutsu.method === "INSTANT_EFFECT" && <div className="summary-box bloodline-element-lock">Instant Effect: target is locked to GROUND. Click an open ground tile in battle to cast; every tile in your jutsu range becomes a 2-round zone. Decrease Damage Given, Recoil, or Poison apply immediately if the enemy is inside the range and again while they stand in it. At 40 AP you can instead make a gold buff tile on the one hex you choose with Absorb, Lifesteal, Reflect, Decrease Damage Taken, or Increase Heal. Anyone standing on it gains its effects for 2 rounds. Add Move to dash onto it. Costs +1 jutsu point.</div>}
                    {jutsu.method === "INSTANT_EFFECT" && jutsu.ap !== 40 && <small className="tag-effect-help">Buff tiles are 40 AP only. Switch to 40 AP utility to place one.</small>}
                    {jutsu.method === "AOE_SPIRAL" && <div className="summary-box bloodline-element-lock">AOE Movement: you dash to a chosen ground tile, then erupt a spiral ground nova. A filled hex disk (radius 2) around your landing tile becomes a 2-round zone. Move tag is required and auto-added; the other slots take Decrease Damage Given, Recoil, or Poison. The effect hits the enemy immediately if they're inside the burst and again while they stand in it. Locked to 60 AP. Costs +1 jutsu point.</div>}
                    {jutsu.method === "AOE_BURST" && <div className="summary-box bloodline-element-lock">AOE Burst: a direct area nuke with no movement and no ground tile. Target an enemy in range; they take the hit and every other enemy in the 6 hexes touching them takes the same full damage. In a 1v1 fight it just hits your target like a normal nuke; in multi-enemy fights (Battle Towers, team battles) it blasts the whole cluster. Locked to 60 AP. Costs +1 jutsu point.</div>}
                    <label>AP Type</label>
                    <div className="admin-ap-toggle">
                        <button type="button" className={jutsu.ap === 40 ? "active" : ""} disabled={jutsu.method === "AOE_SPIRAL"} title={jutsu.method === "AOE_SPIRAL" ? "AOE Movement is locked to 60 AP" : undefined} onClick={() => updateJutsuAp(jutsuIndex, 40)}>40 AP utility</button>
                        <button type="button" className={jutsu.ap === 60 ? "active" : ""} title={jutsu.method === "INSTANT_EFFECT" && instantEffectFamily(jutsu.tags) === "buff-tile" ? "Buff tiles are 40 AP only. Switching removes the buff tile tags." : undefined} onClick={() => updateJutsuAp(jutsuIndex, 60)}>60 AP damage</button>
                    </div>
                    {jutsu.method === "AOE_SPIRAL" && <small className="tag-effect-help">AOE Movement is locked to 60 AP. It cannot be a 40 AP utility jutsu.</small>}
                    {jutsu.ap === 60 && jutsu.target !== "SELF" && (
                        <div className="bloodline-vfx-section">
                            <label id={`jutsu-vfx-label-${jutsu.id}`}>Combat Visual Effect</label>
                            <div className="bloodline-vfx-control">
                                <select
                                    id={`jutsu-vfx-select-${jutsu.id}`}
                                    aria-labelledby={`jutsu-vfx-label-${jutsu.id}`}
                                    value={jutsu.visualEffect ?? ""}
                                    onChange={(event) => updateJutsu(jutsuIndex, {
                                        visualEffect: isJutsuVisualEffect(event.target.value) ? event.target.value : undefined,
                                    })}
                                >
                                    <option value="">Automatic · Smart Match</option>
                                    {JUTSU_VISUAL_EFFECT_GROUPS.map((group) => (
                                        <optgroup label={group} key={group}>
                                            {JUTSU_VISUAL_EFFECT_OPTIONS.filter((option) => option.group === group).map((option) => (
                                                <option value={option.key} key={option.key}>{option.label}</option>
                                            ))}
                                        </optgroup>
                                    ))}
                                </select>
                                <div className="bloodline-vfx-preview" aria-live="polite">
                                    <span className={`bloodline-vfx-thumb${selectedVisualAsset ? " has-image" : ""}`}>
                                        {selectedVisualAsset
                                            ? <img src={selectedVisualAsset.url} alt="" />
                                            : <span className="bloodline-vfx-auto-mark">AUTO</span>}
                                    </span>
                                    <span>
                                        <strong>{selectedVisualOption?.label ?? "Automatic"}</strong>
                                        <small>{selectedVisualOption?.description ?? "The jutsu element and tags choose the effect."}</small>
                                    </span>
                                </div>
                            </div>
                            <small className="tag-effect-help">Cosmetic only. This changes what the opponent is hit by in PvE and PvP; damage, tags, AP, and balance stay unchanged.</small>
                        </div>
                    )}
                    {jutsu.ap === 60 && !hasFixedEffectPower(jutsu) && (() => {
                        const strongUsedElsewhere = jutsus.some((j, i) => i !== jutsuIndex && j.ap === 60 && j.effectPower === 50 && !hasFixedEffectPower(j));
                        const pierceUsedElsewhere = jutsus.some((j, i) => i !== jutsuIndex && j.tags.some((t) => t.name === "Pierce"));
                        const hasPierceTag = jutsu.tags.some((t) => t.name === "Pierce");
                        const damageMode = hasPierceTag ? "pierce" : jutsu.effectPower === 50 ? "nuke" : "standard";
                        function handleDamageMode(mode: string) {
                            if (mode === "pierce") {
                                updateJutsu(jutsuIndex, {
                                    effectPower: 40,
                                    tags: [...jutsu.tags.filter((t) => t.name !== "Pierce"), { name: "Pierce", percent: 0 }],
                                });
                            } else if (mode === "nuke") {
                                updateJutsu(jutsuIndex, { effectPower: 50, tags: jutsu.tags.filter((t) => t.name !== "Pierce") });
                            } else {
                                updateJutsu(jutsuIndex, { effectPower: 40, tags: jutsu.tags.filter((t) => t.name !== "Pierce") });
                            }
                        }
                        return (
                            <div className="summary-box bloodline-damage-section">
                                <h4>Damage</h4>
                                <label htmlFor={`technique-power-${jutsuIndex}`}>Effect Power (Lv.50 max · Lv.1 ˜ value - 9.8)</label>
                                <select id={`technique-power-${jutsuIndex}`} aria-label="Effect power" value={damageMode} onChange={(e) => handleDamageMode(e.target.value)}>
                                    <option value="standard">40 — Standard · Lv.1 ˜ 30.2</option>
                                    <option value="nuke" disabled={strongUsedElsewhere}>50 — Nuke · Lv.1 ˜ 40.2{strongUsedElsewhere ? " [already used]" : " (+1 pt)"}</option>
                                    <option value="pierce" disabled={pierceUsedElsewhere}>Pierce: true damage, up to 900{pierceUsedElsewhere ? " [already used]" : " (+1 pt)"}</option>
                                </select>
                                <small className="tag-effect-help">Standard 60 AP is 0 points. Nuke (+1 pt) scales with level. Pierce (+1 pt) deals unblockable true damage, scaled by your offense and mastery up to 900. It ignores shields, armor, and all damage modifiers. Only one Nuke and one Pierce allowed per bloodline.</small>
                            </div>
                        );
                    })()}
                    {hasFixedEffectPower(jutsu) && <div className="summary-box bloodline-damage-section">Prevent / stun / movement effect always applies. 60 AP jutsu also deal standard damage; 40 AP deal none.</div>}
                    <label>Range</label>
                    {jutsu.target !== "SELF" ? (
                        <select aria-label="Jutsu range" value={jutsu.range} onChange={(e) => updateJutsu(jutsuIndex, { range: Number(e.target.value) })}>
                            {jutsu.method === "AOE_SPIRAL" ? <>
                                <option value={3}>Range 3</option>
                                <option value={4}>Range 4 (+0.5 points)</option>
                            </> : <>
                                <option value={4}>Range 4</option>
                                <option value={5}>Range 5 (+0.5 points)</option>
                            </>}
                        </select>
                    ) : (
                        <div className="summary-box bloodline-element-lock">Range: Self target</div>
                    )}
                    <div className="bloodline-technique-rules">
                        <span><small>Cooldown</small><strong>7 rounds</strong></span>
                        <span><small>Resource model</small><strong>
                            {COMBAT_RESOURCES_V2
                                ? <>Scales with level · drawn from your discipline bar</>
                                : <>{formatJutsuResourcePercent(jutsu, "chakra")} each · Lv.50 {formatJutsuResourcePercent(jutsu, "chakra", JUTSU_MAX_LEVEL)} · mastery -1%</>}
                        </strong></span>
                    </div>
                    <label>Tags</label>{Array.from({ length: jutsu.ap === 60 ? 2 : 3 }).map((_, tagIndex) => {
                        const currentTag = jutsu.tags[tagIndex]?.name ?? "";
                        if (jutsu.method === "AOE_CIRCLE" && currentTag === "Move") {
                            return <div className="tag-picker" key={tagIndex}>
                                <select aria-label={`Tag ${tagIndex + 1}`} value="Move" disabled><option value="Move">Move</option></select>
                                <small className="tag-effect-help">Move is required for Circle Movement. Choose SINGLE to remove it.</small>
                            </div>;
                        }
                        const otherTagNames = jutsu.tags.filter((_, index) => index !== tagIndex).map((tag) => tag.name);
                        const disabledTagLabels: Record<string, string> = {};
                        const disabledTags = allTags.filter((tagName) => {
                            if (tagName === currentTag) return false;
                            const usedOnThisJutsu = jutsu.tags.some((tag, index) => index !== tagIndex && tag.name === tagName);
                            const usedOnAnotherJutsu = bloodlineUniqueTags.includes(tagName) && jutsus.some((candidate, candidateIndex) =>
                                candidateIndex !== jutsuIndex && candidate.tags.some((tag) => tag.name === tagName)
                            );
                            if (usedOnThisJutsu || usedOnAnotherJutsu) return true;
                            // An Instant Effect is an enemy field or a buff tile, never both.
                            const familyBlock = jutsu.method === "INSTANT_EFFECT" ? instantEffectTagBlockReason(tagName, otherTagNames) : null;
                            if (familyBlock) disabledTagLabels[tagName] = familyBlock;
                            return familyBlock !== null;
                        });
                        let allowedTags = jutsu.method === "INSTANT_EFFECT"
                            ? instantEffectOfferedTags(jutsu.ap)
                            : jutsu.method === "AOE_SPIRAL"
                                ? ["Move", ...instantEffectGroundTags]
                                : jutsu.ap === 40
                                    ? allTags.filter((tagName) => !fortyApBlockedBloodlineTags.includes(tagName))
                                    : undefined;
                        const base = allowedTags ?? (jutsu.target === "EMPTY_GROUND"
                            ? allTags.filter((tagName) => tagName !== "Increase Damage Taken")
                            : allTags);
                        const authoredTagNames = jutsu.tags.map((tag) => tag.name);
                        allowedTags = base.filter((tagName) => bloodlineCreatorMethodAllowsTag(tagName, jutsu.method, authoredTagNames));
                        return <TagPicker key={tagIndex} ariaLabel={`Tag ${tagIndex + 1}`} rank={rank} jutsuType={jutsu.type} jutsuTarget={jutsu.target} jutsuMethod={jutsu.method} jutsuAp={jutsu.ap} allowedTags={allowedTags} tag={currentTag} disabledTags={disabledTags} disabledTagLabels={disabledTagLabels} setTag={(name) => updateTag(jutsuIndex, tagIndex, { name })} percent={jutsu.tags[tagIndex]?.percent ?? 30} setPercent={(percent) => updateTag(jutsuIndex, tagIndex, { percent })} />;
                    })}
                    <div className="summary-box bloodline-effect-preview"><strong>What it does:</strong> {describeJutsuEffects(jutsu)}</div>
                    {(() => {
                        const items = jutsuPointBreakdown(jutsu, rank);
                        return (
                            <div className="summary-box bloodline-points-breakdown">
                                <div className="bloodline-points-total">Jutsu Points: {jutsuPoints(jutsu, rank)}</div>
                                {items.length === 0
                                    ? <small className="tag-effect-help">Free. A standard 60 AP damage jutsu costs no points.</small>
                                    : <ul>{items.map((it, k) => <li key={k}><span>{it.label}</span><span>+{it.points}</span></li>)}</ul>}
                            </div>
                        );
                    })()}
                </div>
        );
    }

    return (
        <div className="card bloodline-maker-screen global-menu-panel">
            <header className={`bloodline-awakening-hero rank-${rank.charAt(0).toLowerCase()}`}>
                <img src={bloodlineForgeHero} alt="" className="bloodline-awakening-hero-art" />
                <div className="bloodline-awakening-hero-actions">
                    {onClose && <button type="button" className="bloodline-awakening-back" onClick={onClose}>← <span>Central</span></button>}
                    {onOpenAwakening && <button type="button" className="bloodline-awakening-stone-link" onClick={onOpenAwakening}><span>Awakening Stone</span><b aria-hidden="true">↗</b></button>}
                </div>
                <div className="bloodline-awakening-hero-copy">
                    <span className="bloodline-awakening-kicker"><i aria-hidden="true" /> Ancestral archive · {awakeningStatus}</span>
                    <h2><GameLettering text="Bloodline Awakening" /></h2>
                    <p>Design a bloodline and its techniques, then seal it and equip it to your shinobi.</p>
                </div>
                <div className="bloodline-awakening-hero-stats" role="group" aria-label="Awakening summary">
                    <span><small>Ritual grade</small><strong>{rank}</strong></span>
                    <span><small>Chakra nature</small><strong>{specialElement.trim() || "Unbound"}</strong></span>
                    <span><small>Techniques</small><strong>{jutsuCount}</strong></span>
                    <span><small>Build budget</small><strong className={overLimit ? "is-over" : ""}>{currentTotalPoints}/{pointLimit}</strong></span>
                </div>
            </header>

            <section className="bloodline-awakening-legacy-bar" aria-label="Current bloodline status">
                <div className="bloodline-awakening-legacy-copy">
                    <span className="bloodline-awakening-legacy-seal" aria-hidden="true">{equippedBloodline?.rank.charAt(0) ?? "—"}</span>
                    <span><small>Equipped legacy</small><strong>{equippedBloodline?.name || "No bloodline equipped"}</strong></span>
                </div>
                <div className="bloodline-awakening-storage">
                    <small>Archive capacity</small>
                    <strong>{savedBloodlines.length}<span>/{storageLimit}</span></strong>
                </div>
            </section>

            <nav className="bloodline-wizard-steps" aria-label="Bloodline awakening progress">
                {Array.from({ length: stepCount }).map((_, s) => (
                    <button
                        key={s}
                        type="button"
                        className={`bloodline-wizard-step${s === step ? " active" : ""}${s < step ? " done" : ""}`}
                        onClick={() => setStep(s)}
                        aria-current={s === step ? "step" : undefined}
                    >
                        <span className="bloodline-wizard-step-index">{s < step ? "✓" : String(s + 1).padStart(2, "0")}</span>
                        <span>{bloodlineWizardStepLabel(s, rank)}</span>
                    </button>
                ))}
                <span className="bloodline-wizard-progress" aria-hidden="true"><i style={{ width: `${Math.round(((step + 1) / stepCount) * 100)}%` }} /></span>
            </nav>

            <div className="bloodline-awakening-build-meter" data-over={overLimit || undefined}>
                <span><small>Awakening power</small><strong>{overLimit ? "Over capacity" : `${pointLimit - currentTotalPoints} points remaining`}</strong></span>
                <span className="bloodline-awakening-build-track" aria-hidden="true"><i style={{ width: `${pointProgress}%` }} /></span>
                <b>{currentTotalPoints} / {pointLimit}</b>
            </div>

            <div className="bloodline-awakening-workspace">

            {stepKind === "details" && (
                <div className="bloodline-wizard-panel">
                    <div className="bloodline-awakening-section-heading"><span>01</span><div><small>Identity seal</small><h3>Bloodline Details</h3></div></div>
                    <label htmlFor="bloodline-name">Name</label><input value={bloodlineName} id="bloodline-name" onChange={(e) => setBloodlineName(e.target.value)} />
                    <label htmlFor="bloodline-lore">Bloodline Text / Lore</label><textarea rows={3} id="bloodline-lore" value={bloodlineLore} onChange={(e) => setBloodlineLore(e.target.value)} placeholder="Describe what this bloodline is, where it comes from, or what makes it special." />
                    <label htmlFor="bloodline-element">Special Element</label><input value={specialElement} id="bloodline-element" onChange={(e) => setBloodlineSpecialElement(e.target.value)} placeholder="For example, Crystal" />
                    <div className="bloodline-chip-row">
                        {elementSuggestions.map((el) => (
                            <button type="button" key={el} className="bloodline-chip" onClick={() => setBloodlineSpecialElement(el)}>{el}</button>
                        ))}
                    </div>
                    <label htmlFor="bloodline-weather">Weather Element</label>
                    <select id="bloodline-weather" value={weatherElement} onChange={(e) => setWeatherElement(e.target.value as JutsuElement)}>
                        {jutsuElements.map((el) => <option key={el} value={el}>{el}</option>)}
                    </select>
                    <small className="tag-effect-help">How this bloodline reacts to battlefield weather. Pick one of the five elements to gain damage when the weather favors it (and lose a little when it opposes it), or <strong>None</strong> for a flavor-only element with no weather buff or debuff.</small>
                    <label htmlFor="bloodline-offense">Offense Choice</label>
                    <select id="bloodline-offense" value={bloodlineOffense} onChange={(e) => setBloodlineOffenseChoice(e.target.value as JutsuType)}>{specialties.map((s) => <option key={s}>{s}</option>)}</select>
                    <small className="tag-effect-help">Applies to 60 AP damage jutsu. 40 AP utility jutsu are element-only (Any), so their buffs and debuffs affect all offenses.</small>
                    <div className="bloodline-template-section">
                        <label>Quick Start (optional)</label>
                        <small className="tag-effect-help">Load a balanced, in-budget jutsu set you can rename and tweak in the next steps. Uses your element &amp; offense above.</small>
                        <div className="bloodline-template-grid">
                            {bloodlineArchetypes.map((a) => (
                                <button type="button" key={a.key} className="bloodline-template-card" onClick={() => applyTemplate(a.key)}>
                                    <strong>{a.name}</strong>
                                    <span>{a.blurb}</span>
                                </button>
                            ))}
                        </div>
                        {templateMsg && <div className="bloodline-template-msg">{templateMsg}</div>}
                    </div>
                    <label htmlFor="bloodline-image">Bloodline Image</label><input className="bloodline-image-file" id="bloodline-image" type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; if (file) readImageFile(file, setBloodlineImage, 25); }} />
                    <AiImagePrompt label="Bloodline Image" suggestedPrompt={`${bloodlineName}, ${specialElement || "chakra"} bloodline symbol`} onImage={async (image) => setBloodlineImage(await compactImage(image))} />
                    {bloodlineImage && <div className="admin-event-list-preview"><img src={bloodlineImage} alt={bloodlineName} /></div>}
                    <label>Rank</label>
                    {lockedRank
                        ? <div className="bloodline-rank-locked">{rank} <span className="rank-lock-badge"><GameArtIcon kind="key" size={14} /> Locked</span></div>
                        : <select aria-label="Bloodline rank" value={rank} onChange={(e) => changeRank(e.target.value as Rank)}><option>B Rank</option><option>A Rank</option><option>S Rank</option></select>
                    }
                    <div className="summary-box"><p>Total Points: {totalPoints} / {recommendedMax}</p>{specialElement.trim() && <p>Special Element: {specialElement.trim()}</p>}</div>
                </div>
            )}

            {stepKind === "jutsu" && activeJutsuIndex >= 0 && jutsus[activeJutsuIndex] && (
                <div className="bloodline-wizard-panel">
                    <div className="bloodline-awakening-section-heading"><span>{String(activeJutsuIndex + 2).padStart(2, "0")}</span><div><small>Technique inscription</small><h3>Jutsu {activeJutsuIndex + 1} of {jutsuCount}</h3></div></div>
                    {renderJutsuCard(jutsus[activeJutsuIndex], activeJutsuIndex)}
                    {renderPointTotal()}
                </div>
            )}

            {stepKind === "review" && (
                <div className="bloodline-wizard-panel">
                    <div className="bloodline-awakening-section-heading"><span>{String(stepCount).padStart(2, "0")}</span><div><small>Final seal</small><h3>Review &amp; Awaken</h3></div></div>
                    <div className="summary-box">
                        {bloodlineImage && <div className="admin-event-list-preview"><img src={bloodlineImage} alt={bloodlineName} /></div>}
                        <p><strong>{bloodlineName || "Unnamed Bloodline"}</strong> · {rank}</p>
                        <p>Element: {specialElement.trim() || "Fire (default)"} · Offense: {bloodlineOffense}</p>
                        <p>Weather: {weatherElement === "None" ? "None (no weather buff or debuff)" : `acts as ${weatherElement}`}</p>
                        {bloodlineLore.trim() && <p className="hint">{bloodlineLore.trim()}</p>}
                    </div>
                    <div className="bloodline-checklist">
                        {[
                            { ok: bloodlineName.trim().length > 0, label: "Bloodline named" },
                            { ok: specialElement.trim().length > 0, label: "Special element set" },
                            { ok: jutsus.every((jj) => jj.name.trim().length > 0), label: `All ${jutsuCount} jutsu named` },
                            { ok: !overLimit, label: `Within ${rank} budget (${currentTotalPoints}/${pointLimit} pts)` },
                        ].map((c, i) => (
                            <div key={i} className={`bloodline-check ${c.ok ? "ok" : "warn"}`}>{c.ok ? "✓" : "•"} {c.label}</div>
                        ))}
                    </div>
                    {jutsus.map((j, i) => (
                        <div className="summary-box bloodline-element-lock" key={j.id}>Jutsu {i + 1}: <strong>{j.name}</strong> — {j.ap} AP · {jutsuPoints(j, rank)} pts<br /><small>{describeJutsuEffects(j)}</small><br /><small>Combat VFX: {jutsuVisualEffectLabel(j.visualEffect)}</small></div>
                    ))}
                    {renderPointTotal()}
                    {!editingBloodline && !lockedRank && <div className="bloodline-awakening-gate" role="status"><strong>Awakening ritual required</strong><span>Begin at the Awakening Stone to choose a rank and bind the required ancient materials.</span>{onOpenAwakening && <button type="button" onClick={onOpenAwakening}>Open Awakening Stone →</button>}</div>}
                    <button className="bloodline-awakening-save" onClick={saveBloodline} disabled={persisting || overLimit || (!editingBloodline && !lockedRank)}>{persisting ? "Sealing legacy…" : editingBloodline ? "Seal changes" : "Awaken bloodline"}</button>
                    {savedBloodlines.length > 0 && (
                        <section className="bloodline-awakening-saved">
                            <div className="bloodline-awakening-saved-heading">
                                <div><small>Ancestral archive</small><h3>Choose Active Bloodline</h3></div>
                                <span>{savedBloodlines.length}/{storageLimit} custom bloodlines stored{!isPatreonSubscriber(character) ? " · Shinobi Supporter unlocks a second slot" : ""}</span>
                            </div>
                            <div className="bloodline-awakening-saved-grid">
                                {starterBloodline && (
                                    <article className={`bloodline-awakening-saved-card${equippedBloodline?.id === starterBloodline.id ? " is-equipped" : ""}`} key={starterBloodline.id}>
                                        <div className="bloodline-awakening-saved-art">
                                            {starterBloodline.image ? <img src={starterBloodline.image} alt="" /> : <span aria-hidden="true">{starterBloodline.rank.charAt(0)}</span>}
                                            <b>{starterBloodline.rank}</b>
                                        </div>
                                        <div className="bloodline-awakening-saved-copy">
                                            <small>Original bloodline</small>
                                            <strong>{starterBloodline.name}</strong>
                                            <span>{starterBloodline.jutsus.length} techniques</span>
                                        </div>
                                        {equippedBloodline?.id === starterBloodline.id
                                            ? <span className="bloodline-awakening-equipped">✓ Equipped</span>
                                            : <button type="button" disabled={persisting} onClick={() => void equipStoredBloodline(starterBloodline)}>{persisting ? "Sealing…" : "Equip legacy"}</button>}
                                    </article>
                                )}
                                {savedBloodlines.map((bloodline) => {
                                    const isEquipped = bloodline.id === character.equippedBloodlineId;
                                    return (
                                        <article className={`bloodline-awakening-saved-card${isEquipped ? " is-equipped" : ""}`} key={bloodline.id}>
                                            <div className="bloodline-awakening-saved-art">
                                                {bloodline.image ? <img src={bloodline.image} alt="" /> : <span aria-hidden="true">{bloodline.rank.charAt(0)}</span>}
                                                <b>{bloodline.rank}</b>
                                            </div>
                                            <div className="bloodline-awakening-saved-copy">
                                                <small>{bloodline.specialElement ? `${bloodline.specialElement} release` : "Unbound release"}</small>
                                                <strong>{bloodline.name}</strong>
                                                <span>{bloodline.jutsus.length} techniques · {bloodline.totalPoints} points</span>
                                                {bloodline.lore && <p>{bloodline.lore}</p>}
                                            </div>
                                            {isEquipped
                                                ? <span className="bloodline-awakening-equipped">✓ Equipped</span>
                                                : <button type="button" disabled={persisting} onClick={() => void equipStoredBloodline(bloodline)}>{persisting ? "Sealing…" : "Equip legacy"}</button>}
                                        </article>
                                    );
                                })}
                            </div>
                        </section>
                    )}
                </div>
            )}

            <div className="bloodline-wizard-nav">
                {step > 0 && <button type="button" className="bloodline-wizard-back" onClick={() => setStep((s) => clampBloodlineWizardStep(s - 1, rank))}>← Back</button>}
                {stepKind !== "review" && (
                    <button
                        type="button"
                        className="bloodline-wizard-next"
                        disabled={stepKind === "details" && !canLeaveBloodlineDetails(bloodlineName)}
                        onClick={() => setStep((s) => clampBloodlineWizardStep(s + 1, rank))}
                    >
                        Next →
                    </button>
                )}
            </div>
            </div>
        </div>
    );
}
