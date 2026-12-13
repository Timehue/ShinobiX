import { TitleIcon } from "../components/TitleIcon";
import { GameLettering } from "../components/GameLettering";
import { useOwnAvatar } from "../lib/own-avatar";
import { useActivitySection, useActivitySectionRequests } from "../lib/use-activity-section";
import { playerLensDiscipline } from "../lib/player-lens-discipline";
import { profileActivityProgress } from "../lib/profile-activity-progress";
import { getAllJutsus, liveEquippedJutsuIds } from "../lib/jutsu-loadout";
import { useState, useEffect, useLayoutEffect, useMemo, useRef, type ChangeEvent, type ReactNode } from "react";
import { useLiveVitals } from "../lib/idle-vitals-store";
import "../styles/index/25-mobile-profile-tabs.css";
import "../styles/profile-skin.css";
import "../styles/jutsu-frames.css";
import "../styles/training-skin.css";
import type { Character, VersionedCharacterCommit } from "../types/character";
// Currency lines reuse the game's own emblem set so they match the HUD.
import { GameIcon } from "../components/icons/GameIcon";
import { GameArtIcon } from "../components/GameArtIcon";
const PF_COST = { verticalAlign: "-2px", marginRight: "3px" } as const;
import type { GameItem, Jutsu, SavedBloodline, Stats } from "../types/combat";
import { ACHIEVEMENTS, ACHIEVEMENT_CATEGORY_ORDER, achievementReward, isAchievementUnlocked, type Achievement, type AchievementCategory } from "../constants/achievements";
import { ANIMATED_MAX_MB, MAX_LEVEL, statCapForLevel } from "../constants/game";
import { maxLoadout, canCustomAvatar } from "../lib/entitlements";
import { gameConfirm } from "../components/GameAlert";
import { JutsuLoadoutPanel } from "../components/JutsuLoadoutPanel";
import { NindoEditor } from "../components/NindoEditor";
import { ProgressionPanel } from "../components/ProgressionPanel";
import { ShinobiIdentityCard } from "../components/ShinobiIdentityCard";
import { ProfileWorldModel } from "../components/ProfileWorldModel";
import { LegacyPanel } from "./LegacyPanel";
import { BattleLogHistoryPanel } from "../components/BattleLogHistoryPanel";
import { TITLE_STYLES, TITLE_ICONS, TITLE_ICON_LABELS, TITLE_STYLE_COST, TITLE_ICON_COST, titleStyleColor, useLegacyAvailability, useLegacyMutationAvailability } from "../lib/legacy";
import { useLiveCapabilities } from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed } from "../lib/live-capability-admission";
import { auraSphereDustNeeded, getActiveAuraSphereBonuses, hasEquippedAuraSphere } from "../lib/aura-sphere";
import { feedAuraSphereServer } from "../lib/aura-feed-api";
import { canEquipElementJutsu, getCharacterBloodlines } from "../lib/bloodline";
import { equipOwnedBloodline } from "../lib/bloodline-swap";
import { profileBloodlinePickerChoices } from "../lib/profile-bloodline-picker";
import { bloodlineNamesByJutsuId } from "../lib/bloodline-marker";
import { STAT_KEYS, allocatedStatPoints, capStat, earnedForLevel, earnedStatPoints, normalizeStats } from "../lib/stats";
import { compressDataUrl, isAnimatedImageFile, publishSharedImage } from "../lib/shared-images";
import { supportsProfileDetailUpload } from "../lib/sector-obstacles";
import { getAllItems, getItemById } from "../lib/items";
import { getCharacterElements } from "../lib/elements";
import { getJutsuMastery } from "../lib/jutsu-scaling";

import { settleProfileAction, type ProfileSettlementAction } from "../lib/profile-settlement";
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { AMBIGUOUS_ACTION_MESSAGE } from "../lib/ambiguous-action";
import { academyVowDefinition } from "../lib/academy-narrative";
import { normalizeOnboardingStep } from "../lib/onboarding-step";
import { useFirstContractLoadoutTab } from "../lib/use-first-contract-loadout-tab";
import { achievementBadgeSrc } from "../lib/achievement-badge";
import { isAppShell } from "../lib/surface";
import { isPlayGamesAuthenticated, showPlayGamesAchievements } from "../lib/google-play-games";
import academyFieldSealArt from "../assets/academy/onboarding/shiranui-field-seal.webp";

type ProfileDossierRow = {
    label: string;
    value: ReactNode;
    detail?: ReactNode;
    tone?: "neutral" | "gold" | "danger" | "village" | "legacy";
    className?: string;
};

type ProfileDossierSection = {
    title: string;
    rows: ProfileDossierRow[];
};

