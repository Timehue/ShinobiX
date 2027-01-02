import { GameLettering } from "../components/GameLettering";
import { isAcademyOnboardingActive } from "../lib/onboarding-step";
import { setSectorTravelIntent } from "../lib/sector-return";
import { fieldLessonFor, PET_MENTOR_SECTOR } from "../lib/pet-tutorial-mentor";
import { petTamerExpeditionMult, petTamerTrainingSpeedPct } from "../lib/profession-bonuses";
import { PetBattleReadiness } from "../components/PetBattleReadiness";
import { PetRankedTechniques } from "../components/PetRankedTechniques";
import { PetYardModelPreview } from "../components/PetYardModelPreview";
import { petLevelGains, spreadPetGrowth } from "../lib/pet-level-progress";
import { PetLevelProgress } from "../components/PetLevelProgress";
import { petBattleJutsus } from "../../../shared/pet-battle-loadout";
import { petBattleChannels, petBattleStamina } from "../../../shared/pet-battle-stats";
import { petCareReactionKind, type PetCareAction, type PetCareCue } from '../lib/pet-yard-interactions';
import { useState, useEffect, useLayoutEffect, useMemo, useRef, Suspense, useTransition } from "react";
import { cacheDynamicImport, lazyWithRetry, retryDynamicImport } from "../lib/lazyWithRetry";
import { masteryHasCapstone } from "../lib/profession-mastery";
import { visiblePoll } from "../lib/poll";
import { serverNow } from "../lib/server-clock";
import { activeCarriedPetIds, activeCarriedPets, activeTrainingPetIds, maxPets } from "../lib/entitlements";
import "../styles/pet-skin.css";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { Pet, PetExpeditionProvision, PetExpeditionReturnChoice, PetExpeditionRisk, PetExpeditionType, PetGrowthAllocation, PetTrainingType } from "../types/pet";
import type { Screen } from "../types/core";
import { getPetXpBonus } from "../lib/village-upgrades";
import { derivePetGrowthStats, emptyPetGrowthAllocation, petGrowthAttributeCap, petGrowthPointsEarned, petTrainingPreview } from "../lib/pet-balance";
import { nextEvolution, EVOLUTION_STONE_NAMES, petVisualId } from "../data/pet-evolutions";
import { petEvolveCutsceneEnabled } from "../lib/pet-coliseum-flag";
import { gameConfirm } from "../components/GameAlert";
import { formatPetTimer, makeId } from "../lib/utils";
import { petFoodAllowance, PET_FOOD_DAILY_XP } from "../../../shared/pet-food";
import { isPetOnExpedition, petCurrentHappiness, petDisplayName, petFreePettingLeft } from "../lib/pet";
import {
    PET_HAPPINESS_DAILY_DECAY,
    PET_HAPPINESS_PET_GAIN,
    PET_HAPPINESS_TIER_LABEL,
    petHappinessPenaltyNote,
    petHappinessTier,
} from "../../../shared/pet-happiness";
import { petPoseImage } from "../lib/pet-battle-anim";
import { versionPetArtUrl } from "../lib/pet-art-revision";
import { PET_PVE_DURABILITY, petCollarById, petCollarVisual, petCollars, petConsumableById, petConsumables, petExpeditionOptions, petFeedItems, petPveGear, petPveGearById, petPvpGear, petPvpGearById, petTrainingDurations, petTrainingOptions, petTraitDescriptions, ultraPetTraits } from "../data/pet-config";

import { itemCountsById, ownsItem } from "../lib/inventory";
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { gameToast } from "../components/GameToast";
import { PetHomeTabs } from "../components/PetHomeTabs";
import { CompanionIdentity } from "../components/CompanionIdentity";
import { PetArtwork } from "../components/PetArtwork";
import { Modal } from "../components/ui/Modal";
import { petVisualVariantClass } from "../lib/pet-visual-variant";
import { activeClientBreedingParentIds } from "../lib/pet-breeding";
import { authoritativePetExpeditionGains } from "../lib/pet-expedition-result";
import { craftMaterialName } from "../../../shared/crafting-recipes";
import type { PetExpeditionMaterialReward } from "../../../shared/pet-expedition-materials";
import { PET_EXPEDITION_ROUTES } from "../../../shared/pet-expedition-contract";
import "../styles/pet-home.css";
import "../styles/pet-yard-refined.css";
import { GameIcon } from "../components/icons/GameIcon";
import { PetExpeditionBoard } from "../components/PetExpeditionBoard";
import { clearPetExpeditionPetHint, PET_EXPEDITION_OPEN_EVENT, readPetExpeditionPetHint } from "../lib/pet-expedition-navigation";

const loadEvolutionCutscene = cacheDynamicImport(() => import("../components/PetEvolutionCutscene").then(m => ({ default: m.PetEvolutionCutscene })));
const PetEvolutionCutscene = lazyWithRetry(loadEvolutionCutscene);
function warmEvolutionCutscene() {
    if (petEvolveCutsceneEnabled()) void loadEvolutionCutscene().catch(() => undefined);
}