export function Profile({
    character: committedCharacter,
    updateCharacter,
    savedBloodlines,
    creatorJutsus,
    creatorItems,
    onOpenBattle,
    onTrainJutsu,
    onVersionedCharacter,
    onSaveBloodlines,
}: {
    character: Character;
    updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>;
    savedBloodlines: SavedBloodline[];
    creatorJutsus: Jutsu[];
    creatorItems: GameItem[];
    /** Opens the durable read-only battle record (Screen "battleLog"). */
    onOpenBattle?: (battleId: string) => void;
    onTrainJutsu?: () => void;
    onVersionedCharacter: VersionedCharacterCommit;
    /** Authoritative bloodline save; rejects when the server does not keep the equip. */
    onSaveBloodlines: (bloodlines: SavedBloodline[], character?: Character) => Promise<void>;
}) {
    const character = useLiveVitals(committedCharacter); // idle regen ticks arrive here, not through an App render
    const legacyAvailable = useLegacyAvailability();
    const ownAvatar = useOwnAvatar(character);
    const legacyActionsAvailable = useLegacyMutationAvailability();
    const { mutationAvailability } = useLiveCapabilities();
    const [feedingAura, setFeedingAura] = useState(false);
    const feedingAuraRef = useRef(false);
    const avatarInputRef = useRef<HTMLInputElement>(null);
    const customAvatarAllowed = canCustomAvatar(character);
    // Idle regen replaces `character` every second while a vital is below max, so
    // the catalog lists below are keyed on the only character fields they read:
    // getAllJutsus/getCharacterBloodlines read bloodline + equippedBloodlineId,
    // canEquipElementJutsu adds element + elements, and getJutsuMastery reads
    // jutsuMastery + legacy.stage.
    const {
        bloodline: characterBloodline,
        equippedBloodlineId,
        element: characterElement,
        elements: characterElements,
        jutsuMastery: characterJutsuMastery,
    } = character;
    const legacyStage = character.legacy?.stage;
    const allJutsus = useMemo(
        () => getAllJutsus(savedBloodlines, creatorJutsus, character),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields read (see above)
        [savedBloodlines, creatorJutsus, characterBloodline, equippedBloodlineId],
    );
    // The slots that actually reach combat. An equipped id outlives the jutsu it
    // points at (an admin-deleted custom jutsu is kept in the save by its mastery
    // row), and such a dead id must not consume a loadout slot the player can
    // never fill or see. Rebuilding the loadout from this list also prunes the
    // dead id the next time the player edits their loadout.
    const liveEquippedIds = liveEquippedJutsuIds(allJutsus, character.equippedJutsuIds).slice(0, maxLoadout(character));
    const allItems = useMemo(() => getAllItems(creatorItems), [creatorItems]);
    // Jutsu tab lists: learned (any element), learned and equippable, and the
    // jutsu id -> granting bloodline name map for the loadout panel's labels.
    const learnedAnyJutsus = useMemo(
        () => allJutsus.filter((jutsu) => getJutsuMastery(character, jutsu.id).level >= 1),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields read (see above)
        [allJutsus, characterJutsuMastery, legacyStage],
    );
    const learnedJutsus = useMemo(
        () => learnedAnyJutsus.filter((jutsu) => canEquipElementJutsu(character, jutsu, savedBloodlines)),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields read (see above)
        [learnedAnyJutsus, savedBloodlines, characterBloodline, equippedBloodlineId, characterElement, characterElements],
    );
    const bloodlineJutsuNames = useMemo(
        () => bloodlineNamesByJutsuId(getCharacterBloodlines(character, savedBloodlines)),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields read (see above)
        [savedBloodlines, characterBloodline, equippedBloodlineId],
    );
    // Every distinct equipped id across all slots (weapon, armor pieces, the
    // three combat-item slots, throwable, potion, aura, …). Deduped so legacy
    // alias keys (weapon/armor/accessory) don't double-count.
    const equippedItems = Array.from(
        new Set(Object.values(character.equipment ?? {}).filter((id): id is string => Boolean(id)))
    )
        .map((id) => getItemById(allItems, id))
        .filter((item): item is GameItem => Boolean(item));
    const equippedBloodline = getCharacterBloodlines(character, savedBloodlines)[0];
    // Shinobi Supporter perk: pick the active bloodline from the Build dossier.
    const bloodlineChoices = profileBloodlinePickerChoices(character, savedBloodlines);
    // Idle regen replaces `character` every second while a vital is below max, so
    // a swap confirmed after a pause must build on the latest character.
    const latestCharacterRef = useRef(character);
    useLayoutEffect(() => { latestCharacterRef.current = character; }, [character]);
    const auraSphereEquipped = hasEquippedAuraSphere(character);
    const auraBonuses = getActiveAuraSphereBonuses(character);
    const auraDustNeeded = auraSphereDustNeeded(character.auraSphereLevel);
    const ownedElements = getCharacterElements(character);
    async function feedAuraSphere() {
        if (character.auraSphereLevel >= 300) return alert("Your Aura Sphere is already eternal.");
        if ((character.auraDust ?? 0) < auraDustNeeded) return alert(`You need ${auraDustNeeded} Aura Dust.`);
        if (feedingAuraRef.current) return;
        feedingAuraRef.current = true;
        setFeedingAura(true);
        try {
            updateCharacter(await feedAuraSphereServer(character.name));
        } catch (error) {
            alert(error instanceof Error ? error.message : "Aura Sphere feed failed.");
        } finally {
            feedingAuraRef.current = false;
            setFeedingAura(false);
        }
    }

    function uploadAvatar(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        if (!file.type.startsWith("image/")) return alert("Please upload an image file.");
        if (!canCustomAvatar(character)) {
            event.target.value = "";
            return alert("Custom avatars are a Shinobi Supporter perk. Choose one of the preset avatars for now.");
        }

        void (async () => {
            const animated = await isAnimatedImageFile(file);
            if (animated && file.size > ANIMATED_MAX_MB * 1024 * 1024) {
                return alert(`Animated avatars must be under ${ANIMATED_MAX_MB} MB so animation is preserved (compressing would flatten it). Yours is ${(file.size / 1024 / 1024).toFixed(1)} MB.`);
            }
            const reader = new FileReader();
            reader.onload = async () => {
                // Publish to shared storage FIRST and only adopt the avatar
                // locally if the server accepted it. Otherwise the character
                // would carry an avatarImage no other player can load — and a
                // later autosave could ship a too-large image the save endpoint
                // rejects (server enforces a 2 MB decoded cap + data-URL-only).
                // Fail closed. (#15)
                const apply = async (img: string) => {
                    const ok = await publishSharedImage('avatar:' + character.name.toLowerCase(), img);
                    if (!ok) {
                        alert("Your avatar couldn't be saved to the server. The image may be too large, or you have uploaded many images recently. Try a smaller image, or wait a few minutes and try again.");
                        return;
                    }
                    updateCharacter((prev) => prev ? ({ ...prev, avatarImage: img }) : prev);
                };
                const dataUrl = String(reader.result);
                if (animated) {
                    // Skip canvas compression — it would strip every frame
                    // after the first and turn the avatar back into a still.
                    void apply(dataUrl);
                } else if (await supportsProfileDetailUpload()) {
                    try {
                        const detail = await compressDataUrl(dataUrl, 1024, .90);
                        const response = await fetch('/api/avatar-model/profile-portrait', {
                            method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({image:detail}),
                        });
                        if (!response.ok) throw new Error('Profile upload failed');
                        const {image} = await response.json();
                        if (typeof image !== 'string' || !image.startsWith('data:image/webp;base64,')) throw new Error('Missing portrait');
                        try { sessionStorage.removeItem('imgcat:avatar'); } catch { /* optional browser cache */ }
                        updateCharacter(prev => prev ? {...prev,avatarImage:image} : prev);
                    } catch {
                        alert("Your portrait upload could not be confirmed. Please try uploading the image again.");
                    }
                } else {
                    // Compress to 256px — avatars are displayed at ≤84px so 512 is wasteful
                    void compressDataUrl(dataUrl, 256, 0.80).then(apply);
                }
            };
            reader.readAsDataURL(file);
        })();
    }

    // Read stats through the canonical normalizer rather than off the raw character:
    // a save missing a stat key would otherwise turn the cap arithmetic below into
    // NaN and render "NaN" straight into the grid. normalizeStats fills from base
    // and caps, and is the same view earnedStatPoints/allocatedStatPoints take, so
    // display, the cap math, and the spend path cannot disagree about a stat.
    const safeStats = normalizeStats(character.stats);
    // "" while a field is cleared, so typing 25 over a 1 does not read as 125.
    const [statInputs, setStatInputs] = useState<Partial<Record<keyof Stats, number | "">>>({});
    const [statWarning, setStatWarning] = useState("");
    const [titleInput, setTitleInput] = useState(character.customTitle ?? "");
    const [profileMutationBusy, setProfileMutationBusy] = useState(false);
    const profileMutationBusyRef = useRef(false);
    // Title style/icon pickers are a Legacy-wave feature. The shared public
    // capability keeps these paid actions in sync with operational truth.
    const legacyLive = legacyAvailable;
    const TITLE_COST = 10;
    const academyLoadoutStep = normalizeOnboardingStep(character.onboardingStep) === "jutsuLoadout";
    const initialTab = useActivitySection<'overview' | 'stats' | 'jutsu' | 'legacy' | 'achievements'>("profile.initialTab", ['stats', 'jutsu', 'legacy', 'achievements'], 'overview');
    const achievementsPanelRef = useRef<HTMLElement | null>(null);
    useEffect(() => {
        if (initialTab !== 'achievements' || !window.matchMedia('(min-width: 801px)').matches) return;
        const frame = requestAnimationFrame(() => achievementsPanelRef.current?.scrollIntoView({ block: 'start' }));
        return () => cancelAnimationFrame(frame);
    }, [initialTab]);
    const [mobileTab, setMobileTab] = useFirstContractLoadoutTab<'overview' | 'stats' | 'jutsu' | 'achievements' | 'battlelogs' | 'legacy'>(character, 'profile', academyLoadoutStep ? 'jutsu' : initialTab, 'jutsu');
    useActivitySectionRequests<'stats' | 'jutsu' | 'legacy' | 'achievements'>("profile.initialTab", ['stats', 'jutsu', 'legacy', 'achievements'], setMobileTab);
    const visibleMobileTab = !legacyAvailable && mobileTab === 'legacy' ? 'overview' : mobileTab;
    const [selectedAchievement, setSelectedAchievement] = useState<Achievement | null>(null);
    const [achievementCategory, setAchievementCategory] = useState<AchievementCategory | "All">("All");
    const [playGamesAchievementsAvailable, setPlayGamesAchievementsAvailable] = useState(false);
    useEffect(() => {
        if (!isAppShell()) return;
        let active = true;
        void isPlayGamesAuthenticated().then(authenticated => {
            if (active) setPlayGamesAchievementsAvailable(authenticated);
        });
        return () => { active = false; };
    }, []);
    // Only the Achievements tab reads these, and it is only mounted while open,
    // so other tabs skip re-checking every achievement on each regen tick.
    const achievementsTabOpen = visibleMobileTab === 'achievements';
    const achievementStates = useMemo(
        () => achievementsTabOpen ? ACHIEVEMENTS.map(a => ({ a, unlocked: isAchievementUnlocked(character, a) })) : [],
        [achievementsTabOpen, character],
    );
    const unlockedAchievementTotal = achievementStates.reduce((total, entry) => total + (entry.unlocked ? 1 : 0), 0);
    const visibleAchievementEntries = useMemo(
        () => achievementStates.filter(entry =>
            (entry.unlocked || !entry.a.hidden)
            && (achievementCategory === "All" || entry.a.category === achievementCategory)),
        [achievementCategory, achievementStates],
    );
    const secretsRemaining = achievementStates.filter(entry => entry.a.hidden && !entry.unlocked).length;
    async function runPaidProfileAction(action: ProfileSettlementAction): Promise<boolean> {
        const result = await settleProfileAction(character.name, action);
        if (result.ok !== true) {
            alert(result.error);
            return false;
        }
        return onVersionedCharacter(result.character, result._saveVersion) !== false;
    }

    async function runProfileMutation(action: () => Promise<boolean>): Promise<boolean> {
        if (profileMutationBusyRef.current) return false;
        profileMutationBusyRef.current = true;
        setProfileMutationBusy(true);
        try {
            return await action();
        } finally {
            profileMutationBusyRef.current = false;
            setProfileMutationBusy(false);
        }
    }

    useEffect(() => {
        if (!selectedAchievement) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSelectedAchievement(null); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [selectedAchievement]);

    function formatStatLabel(name: string) {
        return name
            .replace(/([A-Z])/g, " $1")
            .replace(/^./, (c) => c.toUpperCase());
    }

    function addStat(stat: keyof Stats) {
        const typed = statInputs[stat];
        const amount = Math.max(0, Math.floor(typed === undefined || typed === "" ? 1 : typed));
        if (amount === 0) return;
        if (amount > character.unspentStats) {
            setStatWarning(`Not enough points. Only ${character.unspentStats} remaining.`);
            setTimeout(() => setStatWarning(""), 3000);
            return;
        }
        // A single stat is bounded by the RANK cap (statCapForLevel), not the global
        // MAX_STAT. The save sanitizer clamps to the rank cap and leaves the unfitting
        // points in the pool, so allocating past it here rendered them as spent and
        // then snapped the stat back on the next save round-trip — which reads as the
        // game silently eating your input. Clamp to the ceiling the server enforces.
        const rankCap = statCapForLevel(character.level);
        const current = safeStats[stat];
        if (current >= rankCap) {
            setStatWarning(`${formatStatLabel(stat)} is already at ${rankCap}, the cap for your rank. Level up to raise it.`);
            setTimeout(() => setStatWarning(""), 4000);
            return;
        }
        const newValue = Math.min(rankCap, capStat(current + amount));
        const actualAdded = newValue - current;
        if (actualAdded < amount) {
            setStatWarning(`Only ${actualAdded} of ${amount} point${amount !== 1 ? "s" : ""} fit. ${formatStatLabel(stat)} is now at ${rankCap}, the cap for your rank. The rest stays in your pool.`);
            setTimeout(() => setStatWarning(""), 4000);
        } else {
            setStatWarning("");
        }
        setStatInputs((prev) => ({ ...prev, [stat]: 1 }));
        updateCharacter({
            ...character,
            unspentStats: character.unspentStats - actualAdded,
            totalStatsTrained: (character.totalStatsTrained ?? 0) + actualAdded,
            stats: { ...safeStats, [stat]: newValue },
        });
    }

    // Pay Fate Shards to reset all 12 stats to base and refund EVERY earned point
    // (from training + combat) into the allocatable unspent pool to re-spend as you
    // wish. Two-axis model: nothing is lost, only rearranged — a respec never nukes
    // hard-earned training time. The save sanitizer allows stat DECREASES freely
    // (only gains are clamped), so this client write persists cleanly. HP/Chakra/
    // Stamina pools are untouched (they are not allocatable stats).
    async function respecStats() {
        if (!requireServerSettlement("profileStatRespec")) return;
        const RESPEC_COST = 50;
        if ((character.fateShards ?? 0) < RESPEC_COST) {
            setStatWarning(`Respec costs ${RESPEC_COST} Fate Shards. You have ${character.fateShards ?? 0}.`);
            setTimeout(() => setStatWarning(""), 4000);
            return;
        }
        const refund = allocatedStatPoints(safeStats);
        if (refund <= 0) {
            setStatWarning("Nothing to respec. All stats are already at base.");
            setTimeout(() => setStatWarning(""), 4000);
            return;
        }
        await runProfileMutation(async () => {
            if (!(await gameConfirm(`Reset all 12 stats to base and refund every earned point (${refund}) into your allocatable pool for ${RESPEC_COST} Fate Shards? Nothing is lost, and you can spend the points however you like.`))) return false;
            setStatWarning("");
            return runPaidProfileAction({ type: 'respec-stats' });
        });
    }

    async function mutateProfileTitle(action: 'title' | 'style' | 'icon', value: string): Promise<boolean> {
        try {
            const response = await fetch('/api/player/profile-title', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: character.name, action, value }) });
            const data = await response.json().catch(() => ({}));
            if (!response.ok || !data?.character) { alert(String(data?.error ?? AMBIGUOUS_ACTION_MESSAGE)); return false; }
            return onVersionedCharacter(data.character as Character, data._saveVersion) !== false;
        } catch {
            alert(AMBIGUOUS_ACTION_MESSAGE);
            return false;
        }
    }

    async function purchaseTitle() {
        if (!requireServerSettlement("profileFateShardTitle")) return;
        const trimmed = titleInput.trim().slice(0, 15);
        if (!trimmed) return alert("Enter a title first.");
        if ((character.fateShards ?? 0) < TITLE_COST) return alert(`You need ${TITLE_COST} Fate Shards.`);
        await runProfileMutation(async () => {
            if (!(await gameConfirm(`Set your custom title to “${trimmed}” for ${TITLE_COST} Fate Shards?`, { title: "Custom Title", confirmLabel: "Set title" }))) return false;
            return runPaidProfileAction({ type: 'purchase-title', title: trimmed });
        });
    }

    async function clearTitle() {
        await runProfileMutation(async () => {
            const changed = await mutateProfileTitle('title', '');
            if (changed) setTitleInput("");
            return changed;
        });
    }

    // Title cosmetics (handoff pricing tiers): style color + icon are paid
    // once per change; both are server-allowlisted at save time so nothing
    // outside the pickers ever persists. Cosmetic only — never stats.
    async function purchaseTitleStyle(styleId: string) {
        if (!legacyActionsAvailable || !capabilityAdmissionAllowed(mutationAvailability("legacy"))) return;
        if (!requireServerSettlement("profileFateShardTitle")) return;
        if ((character.customTitleStyle ?? "") === styleId) return;
        if (styleId !== "" && (character.fateShards ?? 0) < TITLE_STYLE_COST) {
            return alert(`Title styles cost ${TITLE_STYLE_COST} Fate Shards.`);
        }
        const cost = styleId === "" ? 0 : TITLE_STYLE_COST;
        await runProfileMutation(async () => {
        if (cost > 0 && !(await gameConfirm(`Restyle your title for ${cost} Fate Shards?`, { title: "Title Style", confirmLabel: "Restyle" }))) return false;
            if (!capabilityAdmissionAllowed(mutationAvailability("legacy"))) return false;
            return styleId === ''
                ? mutateProfileTitle('style', styleId)
                : runPaidProfileAction({ type: 'purchase-title-style', styleId });
        });
    }
    async function purchaseTitleIcon(icon: string) {
        if (!legacyActionsAvailable || !capabilityAdmissionAllowed(mutationAvailability("legacy"))) return;
        if (!requireServerSettlement("profileFateShardTitle")) return;
        if ((character.customTitleIcon ?? "") === icon) return;
        if (icon !== "" && (character.fateShards ?? 0) < TITLE_ICON_COST) {
            return alert(`Title icons cost ${TITLE_ICON_COST} Fate Shards.`);
        }
        const cost = icon === "" ? 0 : TITLE_ICON_COST;
        await runProfileMutation(async () => {
        if (cost > 0 && !(await gameConfirm(`Add ${TITLE_ICON_LABELS.get(icon)} to your title for ${cost} Fate Shards?`, { title: "Title Icon", confirmLabel: "Add icon" }))) return false;
            if (!capabilityAdmissionAllowed(mutationAvailability("legacy"))) return false;
            return icon === ''
                ? mutateProfileTitle('icon', icon)
                : runPaidProfileAction({ type: 'purchase-title-icon', icon });
        });
    }

    // Wear an earned title (free) — earned titles come from title-granting
    // achievements (see TITLE_ACHIEVEMENT_IDS), distinct from the paid free-text
    // custom title below.
    async function equipTitle(title: string) {
        await runProfileMutation(async () => {
            const changed = await mutateProfileTitle('title', title);
            if (changed) setTitleInput(title);
            return changed;
        });
    }

    // Same swap the Bloodline Maker archive performs: confirm, keep every trained
    // mastery row, save with an explicit equip intent, and change the local
    // character only after the server acknowledges the new equipped bloodline.
    async function equipBloodline(bloodlineId: string) {
        const target = bloodlineChoices?.find((bloodline) => bloodline.id === bloodlineId);
        if (!target || target.id === equippedBloodline?.id) return;
        await runProfileMutation(async () => {
            if (!(await gameConfirm(`Equip ${target.name}? Your other bloodline keeps its jutsu mastery for when you swap back.`, { title: "Swap bloodline", confirmLabel: "Equip" }))) return false;
            const latest = latestCharacterRef.current;
            try {
                await onSaveBloodlines(savedBloodlines, equipOwnedBloodline(latest, target, savedBloodlines));
            } catch (error) {
                const detail = error instanceof Error && error.message ? ` ${error.message}` : "";
                alert(`${target.name} was not equipped.${detail} Your current bloodline is unchanged.`);
                return false;
            }
            // Re-apply the swap to the newest state so regen earned during the save is kept.
            updateCharacter((prev) => prev && prev.name === latest.name ? equipOwnedBloodline(prev, target, savedBloodlines) : prev);
            return true;
        });
    }

    function unequipJutsu(id: string) {
        if (!character.equippedJutsuIds.includes(id)) return;
        updateCharacter({
            ...character,
            equippedJutsuIds: character.equippedJutsuIds.filter((jutsuId) => jutsuId !== id),
        });
    }

    function placeJutsuInLoadout(id: string, slotIndex = liveEquippedIds.length) {
        const equippedIndex = liveEquippedIds.indexOf(id);
        if (equippedIndex >= 0) {
            const ids = liveEquippedIds.filter((jutsuId) => jutsuId !== id);
            ids.splice(Math.min(Math.max(0, slotIndex), ids.length), 0, id);
            updateCharacter({ ...character, equippedJutsuIds: ids });
            return;
        }

        const mastery = getJutsuMastery(character, id);
        if (mastery.level < 1) {
            alert("Train this jutsu to level 1 before equipping it.");
            return;
        }

        const jutsu = allJutsus.find((candidate) => candidate.id === id);
        if (jutsu && !canEquipElementJutsu(character, jutsu, savedBloodlines)) {
            alert(`You need the ${jutsu.element} element to equip this jutsu.`);
            return;
        }

        const loadoutCap = maxLoadout(character);
        if (liveEquippedIds.length >= loadoutCap) {
            alert(loadoutCap < 15
                ? `You can only equip ${loadoutCap} jutsu. Shinobi Supporter raises the limit to 15.`
                : "You can only equip 15 jutsu.");
            return;
        }

        const ids = [...liveEquippedIds];
        ids.splice(Math.min(Math.max(0, slotIndex), ids.length), 0, id);
        updateCharacter({
            ...character,
            equippedJutsuIds: ids,
            jutsuMastery: character.jutsuMastery.some((m) => m.jutsuId === id)
                ? character.jutsuMastery
                : [...character.jutsuMastery, { jutsuId: id, level: 1, xp: 0 }],
        });
    }

    const statGroups: Array<{ title: string; description: string; stats: Array<keyof Stats> }> = [
        {
            title: "General",
            description: "Core stats used across combat and progression.",
            stats: ["speed", "strength", "intelligence", "willpower"],
        },
        {
            title: "Offense",
            description: "Damage scaling by jutsu style.",
            stats: ["bukijutsuOffense", "taijutsuOffense", "genjutsuOffense", "ninjutsuOffense"],
        },
        {
            title: "Defense",
            description: "Damage resistance checks by incoming style.",
            stats: ["bukijutsuDefense", "taijutsuDefense", "genjutsuDefense", "ninjutsuDefense"],
        },
    ];

    const formatAmount = (value: number | undefined) => (
        Number.isFinite(value) ? Math.max(0, Math.floor(value as number)).toLocaleString() : "0"
    );
    const equippedBloodlineName = equippedBloodline?.name || character.bloodline || "No bloodline";
    const disciplineLabel = playerLensDiscipline(character, savedBloodlines);
    const elementsLabel = ownedElements.length ? ownedElements.join(" / ") : "Not awakened";
    const currentTitleLabel = character.customTitle || character.storyTitle || "";
    const academyVow = academyVowDefinition(character.academyVow);
    // XP is retired: level progress is earned stat points vs the next threshold.
    const xpLabel = character.level >= MAX_LEVEL
        ? "MAX"
        : `${formatAmount(earnedStatPoints(character))}/${formatAmount(earnedForLevel(character.level + 1))}`;
    const profileSummary = [
        `${equippedBloodlineName} defines this shinobi's combat identity.`,
        `${disciplineLabel}-focused build${ownedElements.length ? ` with ${elementsLabel} element access` : ""}.`,
        character.clan ? `Clan standing: ${character.clan}${character.clanFounder ? " founder" : " member"}.` : "",
    ].filter(Boolean).join(" ");
    const identityExtraChips = [
        { id: "specialty", label: disciplineLabel, detail: "Specialty" },
        ...(equippedBloodline?.specialElement
            ? [{ id: "bloodline-element", label: equippedBloodline.specialElement, detail: "Bloodline element", tone: "legacy" as const }]
            : []),
    ];
    const profileDossierSections: ProfileDossierSection[] = [
        {
            title: "Progress",
            rows: [
                { label: "Growth", value: xpLabel, detail: character.level >= MAX_LEVEL ? "level cap reached" : "stat points toward next level", tone: "gold" },
                { label: "Jutsu", value: `${formatAmount(liveEquippedIds.length)}/${maxLoadout(character)}`, detail: "equipped loadout", tone: liveEquippedIds.length > 0 ? "village" : "neutral" },
                { label: "Equipment", value: formatAmount(equippedItems.length), detail: "equipped items" },
                ...profileActivityProgress(character),
            ],
        },
        {
            title: "Economy",
            rows: [
                { label: "Ryo", value: formatAmount(character.ryo), detail: "on hand", tone: "gold" },
                { label: "Bank", value: formatAmount(character.bankRyo), detail: "stored ryo" },
                { label: "Honor Seals", value: <><GameIcon name="medal" size={14} style={PF_COST} />{formatAmount(character.honorSeals)}</>, detail: "village currency", tone: "gold" },
                { label: "Fate Shards", value: <><GameIcon name="shard" size={14} style={PF_COST} />{formatAmount(character.fateShards)}</>, detail: "legacy currency", tone: "legacy" },
            ],
        },
        {
            title: "Bloodline Materials",
            rows: [
                { label: "Bone Charms", value: <><GameIcon name="bone" size={14} style={PF_COST} />{formatAmount(character.boneCharms)}</>, detail: "Forge B-rank bloodlines", tone: "legacy" },
                { label: "Aura Stones", value: <><GameIcon name="crystal" size={14} style={PF_COST} />{formatAmount(character.auraStones)}</>, detail: "Forge A-rank bloodlines", tone: "village" },
                { label: "Mythic Seals", value: <><GameIcon name="sigil" size={14} style={PF_COST} />{formatAmount(character.mythicSeals)}</>, detail: "Forge S-rank bloodlines", tone: "gold" },
                { label: "Aura Dust", value: <><GameIcon name="sparkle" size={14} style={PF_COST} />{formatAmount(character.auraDust)}</>, detail: "Feed the Aura Sphere to grow its bonuses", tone: "gold" },
            ],
        },
        {
            title: "Build",
            rows: [
                {
                    label: "Bloodline",
                    value: bloodlineChoices ? (
                        <select
                            className="profile-dossier-bloodline-select"
                            aria-label="Active bloodline"
                            value={equippedBloodline?.id ?? ""}
                            disabled={profileMutationBusy}
                            onChange={(event) => void equipBloodline(event.target.value)}
                        >
                            {bloodlineChoices.map((bloodline) => (
                                <option key={bloodline.id} value={bloodline.id}>{`${bloodline.name} · ${bloodline.rank}`}</option>
                            ))}
                        </select>
                    ) : equippedBloodlineName,
                    // Rank values already read "A Rank", so no suffix is appended.
                    detail: bloodlineChoices ? "choose your active bloodline" : equippedBloodline?.rank ?? "active identity",
                    tone: "legacy",
                    // The dropdown needs the full row width, so its label sits above it.
                    className: bloodlineChoices ? "profile-dossier-row--stacked" : undefined,
                },
                { label: "Specialty", value: disciplineLabel, detail: "effect lens" },
                { label: "Elements", value: elementsLabel, detail: ownedElements.length ? `${ownedElements.length} awakened` : "not awakened" },
                ...(equippedBloodline?.specialElement
                    ? [{ label: "Bloodline Element", value: equippedBloodline.specialElement, detail: "special affinity", tone: "legacy" as const }]
                    : []),
            ],
        },
    ];

    function renderStatCard(stat: keyof Stats) {
        const value = safeStats[stat];
        // Show the ceiling the SERVER actually enforces for this rank, not the global
        // MAX_STAT: a level-14 shown "/ 2500" reads as ~2,150 points of headroom that
        // the save sanitizer will never let them spend.
        const rankCap = statCapForLevel(character.level);
        const room = Math.max(0, rankCap - value);
        const atCap = room === 0;
        const pct = Math.min(100, Math.round((value / rankCap) * 100));
        const statLabel = formatStatLabel(stat);
        const inputId = `stat-points-${stat}`;
        // The most this stat can take right now: the pool, and the room under the rank cap.
        const inputMax = Math.max(1, Math.min(character.unspentStats, room));
        return (
            <div className="stat-card" key={stat}>
                <div className="stat-card-label" id={`${inputId}-label`}>{statLabel}</div>
                <div className="stat-card-values">
                    <span className="stat-current">{value}</span>
                    <span className="stat-max" title="Cap for your rank. Reaching the next rank raises it.">/ {rankCap}</span>
                </div>
                <div className="stat-bar-track">
                    <div className="stat-bar-fill" style={{ width: `${pct}%` }} />
                </div>
                <div className="stat-card-input-row">
                    <input
                        id={inputId}
                        type="number"
                        min={1}
                        max={inputMax}
                        value={statInputs[stat] ?? 1}
                        onChange={(e) => {
                            const raw = e.target.value;
                            setStatInputs((prev) => ({ ...prev, [stat]: raw === "" ? "" : Math.max(1, Math.min(inputMax, parseInt(raw) || 1)) }));
                        }}
                        onBlur={() => { if (statInputs[stat] === "") setStatInputs((prev) => ({ ...prev, [stat]: 1 })); }}
                        className="stat-input"
                        disabled={atCap}
                        aria-label={`Points to add to ${statLabel}`}
                        aria-describedby={`${inputId}-label`}
                    />
                    <button
                        type="button"
                        className="stat-add-btn"
                        onClick={() => addStat(stat)}
                        disabled={character.unspentStats === 0 || atCap}
                        aria-label={atCap ? `${statLabel} is at the cap for your rank` : `Add selected points to ${statLabel}`}
                    >{atCap ? "At rank cap" : `Add to ${statLabel}`}</button>
                </div>
            </div>
        );
    }

    // Headroom across all twelve stats at the current rank. This is the honest answer
    // to "why can't I spend my points?" when a large pool meets a low rank cap — the
    // pool alone tells the player nothing about where those points can actually go.
    const rankStatCap = statCapForLevel(character.level);
    const totalStatRoom = STAT_KEYS.reduce((sum, key) => sum + Math.max(0, rankStatCap - safeStats[key]), 0);

    return (
        <div className="profile-page-card">
            {/* Mobile-only tab navigation — hidden on desktop via CSS */}
            <nav className="profile-mobile-tabs">
                {([
                    { id: 'overview', label: 'Profile' },
                    { id: 'stats',    label: 'Stats'   },
                    { id: 'jutsu',    label: 'Jutsu'   },
                    { id: 'achievements', label: 'Achievements' },
                    { id: 'battlelogs', label: 'Battles' },
                    { id: 'legacy',   label: 'Legacy'  },
                ] as const).filter((t) => t.id !== 'legacy' || legacyAvailable).map(({ id, label }) => (
                    <button
                        type="button"
                        key={id}
                        className={`pmtab${visibleMobileTab === id ? ' pmtab-active' : ''}${academyLoadoutStep && id === 'jutsu' && visibleMobileTab !== 'jutsu' ? ' academy-click-target' : ''}`}
                        data-academy-hint={academyLoadoutStep && id === 'jutsu' && visibleMobileTab !== 'jutsu' ? "Next · open Jutsu" : undefined}
                        aria-current={visibleMobileTab === id ? 'page' : undefined}
                        onClick={() => setMobileTab(id)}
                    >{label}</button>
                ))}
            </nav>

            {/* ── Overview tab ─────────────────────────── */}
            <div className={visibleMobileTab !== 'overview' ? 'profile-tab-hidden' : ''}>
            <ProfileWorldModel key={character.name} character={character} canUploadAvatar={customAvatarAllowed}
                onVersionedCharacter={onVersionedCharacter}>
            {(makeModel, equipModel) => <ShinobiIdentityCard
                character={character}
                avatarSrc={ownAvatar}
                avatarClassName={auraBonuses.avatarAura ? "aura-sphere-avatar" : ""}
                bloodlineName={equippedBloodline?.name || character.bloodline}
                elements={ownedElements}
                summary={profileSummary}
                extraChips={identityExtraChips}
                showIdentityChips={false}
                metricIds={["ranked", "pvp", "bounty", "war", "tower", "pets", "clan"]}
                showTitleBadges={false}
                showRivalry={Boolean(character.wandererNemesis)}
                metricAction={equipModel}
                avatarAction={(
                    <div className="profile-avatar-upload">
                        <button
                            type="button"
                            className="sic-avatar-upload-button"
                            disabled={!customAvatarAllowed}
                            aria-describedby={!customAvatarAllowed ? "profile-avatar-restriction" : undefined}
                            onClick={() => {
                                if (canCustomAvatar(character)) avatarInputRef.current?.click();
                            }}
                        >Upload avatar</button>
                        {makeModel}
                        {customAvatarAllowed ? (
                            <input ref={avatarInputRef} type="file" accept="image/*" aria-label="Custom avatar image" hidden onChange={uploadAvatar} />
                        ) : (
                            <small id="profile-avatar-restriction">Custom avatars require Shinobi Supporter.</small>
                        )}
                    </div>
                )}
            />}
            </ProfileWorldModel>

            {character.academyFieldSeal && (
                <section className="profile-field-seal" aria-labelledby="profile-field-seal-title">
                    <div className="profile-field-seal-art">
                        <img src={academyFieldSealArt} alt="Shiranui's Field Seal" />
                    </div>
                    <div>
                        <p className="act-label">Academy Keepsake · No Combat Stats</p>
                        <h2 id="profile-field-seal-title">Shiranui&apos;s Field Seal</h2>
                        <blockquote>“{academyVow.quote}”</blockquote>
                        <p>{academyVow.keepsakeLine}</p>
                        <small>
                            First field return{character.academyTraceSector ? ` · Trace recovered in Sector ${character.academyTraceSector}` : ""}
                        </small>
                    </div>
                </section>
            )}

            <section className="profile-overview-panel profile-dossier-panel" aria-label="Profile dossier">
                <div className="profile-dossier-grid">
                    {profileDossierSections.map((section) => (
                        <details className="profile-dossier-section" key={section.title} open>
                            <summary className="profile-dossier-section-summary">
                                <h3>{section.title}</h3>
                            </summary>
                            <div className="profile-dossier-rows">
                                {section.rows.map((row) => (
                                    <div className={`profile-dossier-row tone-${row.tone ?? "neutral"}${row.className ? ` ${row.className}` : ""}`} key={`${section.title}-${row.label}`}>
                                        <span>{row.label}</span>
                                        <strong>{row.value}</strong>
                                        {row.detail ? <small>{row.detail}</small> : null}
                                    </div>
                                ))}
                            </div>
                            {section.title === "Build" && equippedBloodline?.image && (
                                <div className="profile-lineage-preview">
                                    <img src={equippedBloodline.image} alt={equippedBloodline.name} />
                                </div>
                            )}
                        </details>
                    ))}

                    <div className="profile-dossier-legacy-hide">
                        <h3>Resources</h3>
                        <p><strong>HP:</strong> {character.hp}/{character.maxHp}</p>
                        <p><strong>Chakra:</strong> {character.chakra}/{character.maxChakra}</p>
                        <p><strong>Stamina:</strong> {character.stamina}/{character.maxStamina}</p>
                        <p><strong>Regen:</strong> +{1 + auraBonuses.regen} per second outside battle</p>

                        {auraSphereEquipped && (
                            <div className="aura-sphere-inline">
                                <p className="act-label">Aura Sphere</p>
                                <h4>{auraBonuses.rankName}</h4>
                                <p className="aura-sphere-inline-level">
                                    Level {character.auraSphereLevel}/300 · Aura Dust {character.auraDust}/{auraDustNeeded}
                                </p>
                                <div className="aura-sphere-inline-buffs">
                                    {auraBonuses.regen > 0 && <span>Regen +{auraBonuses.regen}</span>}
                                    {auraBonuses.missionRewardPercent > 0 && <span>Mission Rewards +{auraBonuses.missionRewardPercent}%</span>}
                                    {auraBonuses.jutsuTrainingSpeedPercent > 0 && <span>Jutsu Training +{auraBonuses.jutsuTrainingSpeedPercent}%</span>}
                                    {auraBonuses.jutsuXpPercent > 0 && <span>Jutsu XP +{auraBonuses.jutsuXpPercent}%</span>}
                                    {auraBonuses.avatarAura && <span>Golden Avatar Aura</span>}
                                    {auraBonuses.pveDamagePercent > 0 && <span>PvE Damage +{auraBonuses.pveDamagePercent}%</span>}
                                </div>
                                <button
                                    className="aura-sphere-inline-button"
                                    onClick={feedAuraSphere}
                                    disabled={feedingAura || character.auraSphereLevel >= 300 || character.auraDust < auraDustNeeded}
                                >
                                    {character.auraSphereLevel >= 300 ? "Eternal Aura reached" : `Feed ${auraDustNeeded} Aura Dust`}
                                </button>
                                <p className="hint aura-sphere-inline-hint">
                                    Aura Dust drops from PvP, village raids, boss wins, war contribution, and ancient chests.
                                </p>
                            </div>
                        )}
                    </div>
                </div>

                {auraSphereEquipped && (
                    <div className="aura-sphere-inline profile-dossier-aura">
                        <div>
                            <p className="act-label">Aura Sphere</p>
                            <h4>{auraBonuses.rankName}</h4>
                            <p className="aura-sphere-inline-level">
                                Level {character.auraSphereLevel}/300 · Aura Dust {formatAmount(character.auraDust)}/{formatAmount(auraDustNeeded)}
                            </p>
                        </div>
                        <div className="aura-sphere-inline-buffs">
                            {auraBonuses.regen > 0 && <span>Regen +{auraBonuses.regen}</span>}
                            {auraBonuses.missionRewardPercent > 0 && <span>Mission Rewards +{auraBonuses.missionRewardPercent}%</span>}
                            {auraBonuses.jutsuTrainingSpeedPercent > 0 && <span>Jutsu Training +{auraBonuses.jutsuTrainingSpeedPercent}%</span>}
                            {auraBonuses.jutsuXpPercent > 0 && <span>Jutsu XP +{auraBonuses.jutsuXpPercent}%</span>}
                            {auraBonuses.avatarAura && <span>Golden Avatar Aura</span>}
                            {auraBonuses.pveDamagePercent > 0 && <span>PvE Damage +{auraBonuses.pveDamagePercent}%</span>}
                        </div>
                        <button
                            className="aura-sphere-inline-button"
                            onClick={feedAuraSphere}
                            disabled={feedingAura || character.auraSphereLevel >= 300 || character.auraDust < auraDustNeeded}
                        >
                            {character.auraSphereLevel >= 300 ? "Eternal Aura reached" : `Feed ${auraDustNeeded} Aura Dust`}
                        </button>
                        <p className="hint aura-sphere-inline-hint">
                            Aura Dust drops from PvP, village raids, boss wins, war contribution, and ancient chests.
                        </p>
                    </div>
                )}
            </section>

            <details className="summary-box profile-title-panel profile-title-manager">
                <summary className="profile-title-manager-summary">
                    <span>
                        <strong>Title Manager</strong>
                        <small>Wear earned titles or edit the title shown beside your name.</small>
                    </span>
                    <em>
                        {character.customTitle
                            ? <>Current: <span style={{ color: titleStyleColor(character.customTitleStyle) }}><TitleIcon value={character.customTitleIcon} />{character.customTitle}</span></>
                            : currentTitleLabel ? <>Current: <span>{currentTitleLabel}</span></> : "No public title selected"}
                    </em>
                </summary>
                <div className="profile-title-manager-body">
                    {(character.earnedTitles?.length ?? 0) > 0 && (
                        <div style={{ marginBottom: 16 }}>
                            <p className="act-label">Earned Titles</p>
                            <p style={{ color: "var(--sj-text-secondary)", fontSize: "0.85rem", margin: "0.2rem 0 0.6rem" }}>
                                Earned from achievements. Tap one to wear it (free).
                            </p>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                {character.earnedTitles!.map((t) => {
                                    const active = character.customTitle === t;
                                    return (
                                        <button
                                            key={t}
                                            onClick={() => equipTitle(t)}
                                            title={active ? "Currently worn" : `Wear "${t}"`}
                                            style={{
                                                padding: "3px 10px", borderRadius: 999, fontSize: 12.5, fontWeight: 700,
                                                cursor: "pointer", whiteSpace: "nowrap",
                                                color: active ? "#0b1020" : "#e6c477",
                                                background: active ? "#e6c477" : "rgba(230, 196, 119, .12)",
                                                border: "1px solid rgba(230, 196, 119, .45)",
                                            }}
                                        >
                                            {active ? "★ " : ""}{t}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                    {(character.serverTitles?.length ?? 0) > 0 && (
                        <div style={{ marginBottom: 16 }}>
                            <p className="act-label">Shinobi Journey Honors</p>
                            <p style={{ color: "var(--sj-text-secondary)", fontSize: "0.85rem", margin: "0.2rem 0 0.6rem" }}>
                                Special titles awarded by the game and verified Play rewards. Tap one to wear it (free).
                            </p>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                {[...new Set(character.serverTitles)].map((title) => {
                                    const active = character.customTitle === title;
                                    return (
                                        <button
                                            key={title}
                                            onClick={() => equipTitle(title)}
                                            title={active ? "Currently worn" : `Wear “${title}”`}
                                            style={{
                                                padding: "3px 10px", borderRadius: 999, fontSize: 12.5, fontWeight: 700,
                                                cursor: "pointer", whiteSpace: "nowrap",
                                                color: active ? "var(--sj-void)" : "var(--sj-gold-bright)",
                                                background: active ? "var(--sj-gold-bright)" : "var(--sj-surface)",
                                                border: "1px solid rgba(56,189,248,.45)",
                                            }}
                                        >
                                            {active ? "✦ " : ""}{title}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                    <p className="act-label">Custom Title</p>
                    <p style={{ color: "var(--sj-text-secondary)", fontSize: "0.85rem", margin: "0.2rem 0 0.75rem" }}>
                        {character.customTitle
                            ? <>Current: <span style={{ color: titleStyleColor(character.customTitleStyle), fontWeight: 700 }}><TitleIcon value={character.customTitleIcon} />{character.customTitle}</span></>
                            : "No title set."}
                    </p>
                    <div className="profile-title-row">
                        <input
                            className="profile-title-input"
                            value={titleInput}
                            onChange={(e: ChangeEvent<HTMLInputElement>) => setTitleInput(e.target.value.slice(0, 15))}
                            placeholder="Up to 15 characters"
                            maxLength={15}
                        />
                        <span className="profile-title-counter">{titleInput.length}/15</span>
                        <button
                            className="profile-title-btn"
                            onClick={purchaseTitle}
                            disabled={profileMutationBusy || (character.fateShards ?? 0) < TITLE_COST || !titleInput.trim()}
                        >
                            Set title: <GameIcon name="shard" size={14} style={PF_COST} />{TITLE_COST}
                        </button>
                        {character.customTitle && (
                            <button className="danger-button" onClick={clearTitle} disabled={profileMutationBusy}>Clear</button>
                        )}
                    </div>
                    {/* Title cosmetics — style color + icon (handoff pricing tiers).
                        Server-allowlisted; cosmetic only. Gated on the server's
                        ENABLE_LEGACY being live (see legacyLive above). */}
                    {character.customTitle && legacyLive && (
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
                            <label style={{ fontSize: ".78rem", color: "var(--sj-text-secondary)" }}>
                                Style (<GameIcon name="shard" size={12} style={PF_COST} />{TITLE_STYLE_COST}):{" "}
                                <select
                                    value={character.customTitleStyle ?? ""}
                                    onChange={(e) => void purchaseTitleStyle(e.target.value)}
                                    disabled={profileMutationBusy || !legacyActionsAvailable}
                                >
                                    {TITLE_STYLES.map((s) => (
                                        <option key={s.id} value={s.id}>{s.label}</option>
                                    ))}
                                </select>
                            </label>
                            <label style={{ fontSize: ".78rem", color: "var(--sj-text-secondary)" }}>
                                Icon (<GameIcon name="shard" size={12} style={PF_COST} />{TITLE_ICON_COST}):{" "}
                                <select
                                    value={character.customTitleIcon ?? ""}
                                    onChange={(e) => void purchaseTitleIcon(e.target.value)}
                                    disabled={profileMutationBusy || !legacyActionsAvailable}
                                >
                                    {TITLE_ICONS.map((i) => (
                                        <option key={i || "none"} value={i}>{TITLE_ICON_LABELS.get(i)}</option>
                                    ))}
                                </select>
                            </label>
                        </div>
                    )}
                    {character.customTitle && legacyLive && !legacyActionsAvailable && <p className="hint" role="status">Legacy title purchases are temporarily paused. Your current title remains visible.</p>}
                </div>
            </details>

            {/* Nindo — the player's customizable profile creed. Replaces the old
                Profession/Mastery panel, which now lives solely on the Professions
                tab (right menu → profession hub). */}
            <NindoEditor
                value={{ nindo: character.nindo ?? "", nindoBg: character.nindoBg }}
                onSave={(v) => updateCharacter((prev) => prev ? { ...prev, ...v } : prev)}
            />

            </div>{/* end overview tab */}

            {/* ── Stats tab ────────────────────────────── */}
            <div className={visibleMobileTab !== 'stats' ? 'profile-tab-hidden' : ''}>
            <ProgressionPanel character={character} />
            <section className="profile-build-panel">
                <div className="stat-header">
                    <h2>User Stats</h2>
                    <span className={`stat-points-badge ${character.unspentStats === 0 ? "stat-points-empty" : ""}`}>
                        {character.unspentStats} point{character.unspentStats !== 1 ? "s" : ""} available
                    </span>
                    <button type="button" onClick={respecStats} disabled={profileMutationBusy} title="Reset all 12 stats to base and refund your points to re-allocate (costs 50 Fate Shards)" style={{ marginLeft: 8, fontSize: "0.8rem", padding: "4px 10px" }}>Reallocate stats — 50 <GameIcon name="shard" size={12} style={{ verticalAlign: "-1px" }} /></button>
                </div>
                <p className="hint">
                    Each stat caps at <strong>{rankStatCap}</strong> at your rank, so you have room for <strong>{totalStatRoom}</strong> more point{totalStatRoom !== 1 ? "s" : ""} across all twelve right now. Reaching the next rank raises every cap.
                </p>
                <p className="hint">Spend available points below. Changed your mind? <strong>Reallocate stats</strong> resets all 12 stats to base and refunds every earned point. Your training progress is not lost.</p>
                {statWarning && <p className="stat-warning">{statWarning}</p>}

                <div className="stat-group-list">
                    {statGroups.map((group) => (
                        <section className="stat-group" key={group.title}>
                            <div className="stat-group-heading">
                                <h3>{group.title}</h3>
                                <span>{group.description}</span>
                            </div>
                            <div className="stat-grid">
                                {group.stats.map(renderStatCard)}
                            </div>
                        </section>
                    ))}
                </div>
            </section>
            </div>{/* end stats tab */}

            {/* ── Jutsu tab ────────────────────────────── */}
            <div className={visibleMobileTab !== 'jutsu' ? 'profile-tab-hidden' : ''}>
            {(() => {
                // learnedAnyJutsus / learnedJutsus / bloodlineJutsuNames are
                // memoized above. The bloodline map lets the loadout panel label
                // bloodline jutsu and filter the collection down to them.
                if (learnedJutsus.length === 0) {
                    return (
                        <section className="profile-build-panel jutsu-workbench-empty">
                            <h2><GameLettering text="Jutsu Loadout" /></h2>
                            <p className="hint">{learnedAnyJutsus.length
                                ? "Your learned jutsu are locked behind elements you do not currently have."
                                : "You haven't learned any jutsu yet. Unlock a technique at the Jutsu Training Hall, then equip it here."}</p>
                            {onTrainJutsu && <button type="button" onClick={onTrainJutsu}>Go to Jutsu Training Hall</button>}
                        </section>
                    );
                }
                return (
                    <JutsuLoadoutPanel
                        character={character}
                        learnedJutsus={learnedJutsus}
                        catalogJutsus={allJutsus}
                        bloodlineJutsuNames={bloodlineJutsuNames}
                        savedBloodlines={savedBloodlines}
                        onPlaceJutsu={placeJutsuInLoadout}
                        onUnequip={unequipJutsu}
                        onUnequipAll={() => updateCharacter({ ...character, equippedJutsuIds: [] })}
                    />
                );
            })()}
            </div>{/* end jutsu tab */}

            {/* ── Achievements tab ─────────────────────── */}
            {/* Tabs hide at every viewport (profile-skin.css), so the hidden
                achievements grid is not mounted at all. */}
            <div className={visibleMobileTab !== 'achievements' ? 'profile-tab-hidden' : ''}>
            {achievementsTabOpen && (
            <section className="achievements-panel" ref={achievementsPanelRef} style={{ scrollMarginTop: 80 }}>
                <div className="achievements-heading">
                    <h3>Achievements</h3>
                    <div className="achievements-heading-actions">
                        <span className="achievements-count">
                            {unlockedAchievementTotal}/{ACHIEVEMENTS.length} unlocked
                        </span>
                        {playGamesAchievementsAvailable && (
                            <button
                                type="button"
                                className="play-games-achievements-button"
                                onClick={() => { void showPlayGamesAchievements(); }}
                            >
                                Play Games
                            </button>
                        )}
                    </div>
                </div>
                <label className="achievement-category-filter">
                    <span>Category</span>
                    <select value={achievementCategory} onChange={(event) => setAchievementCategory(event.target.value as AchievementCategory | "All")}>
                        <option value="All">All achievements</option>
                        {ACHIEVEMENT_CATEGORY_ORDER.map((category) => <option value={category} key={category}>{category}</option>)}
                    </select>
                </label>
                {(() => {
                    // The chase view: every ordinary achievement is on the board
                    // from day one — locked ones as dimmed medallions with their
                    // requirement visible. True secrets (`hidden`) never appear
                    // before they unlock; they are only counted below.
                    return (
                        <>
                        <div className="achievements-grid">
                            {visibleAchievementEntries.map(({ a, unlocked }) => {
                                const unlockedAt = unlocked ? character.achievementUnlockedAt?.[a.id] : undefined;
                                const unlockedAtLabel = unlockedAt ? new Date(unlockedAt).toLocaleDateString() : null;
                                const progress = !unlocked ? a.progress?.(character) : undefined;
                                const classes = [
                                    "achievement-badge",
                                    unlocked ? "unlocked" : "locked",
                                    a.hidden ? "is-secret" : "",
                                ].filter(Boolean).join(" ");
                                return (
                                    <button
                                        key={a.id}
                                        type="button"
                                        className={classes}
                                        onClick={() => setSelectedAchievement(a)}
                                        title={`${a.name}: click for details`}
                                    >
                                        <div className="achievement-icon">
                                            {/* The image guard retries a failed badge; if the retry
                                                loads, undo the hide so the art covers the fallback again. */}
                                            <img
                                                src={achievementBadgeSrc(a.id)}
                                                alt=""
                                                loading="lazy"
                                                onLoad={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = ""; }}
                                                onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }}
                                            />
                                            <GameArtIcon className="achievement-emoji" kind="crown" size={26} />
                                        </div>
                                        <div className="achievement-meta">
                                            <strong>{a.name}</strong>
                                            <small>{a.desc}</small>
                                            {progress ? (
                                                <span className="achievement-progress" aria-label={`${progress.current} of ${progress.target} ${progress.label ?? "progress"}`}>
                                                    <span className="achievement-progress-track"><span style={{ width: `${Math.min(100, Math.round((progress.current / Math.max(1, progress.target)) * 100))}%` }} /></span>
                                                    <small>{progress.current.toLocaleString()} / {progress.target.toLocaleString()}{progress.label ? ` ${progress.label}` : ""}</small>
                                                </span>
                                            ) : null}
                                            {unlockedAtLabel && <small className="achievement-unlocked-at">Unlocked {unlockedAtLabel}</small>}
                                            {!unlocked && <small className="achievement-locked-tag">Locked</small>}
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                        {secretsRemaining > 0 && (
                            <p className="achievements-secrets-hint">
                                {secretsRemaining} secret achievement{secretsRemaining === 1 ? "" : "s"} remain{secretsRemaining === 1 ? "s" : ""} undiscovered.
                            </p>
                        )}
                        </>
                    );
                })()}
            </section>
            )}
            </div>{/* end achievements tab */}

            {/* ── Battle Logs tab ──────────────────────── */}
            {/* Mounted only while open: the panel fetches the server battle
                history on mount, and tabs hide at every viewport anyway. */}
            <div className={visibleMobileTab !== 'battlelogs' ? 'profile-tab-hidden' : ''}>
                {visibleMobileTab === 'battlelogs' && <BattleLogHistoryPanel character={character} onOpenBattle={onOpenBattle} />}
            </div>{/* end battle logs tab */}

            {/* ── Legacy tab (fully gated: no empty tab/heading when the
                 server flag is off, keeping "off = byte-identical") ──────── */}
            {legacyAvailable && (
            <div className={visibleMobileTab !== 'legacy' ? 'profile-tab-hidden' : ''}>
            <section className="profile-overview-panel" style={{ display: 'block' }}>
                <h3 style={{ marginTop: 0 }}>Legacy</h3>
                <LegacyPanel
                    key={character.name.trim().toLowerCase()}
                    character={character}
                    onVersionedCharacter={onVersionedCharacter}
                />
            </section>
            </div>
            )}{/* end legacy tab */}

            {selectedAchievement && (
                <div className="achievement-detail-overlay" onClick={() => setSelectedAchievement(null)}>
                    <div
                        className={`achievement-detail-card ${selectedAchievement.hidden ? "is-secret" : ""} ${isAchievementUnlocked(character, selectedAchievement) ? "" : "is-locked"}`.trim()}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            className="achievement-detail-close"
                            type="button"
                            onClick={() => setSelectedAchievement(null)}
                            aria-label="Close"
                        >×</button>

                        <div className="achievement-detail-badge">
                            <img
                                src={achievementBadgeSrc(selectedAchievement.id)}
                                alt=""
                                onLoad={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = ""; }}
                                onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }}
                            />
                            <GameArtIcon className="achievement-detail-fallback" kind="crown" size={90} />
                        </div>

                        <p className="achievement-detail-category">
                            {selectedAchievement.hidden ? "Secret · " : ""}{selectedAchievement.category}
                        </p>
                        <h2 className="achievement-detail-name">{selectedAchievement.name}</h2>
                        <p className="achievement-detail-desc">{selectedAchievement.desc}</p>
                        {(() => {
                            const r = achievementReward(selectedAchievement);
                            return <p className="achievement-detail-desc">{r.ryo === 0 && r.fateShards === 0 ? "Recognition of your career milestone." : <><strong>Reward:</strong> {r.ryo.toLocaleString()} ryo{r.fateShards ? ` · ${r.fateShards} Fate Shard${r.fateShards > 1 ? "s" : ""}` : ""}</>}</p>;
                        })()}
                        {(() => {
                            if (!isAchievementUnlocked(character, selectedAchievement)) {
                                return <p className="achievement-detail-date">Not yet earned.</p>;
                            }
                            const at = character.achievementUnlockedAt?.[selectedAchievement.id];
                            return at ? (
                                <p className="achievement-detail-date">
                                    Unlocked {new Date(at).toLocaleString()}
                                </p>
                            ) : null;
                        })()}
                    </div>
                </div>
            )}
        </div>
    );
}
// UserHub moved to ./screens/UserHub.

// UserView moved to ./screens/UserView.