export function PetYard({ character, updateCharacter, onVersionedCharacter, onServerVersion, setScreen, onBack, backLabel = "Village", onImmediateSave: _onImmediateSave, sharedImages = {} }: { character: Character; updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>; onVersionedCharacter: VersionedCharacterCommit; onServerVersion: (version: unknown) => boolean; setScreen: (s: Screen) => void; onBack: () => void; backLabel?: string; onImmediateSave?: (c: Character) => void; sharedImages?: Record<string, string> }) {
    const combatEligiblePets = activeCarriedPets<Pet>(character);
    const combatEligiblePetIds = new Set(activeCarriedPetIds(character));
    const preservedOverflowCount = Math.max(0, character.pets.length - combatEligiblePets.length);
    const [selectedPetId, setSelectedPetId] = useState(() => {
        const hinted = readPetExpeditionPetHint();
        return hinted && character.pets.some((pet) => pet.id === hinted) ? hinted : character.pets[0]?.id ?? "";
    });
    const [yardSection, setYardSection] = useState<"care" | "growth" | "loadout" | "techniques" | "expeditions">(() => character.pets.some(pet => pet.id === readPetExpeditionPetHint()) ? "expeditions" : "care");
    const [trainingType] = useState<PetTrainingType>("bond");
    const [trainingDuration, setTrainingDuration] = useState(petTrainingDurations[0].ms);
    const [expeditionType, setExpeditionType] = useState<PetExpeditionType>("scout");
    const [expeditionRisk, setExpeditionRisk] = useState<PetExpeditionRisk>("safe");
    const [expeditionProvision, setExpeditionProvision] = useState<PetExpeditionProvision>("none");
    const [expeditionResult, setExpeditionResult] = useState<{
        petName: string; summary: string; expType: PetExpeditionType;
        ryo: number; xp: number; statSummary: string;
        foundFate: number; foundAura: number; foundBone: number; leveledUp: boolean;
        materialRewards: PetExpeditionMaterialReward[];
        tamerXp: number; outcomeLabel: string; returnOutcome: string;
        happinessCost: number; place: string; provision: PetExpeditionProvision; risk: PetExpeditionRisk;
    } | null>(null);
    const [expeditionError, setExpeditionError] = useState("");
    const expeditionReturnFocusRef = useRef<HTMLElement | null>(null);
    const selectedPetSlotRef = useRef<HTMLButtonElement>(null);
    const expeditionBoardRef = useRef<HTMLDivElement>(null);
    // Counter we bump once a second purely to force a re-render so the pet
    // training/expedition countdowns (computed from the synced server clock) tick.
    // The value is never read — only the setter is used.
    const [, setTick] = useState(0);
    const [petHeartBurst, setPetHeartBurst] = useState(0);
    const [petCareCue, setPetCareCue] = useState<PetCareCue | undefined>();
    const [nicknameInput, setNicknameInput] = useState("");
    const [nicknameMsg, setNicknameMsg] = useState("");
    const [evolveBusy, setEvolveBusy] = useState(false);
    const [evolvePresentationPending, startEvolutionPresentation] = useTransition();
    const evolveBusyRef = useRef(false);
    const evolutionRequestRef = useRef(0);
    const yardRef = useRef<HTMLDivElement>(null);
    const [petTrainingBusy, setPetTrainingBusy] = useState(false);
    const petTrainingBusyRef = useRef(false);
    const [growthBusy, setGrowthBusy] = useState(false);
    const [growthDraftState, setGrowthDraftState] = useState<{ baseKey: string; allocation: PetGrowthAllocation }>({
        baseKey: "",
        allocation: emptyPetGrowthAllocation(),
    });
    const [expeditionBusy, setExpeditionBusy] = useState(false);
    const expeditionBusyRef = useRef(false);
    const [expeditionLaunchBusy, setExpeditionLaunchBusy] = useState(false);
    const expeditionLaunchBusyRef = useRef(false);
    const expeditionLaunchRef = useRef<{ accountKey: string; petId: string; launchId: string } | null>(null);
    const expeditionLaunchRequestRef = useRef(0);
    const mountedRef = useRef(false);
    const activeAccountRef = useRef(character.name.trim().toLowerCase());
    const [evolveMsg, setEvolveMsg] = useState("");
    // Why the Pet button did nothing — today's free-petting budget is spent.
    const [petMsg, setPetMsg] = useState("");
    const [progressBusy, setProgressBusy] = useState(false);
    const progressBusyRef = useRef(false);
    const [evolveCutscene, setEvolveCutscene] = useState<{ pet: Pet; oldName: string; oldVisualId: string; oldImage?: string } | null>(null);
    // Pet escort offer state (Pet Tamer in clan only).
    const [escortOffered, setEscortOffered] = useState<boolean | null>(null);
    const [escortBusy, setEscortBusy] = useState(false);
    const [escortMsg, setEscortMsg] = useState("");
    const selectedPet = character.pets.find((p) => p.id === selectedPetId) ?? character.pets[0] ?? null;
    // Owned counts for the feed grid and loadout pickers, rebuilt only when
    // the two item stores change rather than on every one-second tick.
    // bagCounts.get(id) ?? 0 equals countItem(character, id).
    const { inventory: bagInventory, itemStacks: bagItemStacks } = character;
    const bagCounts = useMemo(
        () => itemCountsById({ inventory: bagInventory, itemStacks: bagItemStacks }),
        [bagInventory, bagItemStacks],
    );
    const now = serverNow();
    const selectedPetIsOverflow = Boolean(selectedPet && !combatEligiblePetIds.has(selectedPet.id));
    const trainingEligiblePetIds = new Set(activeTrainingPetIds(character));
    const selectedPetCanTrain = Boolean(selectedPet && trainingEligiblePetIds.has(selectedPet.id));
    const committedGrowth = selectedPet?.growthAllocation ?? emptyPetGrowthAllocation();
    const growthDraftBaseKey = `${selectedPet?.id ?? ""}:${committedGrowth.vitality}:${committedGrowth.power}:${committedGrowth.guard}:${committedGrowth.agility}`;
    const growthDraft = growthDraftState.baseKey === growthDraftBaseKey
        ? growthDraftState.allocation
        : committedGrowth;
    const growthEarned = petGrowthPointsEarned(selectedPet?.level ?? 1);
    const growthSpent = Object.values(growthDraft).reduce((sum, value) => sum + value, 0);
    const growthInvested = Object.values(committedGrowth).reduce((sum, value) => sum + value, 0);
    const growthUnspent = Math.max(0, growthEarned - growthSpent);
    const growthCap = petGrowthAttributeCap(selectedPet?.level ?? 1);
    const foodAllowance = petFoodAllowance(selectedPet ?? {}, now);
    const hasGrowthDraft = Object.entries(growthDraft).some(([key, value]) => value !== committedGrowth[key as keyof PetGrowthAllocation]);
    const growthPreview = selectedPet && hasGrowthDraft ? derivePetGrowthStats({ ...selectedPet, growthAllocation: growthDraft }) : null;
    const battleChannels = selectedPet ? petBattleChannels(selectedPet) : null;
    const previewChannels = selectedPet && growthPreview ? petBattleChannels({ ...selectedPet, ...growthPreview }) : null;
    const breedingPetIds = activeClientBreedingParentIds(character);
    const selectedPetBreedingLocked = Boolean(selectedPet && breedingPetIds.has(selectedPet.id));
    // Bond upkeep (shared/pet-happiness.ts). petCurrentHappiness projects the
    // decay that has come due since the server last settled this pet, so the
    // meter stays honest if the player is sitting on the screen past midnight.
    const selectedPetHappiness = selectedPet ? petCurrentHappiness(selectedPet) : 0;
    const selectedPetFreePetting = selectedPet ? petFreePettingLeft(selectedPet) : 0;
    // The upkeep rules and any active penalty ride on the meter's tooltip and
    // its accessible name, so the happiness display stays the compact bar it
    // has always been. The Care section spells them out as visible copy, next
    // to the controls that raise happiness, because touch has no tooltips.
    const selectedPetHappinessSummary = [
        `${selectedPet ? petDisplayName(selectedPet) : "This companion"} is ${PET_HAPPINESS_TIER_LABEL[petHappinessTier(selectedPetHappiness)].toLowerCase()}. Happiness drops ${PET_HAPPINESS_DAILY_DECAY}% at every daily reset.`,
        petHappinessPenaltyNote(selectedPetHappiness),
    ].filter(Boolean).join(" ");
    const releaseBlocker = selectedPetBreedingLocked
        ? "This companion is committed to the Shinobi Hatchery until its timer completes."
        : selectedPet?.training
            ? "Collect or finish this companion's training before releasing it."
            : selectedPet?.expedition
                ? "Collect this companion's expedition before releasing it."
                : "";
    const petXpBonus = getPetXpBonus(character);
    const canOfferEscort = character.profession === "petTamer" && !!character.clan;
    const lesson = !isAcademyOnboardingActive(character.onboardingStep) && fieldLessonFor(character);
    const showStarterPetNote = character.level < 20 && character.pets.length > 0 && !(character.examsPassed ?? []).includes("genin");

    // Navigation can show its new shell before a lazy destination commits.
    // Cancel the preflight on intent, and on committed unmount/account change,
    // instead of waiting for a passive effect to release the previous screen.
    useLayoutEffect(() => {
        mountedRef.current = true;
        activeAccountRef.current = character.name.trim().toLowerCase();
        return () => {
            mountedRef.current = false;
            evolutionRequestRef.current += 1;
            expeditionLaunchRequestRef.current += 1;
            expeditionLaunchBusyRef.current = false;
        };
    }, [character.name]);

    function leaveYard(navigate: () => void) {
        evolutionRequestRef.current += 1;
        evolveBusyRef.current = false;
        setEvolveBusy(false);
        navigate();
    }

    function navigateFromYard(nextScreen: Screen) {
        if (nextScreen === "pets") setScreen(nextScreen);
        else leaveYard(() => setScreen(nextScreen));
    }

    useEffect(() => {
        const expeditionHint = readPetExpeditionPetHint();
        if (expeditionHint) {
            requestAnimationFrame(() => expeditionBoardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
            clearPetExpeditionPetHint();
        }
    }, [character.name]);

    useEffect(() => {
        const openRequestedExpedition = (event: Event) => {
            const petId = String((event as CustomEvent<{ petId?: string }>).detail?.petId ?? "");
            if (!character.pets.some((pet) => pet.id === petId)) return;
            setSelectedPetId(petId);
            setYardSection("expeditions");
            setExpeditionError("");
            clearPetExpeditionPetHint();
            requestAnimationFrame(() => expeditionBoardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
        };
        window.addEventListener(PET_EXPEDITION_OPEN_EVENT, openRequestedExpedition);
        return () => window.removeEventListener(PET_EXPEDITION_OPEN_EVENT, openRequestedExpedition);
    }, [character.pets]);

    useEffect(() => {
        if (!canOfferEscort) return;
        let cancelled = false;
        async function fetchOffer() {
            try {
                const res = await fetch(`/api/clan/pet-escort/list?clanName=${encodeURIComponent(character.clan ?? "")}`);
                if (!res.ok || cancelled) return;
                const data = await res.json();
                if (Array.isArray(data.escorters)) {
                    setEscortOffered(data.escorters.some((n: string) => n.toLowerCase() === character.name.toLowerCase()));
                }
            } catch { /* ignore */ }
        }
        void fetchOffer();
        const stop = visiblePoll(fetchOffer, 60_000);
        return () => { cancelled = true; stop(); };

    }, [canOfferEscort, character.clan, character.name]);

    async function toggleEscort() {
        if (!canOfferEscort || escortBusy) return;
        setEscortBusy(true);
        setEscortMsg("");
        try {
            const endpoint = escortOffered ? '/api/clan/pet-escort/cancel' : '/api/clan/pet-escort/offer';
            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ playerName: character.name }),
            });
            // Same reporting as the Clan Seal Pool's escort button: say why the
            // server refused instead of leaving the button looking like it did nothing.
            const data = await res.json().catch(() => ({}));
            if (res.ok) setEscortOffered(!escortOffered);
            else setEscortMsg(String(data?.error ?? 'The escort offer could not be updated.'));
        } catch { setEscortMsg('The escort offer could not reach the server. Try again.'); }
        setEscortBusy(false);
    }

    useEffect(() => {
        // Only a RUNNING timer needs the 1s re-render. A finished expedition that
        // is waiting to be collected shows no countdown, so it no longer keeps the
        // whole yard re-rendering every second.
        const hasRunningPetTimer = () => character.pets.some((p) =>
            (p.training && serverNow() < p.training.endsAt) || (p.expedition && serverNow() < p.expedition.endsAt));
        if (!hasRunningPetTimer()) return;
        const id = setInterval(() => {
            if (document.hidden) return;
            setTick((t) => t + 1);
            // That render showed the last countdown reaching zero; stop ticking.
            if (!hasRunningPetTimer()) clearInterval(id);
        }, 1000);
        return () => clearInterval(id);
        // The render-forcing counter this interval bumps is intentionally NOT a dep —
        // including it tore down + rebuilt the timer every single second.
    }, [character.pets]);

    // Canonical Modal owns focus containment, Escape/backdrop dismissal, body
    // scroll locking, and background inerting. This local cleanup adds a stable
    // fallback because the Collect button disappears when the server clears the
    // expedition before the receipt mounts.
    useEffect(() => {
        if (!expeditionResult) return;
        const fallbackFocus = selectedPetSlotRef.current;
        return () => {
            const trigger = expeditionReturnFocusRef.current;
            queueMicrotask(() => {
                if (trigger?.isConnected) trigger.focus();
                else fallbackFocus?.focus();
            });
        };
    }, [expeditionResult]);

    async function runPetProgress(action: string, extra: Record<string, unknown> = {}) {
        if (!selectedPet) throw new Error('Pet not found.');
        if (progressBusyRef.current) throw new Error('Your companion is being updated. Please wait.');
        progressBusyRef.current = true;
        setProgressBusy(true);
        try {
            // makeId's non-UUID fallback contains a decimal point. Keep food
            // receipts valid on that path too, including its shortest output.
            const foodRequestId = `pet-${makeId().replace(/[^A-Za-z0-9_-]/g, '')}`;
            const res = await fetch('/api/pet/progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: character.name, petId: selectedPet.id, action, ...(action === 'feed' || action === 'care-feed' ? { requestId: foodRequestId } : {}), ...extra }) });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data?.character) throw new Error(String(data?.error ?? 'Pet update failed.'));
            // Applied even if a newer save was adopted first and this commit is
            // refused as stale (the coordinator then reads the stored save back).
            // Throwing here reported a paid action as failed: a renamed pet showed
            // an error, and renaming again charged another 10 Fate Shards.
            onVersionedCharacter(data.character as Character, data._saveVersion);
            const careKind = petCareReactionKind(action, data.settledTraining);
            if (careKind) setPetCareCue(current => ({ serial: (current?.serial ?? 0) + 1, petId: selectedPet.id, kind: careKind }));
            if (action === 'pet') setPetHeartBurst(burst => burst + 1);
            for (const mission of data.missionsCompleted ?? []) {
                window.dispatchEvent(new CustomEvent('profession-mission-complete', {
                    detail: { name: mission.name, xp: mission.xpReward, profession: 'petTamer' },
                }));
            }
            return data as { character: Character; pet?: Pet; settledTraining?: string | null; missionsCompleted?: Array<{ id: string; name: string; xpReward: number }>; _saveVersion?: number };
        } finally {
            progressBusyRef.current = false;
            setProgressBusy(false);
        }
    }

    async function inspectCompanionCare(action: PetCareAction, itemId?: string): Promise<string> {
        if (action === 'complete-training' && !requireServerSettlement('petTraining')) throw new Error('Training collection is unavailable.');
        if (!selectedPet) throw new Error('Pet not found.');
        if (action === 'feed' && selectedPet.level >= selectedPet.maxLevel) throw new Error('This companion is fully trained.');
        const data = await runPetProgress(action, action === 'feed' ? { itemId } : {});
        const name = petDisplayName(data.pet ?? selectedPet);
        const message = action === 'pet' ? `${name} enjoyed your company.` : action === 'feed' ? `${name} enjoyed the treat.` : `${name} finished training.`;
        return message + petLevelGains(selectedPet, data.pet);
    }

    function setGrowthDraft(update: PetGrowthAllocation | ((current: PetGrowthAllocation) => PetGrowthAllocation)) {
        setGrowthDraftState((current) => {
            const activeDraft = current.baseKey === growthDraftBaseKey
                ? current.allocation
                : { ...committedGrowth };
            return {
                baseKey: growthDraftBaseKey,
                allocation: typeof update === "function" ? update(activeDraft) : update,
            };
        });
    }

    function openYardSection(section: keyof typeof YARD_SECTION_LABELS, focusPanel = false) {
        if (section === "growth") warmEvolutionCutscene();
        setYardSection(section);
        requestAnimationFrame(() => {
            const panel = document.getElementById('pet-yard-section');
            const yard = panel?.closest('.pet-yard-refined');
            if (!panel || !yard || (yard.clientWidth > 640 && !focusPanel)) return;
            panel.focus({ preventScroll: true });
            panel.scrollIntoView({ block: 'start', behavior: 'instant' });
        });
    }

    function adjustGrowth(attribute: keyof PetGrowthAllocation, delta: number) {
        const committed = committedGrowth[attribute] ?? 0;
        setGrowthDraft((current) => {
            const currentSpent = Object.values(current).reduce((sum, value) => sum + value, 0);
            const next = Math.max(committed, Math.min(growthCap, current[attribute] + delta));
            if (delta > 0 && currentSpent >= growthEarned) return current;
            return { ...current, [attribute]: next };
        });
    }

    async function commitGrowth() {
        if (!selectedPet || growthBusy || growthSpent <= growthInvested) return;
        setGrowthBusy(true);
        try {
            await runPetProgress('allocate-growth', { allocation: growthDraft });
            gameToast(`${petDisplayName(selectedPet)}'s Growth Points were committed.`);
        } catch (error) {
            alert(error instanceof Error ? error.message : 'Growth Points could not be committed.');
        } finally { setGrowthBusy(false); }
    }

    async function resetGrowth() {
        if (!selectedPet || growthBusy) return;
        if (growthInvested <= 0) return;
        if (!(await gameConfirm(`Respec ${petDisplayName(selectedPet)}? All committed Growth Points will be returned.`, { confirmLabel: "Respec" }))) return;
        setGrowthBusy(true);
        try {
            await runPetProgress('reset-growth');
            gameToast(`${petDisplayName(selectedPet)}'s Growth Points were returned.`);
        } catch (error) {
            alert(error instanceof Error ? error.message : 'This build could not be reset.');
        } finally { setGrowthBusy(false); }
    }

    // Pet Tamer "Prodigy" capstone: once per UTC day, one training session is
    // sealed already finished with doubled XP. The server owns the daily usage.
    const ownsProdigy = character.profession === "petTamer" && masteryHasCapstone(character, "prodigy");
    const [prodigyStatus, setProdigyStatus] = useState<{ available: boolean; resetsAt: number } | null>(null);
    // Bumped after every Prodigy attempt so the status is re-read from the server
    // (used in another tab, refused, or a reply the client couldn't adopt).
    const [prodigyCheck, setProdigyCheck] = useState(0);
    useEffect(() => {
        if (!ownsProdigy) return;
        let cancelled = false;
        void fetch(`/api/pet/progress?playerName=${encodeURIComponent(character.name)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((data: { prodigy?: { available?: boolean; resetsAt?: number } } | null) => {
                if (!cancelled && data?.prodigy) setProdigyStatus({ available: data.prodigy.available === true, resetsAt: Number(data.prodigy.resetsAt) || 0 });
            })
            .catch(() => undefined);
        return () => { cancelled = true; };
    }, [ownsProdigy, character.name, prodigyCheck]);
    // Come back at midnight UTC without needing to leave the screen.
    useEffect(() => {
        if (!ownsProdigy || !prodigyStatus?.resetsAt || prodigyStatus.available) return;
        const wait = prodigyStatus.resetsAt - Date.now() + 1_000;
        if (wait > 24 * 60 * 60 * 1000) return;
        const id = window.setTimeout(() => setProdigyCheck((n) => n + 1), Math.max(1_000, wait));
        return () => window.clearTimeout(id);
    }, [ownsProdigy, prodigyStatus]);
    const prodigyAvailable = ownsProdigy && prodigyStatus?.available === true;

    // "dust": spend 200 Aura Dust for a 25% shorter run (server: api/pet/_dust-boost.ts).
    async function startTraining(_event?: unknown, prodigy: boolean | "dust" = false) {
        if (petTrainingBusyRef.current) return;
        if (!requireServerSettlement("petTraining")) return;
        if (!selectedPet) return;
        // Two different reasons land here: preserved overflow sits outside the
        // carried roster entirely, while a Supporter's sixth carried companion is
        // carried but outside the five that can train (PET_TRAINING_CAP).
        if (!selectedPetCanTrain) return alert(selectedPetIsOverflow
            ? `${petDisplayName(selectedPet)} is preserved overflow. Move it into your carried roster through the Sanctuary before starting training.`
            : `${petDisplayName(selectedPet)} is carried but outside your active five. Set it as Active or as your 2v2 Partner, or rest another companion in the Sanctuary, before starting training.`);
        if (isPetOnExpedition(selectedPet)) return alert(`${selectedPet.name} is away on an expedition.`);
        if (selectedPet.expedition) return alert(`${petDisplayName(selectedPet)} has an unclaimed expedition. Collect it first!`);
        if (selectedPet.training && serverNow() < selectedPet.training.endsAt) return alert(`${selectedPet.name} is already training.`);
        // Training builds stats through the level-ups it fuels, so a max-level pet
        // can't grow further — block it here (and the preview shows "Maxed").
        if (selectedPet.level >= selectedPet.maxLevel) return alert(`${petDisplayName(selectedPet)} is fully trained (Level ${selectedPet.maxLevel}).`);
        // Pet Tamer training-speed bonus shortens the wait but the durationMs
        // multiplier (which scales gains) stays at the picked tier so we
        // don't accidentally double-dip on payouts.
        petTrainingBusyRef.current = true;
        setPetTrainingBusy(true);
        try {
            const data = await runPetProgress('start-training', { focus: trainingType, durationMs: trainingDuration, ...(prodigy === "dust" ? { dustBoost: true } : prodigy ? { prodigy: true } : {}) });
            // Only claim success when the server actually sealed a Prodigy session
            // (collecting a previous session can max the pet so none starts).
            if (prodigy === true && (data.pet?.training as { prodigy?: boolean } | undefined)?.prodigy === true) {
                // Spent — hide the button now rather than waiting on the status re-read.
                setProdigyStatus((s) => ({ available: false, resetsAt: s?.resetsAt ?? 0 }));
                gameToast(`Prodigy: ${petDisplayName(selectedPet)}'s ${trainingType} training finished instantly with doubled XP. Collect it now.`);
            }
            // The server self-heals an orphaned finished session: if we'd lost
            // sight of a completed training, start-training pays out its sealed XP
            // before starting the new one. Surface that so the payout isn't silent —
            // and, if settling carried the pet to max level, say why no new session
            // began (the returned pet has no fresh `training`).
            const settled = data.settledTraining;
            if (settled) {
                const grown = data.pet;
                if (grown && !grown.training) alert(`${petDisplayName(selectedPet)} finished its previous ${settled} training and is now fully trained (Level ${grown.level}).`);
                else gameToast(`Collected ${petDisplayName(selectedPet)}'s previous ${settled} training, then started ${trainingType} training.`);
            }
        }
        catch (error) { alert(error instanceof Error ? error.message : 'Training could not be started.'); }
        finally {
            petTrainingBusyRef.current = false; setPetTrainingBusy(false);
            // Whatever happened, ask the server whether today's Prodigy is still unused.
            if (prodigy === true) setProdigyCheck((n) => n + 1);
        }
    }

    // Recovery escape hatch for the exact stuck state in the bug report: a pet
    // whose training the client can no longer see (so no Collect button) AND
    // that is at max level (so the Start button is disabled). complete-training
    // checks the SERVER's own stored pet.training, so it settles a finished
    // session even when the local copy has drifted; a "not complete" 409 just
    // means nothing was pending, which we report plainly.
    async function recoverFinishedTraining() {
        if (petTrainingBusyRef.current) return;
        if (!requireServerSettlement("petTraining")) return;
        if (!selectedPet) return;
        petTrainingBusyRef.current = true;
        setPetTrainingBusy(true);
        try {
            const data = await runPetProgress('complete-training');
            gameToast(`Collected ${petDisplayName(selectedPet)}'s finished training.${petLevelGains(selectedPet, data.pet)}`);
        } catch (error) {
            const msg = error instanceof Error ? error.message : '';
            alert(/not complete/i.test(msg) ? `${petDisplayName(selectedPet)} has no unclaimed training to collect.` : (msg || 'Could not collect training.'));
        } finally {
            petTrainingBusyRef.current = false;
            setPetTrainingBusy(false);
        }
    }

    async function startExpedition() {
        if (expeditionLaunchBusyRef.current) return;
        if (!selectedPet) return;
        if (selectedPetIsOverflow) return alert(`${petDisplayName(selectedPet)} is preserved overflow. Move it into the carried roster through the Sanctuary before starting an expedition.`);
        const route = PET_EXPEDITION_ROUTES[expeditionType];
        if (selectedPet.level < route.requiredLevel) return alert(`${petDisplayName(selectedPet)} must reach Level ${route.requiredLevel} for ${route.label}.`);
        if (selectedPet.training && serverNow() < selectedPet.training.endsAt) return alert(`${selectedPet.name} is training right now.`);
        if (isPetOnExpedition(selectedPet)) return alert(`${selectedPet.name} is already exploring.`);
        if (selectedPet.expedition) return alert(`${petDisplayName(selectedPet)} has an unclaimed expedition. Collect it first!`);
        const option = petExpeditionOptions.find(entry => entry.type === expeditionType) ?? petExpeditionOptions[0];
        const originAccount = character.name.trim().toLowerCase();
        const launch = expeditionLaunchRef.current?.accountKey === originAccount
            && expeditionLaunchRef.current.petId === selectedPet.id
            ? expeditionLaunchRef.current
            : {
                accountKey: originAccount,
                petId: selectedPet.id,
                launchId: typeof globalThis.crypto?.randomUUID === "function"
                    ? globalThis.crypto.randomUUID()
                    : `expedition-${Date.now()}-${Math.random().toString(36).slice(2)}`,
            };
        expeditionLaunchRef.current = launch;
        const request = ++expeditionLaunchRequestRef.current;
        expeditionLaunchBusyRef.current = true;
        setExpeditionLaunchBusy(true);
        const requestIsCurrent = () => mountedRef.current && activeAccountRef.current === originAccount;

        // Every expedition starts as a server-owned lease with a single-use token.
        // All level-eligible pets earn rewards; profession perks are sealed at
        // departure. Refuse an
        // ambiguous or capped response so the UI never invents a local lease that
        // the server cannot later settle.
        try {
            let data: { token?: string; reason?: string; dailyStarts?: number; dailyCap?: number; resetAt?: number; character?: Character; _saveVersion?: number } | null;
            try {
                const r = await fetch('/api/missions/expedition-start', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ playerName: character.name, petId: selectedPet.id, expType: option.type, risk: expeditionRisk, provision: expeditionProvision, launchId: launch.launchId }),
                });
                if (!r.ok) {
                    if (r.status < 500 && expeditionLaunchRef.current === launch) expeditionLaunchRef.current = null;
                    if (requestIsCurrent()) alert("The expedition could not begin. Please try again.");
                    return;
                }
                data = await r.json();
            } catch {
                if (requestIsCurrent()) alert("Couldn't reach the expedition desk. Retry to safely check the same launch.");
                return;
            }
            if (!requestIsCurrent()) return;
            if (data?.reason === "daily-mint-cap") {
                if (expeditionLaunchRef.current === launch) expeditionLaunchRef.current = null;
                const reset = Number(data.resetAt ?? 0);
                const resetCopy = reset > now ? ` Resets in ${formatPetTimer(reset - serverNow())}.` : " Resets at 00:00 UTC.";
                return alert(`Daily expedition start cap reached (${Number(data.dailyStarts ?? data.dailyCap ?? 12)}/${Number(data.dailyCap ?? 12)}).${resetCopy}`);
            }
            const token = typeof data?.token === "string" ? data.token : undefined;
            // Every profession needs the server token and committed character.
            if (!token || !data?.character) {
                if (expeditionLaunchRef.current === launch) expeditionLaunchRef.current = null;
                return alert("Couldn't start the expedition. Please try again.");
            }
            // Started even if refused as stale (see runPetProgress).
            onVersionedCharacter(data.character, data._saveVersion);
            if (expeditionLaunchRef.current === launch) expeditionLaunchRef.current = null;
            // The authoritative character above already contains the sealed lease;
            // there is deliberately no local expedition fallback to save here.
            gameToast(`${petDisplayName(selectedPet)} started ${option.label}. It stays out of battles and PvE until it returns.`);
        } finally {
            if (expeditionLaunchRequestRef.current === request) {
                expeditionLaunchBusyRef.current = false;
                if (requestIsCurrent()) setExpeditionLaunchBusy(false);
            }
        }
    }

    async function collectExpedition(returnChoice: PetExpeditionReturnChoice) {
        if (expeditionBusyRef.current) return;
        if (!selectedPet?.expedition) return;
        if (serverNow() < selectedPet.expedition.endsAt)
            return alert(`${petDisplayName(selectedPet)} returns in ${formatPetTimer(selectedPet.expedition.endsAt - serverNow())}.`);

        const expeditionPet = selectedPet;
        const expedition = expeditionPet.expedition;
        if (!expedition) return;
        const expType = expedition.type;
        expeditionReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        expeditionBusyRef.current = true;
        setExpeditionBusy(true);
        setExpeditionError("");

        try {
            const response = await fetch('/api/missions/report-pet-event', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    playerName: character.name,
                    event: 'expedition',
                    petId: expeditionPet.id,
                    expeditionToken: expedition.token,
                    returnChoice,
                }),
            });
            const data = await response.json().catch(() => ({})) as {
                error?: string;
                reason?: string;
                character?: Character;
                expeditionXp?: number;
                ryoEarned?: number;
                foundBone?: number;
                foundAura?: number;
                foundFate?: number;
                materialRewards?: PetExpeditionMaterialReward[];
                petXpEarned?: number;
                story?: string;
                returnOutcome?: string;
                outcomeLabel?: string;
                happinessCost?: number;
                resetAt?: number;
                dailyClaims?: number;
                dailyCap?: number;
                missionsCompleted?: Array<{ id: string; name: string; xpReward: number }>;
                _saveVersion?: number;
            };
            if (!response.ok) throw new Error(data.error || 'The expedition record was rejected.');

            if (data.reason === 'daily-expedition-cap') {
                const reset = Number(data.resetAt ?? 0);
                const resetCopy = reset > serverNow() ? ` Resets in ${formatPetTimer(reset - serverNow())}.` : " Resets at 00:00 UTC.";
                setExpeditionError(`Daily expedition claim cap reached (${Number(data.dailyClaims ?? data.dailyCap ?? 12)}/${Number(data.dailyCap ?? 12)}). This journey remains ready.${resetCopy}`);
                return;
            }
            // A settled collection refused as stale is still collected: show its
            // receipt. Returning left Collect live, and a retry then reported the
            // spent token as "No reward was applied" after the reward was paid.
            if (data.character) onVersionedCharacter(data.character, data._saveVersion);
            if (data.reason === 'invalid-or-spent-expedition-token' || data.reason === 'missing-expedition-token') {
                setExpeditionResult(null);
                setExpeditionError("");
                alert('The expedition record was refreshed. No reward was applied without a completed record.');
                return;
            }
            if (data.reason === 'expedition-not-complete') {
                throw new Error('The expedition is not marked complete yet. Wait a moment and retry.');
            }
            if (!data.character) throw new Error("The expedition response did not include your pet's recorded state. Retry the claim.");

            const settledPet = data.character.pets.find((pet) => pet.id === expeditionPet.id);
            if (!settledPet || settledPet.expedition) {
                throw new Error('The expedition log did not confirm this collection. Retry the claim.');
            }
            const gains = authoritativePetExpeditionGains(expeditionPet, settledPet);
            const summary = String(data.story || "completed the route and secured the field report.");

            for (const mission of Array.isArray(data.missionsCompleted) ? data.missionsCompleted : []) {
                window.dispatchEvent(new CustomEvent('profession-mission-complete', {
                    detail: { name: mission.name, xp: mission.xpReward, profession: 'petTamer' },
                }));
            }
            if (character.petEscortBonusReady && Number(data.expeditionXp ?? 0) > 0 && !data.character.petEscortBonusReady) {
                window.dispatchEvent(new CustomEvent('profession-mission-complete', {
                    detail: { name: 'Pet Escort Bonus', xp: Math.floor(Number(data.expeditionXp ?? 0) * (1 - 1 / 1.2)), profession: 'petTamer' },
                }));
            }

            // Only an authoritative response that removed the saved expedition
            // may open the success ceremony. Network/5xx/ambiguous responses leave
            // the pet ready to claim and expose an in-place retry instead.
            setExpeditionResult({
                petName: petDisplayName(settledPet),
                summary,
                expType,
                ryo: Math.max(0, Number(data.ryoEarned ?? 0)),
                xp: Math.max(0, Number(data.petXpEarned ?? gains.xp)),
                statSummary: gains.statSummary,
                foundBone: Math.max(0, Number(data.foundBone ?? 0)),
                foundAura: Math.max(0, Number(data.foundAura ?? 0)),
                foundFate: Math.max(0, Number(data.foundFate ?? 0)),
                materialRewards: Array.isArray(data.materialRewards) ? data.materialRewards : [],
                leveledUp: gains.leveledUp,
                tamerXp: Math.max(0, Number(data.expeditionXp ?? 0)),
                outcomeLabel: String(data.outcomeLabel ?? "Haul secured"),
                returnOutcome: String(data.returnOutcome ?? "secured"),
                happinessCost: Math.max(0, Number(data.happinessCost ?? 0)),
                place: expedition.place || expedition.region || "the field",
                provision: expedition.provision ?? "none",
                risk: expedition.risk ?? "safe",
            });
            setExpeditionError("");
        } catch (error) {
            setExpeditionResult(null);
            const message = error instanceof Error ? error.message : 'The expedition could not be collected.';
            setExpeditionError(`${message} Your expedition remains ready; retry when the connection is stable.`);
        } finally {
            expeditionBusyRef.current = false;
            setExpeditionBusy(false);
        }
    }

    async function collectTraining() {
        if (petTrainingBusyRef.current) return;
        if (!requireServerSettlement("petTraining")) return;
        if (!selectedPet?.training) return;
        if (serverNow() < selectedPet.training.endsAt) {
            return alert(`${selectedPet.name} needs ${formatPetTimer(selectedPet.training.endsAt - serverNow())} more.`);
        }
        // NOTE: pet training completion is SERVER-SETTLED (runPetProgress), so the
        // village war-morale XP multiplier is not applied on this path — see
        // lib/war-debuff.ts. Only the jutsu-time half of morale is live today.
        const focus = selectedPet.training.type;
        petTrainingBusyRef.current = true;
        setPetTrainingBusy(true);
        let data: Awaited<ReturnType<typeof runPetProgress>>;
        try {
            data = await runPetProgress('complete-training');
            gameToast(`${selectedPet.name} completed ${focus} training.${petLevelGains(selectedPet, data.pet)}`);
        } catch (error) {
            alert(error instanceof Error ? error.message : 'Training could not be collected.');
            return;
        } finally {
            petTrainingBusyRef.current = false;
            setPetTrainingBusy(false);
        }
        // Mission notifications are dispatched when runPetProgress commits.
    }

    function inventoryCount(itemId: string) {
        return bagCounts.get(itemId) ?? 0;
    }

    // Equip a glow collar (or clear it with id = undefined) on the selected
    // pet's Collar slot. Cosmetic unlock model: the collar stays in inventory
    // and can be equipped on any pet, so equipping just records the id.
    async function equipCollar(collarId?: string) {
        if (!selectedPet) return;
        if (collarId && !ownsItem(character, collarId)) return;
        try { await runPetProgress('equip', { slot: 'collar', itemId: collarId }); } catch (error) { alert(error instanceof Error ? error.message : 'Equip failed.'); }
    }

    // The Active pick and 2v2 Partner decide which five companions may train, so
    // the server records them before anything else can read the roster. As a
    // local edit waiting on the autosave, a Start Training pressed right after
    // was refused, and a pet reply landing first quietly undid the pick.
    async function assignRosterRole(role: "active" | "partner", assign = true) {
        if (!selectedPet) return;
        try { await runPetProgress(role === "active" ? 'set-active' : 'set-partner', { assign }); } catch (error) { alert(error instanceof Error ? error.message : 'This companion role could not be saved.'); }
    }

    // Equip PVP battle gear (or clear with id = undefined) on the selected pet.
    // Same unlock model as collars: the gear stays in inventory and can be
    // equipped on any pet, so this just records the id on pet.loadout.pvp.
    async function equipPvpGear(gearId?: string) {
        if (!selectedPet) return;
        if (gearId && !ownsItem(character, gearId)) return;
        try { await runPetProgress('equip', { slot: 'pvp', itemId: gearId }); } catch (error) { alert(error instanceof Error ? error.message : 'Equip failed.'); }
    }

    // Equip a battle consumable (or clear with id = undefined). It's installed
    // from inventory into the slot and spent the next time the pet fights;
    // unequipping before then returns it to inventory.
    async function equipConsumable(consumableId?: string) {
        if (!selectedPet) return;
        const current = selectedPet.loadout?.consumable;
        if (consumableId === current) return;
        if (consumableId && !ownsItem(character, consumableId)) return;
        try { await runPetProgress('equip', { slot: 'consumable', itemId: consumableId }); } catch (error) { alert(error instanceof Error ? error.message : 'Equip failed.'); }
    }

    // Equip PVE companion gear (or clear with id = undefined). Consumable model:
    // equipping installs one piece from inventory at full durability; the piece
    // already in the slot is discarded (its remaining durability is lost).
    async function equipPveGear(gearId?: string) {
        if (!selectedPet) return;
        const current = selectedPet.loadout?.pve;
        if (gearId === current) return; // no change
        if (gearId && !ownsItem(character, gearId)) return; // must own one to install
        // The server discards the piece in the slot instead of returning it, so
        // ask before its remaining summons are thrown away. A cancel leaves the
        // controlled <select> on the current gear, since no state changed.
        const remaining = selectedPet.loadout?.pveDurability ?? 0;
        if (current && remaining > 0) {
            const currentName = petPveGearById(current)?.name ?? "your PvE gear";
            const lost = `The equipped piece is discarded with its ${remaining} remaining summon${remaining === 1 ? "" : "s"} and does not return to your inventory.`;
            const message = gearId
                ? `Replace ${currentName} with ${petPveGearById(gearId)?.name ?? "the new gear"}? ${lost}`
                : `Unequip ${currentName}? ${lost}`;
            if (!(await gameConfirm(message, { danger: true, confirmLabel: gearId ? "Replace" : "Discard" }))) return;
        }
        try { await runPetProgress('equip', { slot: 'pve', itemId: gearId }); } catch (error) { alert(error instanceof Error ? error.message : 'Equip failed.'); }
    }

    async function petSelectedPet() {
        if (!selectedPet) return;
        setPetMsg("");
        // A spent daily budget comes back as a 409 — surface it rather than
        // swallowing it, or the button looks broken.
        try { await runPetProgress('pet'); }
        catch (error) { setPetMsg(error instanceof Error ? error.message : "Petting failed."); }
    }

    async function feedPet(treat: typeof petFeedItems[number]) {
        if (!selectedPet) return;
        if (!ownsItem(character, treat.id)) {
            return alert(`You need ${treat.name} to feed ${selectedPet.name}.`);
        }
        // A max-level pet gains no XP from treats, so don't let it consume one for
        // nothing (the Feed buttons are also disabled at max level — this guards
        // the rare race where state changed since render).
        if (selectedPet.level >= selectedPet.maxLevel) {
            return alert(`${petDisplayName(selectedPet)} is at max level (${selectedPet.maxLevel}), so treats no longer give XP.`);
        }

        try {
            const data = await runPetProgress('feed', { itemId: treat.id });
            gameToast(`${selectedPet.name} ate ${treat.name} and gained ${treat.xp} XP. Happiness +10%.${petLevelGains(selectedPet, data.pet)}`);
        } catch (error) { alert(error instanceof Error ? error.message : 'Feeding failed.'); }
    }

    async function setNickname() {
        if (!selectedPet) return;
        const nick = nicknameInput.trim();
        if (!nick) { setNicknameMsg("Enter a nickname first."); return; }
        if (nick.length > 24) { setNicknameMsg("Max 24 characters."); return; }
        if (character.fateShards < 10) { setNicknameMsg("Error: Need 10 Fate Shards."); return; }
        try { await runPetProgress('nickname', { nickname: nick }); }
        catch (error) { setNicknameMsg(error instanceof Error ? error.message : 'Nickname update failed.'); return; }
        setNicknameInput("");
        setNicknameMsg(`Success: The nickname is now "${nick}".`);
    }

    async function releasePet() {
        if (!selectedPet) return;
        if (!(await gameConfirm(`Release ${petDisplayName(selectedPet)}? This cannot be undone.`, { danger: true, confirmLabel: "Release" }))) return;
        try {
            const data = await runPetProgress('release');
            setSelectedPetId(data.character.pets[0]?.id ?? "");
        } catch (error) { alert(error instanceof Error ? error.message : 'Pet could not be released.'); }
    }

    // Server-authoritative starter evolution. The endpoint validates the level
    // gate + consumes one stone + computes the evolved stats; we only mirror the
    // result (replace the pet, drop one consumed stone) into the local save.
    async function evolveSelectedPet() {
        if (!selectedPet || evolveBusyRef.current || evolvePresentationPending || evolveCutscene) return;
        const next = nextEvolution(selectedPet);
        if (!next) return;
        const stoneName = EVOLUTION_STONE_NAMES[next.requiredItem] ?? "evolution stone";
        if (selectedPet.level < next.requiredLevel) { setEvolveMsg(`Error: Reach level ${next.requiredLevel} first.`); return; }
        if (!character.inventory.includes(next.requiredItem)) { setEvolveMsg(`Error: Need ${stoneName} (Grand Marketplace).`); return; }
        const evolutionRequest = ++evolutionRequestRef.current;
        const isCurrentEvolution = () => evolutionRequest === evolutionRequestRef.current
            && mountedRef.current
            && activeAccountRef.current === character.name.trim().toLowerCase()
            // Global navigation can also retain this lazy screen temporarily.
            && (yardRef.current?.closest(".app-shell")?.getAttribute("data-screen") ?? "pets") === "pets";
        evolveBusyRef.current = true;
        setEvolveBusy(true);
        warmEvolutionCutscene();
        if (!(await gameConfirm(`Evolve ${petDisplayName(selectedPet)} into ${next.name}? This consumes 1 ${stoneName}.`))) {
            if (!isCurrentEvolution()) return;
            evolveBusyRef.current = false;
            setEvolveBusy(false);
            return;
        }
        // Load the optional presentation before consuming the stone. The
        // confirmation and growth controls normally give this a head start;
        // a slow/failed chunk must not shorten the reveal or strand a mutation.
        if (petEvolveCutsceneEnabled()) {
            try { await retryDynamicImport(loadEvolutionCutscene); }
            catch {
                if (!isCurrentEvolution()) return;
                setEvolveMsg("Error: Evolution presentation could not load. Reload before trying again; no stone was consumed.");
                evolveBusyRef.current = false;
                setEvolveBusy(false);
                return;
            }
        }
        if (!isCurrentEvolution()) return;
        const oldName = petDisplayName(selectedPet);
        // POSE-first (transparent cutout) — NOT selectedPet.image, which can be a
        // published portrait with an opaque background that the cutscene would
        // render/silhouette as a hard black box. petPoseImage resolves the clean
        // idle pose for the pet's current stage (-r/-l) and only falls back to a
        // portrait when no pose exists. See lib/pet-battle-anim.petPoseImage.
        const oldVisualId = petVisualId(selectedPet);
        const oldImage = petPoseImage(selectedPet);
        setEvolveMsg("");
        try {
            const res = await fetch("/api/pet/evolve", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ playerName: character.name, petId: selectedPet.id }),
            });
            const data = await res.json().catch(() => ({})) as { pet?: Pet; error?: string; _saveVersion?: number };
            if (!res.ok || !data.pet) {
                if (isCurrentEvolution()) setEvolveMsg(`Error: ${data.error ?? "Evolution failed."}`);
                return;
            }
            if (!onServerVersion(data._saveVersion)) return;
            // Stage art (public/pet-evos/<visualId>.webp) is stamped SERVER-side by
            // evolvePet, so prefer what /api/pet/evolve returned and only derive it
            // locally as a fallback for a server that predates that. image/bodyImage
            // are the universal portrait/sprite source, so this lights up the
            // cutscene reveal, the Pet Yard portrait, and the arena sprite at once.
            const evoArt = versionPetArtUrl(data.pet.image ?? `/pet-evos/${petVisualId(data.pet)}.webp`);
            const evolved: Pet = { ...data.pet, image: evoArt, bodyImage: versionPetArtUrl(data.pet.bodyImage ?? evoArt) };
            // This write lands AFTER the /api/pet/evolve await, so a concurrent
            // regen/heartbeat/image-hydration setState could clobber it (reverting
            // currency or other live state). Rebuild from the LATEST `prev`: drop
            // exactly one consumed stone and swap in the evolved pet, both read off
            // prev's inventory/pets rather than the stale render capture.
            updateCharacter(prev => {
                if (!prev || prev.name.trim().toLowerCase() !== character.name.trim().toLowerCase()) return prev;
                const invIdx = prev.inventory.indexOf(next.requiredItem);
                const nextInventory = invIdx >= 0
                    ? [...prev.inventory.slice(0, invIdx), ...prev.inventory.slice(invIdx + 1)]
                    : prev.inventory;
                return {
                    ...prev,
                    inventory: nextInventory,
                    pets: prev.pets.map((p) => (p.id === selectedPet.id ? evolved : p)),
                };
            });
            // A request already sent still settles authoritatively, but must
            // not reopen presentation on a screen/account the player left.
            if (!isCurrentEvolution()) return;
            if (petEvolveCutsceneEnabled()) {
                startEvolutionPresentation(() => setEvolveCutscene({ pet: evolved, oldName, oldVisualId, oldImage }));
                setEvolveMsg("");
            } else {
                setEvolveMsg(`Success: ${oldName} evolved into ${evolved.name}.`);
            }
        } catch {
            if (isCurrentEvolution()) setEvolveMsg("Error: Evolution unconfirmed - refresh before retrying.");
        } finally {
            if (isCurrentEvolution()) {
                evolveBusyRef.current = false;
                setEvolveBusy(false);
            }
        }
    }

    const expTypeLabel: Record<PetExpeditionType, string> = { scout: "Scout Routes", forage: "Forage Wilds", ruins: "Explore Old Ruins" };


    return (
        <div ref={yardRef} className="pet-yard-screen pet-yard-refined">
            {evolveCutscene && (
                <Suspense fallback={null}>
                    <PetEvolutionCutscene
                        pet={evolveCutscene.pet}
                        oldName={evolveCutscene.oldName}
                        oldVisualId={evolveCutscene.oldVisualId}
                        oldImage={evolveCutscene.oldImage}
                        newImage={evolveCutscene.pet.image}
                        onClose={() => setEvolveCutscene(null)}
                    />
                </Suspense>
            )}

            {/* ── Expedition reward modal ── */}
            {expeditionResult && (
                <Modal
                    open
                    bare
                    size="md"
                    onClose={() => setExpeditionResult(null)}
                    backdropClassName="expedition-result-backdrop"
                    className="expedition-result-modal"
                    ariaLabelledBy="pet-expedition-result-title"
                    ariaDescribedBy="pet-expedition-result-story"
                >
                    <div className="expedition-result-header">
                        <div>
                            <h3 id="pet-expedition-result-title" className="expedition-result-title">{expeditionResult.petName} has returned!</h3>
                            <p className="expedition-result-type">{expTypeLabel[expeditionResult.expType]}</p>
                        </div>
                    </div>

                    <p id="pet-expedition-result-story" className="expedition-result-story">
                        <em>{expeditionResult.petName}</em> — {expeditionResult.summary}
                    </p>

                    <div className={`expedition-outcome expedition-outcome--${expeditionResult.returnOutcome}`}>
                        <strong>{expeditionResult.outcomeLabel}</strong>
                        <span>{expeditionResult.place} · {expeditionResult.risk === "bold" ? "Bold route" : "Safe route"}{expeditionResult.provision !== "none" ? " · provision used" : ""}</span>
                    </div>

                    {expeditionResult.leveledUp && (
                        <div className="expedition-level-up">Level up! Your pet grew stronger from this journey.</div>
                    )}

                    <div className="expedition-rewards-grid">
                        <div className="expedition-reward-row">
                            <span className="expedition-reward-label">Ryo</span>
                            <span className="expedition-reward-value">+{expeditionResult.ryo.toLocaleString()}</span>
                        </div>
                        {expeditionResult.xp > 0 && (
                            <div className="expedition-reward-row">
                                <span className="expedition-reward-label">Pet XP</span>
                                <span className="expedition-reward-value">+{expeditionResult.xp.toLocaleString()}</span>
                            </div>
                        )}
                        {expeditionResult.tamerXp > 0 && (
                            <div className="expedition-reward-row">
                                <span className="expedition-reward-label">Tamer XP</span>
                                <span className="expedition-reward-value">+{expeditionResult.tamerXp.toLocaleString()}</span>
                            </div>
                        )}
                        {expeditionResult.happinessCost > 0 && (
                            <div className="expedition-reward-row">
                                <span className="expedition-reward-label">Bold-route cost</span>
                                <span className="expedition-reward-value">−{expeditionResult.happinessCost} happiness</span>
                            </div>
                        )}
                        {expeditionResult.statSummary && (
                            <div className="expedition-reward-row">
                                <span className="expedition-reward-label">Stats</span>
                                <span className="expedition-reward-value">{expeditionResult.statSummary}</span>
                            </div>
                        )}
                        {expeditionResult.foundBone > 0 && (
                            <div className="expedition-reward-row expedition-reward-rare">
                                <span className="expedition-reward-label">Bone Charm</span>
                                <span className="expedition-reward-value">+{expeditionResult.foundBone}</span>
                            </div>
                        )}
                        {expeditionResult.materialRewards.map((reward) => (
                            <div key={reward.itemId} className="expedition-reward-row">
                                <span className="expedition-reward-label">{craftMaterialName(reward.itemId)}</span>
                                <span className="expedition-reward-value">+{reward.count}</span>
                            </div>
                        ))}
                        {expeditionResult.foundAura > 0 && (
                            <div className="expedition-reward-row expedition-reward-rare">
                                <span className="expedition-reward-label">Aura Stone</span>
                                <span className="expedition-reward-value">+{expeditionResult.foundAura}</span>
                            </div>
                        )}
                        {expeditionResult.foundFate > 0 && (
                            <div className="expedition-reward-row expedition-reward-legendary">
                                <span className="expedition-reward-label">Fate Shard</span>
                                <span className="expedition-reward-value">+{expeditionResult.foundFate}</span>
                            </div>
                        )}
                    </div>

                    <button type="button" data-expedition-result-close className="admin-button" style={{ width: "100%", marginTop: 8 }} onClick={() => setExpeditionResult(null)}>
                        Continue
                    </button>
                </Modal>
            )}

            <div className="pet-yard-overlay">
                <header className="pet-yard-header">
                <button type="button" className="back-btn pet-yard-return" onClick={() => leaveYard(onBack)} aria-label={`Back to ${backLabel}`}><span aria-hidden="true">←</span><span><small>Return to</small><strong>{backLabel}</strong></span></button>
                    <div className="pet-yard-title"><span className="pet-yard-kicker">Companion home · Care & training</span><h2><GameLettering text="Pet Yard" /></h2><p>Every great journey begins with a bond.</p></div>
                    <div className="pet-yard-roster-count"><strong>{combatEligiblePets.length}<small> / {maxPets(character)}</small></strong><span>Carried companions</span></div>
                </header>
            <PetHomeTabs active="yard" setScreen={navigateFromYard} />

                {preservedOverflowCount > 0 ? (
                    <p className="hint" role="status" style={{ color: "var(--gold-2)", margin: "0.35rem 0" }}>
                        {preservedOverflowCount} preserved overflow · cannot be active, fight, breed, or start new training or expeditions. Manage your carried companions in Sanctuary.
                    </p>
                ) : null}

                {lesson && <button type="button" className="pet-yard-tomoe" onClick={() => leaveYard(() => {
                    setSectorTravelIntent(character.name, PET_MENTOR_SECTOR);
                    setScreen("worldMap");
                })}>Find Tomoe · Blossom Grove ({PET_MENTOR_SECTOR}) · {lesson.shortTitle}</button>}
                {showStarterPetNote && (
                    <section className="pet-starter-note">
                        <div>
                            <span className="pet-starter-kicker">Starter companion</span>
                            <h3>Your companion grows beside you</h3>
                            <p>Choose a field companion, then begin a short training session in Growth & training.</p>
                        </div>
                    <button onClick={() => navigateFromYard("logbook")}>Open Logbook</button>
                    </section>
                )}

                <div className="pet-slots-row">
                    {character.pets.map((pet) => {
                        const expeditionReady = Boolean(pet.expedition && now >= pet.expedition.endsAt);
                        return (
                            <button
                                type="button"
                                key={pet.id}
                                ref={selectedPet?.id === pet.id ? selectedPetSlotRef : undefined}
                                className={`pet-slot-card companion-card companion-card--select rarity-${pet.rarity}${selectedPet?.id === pet.id ? " pet-selected" : ""}${character.activePetId === pet.id ? " pet-active" : ""} ${petVisualVariantClass(pet)}`}
                                onClick={() => { if (pet.id !== selectedPet?.id) { setNicknameInput(""); setNicknameMsg(""); setEvolveMsg(""); } setSelectedPetId(pet.id); setExpeditionError(""); setPetMsg(""); if (expeditionReady) setYardSection("expeditions"); else if (pet.training && now >= pet.training.endsAt) setYardSection("growth"); }}
                                disabled={progressBusy || evolveBusy || expeditionBusy || expeditionLaunchBusy}
                                aria-pressed={selectedPet?.id === pet.id}
                                aria-label={`Select ${petDisplayName(pet)}${expeditionReady ? "; expedition ready to claim" : ""}`}
                            >
                                {/* Phones show this roster as a sideways strip, and lazy art in its
                                    off-screen cards would only start loading on a swipe. The few
                                    carried pets load up front, as they did before. */}
                                <CompanionIdentity pet={pet} sharedImages={sharedImages} compact loading="eager" />
                                {!combatEligiblePetIds.has(pet.id) && <span className="pet-training-tag">Preserved overflow</span>}
                                {character.activePetId === pet.id && <span className="pet-active-tag">Active</span>}
                                {character.activePetId2v2 === pet.id && <span className="pet-2v2-tag">2v2</span>}
                                {pet.expedition && serverNow() < pet.expedition.endsAt && <span className="pet-training-tag">Exploring {formatPetTimer(pet.expedition!.endsAt - serverNow())}</span>}
                                {expeditionReady && <span className="pet-ready-tag" aria-hidden="true"> Claim</span>}
                                {pet.training && serverNow() < pet.training.endsAt && (
                                    <span className="pet-training-tag">Training {formatPetTimer(pet.training.endsAt - now)}</span>
                                )}
                                {pet.training && serverNow() >= pet.training.endsAt && (
                                    <span className="pet-ready-tag"> Ready</span>
                                )}
                            </button>
                        );
                    })}
                </div>

                {selectedPet && <nav className="pet-yard-sections" aria-label="Pet Yard activities">
                    {(Object.keys(YARD_SECTION_LABELS) as Array<keyof typeof YARD_SECTION_LABELS>).map((section) => <button type="button" key={section} aria-current={yardSection === section ? "page" : undefined} aria-controls="pet-yard-section" onClick={() => openYardSection(section)}>{YARD_SECTION_LABELS[section]}{section === "growth" && growthUnspent > 0 && <span className="pet-yard-section-count">{growthUnspent}</span>}{section === "expeditions" && character.pets.some(pet => pet.expedition && now >= pet.expedition.endsAt) && <span className="pet-yard-section-count">Ready</span>}</button>)}
                </nav>}
                {progressBusy && <p className="hint" role="status">Saving companion…</p>}
                {yardSection === "expeditions" && selectedPet ? <div id="pet-yard-section" role="region" tabIndex={-1} aria-label="Expeditions">                <div ref={expeditionBoardRef}>
                    <PetExpeditionBoard
                        character={character}
                        selectedPet={selectedPetIsOverflow && !selectedPet.expedition ? null : selectedPet}
                        expeditionType={expeditionType}
                        risk={expeditionRisk}
                        provision={expeditionProvision}
                        now={now}
                        launchBusy={expeditionLaunchBusy}
                        claimBusy={expeditionBusy}
                        error={expeditionError}
                        onTypeChange={setExpeditionType}
                        onRiskChange={setExpeditionRisk}
                        onProvisionChange={setExpeditionProvision}
                        onStart={() => void startExpedition()}
                        onCollect={(choice) => void collectExpedition(choice)}
                    />
                </div>

                </div> : selectedPet ? (
                    <div className="pet-detail-panel">
                        <div className="pet-detail-left pet-profile-panel">
                            <div className="pet-heart-anchor">
                                {(() => {
                                    // Equipped collar tints the big profile avatar with the same
                                    // glow color it gives the pet in battle (prismatic cycles).
                                    const detailCollar = petCollarVisual(selectedPet.loadout?.collar);
                                    const detailGlowClass = detailCollar ? (detailCollar.prismatic ? " pet-collar-detail-prismatic" : " pet-collar-detail-glow") : "";
                                    return (
                                        <div
                                            className={`pet-detail-avatar${detailGlowClass} ${petVisualVariantClass(selectedPet)}`}
                                            style={detailCollar ? { ["--collar-glow" as string]: detailCollar.glow } : undefined}
                                        >
                                            <PetArtwork pet={selectedPet} sharedImages={sharedImages} alt={selectedPet.name} fallbackClassName="pet-detail-initials" loading="eager" />
                                            {detailCollar?.prismatic && <span className="pet-collar-sparkles" aria-hidden="true" />}
                                        </div>
                                    );
                                })()}
                                {petHeartBurst > 0 && <span key={petHeartBurst} className="pet-heart-pop">♥</span>}
                            </div>
                            <div className="pet-profile-title">
                                <h3>{petDisplayName(selectedPet)}</h3>
                                <p>{selectedPet.nickname && <>{selectedPet.name} · </>}
                                    {selectedPet.element && selectedPet.element !== "None" ? selectedPet.element : "Neutral"} · {selectedPet.rarity}
                                </p>
                            </div>
                            <PetYardModelPreview key={selectedPet.id} pet={selectedPet} sharedImages={sharedImages}
                                character={character} busy={progressBusy || petTrainingBusy}
                                lockedReason={selectedPetBreedingLocked ? 'This companion is reserved for breeding.' : undefined}
                                careCue={petCareCue?.petId === selectedPet.id ? petCareCue : undefined} onCare={inspectCompanionCare}
                                onSaveLoadout={async build => { await runPetProgress('ranked-build', { build }); }}
                                onEquipCollar={async collarId => { await runPetProgress('equip', { slot: 'collar', itemId: collarId }); }} />
                            <PetLevelProgress pet={selectedPet} />
                            {/* Upkeep details are available on the happiness meter. */}
                            <div className="pet-happiness-meter" style={{ ["--pet-happiness" as string]: `${selectedPetHappiness}%` }} title={selectedPetHappinessSummary}>
                                <div className="pet-happiness-meter-top">
                                    <strong>Happiness</strong>
                                    <span>{selectedPetHappiness}%</span>
                                </div>
                                <div
                                    className="pet-happiness-track"
                                    role="progressbar"
                                    aria-label={`${petDisplayName(selectedPet)} happiness — ${selectedPetHappinessSummary}`}
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={selectedPetHappiness}
                                >
                                    <span aria-hidden="true" />
                                </div>
                            </div>
                            <div className="pet-stats-grid">
                                <span> HP: {selectedPet.hp}{growthPreview && growthPreview.hp !== selectedPet.hp ? ` → ${growthPreview.hp}` : ""}</span>
                                <span> ATK: {selectedPet.attack}{growthPreview && growthPreview.attack !== selectedPet.attack ? ` → ${growthPreview.attack}` : ""}</span>
                                <span> DEF: {selectedPet.defense}{growthPreview && growthPreview.defense !== selectedPet.defense ? ` → ${growthPreview.defense}` : ""}</span>
                                <span> SPD: {selectedPet.speed}{growthPreview && growthPreview.speed !== selectedPet.speed ? ` → ${growthPreview.speed}` : ""}</span>
                                <span> Special ATK: {battleChannels?.spAttack}{previewChannels && previewChannels.spAttack !== battleChannels?.spAttack ? ` → ${previewChannels.spAttack}` : ""}</span>
                                <span> Special DEF: {battleChannels?.spDefense}{previewChannels && previewChannels.spDefense !== battleChannels?.spDefense ? ` → ${previewChannels.spDefense}` : ""}</span>
                                <span> Colosseum STA: {petBattleStamina({ ...selectedPet, growthAllocation: growthDraft })}</span>
                            </div>
                            <p className="pet-growth-stat-explanation">Special channels derive from Attack and Defense with this companion&apos;s role. Gear effects depend on the battle mode. Agility affects speed-based initiative. Adventure companions act in a fixed summon phase. Happiness affects adventure summons and training. Colosseum stats exclude happiness.</p>
                            {selectedPet.description && <p className="pet-description">{selectedPet.description}</p>}
                            <div className="menu">
                                <button disabled={progressBusy || selectedPetBreedingLocked || selectedPetIsOverflow} aria-describedby={selectedPetBreedingLocked || selectedPetIsOverflow ? "pet-yard-roster-lock" : undefined} onClick={() => void assignRosterRole("active")}>
                                    {character.activePetId === selectedPet.id ? "Field companion" : "Set as active"}
                                </button>
                                <button
                                    disabled={progressBusy || selectedPetBreedingLocked || selectedPetIsOverflow}
                                    aria-describedby={selectedPetBreedingLocked || selectedPetIsOverflow ? "pet-yard-roster-lock" : undefined}
                                    onClick={() => void assignRosterRole("partner", character.activePetId2v2 !== selectedPet.id)}
                                >
                                    {character.activePetId2v2 === selectedPet.id ? " 2v2 partner" : "Set as 2v2 partner"}
                                </button>
                                <details className="pet-yard-disclosure pet-yard-manage"><summary>Manage companion</summary><button className="danger-button" disabled={Boolean(releaseBlocker)} aria-describedby={releaseBlocker ? "pet-yard-roster-lock" : undefined} onClick={releasePet}>Release companion</button></details>
                            </div>
                            <p className="hint">The 2v2 partner pre-fills your reserve slot in the Pet Arena. It is never summoned into PvE.</p>
                            {(releaseBlocker || selectedPetIsOverflow) && <p id="pet-yard-roster-lock" className="hint" role="status">{releaseBlocker || "This companion is preserved overflow. Move it through the Sanctuary before assigning active roles."}</p>}
                        </div>

                        <fieldset key={selectedPet.id} className="pet-yard-workbench" id="pet-yard-section" role="region" tabIndex={-1} disabled={progressBusy} aria-busy={progressBusy} aria-label={`${YARD_SECTION_LABELS[yardSection]} for ${petDisplayName(selectedPet)}`}>
                            {yardSection === "care" && <><div className="pet-yard-section-heading"><span className="pet-yard-kicker">A bond worth tending</span><h3>Care & companionship</h3><p>A moment together. A little stronger for the road ahead.</p></div>
                                <div className="pet-care-actions">
                                    <button onClick={petSelectedPet} disabled={selectedPetFreePetting <= 0} title={selectedPetHappinessSummary}>
                                        {selectedPetFreePetting > 0
                                            ? `Pet +${PET_HAPPINESS_PET_GAIN}% happiness`
                                            : "Petted out for today"}
                                    </button>
                                </div>
                                <p className="hint" style={{ margin: "0 0 8px" }}>{selectedPetHappinessSummary}</p>
                                {petMsg && <p className="hint" role="alert" style={{ margin: "0 0 8px", fontSize: "0.72rem", color: "var(--red-300)" }}>{petMsg}</p>}
                                <section className="pet-feed-panel">
                                    <h4>Feed</h4>
                                    <p className="hint" role="status">{foodAllowance.remaining.toLocaleString()} / {PET_FOOD_DAILY_XP.toLocaleString()} food XP remaining for this pet today. All food shares this allowance; resets at midnight UTC. Training, expeditions and battles are separate.</p>
                                    <p className="hint">Petting is happiness care only (+0 XP); its daily attention limit is separate. Ordinary Treats can also provide happiness-only care, even at max level or after the XP allowance is spent. Premium food is reserved for XP feeding.</p>
                                    <button type="button" disabled={progressBusy || inventoryCount('pet-treat') <= 0 || selectedPetHappiness >= 100} onClick={() => void runPetProgress('care-feed', { itemId: 'pet-treat' }).then(() => gameToast('Used 1 ordinary Treat for +10 happiness. No XP gained.')).catch(error => alert(error instanceof Error ? error.message : 'Care failed.'))}>Care with 1 Treat (+10 happiness, no XP)</button>
                                    {selectedPet.level >= selectedPet.maxLevel && (
                                        <p className="hint" style={{ margin: "0 0 6px", color: "var(--sj-text-secondary)" }}>
                                            {petDisplayName(selectedPet)} is max level, so treats no longer give XP.
                                        </p>
                                    )}
                                    <div className="pet-feed-grid">
                                        {petFeedItems.map((treat) => {
                                            const count = inventoryCount(treat.id);
                                            return (
                                                <button key={treat.id} onClick={() => feedPet(treat)} disabled={progressBusy || count <= 0 || selectedPet.level >= selectedPet.maxLevel || treat.xp > foodAllowance.remaining}>
                                                    <img className="pet-treat-art" src={PET_TREAT_ART[treat.id]} alt="" />
                                                    <span className="pet-treat-copy"><strong>{treat.name}</strong><span>+{treat.xp.toLocaleString()} XP</span></span>
                                                    <span className="pet-treat-stock">{count}<small>owned</small></span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </section>
                                <details className="pet-yard-disclosure"><summary>Rename companion <span>10 Fate Shards</span></summary>                            <div style={{ marginTop: 8, width: "100%" }}>
                                    <label htmlFor="pet-nickname-input" className="hint" style={{ display: "block", textAlign: "left", marginBottom: 4 }}>Nickname</label>
                                    <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
                                        <input
                                            id="pet-nickname-input"
                                            value={nicknameInput}
                                            onChange={e => { setNicknameInput(e.target.value); setNicknameMsg(""); }}
                                            placeholder={selectedPet.nickname ? `Current: ${selectedPet.nickname}` : "Set nickname…"}
                                            maxLength={24}
                                            style={{ flex: 1, fontSize: "0.8rem", padding: "3px 6px" }}
                                        />
                                        <button onClick={setNickname} style={{ fontSize: "0.75rem", padding: "3px 8px", whiteSpace: "nowrap" }}>
                                            Rename
                                        </button>
                                    </div>
                                    {nicknameMsg && <p className="hint" role="status" style={{ fontSize: "0.72rem", color: nicknameMsg.startsWith("Success:") ? "var(--green-300)" : "var(--red-300)" }}>{nicknameMsg.replace(/^(Success|Error):\s*/, "")}</p>}
                                </div>
                                </details></>}
                            {yardSection === "growth" && <><div className="pet-yard-section-heading"><span className="pet-yard-kicker">Shape their potential</span><h3>Growth & training</h3><p>Town Hall bonus · +{petXpBonus.toFixed(2)}% pet XP</p></div>                            <section className="pet-evolve-panel" style={{ marginTop: 8, width: "100%", border: "1px solid rgba(56,189,248,.55)", borderRadius: 8, padding: 10, background: "rgba(14,116,144,.10)" }}>
                                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                                    <h4 style={{ margin: 0 }}>Growth Build</h4>
                                    <strong role="status" style={{ color: growthUnspent > 0 ? "var(--sj-spirit-bright)" : "var(--sj-text-secondary)" }}>{growthUnspent} unspent / {growthEarned} earned points</strong>
                                </div>
                                <p className="hint" style={{ margin: "4px 0 8px" }}>Each level after 1 grants 3 Growth Points and +0.75% to base stats. Each attribute adds 1% per point for the first 20, 0.5% for the next 30, then 0.25%. Agility gains half as much.</p>
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                                    <button type="button" onClick={() => setGrowthDraft(current => spreadPetGrowth(current, selectedPet.level))} disabled={growthBusy || !growthUnspent}>Spread unspent</button>
                                    <button type="button" onClick={() => setGrowthDraft({ ...committedGrowth })} disabled={growthBusy || !hasGrowthDraft}>Clear preview</button>
                                </div>
                                <p className="hint" aria-live="polite" style={{ margin: "4px 0 8px" }}>
                                    {growthInvested} invested · {growthSpent - growthInvested} staged. {hasGrowthDraft
                                        ? "Review the changes below. Commit build to save."
                                        : growthUnspent > 0 && "The preview fills the lowest attributes first. You can adjust the preview before saving."}
                                </p>
                                {([
                                    ["vitality", "Vitality", "HP / survival"],
                                    ["power", "Power", "Physical & special offense"],
                                    ["guard", "Guard", "Physical & special defense; small bounded stamina gain"],
                                    ["agility", "Agility", "Speed / initiative; no added damage or extra actions"],
                                ] as const).map(([key, label, effect]) => (
                                    <div key={key} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto auto auto", alignItems: "center", gap: 6, marginTop: 5 }}>
                                        <span><strong>{label}</strong> <span className="hint">· {effect}</span><small style={{ display: "block" }}>{growthStatPreview(selectedPet, growthPreview, key)}</small></span>
                                        <button type="button" onClick={() => adjustGrowth(key, -1)} disabled={growthBusy || growthDraft[key] <= (committedGrowth[key] ?? 0)} aria-label={`Remove staged ${label} point`}>−</button>
                                        <output aria-label={`${label} points`}>{growthDraft[key]}</output>
                                        <button type="button" onClick={() => adjustGrowth(key, 1)} disabled={growthBusy || growthUnspent <= 0 || growthDraft[key] >= growthCap} aria-label={`Add ${label} point`}>+</button>
                                    </div>
                                ))}
                                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                                    <button type="button" className="admin-button" onClick={() => void commitGrowth()} disabled={growthBusy || growthSpent <= growthInvested}>{growthBusy ? "Saving…" : "Commit build"}</button>
                                    <button type="button" onClick={() => void resetGrowth()} disabled={growthBusy || growthInvested <= 0}>Respec</button>
                                </div>
                                <p className="hint" style={{ margin: "6px 0 0" }}>Respecs are free and refund every invested point. Finish active battles, collect training and expeditions, and finish Hatchery incubation first.</p>
                                <p className="hint">Existing invested and unspent points were tripled once. Your pets, levels, XP, evolution, equipment and inventory are preserved. Agility changes speed and initiative in formats that use it; it currently has no combat effect for adventure summons, which act in a fixed phase.</p>
                            </section>
                                <div className="pet-training-panel">
                                    <h4>Training</h4>
                                    {character.profession === "petTamer" && (
                                        <p className="hint" style={{ color: "var(--green-300)", margin: "0 0 6px" }}>
                                            Pet Tamer · training {petTamerTrainingSpeedPct(character)}% faster · expedition rewards ×{petTamerExpeditionMult(character).toFixed(2)}
                                        </p>
                                    )}
                                    {canOfferEscort && (
                                        <div className="summary-box" style={{ background: "rgba(132,204,22,0.08)", border: "1px solid rgba(132,204,22,0.35)", padding: 8, marginBottom: 8 }}>
                                            <strong style={{ color: "var(--green-300)", fontSize: "0.85rem" }}> Clan Pet Escort</strong>
                                            <p className="hint" style={{ margin: "4px 0 6px", fontSize: "0.75rem" }}>
                                                Offer your pet's escort to clan-mates for 1 hour. Vanguards in your clan get +5% Seals on raids with an active pet, and you get +20% Tamer XP on your next expedition.
                                            </p>
                                            <button
                                                onClick={() => void toggleEscort()}
                                                disabled={escortBusy || escortOffered === null}
                                                style={{ background: escortOffered ? "var(--sj-surface-high)" : "var(--sj-surface)", borderColor: "var(--sj-gold)", fontSize: "0.8rem", padding: "4px 10px" }}
                                            >
                                                {escortBusy ? (escortOffered ? "Cancelling…" : "Offering…") : escortOffered ? "Cancel escort offer" : "Offer escort (1h)"}
                                            </button>
                                            {escortMsg && <p className="hint" role="alert" style={{ margin: "6px 0 0", fontSize: "0.72rem", color: "var(--red-300)" }}>{escortMsg}</p>}
                                            {character.petEscortBonusReady && (
                                                <p className="hint" style={{ margin: "6px 0 0", color: "var(--green-300)", fontSize: "0.78rem" }}>
                                                    +20% Tamer XP ready for your next expedition!
                                                </p>
                                            )}
                                        </div>
                                    )}
                                    {selectedPet.training && serverNow() < selectedPet.training.endsAt ? (
                                        <div className="training-in-progress">
                                            <p>{petTrainingOptions.find((o) => o.type === selectedPet.training?.type)?.label}</p>
                                            <p className="training-timer">{formatPetTimer(selectedPet.training.endsAt - now)} remaining</p>
                                        </div>
                                    ) : selectedPet.training ? (
                                        <div className="training-complete">
                                            <p> {petTrainingOptions.find((o) => o.type === selectedPet.training?.type)?.label} complete!</p>
                                            <button className="admin-button" onClick={collectTraining} disabled={petTrainingBusy}>{petTrainingBusy ? "Collecting…" : "Collect results"}</button>
                                        </div>
                                    ) : (
                                        <>
                                            <p className="hint">Earn XP while you are away. Each level unlocks three Growth Points.</p>
                                            {!selectedPetCanTrain && <p className="hint" role="status" style={{ color: "#e6c477" }}>{selectedPetIsOverflow ? "This companion is preserved overflow. Move it into your carried roster through the Sanctuary to start training." : "This companion is carried but outside your active five. Set it as Active or as your 2v2 Partner, or rest another companion in the Sanctuary, to start training."}</p>}
                                            <label htmlFor="pet-training-duration">Duration</label>
                                            <select id="pet-training-duration" value={trainingDuration} onChange={(e) => setTrainingDuration(Number(e.target.value))}>
                                                {petTrainingDurations.map((d) => (
                                                    <option key={d.ms} value={d.ms}>{d.label}</option>
                                                ))}
                                            </select>
                                            <p className="hint">Expected gains: {petTrainingPreview(selectedPet, trainingType, trainingDuration)}</p>
                                            {selectedPet.level >= selectedPet.maxLevel ? (
                                                // A maxed pet can't start new training (Start is disabled), so this
                                                // slot becomes the recovery hatch: if a session was still pending
                                                // server-side (e.g. the training that carried it to Level 100), this
                                                // collects it instead of leaving the pet stuck.
                                                <>
                                                    <button className="admin-button" onClick={recoverFinishedTraining} disabled={petTrainingBusy}>{petTrainingBusy ? "Checking…" : "Collect finished training"}</button>
                                                    <p className="hint">Fully trained. Training no longer raises stats. Use this if a previous session is still waiting to be collected.</p>
                                                </>
                                            ) : (
                                                <>
                                                    <button className="admin-button" onClick={startTraining} disabled={petTrainingBusy || !selectedPetCanTrain || !!selectedPet.expedition || selectedPetBreedingLocked}>{petTrainingBusy ? "Starting…" : !selectedPetCanTrain ? (selectedPetIsOverflow ? "Move into carried roster" : "Move into active five") : "Start training"}</button>
                                                    {selectedPetCanTrain && Number(character.auraDust) >= 200 && <button className="admin-button" onClick={() => void startTraining(undefined, "dust")} disabled={petTrainingBusy || !!selectedPet.expedition || selectedPetBreedingLocked}>25% faster · 200 Aura Dust</button>}
                                                    {prodigyAvailable && selectedPetCanTrain && (
                                                        <>
                                                            <button className="admin-button" onClick={() => void startTraining(undefined, true)} disabled={petTrainingBusy || !!selectedPet.expedition || selectedPetBreedingLocked}
                                                                title="Pet Tamer mastery: once per day, this session finishes instantly with doubled XP.">
                                                                {petTrainingBusy ? "Starting…" : "Train instantly · 2× XP (Prodigy, daily)"}
                                                            </button>
                                                            <p className="hint">Prodigy doubles the XP of the duration picked above and skips the wait, so a longer session pays more. Once per day (resets at midnight UTC).</p>
                                                        </>
                                                    )}
                                                </>
                                            )}
                                            {selectedPet.expedition && <p className="hint">Collect this companion’s expedition in Expeditions before starting training.</p>}
                                            {selectedPetBreedingLocked && <p className="hint">This companion is in the Shinobi Hatchery until its timer completes.</p>}
                                        </>
                                    )}
                                </div>

                                {(() => {
                                    const next = nextEvolution(selectedPet);
                                    if (!next) return null;
                                    const stoneName = EVOLUTION_STONE_NAMES[next.requiredItem] ?? "Evolution Stone";
                                    const hasLevel = selectedPet.level >= next.requiredLevel;
                                    const hasStone = character.inventory.includes(next.requiredItem);
                                    const ready = hasLevel && hasStone;
                                    return (
                                        <section className="pet-evolve-panel" style={{ marginTop: 8, width: "100%", border: "1px solid var(--sj-gold)", borderRadius: 8, padding: 8, background: "var(--sj-surface-low)" }}>
                                            <h4 style={{ margin: "0 0 4px" }}> Evolution</h4>
                                            <p className="hint" style={{ margin: "0 0 4px" }}>{petDisplayName(selectedPet)} → <strong>{next.name}</strong> <span style={{ textTransform: "capitalize" }}>({next.rarity})</span></p>
                                            <p className="hint" style={{ margin: "0 0 6px", fontSize: "0.72rem" }}>{next.description}</p>
                                            <ul style={{ margin: "0 0 6px", paddingLeft: 16, fontSize: "0.72rem", listStyle: "none" }}>
                                                <li style={{ color: hasLevel ? "var(--green-300)" : "var(--red-300)" }}>{hasLevel ? "" : ""} Level {next.requiredLevel} (now {selectedPet.level})</li>
                                                <li style={{ color: hasStone ? "var(--green-300)" : "var(--red-300)" }}>{hasStone ? "" : ""} {stoneName}</li>
                                            </ul>
                                            <button onPointerDown={warmEvolutionCutscene} onFocus={warmEvolutionCutscene} onClick={evolveSelectedPet} disabled={!ready || evolveBusy || evolvePresentationPending || Boolean(evolveCutscene)} style={{ width: "100%" }}>
                                                {evolveBusy ? "Evolving…" : ready ? ` Evolve into ${next.name}` : !hasLevel ? `Reach Lv ${next.requiredLevel}` : `Need ${stoneName}`}
                                            </button>
                                            {evolveMsg && <p className="hint" style={{ fontSize: "0.72rem", marginTop: 4, color: evolveMsg.startsWith("Success:") ? "var(--green-300)" : "var(--red-300)" }}>{evolveMsg.replace(/^(Success|Error):\s*/, "")}</p>}
                                        </section>
                                    );
                                })()}
                            </>}
                            {yardSection === "loadout" && <>                        <div className="pet-loadout-panel">
                                <h4>Loadout</h4>
                                <p className="hint" style={{ margin: "0 0 4px" }}>Choose a glow, gear and supplies. In live ranked and sparring matches, the glow stays visible and gear and consumables are inactive.</p>
                                <div className="pet-loadout-grid">
                                    {PET_LOADOUT_SLOTS.map((slot) => {
                                        const equippedId = selectedPet.loadout?.[slot.key];
                                        if (slot.key === "collar") {
                                            const collar = petCollarById(equippedId);
                                            const visual = petCollarVisual(equippedId);
                                            const iconStyle = visual && !visual.prismatic ? { color: visual.glow, textShadow: `0 0 8px ${visual.glow}` } : undefined;
                                            return (
                                                <div
                                                    key={slot.key}
                                                    className={`pet-loadout-slot${equippedId ? " pet-loadout-filled" : ""}${visual?.prismatic ? " pet-collar-slot-prismatic" : ""}`}
                                                    style={visual ? { ["--collar-glow" as string]: visual.glow } : undefined}
                                                >
                                                    <span className={`pet-loadout-icon${visual?.prismatic ? " pet-collar-prismatic-text" : ""}`} style={iconStyle}><GameIcon name={slot.icon} size={22} /></span>
                                                    <span className="pet-loadout-label">{slot.label}</span>
                                                    <span className="pet-loadout-value">{collar?.name ?? "Empty"}</span>
                                                    <span className="pet-loadout-hint">{equippedId ? "Glow active" : slot.hint}</span>
                                                </div>
                                            );
                                        }
                                        if (slot.key === "pvp") {
                                            const gear = petPvpGearById(equippedId);
                                            return (
                                                <div key={slot.key} className={`pet-loadout-slot${equippedId ? " pet-loadout-filled" : ""}`}>
                                                    <span className="pet-loadout-icon"><GameIcon name={slot.icon} size={22} /></span>
                                                    <span className="pet-loadout-label">{slot.label}</span>
                                                    <span className="pet-loadout-value">{gear?.name ?? "Empty"}</span>
                                                    <span className="pet-loadout-hint">{gear ? gear.desc : slot.hint}</span>
                                                </div>
                                            );
                                        }
                                        if (slot.key === "consumable") {
                                            const cons = petConsumableById(equippedId);
                                            return (
                                                <div key={slot.key} className={`pet-loadout-slot${equippedId ? " pet-loadout-filled" : ""}`}>
                                                    <span className="pet-loadout-icon"><GameIcon name={slot.icon} size={22} /></span>
                                                    <span className="pet-loadout-label">{slot.label}</span>
                                                    <span className="pet-loadout-value">{cons?.name ?? "Empty"}</span>
                                                    <span className="pet-loadout-hint">{cons ? cons.desc : slot.hint}</span>
                                                </div>
                                            );
                                        }
                                        if (slot.key === "pve") {
                                            const gear = petPveGearById(equippedId);
                                            const dur = selectedPet.loadout?.pveDurability ?? 0;
                                            return (
                                                <div key={slot.key} className={`pet-loadout-slot${equippedId ? " pet-loadout-filled" : ""}`}>
                                                    <span className="pet-loadout-icon"><GameIcon name={slot.icon} size={22} /></span>
                                                    <span className="pet-loadout-label">{slot.label}</span>
                                                    <span className="pet-loadout-value">{gear?.name ?? "Empty"}</span>
                                                    <span className="pet-loadout-hint">{gear ? `${dur}/${PET_PVE_DURABILITY} summons left` : slot.hint}</span>
                                                </div>
                                            );
                                        }
                                        return (
                                            <div key={slot.key} className={`pet-loadout-slot${equippedId ? " pet-loadout-filled" : ""}`}>
                                                <span className="pet-loadout-icon"><GameIcon name={slot.icon} size={22} /></span>
                                                <span className="pet-loadout-label">{slot.label}</span>
                                                <span className="pet-loadout-value">{equippedId ?? "Empty"}</span>
                                                <span className="pet-loadout-hint">{slot.hint}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                                {(() => {
                                    const owned = petCollars.filter((c) => c.id === selectedPet.loadout?.collar || inventoryCount(c.id) > 0);
                                    if (owned.length === 0) {
                                        return <p className="hint" style={{ margin: "8px 0 0" }}>Find collars in the Grand Marketplace under Aura / Accessory.</p>;
                                    }
                                    const current = selectedPet.loadout?.collar;
                                    return (
                                        <div className="pet-collar-picker">
                                            <button
                                                type="button"
                                                className={`pet-collar-swatch pet-collar-none${current ? "" : " selected"}`}
                                                onClick={() => equipCollar(undefined)}
                                                title="No collar"
                                            ></button>
                                            {owned.map((c) => (
                                                <button
                                                    key={c.id}
                                                    type="button"
                                                    className={`pet-collar-swatch${c.prismatic ? " pet-collar-swatch-prismatic" : ""}${current === c.id ? " selected" : ""}`}
                                                    style={{ ["--collar-glow" as string]: c.glow }}
                                                    onClick={() => equipCollar(c.id)}
                                                    title={c.name}
                                                    aria-label={c.name}
                                                />
                                            ))}
                                        </div>
                                    );
                                })()}
                                {(() => {
                                    const ownedGear = petPvpGear.filter((g) => g.id === selectedPet.loadout?.pvp || inventoryCount(g.id) > 0);
                                    return (
                                        <div className="pet-gear-picker">
                                            {ownedGear.length === 0 ? (
                                                <>
                                                    <span>Battle gear</span>
                                                    <p className="hint" style={{ margin: "2px 0 0" }}>No battle gear owned. Live Pet Arena matches use no gear.</p>
                                                </>
                                            ) : (
                                                <>
                                                    <label htmlFor="pet-pvp-gear">Battle gear</label>
                                                    <select id="pet-pvp-gear" value={selectedPet.loadout?.pvp ?? ""} onChange={(e) => equipPvpGear(e.target.value || undefined)}>
                                                        <option value="">None</option>
                                                        {ownedGear.map((g) => (
                                                            <option key={g.id} value={g.id}>{g.name} — {g.desc}</option>
                                                        ))}
                                                    </select>
                                                </>
                                            )}
                                        </div>
                                    );
                                })()}
                                {(() => {
                                    const equippedPveId = selectedPet.loadout?.pve;
                                    const pveDur = selectedPet.loadout?.pveDurability ?? 0;
                                    const ownedIds = petPveGear.filter((g) => inventoryCount(g.id) > 0).map((g) => g.id);
                                    const optionIds = [...new Set([...(equippedPveId ? [equippedPveId] : []), ...ownedIds])];
                                    if (optionIds.length === 0) {
                                        return (
                                            <div className="pet-gear-picker">
                                                <span>PVE Gear</span>
                                                <p className="hint" style={{ margin: "2px 0 0" }}>Craft summon gear in Supplies or find it in the ryo Shop. Lasts {PET_PVE_DURABILITY} summons.</p>
                                            </div>
                                        );
                                    }
                                    return (
                                        <div className="pet-gear-picker">
                                            <label htmlFor="pet-pve-gear">PVE Gear</label>
                                            <select id="pet-pve-gear" value={equippedPveId ?? ""} onChange={(e) => equipPveGear(e.target.value || undefined)}>
                                                <option value="">None</option>
                                                {optionIds.map((id) => {
                                                    const g = petPveGearById(id);
                                                    if (!g) return null;
                                                    const isEquipped = id === equippedPveId;
                                                    const ownCount = inventoryCount(id);
                                                    const label = isEquipped
                                                        ? `${g.name} — equipped (${pveDur}/${PET_PVE_DURABILITY})`
                                                        : `${g.name} — ${g.desc}${ownCount > 1 ? ` ×${ownCount}` : ""}`;
                                                    return <option key={id} value={id}>{label}</option>;
                                                })}
                                            </select>
                                        </div>
                                    );
                                })()}
                                {(() => {
                                    const equippedConsId = selectedPet.loadout?.consumable;
                                    const ownedIds = petConsumables.filter((c) => inventoryCount(c.id) > 0).map((c) => c.id);
                                    const optionIds = [...new Set([...(equippedConsId ? [equippedConsId] : []), ...ownedIds])];
                                    if (optionIds.length === 0) {
                                        return (
                                            <div className="pet-gear-picker">
                                                <span>Consumable</span>
                                                <p className="hint" style={{ margin: "2px 0 0" }}>Craft supplies or visit the ryo Shop for items to use in reward battles and adventure summons.</p>
                                            </div>
                                        );
                                    }
                                    return (
                                        <div className="pet-gear-picker">
                                            <label htmlFor="pet-consumable">Consumable</label>
                                            <select id="pet-consumable" value={equippedConsId ?? ""} onChange={(e) => equipConsumable(e.target.value || undefined)}>
                                                <option value="">None</option>
                                                {optionIds.map((id) => {
                                                    const c = petConsumableById(id);
                                                    if (!c) return null;
                                                    const isEquipped = id === equippedConsId;
                                                    const ownCount = inventoryCount(id);
                                                    const label = isEquipped
                                                        ? `${c.name} — equipped`
                                                        : `${c.name} — ${c.desc}${ownCount > 1 ? ` ×${ownCount}` : ""}`;
                                                    return <option key={id} value={id}>{label}</option>;
                                                })}
                                            </select>
                                        </div>
                                    );
                                })()}
                            </div>

                            </>}
                            {yardSection === "techniques" && <>                        <div className="pet-info-panel">
                                <section className={`pet-trait-display${selectedPet.trait && ultraPetTraits.includes(selectedPet.trait) ? " pet-trait-display--apex" : ""}`}>
                                    <h4>Trait</h4>
                                    {selectedPet.trait ? (
                                        <>
                                            <strong>{selectedPet.trait}</strong>
                                            <p>{petTraitDescriptions[selectedPet.trait]}</p>
                                        </>
                                    ) : (
                                        <p>No trait discovered.</p>
                                    )}
                                </section>

                                <PetBattleReadiness
                                    pet={selectedPet}
                                    combatEligiblePets={combatEligiblePets}
                                    dailyPetWins={character.dailyPetWins ?? 0}
                                    totalPetWins={character.totalPetWins ?? 0}
                                    breedingPetIds={breedingPetIds}
                                    isOverflow={selectedPetIsOverflow}
                                    setScreen={navigateFromYard}
                                />

                                <PetRankedTechniques key={selectedPet.id} pet={selectedPet}
                                    onSave={async build => { await runPetProgress('ranked-build', { build }); }}
                                    onOpenRanked={() => { sessionStorage.setItem('petLadder.mode', 'coliseum'); navigateFromYard('petLadder'); }}
                                    disabled={selectedPetBreedingLocked}
                                    lockedReason={selectedPetBreedingLocked ? "This pet is in the hatchery. Change its techniques when it returns." : undefined} />

                                <section className="pet-jutsu-panel">
                                    <h4>Battle abilities</h4>
                                    {petBattleJutsus(selectedPet).length === 0 ? (
                                        <p className="hint">This pet has no jutsu yet.</p>
                                    ) : petBattleJutsus(selectedPet).map((jutsu, i) => {
                                        const kindMeta: Record<string, { label: string; color: string }> = {
                                            damage: { label: "Damage", color: "var(--red-300)" },
                                            buff: { label: "Buff", color: "var(--green-300)" },
                                            heal: { label: "Heal", color: "var(--green-300)" },
                                            cleanse: { label: "Cleanse", color: "var(--green-300)" },
                                            debuff: { label: "Debuff", color: "var(--sj-warning)" },
                                            dot: { label: "Poison", color: "var(--sj-gold-bright)" },
                                            move: { label: "Move", color: "var(--sj-spirit-bright)" },
                                            barrier: { label: "Barrier", color: "var(--sj-spirit-bright)" },
                                            movelock: { label: "Rootlock", color: "var(--sj-gold-bright)" },
                                            lifesteal: { label: "Lifesteal", color: "var(--red-300)" },
                                            shield: { label: "Shield", color: "var(--sj-spirit-bright)" },
                                            absorb: { label: "Absorb", color: "var(--sj-gold-bright)" },
                                            crush: { label: "Crush", color: "var(--red-300)" },
                                            burn: { label: "Burn", color: "var(--sj-warning)" },
                                            freeze: { label: "Freeze", color: "var(--sj-spirit-bright)" },
                                            confuse: { label: "Confuse", color: "var(--sj-spirit-bright)" },
                                            stun: { label: "Stun", color: "var(--sj-gold-bright)" },
                                            wound: { label: "Wound", color: "var(--red-300)" },
                                            mark: { label: "Mark", color: "var(--sj-warning)" },
                                            slow: { label: "Slow", color: "var(--sj-spirit-bright)" },
                                            haste: { label: "Haste", color: "var(--sj-gold-bright)" },
                                            taunt: { label: "Taunt", color: "var(--sj-warning)" },
                                            push: { label: "Push", color: "var(--red-300)" },
                                            pull: { label: "Pull", color: "var(--sj-spirit-bright)" },
                                        };
                                        const km = kindMeta[jutsu.kind] ?? { label: jutsu.kind, color: "#aaa" };
                                        return (
                                            <div key={i} className="pet-jutsu-row">
                                                <span className="pet-jutsu-kind-badge" style={{ color: km.color, borderColor: km.color }}>
                                                    {km.label}
                                                </span>
                                                <strong>{jutsu.name}</strong>
                                                {jutsu.power > 0 && <span className="pet-jutsu-stat">P {jutsu.power}</span>}
                                                <span className="pet-jutsu-stat">CD {jutsu.cooldown}</span>
                                            </div>
                                        );
                                    })}
                                </section>
                            </div>
                            </>}
                        </fieldset>

                    </div>
                ) : (
                    <div className="pet-empty-state">
                        <span className="pet-home-kicker">First companion</span>
                        <span className="pet-empty-emblem" aria-hidden="true"><GameIcon name="paw" size={44} /></span>
                        <h3>Your journey starts with a bond</h3>
                        <p>Explore the World Map to meet and befriend your first companion.</p>
                            <button onClick={() => navigateFromYard("worldMap")}>Go to World Map</button>
                    </div>
                )}
            </div>
        </div>
    );
}


// Equipped gear and support for the selected companion.
const PET_LOADOUT_SLOTS: Array<{ key: "collar" | "pvp" | "pve" | "consumable"; label: string; icon: "sparkle" | "sword" | "shield" | "flask"; hint: string }> = [
    { key: "collar", label: "Collar", icon: "sparkle", hint: "Glowing battle aura" },
    { key: "pvp", label: "Battle gear", icon: "sword", hint: "Solo and ladder" },
    { key: "pve", label: "Summon gear", icon: "shield", hint: "PvE gear" },
    { key: "consumable", label: "Consumable", icon: "flask", hint: "Single use" },
];

const YARD_SECTION_LABELS = { care: "Care", growth: "Growth & training", loadout: "Equipment", techniques: "Battle & techniques", expeditions: "Expeditions" } as const;
const PET_TREAT_ART = { "pet-treat": "/items/shop-pet-treats-v1.webp", "elemental-pet-treat": "/items/shop-elemental-pet-treats-v1.webp", "ancient-pet-treat": "/items/shop-ancient-pet-treats-v1.webp", "golden-apple": "/items/shop-golden-apple-v1.webp" } as const;

function growthStatPreview(pet: Pet, preview: Pick<Pet, "hp" | "attack" | "defense" | "speed"> | null, attribute: keyof PetGrowthAllocation): string {
    const stat = ({ vitality: "hp", power: "attack", guard: "defense", agility: "speed" } as const)[attribute];
    const next = (preview ?? pet)[stat];
    const delta = next - pet[stat];
    return `${stat.toUpperCase()}: ${pet[stat]} → ${next} (${delta >= 0 ? "+" : ""}${delta})`;
}
