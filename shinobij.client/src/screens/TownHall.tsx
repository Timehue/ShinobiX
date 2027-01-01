import { GameLettering } from "../components/GameLettering";
import { sharedAvatarFor } from '../lib/shared-avatar';
import { WarPreparationPanel } from '../features/villageWar/WarPreparationPanel';
import { VillageWarMercPanel } from '../components/VillageWarMercPanel';
import type { ElderCouncil } from '../../../shared/elder-elections';
import { HOLLOW_GATE_UNLOCK_COST } from "../lib/hollow-gate-prices";
import { elderFocusForSeats, elderSeatsForTerm, normalizeElderAppointees } from "../../../shared/village-elders";
import { cacheVillageElders } from "../lib/village-elder-focus";
import { adoptVillageHush, adoptVillageOrders } from "../lib/world-state";
import { refreshVillageMemberState } from "../lib/village-member-state";
import { getPvpJutsuLoadout } from "../lib/jutsu-loadout";
import { VillageCampaignPanel } from '../features/villageWar/VillageCampaignPanel';
/* eslint-disable react-hooks/set-state-in-effect */
import { useState, useEffect, useEffectEvent, useMemo, useRef, type Dispatch, type SetStateAction } from "react";
import { requestFullRoster } from "../lib/roster-delta";
import "../styles/index/29-clan-exchange-storefront.css";
import "../styles/index/19-town-hall.css";
import "../styles/town-hall-aaa.css";
import { GameArtIcon, type GameArtIconKind } from "../components/GameArtIcon";
import { visiblePoll } from "../lib/poll";
import {
    KAGE_CHALLENGE_RYO_COST,
    kageActivityLines,
    formatObligation,
    kageEligibility,
    type ServerKageChallenge,
    type ServerKageState,
} from "../lib/kage-challenge-state";
import type { Character, ServerPlayerSummary, VersionedCharacterCommit } from "../types/character";
import type { GameItem, Jutsu, SavedBloodline } from "../types/combat";
import type { NoticePostType } from "../types/clan";
import type { VillageUpgradeKey, Screen } from "../types/core";
import { UPGRADE_IMAGES, HOLLOW_GATE_IMAGE } from "../data/upgrade-images";
import { clearWarMapCache, contestVillageUnfed, fetchWarMap, upgradeWarStructure, type SectorWarContest } from "../lib/village-war-map";
import { storesLedgerEmptyLine, storesLedgerScopeLine, storesSpendAuthorityLine, villageSupplyCall } from "../lib/village-stores-signposts";
import { provisionValue } from "../../../shared/gathering-materials";
import { DAILY_CRAFT_POINT_DONATION_CAP, DAILY_RATION_DONATION_CAP, DEPOT_CONVERSION_POINTS_PER_WR, readStores, storesCreditNote, storesDonationBucket, storesDonationCapLine, storesDonationGate, storesLedgerRows, storesPollDisagrees, storesRowValues, villageRallyDoneToday } from "../lib/village-stores";
import { serverNow } from "../lib/server-clock";
import { MAX_WILD_SECTOR } from "../../../shared/sector-geo";
import { VILLAGE_DONATION_RYO_VALUE, VILLAGE_RARE_MERIT_DAILY_RYO, villageRareMeritUsedToday, type VillageDonationCurrency } from "../../../shared/treasury-donation-split";
import { STRUCTURE_IMAGES } from "../data/war-ui-images";
import { LeaderPortrait } from "../components/Marks";
import { FacilityHero } from "../components/FacilityHero";
import { gameConfirm } from "../components/GameAlert";
import { gameToast } from "../components/GameToast";
import { CacheTurnInButton } from "../features/hushInfiltration/CacheTurnInButton";
import { characterWithVillageTax, readVillageTaxEcho, villageTaxNotice, type VillageTaxEcho } from "../lib/village-tax-echo";
import { useCapabilityViewAvailability } from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed, sectorMapAdmissionMessage } from "../lib/live-capability-admission";
import { clampNumber, currentDateKey, makeId } from "../lib/utils";
import { cleanTreasuryItems, getAllItems, inventoryItemStacks, itemDisplayName, removeTreasuryItem } from "../lib/items";
import { ownsItem } from "../lib/inventory";
import { dailyMissionsCompleted } from "../lib/character-progress";
import { getBloodlineMultiplier } from "../lib/combat-math";
import { VILLAGE_UPGRADE_MAX_LEVEL, getBankInterestPercent, getHospitalDiscountPercent, getJutsuTrainingSpeedBonus, getMissionRewardBonus, getPetXpBonus, getShopDiscountPercent, getTownDefenseGuardBonus, getTrainingXpBonus, getVillageUpgrades, villageUpgradeCost, villageUpgradeDefinitions } from "../lib/village-upgrades";
import { makeNoticePost, normalizeNoticePosts, noticeTypeLabel } from "../lib/clan-notices";
import { postGuardQueue } from "../lib/clan-api";
import { TownHallWarDisplay } from '../features/villageWar/TownHallWarDisplay';
import {
    type DuelChallenge
} from "../App";
import { loadVillageLeadershipImages } from "../lib/village-leadership-images";
import { villageLeadership } from "../data/village-leadership";
import {
    cleanVillageTreasury,
    normalizeHushAppointees,
    normalizeVillageDailyAgenda,
} from "../lib/village-state";
import { hasPendingHollowGateUnlock, hasPendingTreasuryDonation, postHollowGateUnlock, postKageChallengeDeclare, postPlayerChallengeNotice, postVillageTreasuryDonation } from "../lib/player-api";
import { hiredTiersForWar, villageWarHireToken } from "../lib/mercenaries";
import { mercTierName } from "../lib/merc-roam-client";
import { activeVillageWarsFor, endedVillageWarRecordsFor, hollowGateDaysLeft, HOLLOW_GATE_UNLOCK_DAYS, isHollowGateUnlocked, isVillageHush, loadVillageState, normalizeVillageState, saveVillageState, villageMemberStateLoaded, villageOwnedTerritories, type VillageAgendaTask, type VillageState, type VillageTreasury, type VillageTreasuryCurrencyKey } from "../lib/world-state";

const KAGE_SEAT_VACANT_ART = "/portraits/cinematic/storywide/kage-seat-vacant-v1.webp";
// A zero bonus reads 0.00%, never +0.00% or −0.00%.
const signedPercent = (value: number, sign: "+" | "−") => `${value > 0 ? sign : ""}${value.toFixed(2)}%`;

const TOWN_TABS = [
    { id: "status", label: "Command", caption: "Village posture", icon: "townHall" },
    { id: "war", label: "War", caption: "Missions & intel", icon: "attack" },
    { id: "upgrades", label: "Upgrades", caption: "Civic works", icon: "upgrades" },
    { id: "treasury", label: "Treasury", caption: "Shared stores", icon: "bank" },
    { id: "guard", label: "Guard", caption: "Defenders", icon: "roleDefender" },
    { id: "notices", label: "Orders", caption: "Field dispatches", icon: "missionHall" },
    { id: "mercenaries", label: "Mercenaries", caption: "War bands", icon: "vanguard" },
    { id: "politics", label: "Council", caption: "Leadership", icon: "crown" },
] as const;

type ElderFocusKey = NonNullable<Character["elderFocus"]>;

// The non-ryo currencies the Town Hall takes (shared/treasury-donation-split.ts:
// Fate Shards and Aura Stones go to the clan, Mythic Seals nowhere). Their
// player-facing names, so a refusal or a notice-board line never shows a
// save-field key.
type VillageSpecialDonation = Exclude<VillageDonationCurrency, "ryo">;
const VILLAGE_SPECIAL_CURRENCY_LABELS: Record<VillageSpecialDonation, { one: string; many: string }> = {
    honorSeals: { one: "Honor Seal", many: "Honor Seals" },
    boneCharms: { one: "Bone Charm", many: "Bone Charms" },
};
const VILLAGE_SPECIAL_DONATE_MAX = 1_000;

const ELDER_FOCUS_OPTIONS: ReadonlyArray<{
    key: ElderFocusKey;
    role: string;
    bonus: string;
    brief: string;
}> = [
    { key: "war", role: "Defense doctrine", bonus: "−1% damage from enemy villagers in wartime", brief: "Steel the village for open conflict." },
    { key: "trade", role: "Trade doctrine", bonus: "−5% shop prices", brief: "Turn every ryo into more supplies." },
    { key: "training", role: "Training doctrine", bonus: "+10% training gains and jutsu speed", brief: "Accelerate the next generation." },
];

const VILLAGE_UPGRADE_ART: Record<VillageUpgradeKey, GameArtIconKind> = {
    training: "training", jutsuTraining: "scroll", shop: "shop", townDefense: "roleDefender",
    petYard: "petTamer", bank: "bank", missionHall: "missionHall", hospital: "hospital",
};

// Server-authoritative Kage succession (mirrors api/village/_kage-challenge.ts —
// keep these in sync). The full rules + obligation math live server-side; the
// client only declares, presses the overlap clock, sends the duel, and renders.
// The entry terms come from lib/kage-challenge-state, which is the single client
// mirror of api/village/_kage-challenge.ts. They used to be re-declared here as
// well; a second copy of a server price is how three of them silently drifted
// out of sync in this codebase. Declaring costs RYO, not Honor Seals — seals are
// the Vanguard's PvP earnings and fund VILLAGE upgrades, so a civic act must not
// tax them (owner ruling 2026-08-17).
// ServerKageChallenge/ServerKageState are imported from lib/kage-challenge-state,
// which is the canonical shape the server returns. The local copies that used to
// live here omitted challengeId, so the durable-challenge proof this screen now
// requires before sending the official duel could not be read.
// The two PERMANENT war structures (Honor-Seal-funded, kept across wars) surfaced
// in the Upgrades tab. Temporary preparations (WR) live in the War tab and Sector
// War Map. Descriptions mirror api/_war-structures STRUCTURE_DEFS.
const PERMANENT_WAR_STRUCTURES: { key: string; name: string; desc: string }[] = [
    { key: "supplyDepot", name: "Supply Depot", desc: "+5 War Resources per village daily per level, plus material conversion capacity." },
    { key: "treasuryVault", name: "Treasury Vault", desc: "-3% of the daily tax rate per level." },
];

// Daily War-Resource upkeep of a permanent war structure at `level` — a client
// mirror of api/_war-economy.ts structureMaintenanceWr: round(2·level^1.25),
// clamped to 0..10. Surfaced per-structure in the Upgrades tab so the Kage can
// see the standing cost before raising a level.
function warStructureUpkeepWr(level: number): number {
    const lvl = Math.max(0, Math.min(10, Math.floor(Number(level) || 0)));
    return lvl <= 0 ? 0 : Math.round(2 * Math.pow(lvl, 1.25));
}

export function TownHall({ character, updateCharacter, onVersionedCharacter, onServerVersion, creatorItems, setCreatorItems, allServerPlayers, savedBloodlines, creatorJutsus, sharedImages, setScreen, onBack, tip }: { tip?: React.ReactNode; character: Character; updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>; onVersionedCharacter: VersionedCharacterCommit; onServerVersion: (version: unknown) => boolean; creatorItems: GameItem[]; setCreatorItems: Dispatch<SetStateAction<GameItem[]>>; allServerPlayers: ServerPlayerSummary[]; savedBloodlines: SavedBloodline[]; creatorJutsus: Jutsu[]; sharedImages: Record<string, string>; setScreen: (s: Screen) => void; onBack: () => void }) {
    const villageWarAvailability = useCapabilityViewAvailability("villageWar");
    const sectorMapOpen = capabilityAdmissionAllowed(villageWarAvailability);
    const sectorMapStatus = sectorMapAdmissionMessage(villageWarAvailability);
    const leadership = villageLeadership[character.village] ?? { kage: "Acting Kage Council", elders: ["Defense contact", "Trade contact", "Training contact"], roles: ["Defense contact", "Trade contact", "Training contact"], atWar: false, pastWars: ["No recorded wars yet."] };
    const leadershipImages = loadVillageLeadershipImages()[character.village] ?? { kage: "", elders: ["", "", ""] };

    // Helper to get leader image: shows real player avatar if seated, falls back to admin image.
    // Priority: 1) current player's avatar, 2) shared images store, 3) roster character data, 4) admin NPC image
    const getLeaderImage = (playerName: string | undefined | null, fallbackImage: string | undefined): string => {
        if (!playerName) return fallbackImage ?? "";
        const nameLower = playerName.toLowerCase();
        // Check if the seated leader is the current player (excluded from allServerPlayers)
        if (character.name.toLowerCase() === nameLower && character.avatarImage) {
            return character.avatarImage;
        }
        // Check shared images store (avatars are stored here since base64 is stripped from saves)
        const sharedAvatar = sharedAvatarFor(sharedImages, playerName);
        if (sharedAvatar) return sharedAvatar;
        // Check other players in the roster
        const player = allServerPlayers.find(p => p.name.toLowerCase() === nameLower);
        if (player?.character && typeof player.character === 'object') {
            const char = player.character as Record<string, unknown>;
            const avatarImage = char.avatarImage as string | undefined;
            if (avatarImage) return avatarImage;
        }
        return fallbackImage ?? "";
    };
    const [tab, setTab] = useState<(typeof TOWN_TABS)[number]["id"]>("status");
    const [elderFocusBusy, setElderFocusBusy] = useState<ElderFocusKey | null>(null);
    const elderFocusBusyRef = useRef(false);
    const [elderSeatSnapshot, setElderSeats] = useState<[string, string, string]>(['', '', '']);
    const [elderTerm, setElderTerm] = useState<ElderCouncil | null>(null);
    const elderSeats = elderSeatsForTerm(elderSeatSnapshot, elderTerm?.nextSelectionAt);
    const [elderProgress, setElderProgress] = useState({ pvp: 0, pve: 0 });
    const [elderSeatsReady, setElderSeatsReady] = useState(false);
    const [elderAppointmentInputs, setElderAppointmentInputs] = useState(['', '', '']);
    const [elderAppointmentBusy, setElderAppointmentBusy] = useState<ElderFocusKey | null>(null);
    const elderAppointmentBusyRef = useRef(false);
    const elderSeatsRequestRef = useRef(0);
    const selectedElderFocus = elderFocusForSeats(character.elderFocus, elderSeats);
    const [state, setState] = useState<VillageState>(() => loadVillageState(character.village));
    // The treasury, contribution total and activity log are members-only and
    // arrive by their own read (lib/village-member-state.ts). Until it lands
    // they are only defaults, so they show as unknown rather than as zero.
    const [memberLoaded, setMemberLoaded] = useState(() => villageMemberStateLoaded(character.village));
    const memberShown = (value: string | number) => memberLoaded ? value : "—";
    // MIRRORS api/_treasury-gift-tax.ts and the donate caps in
    // api/village/treasury/donate.ts — shown up front so the server's limits are
    // never a surprise mid-action.
    // Mount-stable clock for the Kage eligibility checklist (LegacyPanel.tsx:97
    // uses the same pattern). Only the account-age requirement needs a `now`, and
    // it moves on the scale of days — a per-second tick would buy nothing.
    const [kageChallengeBusy, setKageChallengeBusy] = useState(false);
    const [kageNow] = useState(() => Date.now());
    const TREASURY_GIFT_TAX_LABEL = "10%";
    const TREASURY_DONATE_MAX_RYO = 200_000;
    // Mirrors TREASURY_GIFT_MIN_AMOUNT in api/_treasury-gift-tax.ts: a single Fate
    // Shard, Bone Charm or Aura Stone would pass the levy untaxed, so the server
    // refuses it. Checked here first so the Kage sees why before sending.
    const TREASURY_GIFT_MIN_AMOUNT: Record<VillageTreasuryCurrencyKey, number> = { ryo: 1, honorSeals: 1, fateShards: 2, boneCharms: 2, auraStones: 2, mythicSeals: 1 };
    const VILLAGE_GIFT_LABELS: Record<VillageTreasuryCurrencyKey, string> = { ryo: "ryo", honorSeals: "Honor Seals", fateShards: "Fate Shards", boneCharms: "Bone Charms", auraStones: "Aura Stones", mythicSeals: "Mythic Seals" };

    // Village upgrades are SHARED: the levels live on the village record and the
    // copy on the character is a server-validated mirror. Read the village so a
    // member sees the real village level immediately after the Kage buys one,
    // without waiting for their own save to re-sync the mirror.
    const upgrades = { ...getVillageUpgrades(character), ...(state.upgrades ?? {}) } as ReturnType<typeof getVillageUpgrades>;
    const totalUpgradeLevel = Object.values(upgrades).reduce((sum, level) => sum + level, 0);

    const [donation, setDonation] = useState(1000);
    const [specialDonation, setSpecialDonation] = useState(10);
    const specialCount = Math.max(1, Math.floor(specialDonation));
    const [guardList, setGuardList] = useState<{ name: string; level: number; defenseBonusPercent?: number }[]>([]);
    const [guardBusy, setGuardBusy] = useState(false);
    const guardBusyRef = useRef(false);
    // In-flight guard for treasury donations (as in the Clan Hall): the ref
    // blocks the double tap synchronously, the state disables the buttons.
    const [donateBusy, setDonateBusy] = useState(false);
    const donateBusyRef = useRef(false);
    const treasuryTransferBusyRef = useRef(false);
    const [villageDonateItemId, setVillageDonateItemId] = useState("");
    const [villageSendItemId, setVillageSendItemId] = useState("");
    const [villageSendPlayer, setVillageSendPlayer] = useState("");
    const [villageSendCurrency, setVillageSendCurrency] = useState<VillageTreasuryCurrencyKey>("ryo");
    const [villageSendAmount, setVillageSendAmount] = useState(1);
    const [hushBusy, setHushBusy] = useState(false);
    const hushBusyRef = useRef(false);
    const hushRequestRef = useRef(0);
    const [hushAppointmentInputs, setHushAppointmentInputs] = useState<string[]>(() => normalizeHushAppointees(loadVillageState(character.village).hushAppointees));
    // Authoritative Kage state (seat + active challenge) polled from the server.
    const [kageResponse, setServerKage] = useState<(ServerKageState & { village: string }) | null>(null);
    const serverKage = kageResponse?.village === character.village ? kageResponse : null;
    const seat = serverKage ?? state;
    // The cached seat can show the council a moment before a player portrait
    // arrives. Avoid downloading both, while retaining the local art offline.
    const [portraitTimeoutVillage, setPortraitTimeoutVillage] = useState<string | null>(null);
    const waitingForKage = !serverKage && portraitTimeoutVillage !== character.village;
    // (Removed: warTargetVillage state — Town Hall no longer has its own
    // "Start Village War" bypass. The single canonical declare flow lives
    // in VillageWarScreen, gated by its War Resources cost (Honor Seals while
    // the War Map is switched off) + 7-day cooldown + 1-hour pending window +
    // single-war rule. Players click "Open
    // Village War Hall →" below to reach it.)
    const [villageNoticeType, setVillageNoticeType] = useState<NoticePostType>("order");
    const [villageOrderBusy, setVillageOrderBusy] = useState(false);
    const villageOrderBusyRef = useRef(false);
    const [villageNoticeTitle, setVillageNoticeTitle] = useState("");
    const [villageNoticeBody, setVillageNoticeBody] = useState("");
    const [villageNoticeSector, setVillageNoticeSector] = useState("");
    const [warStructures, setWarStructures] = useState<Record<string, number> | null>(null);
    // Village Stores (api/_village-stores.ts): the war-map view carries the
    // village's ledger + a stores snapshot. Read on Treasury/Command tab entry,
    // and the stock rows show THAT read over the polled village-state treasury
    // (lib/village-stores storesRowValues): the poll can be seconds stale, and
    // after a drain it used to shadow a newer read while the Supply log below
    // already showed the drain. The poll still keeps the rows live — when it
    // moves off the snapshot, the Town Hall takes a fresh read.
    //
    // BOTH sources are optional by design, so a bare `?? 0` cannot tell "the
    // stores are empty" from "we have not read them yet" — the fetch status is
    // what separates those, and it also separates a failed read from an empty
    // log. The ledger is kept RAW: its rows carry "5m ago" stamps that go stale
    // the instant they are baked into state, so they are formatted in render
    // against a ticking clock instead.
    const [storesLedgerRaw, setStoresLedgerRaw] = useState<unknown>(null);
    const [storesFetch, setStoresFetch] = useState<"loading" | "ready" | "error">("loading");
    // War sectors the village holds, from the War Map read: the agenda and map
    // control pay on held war sectors (2026-10 rebalance, WTV-01). Null until read.
    const [warSectorsHeld, setWarSectorsHeld] = useState<number | null>(null);
    const [storesLedgerNow, setStoresLedgerNow] = useState(() => Date.now());
    const [storesSnapshot, setStoresSnapshot] = useState<{ provisions: number; materialPoints: number } | null>(null);
    // Ordering for that read. Only the newest read may land. A routed donation
    // or a structure build that answers while a read is in flight carries newer
    // figures than the read, so the read must not overwrite the snapshot it
    // wrote. And a poll move seen mid-read is held until the read lands, then
    // judged.
    const storesReadRef = useRef(0);
    const storesReadingRef = useRef(false);
    const storesWriteRef = useRef(0);
    const storesPollMovedRef = useRef(false);
    // The same war-map read also carries this village's sector-war contests,
    // which is what turns "N rations" into "we are marching hungry". Kept raw
    // for the same reason the ledger is: the unfed verdict is scoped to a UTC
    // day and is read against a live clock in render, never frozen into state.
    const [storesContests, setStoresContests] = useState<SectorWarContest[] | null>(null);
    const [warStructBusy, setWarStructBusy] = useState("");
    const [townActionBusy, setTownActionBusy] = useState<VillageUpgradeKey | "hollow-gate" | null>(null);
    const townActionBusyRef = useRef(false);
    // Idle regen replaces `character` every second while a vital is below max;
    // inventoryItemStacks reads only inventory + itemStacks, so key on those.
    const allVillageItems = useMemo(() => getAllItems(creatorItems), [creatorItems]);
    const { inventory: carriedInventory, itemStacks: carriedItemStacks } = character;
    // The village takes only what stocks its stores: ration packs, supply goods
    // and hunt materials. Gear and other items go to the clan treasury.
    const villageInventoryStacks = useMemo(
        () => inventoryItemStacks(character, allVillageItems).filter((stack) => storesDonationBucket(stack.itemId) !== null),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the two fields inventoryItemStacks reads
        [carriedInventory, carriedItemStacks, allVillageItems],
    );
    const villageTreasuryItems = cleanTreasuryItems(state.treasury.items);
    // Static village lore names are NPC flavor, not an occupied player seat.
    // Keep every Town Hall summary on the same authoritative seat state so the
    // header cannot say "Unclaimed" while another panel names an NPC as Kage.
    const displayedKage = seat.seatedKage ?? (seat.kageSystemUnlocked ? "Unclaimed" : "Acting Kage Council");
    // Before player succession unlocks, the acting council still represents
    // the village's story-era Kage administration, so keep the reviewed story
    // portrait on that civic card. Once succession is unlocked, a genuinely
    // vacant seat stays visibly vacant instead of implying the NPC still holds
    // office. Player Kage portraits always come from the player-avatar path.
    const displayedKageImage = seat.seatedKage
        ? getLeaderImage(seat.seatedKage, "")
        : seat.kageSystemUnlocked
            ? ""
            : leadershipImages.kage ?? "";
    const displayedKageIsNpc = !seat.seatedKage && Boolean(displayedKageImage);
    // "Unclaimed" is a call to action, not a status. The only claim button in
    // the game lives in the Shinobi Council Hall, so the Town Hall has to say
    // where it is and take the player there.
    const kageSeatVacant = Boolean(seat.kageSystemUnlocked) && !seat.seatedKage;
    const villagePlayers = [
        character.name,
        ...allServerPlayers
            .filter(player => player.village === character.village)
            .map(player => player.name),
    ].filter((name, index, names) => Boolean(name) && names.indexOf(name) === index).sort((a, b) => a.localeCompare(b));
    // The Kage and the Elders cannot also serve in the Anbu (api/village/_hush.ts).
    const anbuBarred = new Set([serverKage?.seatedKage, ...elderSeats].filter(Boolean).map(name => String(name).toLowerCase()));
    const anbuCandidates = villagePlayers.filter(name => !anbuBarred.has(name.toLowerCase()));
    // Lists every account, not just those active this week (lib/roster-delta.ts).
    useEffect(requestFullRoster, []);
    useEffect(() => {
        if (!elderTerm || !Number.isFinite(elderTerm.nextSelectionAt)) return;
        let timer: ReturnType<typeof setTimeout>;
        const expire = () => {
            const remaining = elderTerm.nextSelectionAt - Date.now();
            if (remaining <= 0) { setElderSeatsReady(false); return; }
            timer = setTimeout(expire, Math.min(remaining, 2_147_483_647));
        };
        expire();
        return () => clearTimeout(timer);
    }, [elderTerm]);
    useEffect(() => {
        let alive = true;
        setElderSeats(['', '', '']);
        setElderTerm(null);
        setElderProgress({ pvp: 0, pve: 0 });
        setElderSeatsReady(false);
        setElderAppointmentInputs(['', '', '']);
        const refresh = async () => {
            const request = ++elderSeatsRequestRef.current;
            try {
                const response = await fetch(`/api/village/elder-focus?playerName=${encodeURIComponent(character.name)}`);
                if (!response.ok) return;
                const data = await response.json();
                if (!alive || request !== elderSeatsRequestRef.current) return;
                const seats = normalizeElderAppointees(data.elderAppointees);
                cacheVillageElders(character.village, seats, data.elderTerm?.nextSelectionAt);
                setElderSeats(seats);
                setElderSeatsReady(true);
                setElderTerm(data.elderTerm ?? null);
                setElderProgress(data.elderProgress ?? { pvp: 0, pve: 0 });
            } catch { /* Keep the last verified seats; the server rechecks every selection. */ }
        };
        void refresh();
        const stop = visiblePoll(refresh, 10000);
        return () => { alive = false; stop(); };
    }, [character.name, character.village]);
    useEffect(() => {
        const next = loadVillageState(character.village);
        setState(next);
        setHushAppointmentInputs(normalizeHushAppointees(next.hushAppointees));
    }, [character.village]);
    useEffect(() => {
        let alive = true;
        const refreshVillageState = () => {
            const next = loadVillageState(character.village);
            setState(current => {
                const normalized = normalizeVillageState(character.village, next);
                if (JSON.stringify(current) === JSON.stringify(normalized)) return current;
                return normalized;
            });
        };
        // The treasury, stores, upgrades, orders, log and agenda are members-only
        // (owner ruling 2026-10-08), so the public game-state poll no longer
        // brings them: the Town Hall reads them itself, on this same poll.
        const refresh = () => {
            refreshVillageState();
            setMemberLoaded(villageMemberStateLoaded(character.village));
            void refreshVillageMemberState(character.village, { force: true }).then((changed) => {
                if (!alive) return;
                setMemberLoaded(villageMemberStateLoaded(character.village));
                if (changed) refreshVillageState();
            });
        };
        refresh();
        const stop = visiblePoll(refresh, 10000);
        return () => { alive = false; stop(); };
    }, [character.village]);
    useEffect(() => {
        let alive = true;
        const refreshHush = async () => {
            if (hushBusyRef.current) return;
            const request = ++hushRequestRef.current;
            try {
                const response = await fetch(`/api/village/hush?playerName=${encodeURIComponent(character.name)}`);
                if (!response.ok) return;
                const data = await response.json();
                if (!alive || request !== hushRequestRef.current) return;
                adoptVillageHush(character.village, data);
                setState(loadVillageState(character.village));
            } catch { /* Actions always recheck the current server roster. */ }
        };
        const stop = visiblePoll(refreshHush, 10000, 0.1, { immediate: true });
        return () => { alive = false; stop(); };
    }, [character.name, character.village]);
    // Permanent war structures surfaced in the Upgrades tab: fetch the village's
    // war-record levels when the tab is open (best-effort; only a war village returns one).
    useEffect(() => {
        if (tab !== "upgrades") return;
        let alive = true;
        void fetchWarMap().then((wm) => {
            if (!alive) return;
            const mine = wm.villages.find((v) => v.village === character.village);
            setWarStructures(mine?.structures ?? null);
        }).catch(() => { if (alive) setWarStructures(null); });
        return () => { alive = false; };
    }, [tab, character.village]);
    // Command AND Treasury read the stores. Command needs them for the supply
    // call to action ("{Village} is marching hungry"); reusing THIS fetch is the
    // point — the war-map aggregator already carries the stock and the contests,
    // so the banner costs no extra request and no new endpoint. It still fires
    // once per tab entry, not on a poll.
    //
    // A `reread` (the poll-move path below) keeps the rows it is replacing on
    // screen: no "Fetching…" flash, and a failed re-read leaves the last good
    // read standing rather than blanking the stores.
    const readVillageStores = useEffectEvent((reread: boolean) => {
        storesReadRef.current += 1;
        const request = storesReadRef.current;
        const writes = storesWriteRef.current;
        storesReadingRef.current = true;
        storesPollMovedRef.current = false;
        if (!reread) setStoresFetch("loading");
        void fetchWarMap().then((wm) => {
            if (request !== storesReadRef.current) return;
            storesReadingRef.current = false;
            const mine = wm.villages.find((v) => v.village === character.village);
            setWarSectorsHeld(mine && Number.isFinite(Number(mine.sectorsHeld)) ? Math.max(0, Math.floor(Number(mine.sectorsHeld))) : null);
            setStoresLedgerRaw(mine ? mine.storesLedger : []);
            if (writes === storesWriteRef.current) setStoresSnapshot(mine ? readStores({ provisions: mine.provisions, materialPoints: mine.materialPoints }) : null);
            setStoresContests((wm.contests ?? []).filter((c) => c.attackerVillage === character.village || c.defenderVillage === character.village));
            setStoresFetch("ready");
        }).catch(() => {
            if (request !== storesReadRef.current) return;
            storesReadingRef.current = false;
            if (reread) return;
            setStoresLedgerRaw(null); setStoresSnapshot(null); setStoresContests(null); setStoresFetch("error");
        });
    });
    useEffect(() => {
        if (tab !== "treasury" && tab !== "status") return;
        readVillageStores(false);
    }, [tab, character.village]);
    // The poll no longer paints over a war-map read. It tells the Town Hall the
    // stores MOVED (another villager's donation, a drain) and a fresh read is
    // due. A poll that was already stale when the snapshot landed has not moved,
    // so it can neither trigger a read nor reach the rows.
    const polledProvisions = state.treasury.provisions;
    const polledMaterials = state.treasury.materialPoints;
    const storesPolledSeenRef = useRef({ provisions: polledProvisions, materialPoints: polledMaterials });
    useEffect(() => {
        const seen = storesPolledSeenRef.current;
        if (seen.provisions !== polledProvisions || seen.materialPoints !== polledMaterials) {
            storesPolledSeenRef.current = { provisions: polledProvisions, materialPoints: polledMaterials };
            storesPollMovedRef.current = true;
        }
        if (!storesPollMovedRef.current || storesReadingRef.current || (tab !== "treasury" && tab !== "status")) return;
        storesPollMovedRef.current = false;
        if (storesPollDisagrees({ provisions: polledProvisions, materialPoints: polledMaterials }, storesSnapshot)) readVillageStores(true);
    }, [tab, storesSnapshot, polledProvisions, polledMaterials]);
    // Keep "5m ago" honest while the tab stays open. visiblePoll pauses in a
    // hidden tab, so this costs nothing in the background.
    // (Command shares it: the supply banner compares a contest's endsAt against
    // this same clock, so a tab left open for hours must not keep judging a war
    // that has since closed.)
    useEffect(() => {
        if (tab !== "treasury" && tab !== "status") return;
        setStoresLedgerNow(Date.now());
        return visiblePoll(() => setStoresLedgerNow(Date.now()), 60_000);
    }, [tab]);
    // The Village Stores ride the war layer. When that layer is unavailable the
    // stores endpoints answer 'Not found.', so the rows, the cap line and the
    // supply log are hidden rather than shown as zeroes — failing CLOSED, the
    // same read the Sector Map door uses.
    const storesOpen = sectorMapOpen;
    // "Loaded" is a fetch fact, not a value fact: the treasury blob may legally
    // carry neither key, and 0 only becomes truthful once a read has landed.
    const storesLoaded = storesFetch === "ready" || state.treasury.provisions !== undefined || state.treasury.materialPoints !== undefined;
    // …and it is a PER-FIELD fact. `storesLoaded` is an OR across three
    // independent sources, so a treasury carrying materialPoints but no
    // provisions key reads as loaded while `provisions` is still unread — and
    // the `?? 0` below would then let an unread field assert "The stores stand
    // empty" at a village that is mid-siege. Track the two separately and hand
    // the banner null (never 0) for a field nobody has read.
    const provisionsKnown = state.treasury.provisions !== undefined || storesSnapshot?.provisions !== undefined;
    const storesView = storesRowValues(storesSnapshot, state.treasury);
    const storesLedgerView = storesLedgerRows(storesLedgerRaw, storesLedgerNow);
    // Who may spend what a villager just donated. Copy only — the authority is
    // the server's and is unchanged: the Kage spends the stores, Anbu appointees
    // may order a garrison fed. Null while the read is still outstanding, so a
    // bare 0 never stands in for "unknown".
    const storesAuthorityLine = storesOpen ? storesSpendAuthorityLine({ loaded: storesLoaded, ...storesView }) : null;
    // The supply call to action. Every input is already on screen or already
    // fetched; the predicate itself (lib/village-stores-signposts) decides when
    // there is genuinely nothing to say, and says nothing then.
    const activeStoresContests = (storesContests ?? []).filter((c) => !c.flipped && storesLedgerNow < (Number(c.endsAt) || 0));
    const supplyCall = storesOpen
        ? villageSupplyCall({
            village: character.village,
            loaded: storesLoaded && storesContests !== null,
            provisions: provisionsKnown ? storesView.provisions : null,
            activeWars: activeStoresContests.length,
            unfedWars: activeStoresContests.filter((c) => contestVillageUnfed(c, character.village)).length,
        })
        : null;
    // Per-donor daily stores caps, mirrored from the save's own server-written
    // counters (api/_treasury-stores-donate.ts). Shown as a running total and
    // enforced before the request, the way the Noodle Den's cook cap already is.
    const villageDonateCapLine = storesDonationCapLine(character);
    // With the stores switched off nothing routes, and the Town Hall takes no
    // loose items, so every item waits for them to reopen.
    const villageDonateGate = !storesOpen && villageDonateItemId
        ? { ok: false as const, reason: 'Village Stores are unavailable. Keep this item until they reopen' }
        : storesDonationGate(character, villageDonateItemId);
    // The button says what the button DOES. A refusal is a sentence, and a
    // sentence belongs in a hint under the select — not stretched across a
    // control's label.
    const villageDonateBucket = storesDonationBucket(villageDonateItemId);
    const villageDonateLabel = villageDonateBucket === "provisions" ? `Donate to Provisions · +${provisionValue(villageDonateItemId)} provisions`
        : villageDonateBucket === "materialPoints" ? "Donate to Materials"
            : "Donate Item";
    async function upgradeWarStruct(key: string) {
        setWarStructBusy(key);
        try {
            await upgradeWarStructure(character.name, character.village, key, warStructures ? (warStructures[key] ?? 0) + 1 : undefined);
            const wm = await fetchWarMap();
            const mine = wm.villages.find((v) => v.village === character.village);
            setWarStructures(mine?.structures ?? null);
            // An L6+ build spends materials, and this read is newer than the
            // stores snapshot. Without it the Treasury tab opens on the pre-build
            // figure until its own read lands.
            if (mine) {
                storesWriteRef.current += 1;
                setStoresSnapshot(readStores({ provisions: mine.provisions, materialPoints: mine.materialPoints }));
            }
        } catch (e) { alert(String((e as Error).message || e)); }
        finally { setWarStructBusy(""); }
    }
    // Poll authoritative kage state (seat + active challenge) so every player
    // sees the same seated Kage and the live challenge. The roster and treasury refresh independently.
    useEffect(() => {
        let alive = true;
        setServerKage(null);
        setPortraitTimeoutVillage(null);
        const fallback = window.setTimeout(() => {
            if (alive) setPortraitTimeoutVillage(character.village);
        }, 1200);
        const fetchKage = () => fetch(`/api/village/kage?village=${encodeURIComponent(character.village)}`)
            .then(r => r.ok ? r.json() : null)
            .then((serverState: ServerKageState | null) => {
                if (!alive || !serverState) return;
                window.clearTimeout(fallback);
                setServerKage({ ...serverState, village: character.village });
            })
            .catch(() => {});
        const stop = visiblePoll(fetchKage, 12_000, 0.1, { immediate: true });
        return () => { alive = false; window.clearTimeout(fallback); stop(); };
    }, [character.village]);
    useEffect(() => {
        if (tab !== "guard" && tab !== "status") return;
        let alive = true;
        fetch("/api/village-guard/list", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ village: character.village }) })
            .then(r => r.ok ? r.json() : [])
            .then(list => { if (alive) setGuardList(Array.isArray(list) ? list : []); })
            .catch(() => { if (alive) setGuardList([]); });
        return () => { alive = false; };
    }, [tab, character.village, character.guardQueued]);
    function updateVillageState(next: VillageState) { const normalized = normalizeVillageState(character.village, next); setState(normalized); saveVillageState(character.village, normalized); }
    // Village activity (upgrades, donations, Hollow Gate, war) is logged ONLY to
    // the legacy `notices` string board (Status tab). It must NOT be written to
    // `noticePosts` (the "Official Village Orders" board): those posts are minted
    // with author "System", which the server validator rejects for non-admin
    // callers (author ≠ caller), so they never persist — and the client would
    // then re-fold the legacy strings into fresh posts on every load, fabricating
    // duplicate, ever-re-timestamped "System" orders. Keep activity out of Orders.
    function addNotice(text: string, nextState: VillageState = state) { return { ...nextState, notices: [text, ...nextState.notices].slice(0, 8) }; }
    // (Removed: beginVillageWar — Town Hall's bypass declare path. The
    // canonical declare flow is VillageWarScreen.declareWar which POSTs
    // through /api/world-state with all the new server-side gates
    // applied: 500 Honor Seals cost, 7-day cooldown, single-war rule,
    // 1-hour pending window. The old function wrote straight to KV via
    // the cache and silently swallowed server rejections.)
    async function upgradeTownFeature(key: VillageUpgradeKey) {
        if (!isSeatedKage) return alert("Only the seated Kage can upgrade village structures.");
        if (townActionBusyRef.current) return;
        const currentLevel = upgrades[key];
        if (currentLevel >= VILLAGE_UPGRADE_MAX_LEVEL) return alert("This village upgrade is already maxed at level 50.");
        const cost = villageUpgradeCost(key, currentLevel);
        if ((state.treasury?.honorSeals ?? 0) < cost) return alert(`The village treasury needs ${cost.toLocaleString()} Honor Seals. Vanguards fund upgrades by donating seals to the treasury.`);
        const upgradeName = villageUpgradeDefinitions.find(def => def.key === key)?.name ?? key;
        townActionBusyRef.current = true;
        setTownActionBusy(key);
        const confirmed = await gameConfirm(
            `Upgrade ${upgradeName} from level ${currentLevel} to ${currentLevel + 1} for ${cost.toLocaleString()} Honor Seals from the village treasury? Every member of the village gains the bonus. This is permanent and cannot be refunded.`,
            { title: "Confirm Village Upgrade", confirmLabel: "Upgrade" },
        );
        if (!confirmed) {
            townActionBusyRef.current = false;
            setTownActionBusy(null);
            return;
        }
        try {
            const response = await fetch('/api/village/upgrade', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: character.name, key }) });
            // Village upgrades are SHARED now: the server spends the treasury
            // pool and writes the level onto the village record, so the response
            // carries village state rather than a character.
            const data = await response.json().catch(() => null) as { upgrades?: Record<string, number>; treasuryHonorSeals?: number; cost?: number; level?: number; error?: string } | null;
            if (!response.ok || !data?.upgrades) return alert(data?.error || 'The village upgrade did not return an updated village. Refresh before retrying.');
            updateVillageState(addNotice(
                `${character.name} spent ${(data.cost ?? cost).toLocaleString()} Honor Seals from the treasury to upgrade ${upgradeName} to level ${data.level ?? currentLevel + 1}. Every villager benefits.`,
                {
                    ...state,
                    upgrades: data.upgrades,
                    treasury: { ...state.treasury, honorSeals: data.treasuryHonorSeals ?? state.treasury?.honorSeals },
                    contributionPoints: state.contributionPoints + 10,
                },
            ));
        } catch {
            alert("The village upgrade response was lost. Refresh your save before retrying so you can confirm whether it committed.");
        } finally {
            townActionBusyRef.current = false;
            setTownActionBusy(null);
        }
    }
    async function purchaseHollowGateUnlock() {
        if (!isSeatedKage) return alert("Only the seated Kage can open the Hollow Gate.");
        if (townActionBusyRef.current) return;
        const cost = HOLLOW_GATE_UNLOCK_COST;
        // An unconfirmed unlock may already have spent the seals; pressing again
        // finishes it without spending twice (lib/economy-request-intent).
        if ((state.treasury?.honorSeals ?? 0) < cost && !hollowGateUnlockPending) return alert(`The village treasury needs ${cost.toLocaleString()} Honor Seals.`);
        const wasOpen = isHollowGateUnlocked(state);
        townActionBusyRef.current = true;
        setTownActionBusy("hollow-gate");
        const confirmed = await gameConfirm(
            `${wasOpen ? "Extend" : "Open"} the Hollow Gate for ${HOLLOW_GATE_UNLOCK_DAYS} days at a cost of ${cost.toLocaleString()} Honor Seals from the village treasury? The seals are spent immediately and cannot be refunded.`,
            { title: wasOpen ? "Extend Hollow Gate" : "Open Hollow Gate", confirmLabel: wasOpen ? "Extend Gate" : "Open Gate" },
        );
        if (!confirmed) {
            townActionBusyRef.current = false;
            setTownActionBusy(null);
            return;
        }
        try {
            const { ok, data } = await postHollowGateUnlock(character.name, character.village);
            if (!ok || !data?.character || !data.hollowGateUnlockedUntil) return alert(data?.error || 'The Hollow Gate action did not return an updated save. Refresh before retrying.');
            const until = data.hollowGateUnlockedUntil;
            const notice = `${character.name} spent ${cost.toLocaleString()} Honor Seals from the village treasury to ${wasOpen ? "renew" : "open"} the Hollow Gate until ${new Date(until).toLocaleDateString()}.`;
            // The seals are spent and the gate is open even when a newer save was
            // adopted first and this commit is refused as stale (the coordinator
            // then reads the stored save back). Returning here left "Open Gate"
            // live, and a second press paid again as an extension.
            onVersionedCharacter(data.character, data._saveVersion);
            updateVillageState(addNotice(notice, { ...state, hollowGateUnlockedUntil: until, treasury: { ...state.treasury, honorSeals: data.treasuryHonorSeals ?? state.treasury?.honorSeals }, contributionPoints: state.contributionPoints + 25 }));
        } catch {
            alert("The Hollow Gate response was lost. Refresh your save before retrying so you can confirm whether the seal changed.");
        } finally {
            townActionBusyRef.current = false;
            setTownActionBusy(null);
        }
    }
    async function donateVillageRyo() {
        if (donateBusyRef.current) return;
        const amount = Math.max(1, Math.floor(donation));
        // An unconfirmed identical donation may already be charged; its retry
        // finishes it without charging again (lib/economy-request-intent).
        if (character.ryo < amount && !hasPendingTreasuryDonation("village", character.name, character.village, { currency: "ryo", amount })) return alert("Not enough ryo.");
        donateBusyRef.current = true;
        setDonateBusy(true);
        try {
            const result = await postVillageTreasuryDonation(character.name, character.village, { currency: "ryo", amount });
            if (!result) return;
            // A stale (refused) commit is still a settled donation, so log it.
            // Only its treasury may be older than the figures shown; keep those.
            const current = onVersionedCharacter(result.character, result._saveVersion);
            updateVillageState(addNotice(`${character.name} donated ${amount.toLocaleString()} ryo to the village treasury.`, { ...state, treasury: current ? cleanVillageTreasury(result.treasury as Partial<VillageTreasury>) : state.treasury, contributionPoints: state.contributionPoints + Math.max(1, Math.floor(amount / 1000)) }));
        } finally {
            donateBusyRef.current = false;
            setDonateBusy(false);
        }
    }
    async function donateVillageSpecial(currency: VillageSpecialDonation) {
        if (donateBusyRef.current) return;
        const amount = specialCount;
        const held = character[currency] ?? 0;
        const label = VILLAGE_SPECIAL_CURRENCY_LABELS[currency];
        if (held < amount && !hasPendingTreasuryDonation("village", character.name, character.village, { currency, amount })) return alert(`Not enough ${label.many}.`);
        donateBusyRef.current = true;
        setDonateBusy(true);
        try {
            const result = await postVillageTreasuryDonation(character.name, character.village, { currency, amount });
            if (!result) return;
            // Settled even if refused as stale; keep the shown treasury then (see donateVillageRyo).
            const current = onVersionedCharacter(result.character, result._saveVersion);
            updateVillageState(addNotice(`${character.name} donated ${amount.toLocaleString()} ${amount === 1 ? label.one : label.many} to the village treasury.`, { ...state, treasury: current ? cleanVillageTreasury(result.treasury as Partial<VillageTreasury>) : state.treasury, contributionPoints: state.contributionPoints + 5 }));
        } finally {
            donateBusyRef.current = false;
            setDonateBusy(false);
        }
    }
    async function donateVillageItem() {
        if (donateBusyRef.current) return;
        if (!villageDonateItemId) return alert("Choose an item to donate.");
        // An unconfirmed identical donation may already have taken the item and
        // the daily cap; its retry finishes it without taking them again.
        const retrying = hasPendingTreasuryDonation("village", character.name, character.village, { itemId: villageDonateItemId });
        if (!retrying && !ownsItem(character, villageDonateItemId)) return alert("You do not have that item.");
        // Mirror of the server's per-donor daily stores caps. Without it the
        // only feedback on a 1,500-point / 40-ration day was a bare 429.
        if (!retrying && villageDonateGate.ok !== true) return alert(`${villageDonateGate.reason}. The cap resets at midnight UTC.`);
        donateBusyRef.current = true;
        setDonateBusy(true);
        try {
            // The credit is measured from the figures the rows show, so the toast
            // and the row agree on what "+N" means.
            const before = readStores(storesView);
            const result = await postVillageTreasuryDonation(character.name, character.village, { itemId: villageDonateItemId });
            if (!result) return;
            // Settled even if refused as stale; keep the shown totals then (see donateVillageRyo).
            const current = onVersionedCharacter(result.character, result._saveVersion);
            // Village Stores routing: ration-pack → provisions, hunt-*/relics →
            // material points. The server says what it credited; the rows update
            // from the returned stores and the toast names the credit.
            const credit = storesCreditNote(result.stores, before);
            const itemName = itemDisplayName(villageDonateItemId, allVillageItems);
            if (current && result.stores) {
                // Retire the pre-donation memo and in-flight read, too: a tab
                // re-entry has a new write generation and must not reuse them.
                clearWarMapCache();
                // Newer than any war-map read still in flight: that read must not
                // land its older figures over these.
                storesWriteRef.current += 1;
                setStoresSnapshot((prev) => ({ provisions: result.stores?.provisions ?? prev?.provisions ?? 0, materialPoints: result.stores?.materialPoints ?? prev?.materialPoints ?? 0 }));
            }
            updateVillageState(addNotice(`${character.name} donated ${itemName} to the village ${result.stores ? "stores" : "treasury"}${credit ? ` (${credit})` : ""}.`, { ...state, treasury: current ? cleanVillageTreasury(result.treasury as Partial<VillageTreasury>) : state.treasury, contributionPoints: state.contributionPoints + 5 }));
            // ONE confirmation for a routine success, and a toast rather than a
            // modal: the alert used to fire on top of the notice-board line,
            // which is the village's shared activity log and not the donor's
            // receipt (see components/GameToast.tsx).
            gameToast(
                credit ? `${itemName} donated to the village stores (${credit}).` : `${itemName} donated to the village treasury.`,
                { kind: "success" },
            );
        } finally {
            donateBusyRef.current = false;
            setDonateBusy(false);
        }
    }
    async function sendVillageCurrency() {
        if (treasuryTransferBusyRef.current) return;
        if (!isSeatedKage) return alert("Only the seated Kage can send village treasury resources.");
        const amount = Math.max(1, Math.floor(villageSendAmount));
        const minAmount = TREASURY_GIFT_MIN_AMOUNT[villageSendCurrency] ?? 1;
        if (amount < minAmount) return alert(`Gift at least ${minAmount} ${VILLAGE_GIFT_LABELS[villageSendCurrency]}: one unit is burned as the transit levy.`);
        if (!villageSendPlayer) return alert("Choose a village player.");
        if ((state.treasury[villageSendCurrency] ?? 0) < amount) return alert("Not enough village treasury resources.");
        treasuryTransferBusyRef.current = true;
        // Route through the dedicated server-side endpoint instead of the old
        // 2-write client flow (deduct-treasury + patch-recipient). The new
        // endpoint impersonates both ends under per-row locks and emits an
        // audit log, and is the only Kage-gift path that actually works for
        // non-admin Kages (cross-player save POSTs 403 outside this route).
        try {
            const r = await fetch("/api/village/treasury/transfer", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    village: character.village,
                    recipientName: villageSendPlayer,
                    currency: villageSendCurrency,
                    amount,
                }),
            });
            const data = await r.json().catch(() => ({})) as { error?: string; character?: Character; _saveVersion?: number; amount?: number; burned?: number };
            if (!r.ok) {
                return alert(data?.error ?? `Transfer failed (HTTP ${r.status}).`);
            }
            if (villageSendPlayer.trim().toLowerCase() === character.name.trim().toLowerCase()) {
                // Sent to yourself: adopt the paid save. A stale (refused) commit
                // is still a completed transfer, so the step below finishes anyway.
                if (!data.character) return;
                onVersionedCharacter(data.character, data._saveVersion);
            }
            // Say what actually LANDED. The gift leg burns a share of everything
            // except Honor Seals (api/_treasury-gift-tax.ts), so reporting the
            // requested amount would quietly overstate what the recipient got.
            const received = Number(data.amount ?? amount);
            const burned = Number(data.burned ?? 0);
            const burnNote = burned > 0 ? ` (${burned.toLocaleString()} burned in transit)` : "";
            updateVillageState(addNotice(`${character.name} gifted ${received.toLocaleString()} ${villageSendCurrency} to ${villageSendPlayer}${burnNote}.`, { ...state, treasury: { ...state.treasury, [villageSendCurrency]: state.treasury[villageSendCurrency] - amount } }));
        } catch (err) {
            return alert(`Transfer failed: ${(err as Error).message}`);
        } finally {
            treasuryTransferBusyRef.current = false;
        }
    }
    async function sendVillageItem() {
        if (treasuryTransferBusyRef.current) return;
        if (!isSeatedKage) return alert("Only the seated Kage can send village treasury items.");
        if (!villageSendPlayer) return alert("Choose a village player.");
        if (!villageSendItemId) return alert("Choose an item.");
        if (!state.treasury.items.some(stack => stack.itemId === villageSendItemId && stack.count > 0)) return alert("That item is not in the village treasury.");
        treasuryTransferBusyRef.current = true;
        try {
            const r = await fetch("/api/village/treasury/transfer", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    village: character.village,
                    recipientName: villageSendPlayer,
                    itemId: villageSendItemId,
                }),
            });
            const data = await r.json().catch(() => ({})) as { error?: string; character?: Character; _saveVersion?: number; item?: GameItem };
            if (!r.ok) {
                return alert(data?.error ?? `Transfer failed (HTTP ${r.status}).`);
            }
            if (villageSendPlayer.trim().toLowerCase() === character.name.trim().toLowerCase()) {
                // Completed even if refused as stale (see sendVillageCurrency).
                if (!data.character) return;
                onVersionedCharacter(data.character, data._saveVersion);
                const { item } = data;
                if (item) setCreatorItems((current) => [...current.filter((entry) => entry.id !== item.id), item]);
            }
            updateVillageState(addNotice(`${character.name} gifted ${itemDisplayName(villageSendItemId, allVillageItems)} to ${villageSendPlayer}.`, { ...state, treasury: { ...state.treasury, items: removeTreasuryItem(state.treasury.items, villageSendItemId) } }));
        } catch (err) {
            return alert(`Transfer failed: ${(err as Error).message}`);
        } finally {
            treasuryTransferBusyRef.current = false;
        }
    }
    async function toggleTownGuard() {
        if (guardBusyRef.current) return;
        const queued = character.guardQueued ?? false;
        guardBusyRef.current = true;
        setGuardBusy(true);
        try {
            await postGuardQueue(queued ? "dequeue" : "queue", queued
                ? { name: character.name, village: character.village }
                : { name: character.name, village: character.village, level: character.level, defenseBonusPercent: getTownDefenseGuardBonus(character) });
            updateCharacter(prev => prev ? ({ ...prev, guardQueued: !queued }) : prev);
            updateVillageState(addNotice(queued
                ? `${character.name} left the Village Guard queue.`
                : `${character.name} joined the Village Guard queue with +${getTownDefenseGuardBonus(character).toFixed(1)}% defense.`));
        } catch (error) {
            alert(error instanceof Error ? error.message : "Guard queue update failed. Your local status was not changed.");
        } finally {
            guardBusyRef.current = false;
            setGuardBusy(false);
        }
    }
    const isSeatedKage = serverKage?.seatedKage?.toLowerCase() === character.name.toLowerCase();
    const hollowGateOpen = isHollowGateUnlocked(state);
    const hollowGateUnlockPending = hasPendingHollowGateUnlock(character.name, character.village);
    const hollowGateSealsShort = (state.treasury?.honorSeals ?? 0) < HOLLOW_GATE_UNLOCK_COST && !hollowGateUnlockPending;
    const hollowGateUntil = state.hollowGateUnlockedUntil ?? 0;
    const isHush = isVillageHush(character);
    const isSeatedElder = elderSeats.some(name => name.toLowerCase() === character.name.toLowerCase());
    const villageOrderRole = serverKage?.seatedKage?.toLowerCase() === character.name.toLowerCase()
        ? "Kage" : isSeatedElder ? "Village Elder" : isHush ? "Anbu" : null;
    const canPostVillageOrder = villageOrderRole !== null;
    function canManageVillageNotice(author: string) {
        return canPostVillageOrder && (villageOrderRole === "Kage" || author.toLowerCase() === character.name.toLowerCase());
    }
    async function submitVillageOrder(action: "post" | "pin" | "delete", order: { id: string; [key: string]: unknown }): Promise<boolean> {
        if (villageOrderBusyRef.current) return false;
        villageOrderBusyRef.current = true;
        setVillageOrderBusy(true);
        try {
            const response = await fetch('/api/village/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ playerName: character.name, action, ...order }) });
            const data = await response.json();
            if (!response.ok || !Array.isArray(data.noticePosts)) { alert(data.error || 'Could not update village orders.'); return false; }
            const noticePosts = normalizeNoticePosts(data.noticePosts, [], 60);
            adoptVillageOrders(character.village, noticePosts);
            setState(current => ({ ...current, noticePosts }));
            return true;
        } catch { alert('Could not reach the server. Your order was not confirmed.'); return false; }
        finally { villageOrderBusyRef.current = false; setVillageOrderBusy(false); }
    }
    async function postVillageNotice() {
        if (!canPostVillageOrder) return alert("Only the Kage, Anbu, or an appointed village elder can post village orders.");
        const title = villageNoticeTitle.trim();
        const body = villageNoticeBody.trim();
        if (!title || !body) return alert("Add a title and message for the village order.");
        const role = villageOrderRole!;
        const sector = villageNoticeSector ? clampNumber(Math.floor(Number(villageNoticeSector)), 1, MAX_WILD_SECTOR) : undefined;
        const notice = makeNoticePost(villageNoticeType, title, body, character.name, role, villageNoticeType === "order", sector);
        if (!await submitVillageOrder("post", notice)) return;
        setVillageNoticeTitle("");
        setVillageNoticeBody("");
        setVillageNoticeSector("");
    }
    function removeVillageNotice(id: string) {
        const notice = state.noticePosts.find(post => post.id === id);
        if (!notice || !canManageVillageNotice(notice.author)) return;
        void submitVillageOrder("delete", { id });
    }
    function toggleVillageNoticePin(id: string) {
        const notice = state.noticePosts.find(post => post.id === id);
        if (!notice || !canManageVillageNotice(notice.author)) return;
        void submitVillageOrder("pin", { id, pinned: !notice.pinned });
    }
    async function declareChallenge() {
        if (!serverKage?.kageSystemUnlocked) return alert("The Kage system is still sealed for this village.");
        const seatedKage = serverKage.seatedKage;
        if (!seatedKage) return alert("No seated Kage is available to challenge yet.");
        if (seatedKage.toLowerCase() === character.name.toLowerCase()) return alert("You are already the seated Kage.");
        if (!(await gameConfirm(`Declare a Kage challenge against ${seatedKage}? This stakes ${KAGE_CHALLENGE_RYO_COST.toLocaleString()} ryo. You must beat them in a duel, and they must accept it or forfeit the seat.`))) return;
        let declared: Awaited<ReturnType<typeof postKageChallengeDeclare>>;
        try {
            declared = await postKageChallengeDeclare(character.name, character.village);
        } catch {
            return alert("The challenge response was lost. Declare again to finish it; your stake is never taken twice.");
        }
        const data = declared.data as { ok?: boolean; error?: string; challenge?: ServerKageChallenge; character?: Character; _saveVersion?: number };
        if (!declared.ok) return alert(data.error || "Could not declare the challenge.");
        // Reflect the server-side ryo stake debit locally; the autosave re-asserts
        // the debited balance and the two converge (same pattern as the agenda /
        // map-control reward endpoints).
        // The stake is taken and the challenge declared even if this commit is
        // refused as stale, so show it rather than leave Declare live.
        if (data.character) onVersionedCharacter(data.character, data._saveVersion);
        setServerKage(prev => prev ? { ...prev, challenge: data.challenge ?? prev.challenge } : prev);
        alert(`Challenge declared against ${seatedKage}. Their response clock runs while you are both online. Once they accept, accept their official duel invitation to fight for the seat.`);
    }
    async function sendKageDuel() {
        const challenge = serverKage?.challenge;
        if (!isSeatedKage || !challenge?.challengeId || challenge.status !== "pending" || kageChallengeBusy) return;
        setKageChallengeBusy(true);
        try {
            const duel: DuelChallenge = {
                id: makeId(), fromName: character.name, toName: challenge.challenger,
                challenger: character,
                challengerJutsus: getPvpJutsuLoadout(savedBloodlines, creatorJutsus, character),
                challengerBloodlineMult: getBloodlineMultiplier(character, savedBloodlines),
                createdAt: Date.now(), mode: "standard", kageChallengeId: challenge.challengeId, kageVillage: character.village,
            };
            if (!await postPlayerChallengeNotice(challenge.challenger, duel)) {
                return alert(`${challenge.challenger} is not reachable. Try again when they are online; acceptance has not changed.`);
            }
            const response = await fetch('/api/village/kage-challenge', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'accept', village: character.village, playerName: character.name, invitationId: duel.id }),
            });
            const data = await response.json();
            if (!response.ok) return alert(data.error || 'Could not confirm challenge acceptance. Please retry.');
            setServerKage(current => current ? { ...current, challenge: data.challenge } : current);
            gameToast('Official duel sent. The challenger’s remaining response time runs while both players are online.', { kind: 'success' });
        } catch { alert('Could not reach the server. Please retry.'); }
        finally { setKageChallengeBusy(false); }
    }
    async function reopenKageInvitation() {
        if (!isKageChallenger || kageChallengeBusy) return;
        setKageChallengeBusy(true);
        try {
            const response = await fetch('/api/village/kage-challenge', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'invitation', village: character.village, playerName: character.name }),
            });
            const data = await response.json();
            if (!response.ok) return alert(data.error || 'Could not reopen the official duel.');
            gameToast('The official duel invitation is on its way. Accept it in your Challenges panel.', { kind: 'success' });
        } catch { alert('Could not reach the server. Please retry.'); }
        finally { setKageChallengeBusy(false); }
    }
    async function supportVillageFocus(focus: string, elderFocusKey: ElderFocusKey) {
        // The selected appointment is a state, not a repeatable action. This
        // guard also closes the small pre-render window in which a rapid second
        // click could post twice and award the same civic contribution twice.
        if (!elderSeatsReady || !elderFocusForSeats(elderFocusKey, elderSeats) || selectedElderFocus === elderFocusKey || elderFocusBusyRef.current || elderAppointmentBusyRef.current) return;
        elderFocusBusyRef.current = true;
        setElderFocusBusy(elderFocusKey);
        try {
            const response = await fetch('/api/village/elder-focus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: character.name, focus: elderFocusKey }) });
            const data = await response.json().catch(() => null) as { character?: Character; error?: string; _saveVersion?: number; unchanged?: boolean } | null;
            if (!response.ok || !data?.character) return alert(data?.error || 'Could not select that focus.');
            // Selected even if this commit is refused as stale; finish the step.
            onVersionedCharacter(data.character, data._saveVersion);
            if (data.unchanged) return;
            updateVillageState(addNotice(`${character.name} selected the ${focus}.`, { ...state, contributionPoints: state.contributionPoints + 10 }));
            gameToast(`${focus} selected: ${ELDER_FOCUS_OPTIONS.find(option => option.key === elderFocusKey)?.bonus ?? "focus active"}.`, { kind: "success" });
        } catch { alert('Could not reach the server. Try again.'); }
        finally {
            elderFocusBusyRef.current = false;
            setElderFocusBusy(null);
        }
    }
    async function manageElderSeat(focus: ElderFocusKey, action: "appoint" | "clear", index: number) {
        if (index !== 0 || !isSeatedKage || elderAppointmentBusyRef.current || elderFocusBusyRef.current) return;
        elderAppointmentBusyRef.current = true;
        setElderAppointmentBusy(focus);
        ++elderSeatsRequestRef.current;
        try {
            const response = await fetch('/api/village/elder-focus', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ playerName: character.name, focus, action, appointee: elderAppointmentInputs[index] }),
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data) return alert(data?.error || 'Could not update that elder seat.');
            ++elderSeatsRequestRef.current;
            const seats = normalizeElderAppointees(data.elderAppointees);
            cacheVillageElders(character.village, seats, data.elderTerm?.nextSelectionAt);
            setElderSeats(seats);
            setElderSeatsReady(true);
            setElderTerm(data.elderTerm ?? null);
            setState(current => normalizeVillageState(character.village, { ...current, elderAppointees: seats, elderTerm: data.elderTerm }));
            setElderAppointmentInputs(inputs => inputs.map((value, seat) => seat === index ? '' : value));
            gameToast(action === 'clear' ? 'Elder seat cleared. This AI elder grants no focus.' : `${seats[index]} appointed as village elder.`, { kind: 'success' });
        } catch { alert('Could not reach the server. Try again.'); }
        finally {
            elderAppointmentBusyRef.current = false;
            setElderAppointmentBusy(null);
        }
    }
    function updateHushAppointmentInput(index: number, value: string) {
        setHushAppointmentInputs(inputs => inputs.map((input, inputIndex) => inputIndex === index ? value : input));
    }
    async function manageHushSeat(index: number, action: 'appoint' | 'clear') {
        if (!isSeatedKage || hushBusyRef.current) return;
        hushBusyRef.current = true;
        setHushBusy(true);
        ++hushRequestRef.current;
        try {
            const response = await fetch('/api/village/hush', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: character.name, seat: index, action, appointee: hushAppointmentInputs[index] }) });
            const data = await response.json().catch(() => null);
            if (!response.ok || !data) return alert(data?.error || 'Could not update that Anbu seat.');
            ++hushRequestRef.current;
            adoptVillageHush(character.village, data);
            setState(loadVillageState(character.village));
            setHushAppointmentInputs(data.appointed);
            gameToast(action === 'clear' ? 'Anbu appointment cleared. Monthly PvP standings still apply.' : `${data.appointed[index]} appointed to Anbu.`, { kind: 'success' });
        } catch { alert('Could not reach the server. Try again.'); }
        finally { hushBusyRef.current = false; setHushBusy(false); }
    }
    const villageLevel = Math.max(1, Math.floor(totalUpgradeLevel / 8) + 1);
    const activeVillageWars = activeVillageWarsFor(character.village);
    const endedVillageWars = endedVillageWarRecordsFor(character.village);
    const primaryVillageWar = activeVillageWars[0];
    const activeWarEnemyVillage = primaryVillageWar?.villages.find(village => village !== character.village);
    const currentHushMonth = new Date().toISOString().slice(0, 7);
    const hushSlots = [...normalizeHushAppointees(state.hushAppointees), ...Array.from({ length: 7 }, (_, index) => state.hushEarned?.[index] ?? '')];
    const kageChallenge = serverKage?.challenge ?? null;
    const kageActivity = kageActivityLines(serverKage, kageNow);
    const isKageChallenger = !!kageChallenge && kageChallenge.challenger.toLowerCase() === character.name.toLowerCase();
    const agenda = normalizeVillageDailyAgenda(character.village, state.dailyAgenda);
    const ownedVillageSectors = villageOwnedTerritories(character.village);
    // The server pays on held WAR sectors; prefer the War Map's count once read.
    const heldSectorCount = warSectorsHeld ?? ownedVillageSectors.length;
    function agendaProgress(task: VillageAgendaTask) {
        if (task.kind === "missions") return dailyMissionsCompleted(character);
        if (task.kind === "explore") return character.dailyTilesExplored ?? 0;
        if (task.kind === "ai") return character.dailyAiKills ?? 0;
        if (task.kind === "pet") return character.dailyPetWins ?? 0;
        // A village holding no sector rallies instead: the task is met once
        // this member has helped the village today, as the server's
        // rallyDoneToday rule (api/_village-agenda.ts) checks.
        if (task.kind === "control") return heldSectorCount > 0 ? heldSectorCount : villageRallyDoneToday(character, serverNow()) ? task.target : 0;
        return 0;
    }
    function agendaLabel(task: VillageAgendaTask) {
        return task.kind === "control" && !(heldSectorCount > 0) ? "Rally: donate to the Village Stores or finish a war-ground mission" : task.label;
    }
    const agendaComplete = agenda.tasks.every(task => agendaProgress(task) >= task.target);
    const agendaClaimed = character.claimedVillageAgendaDate === agenda.date;
    async function claimVillageAgenda() {
        if (!agendaComplete) return alert("Complete the village agenda goals first.");
        if (agendaClaimed) return alert("You already claimed today's village agenda.");
        // Both personal and treasury rewards are server-authoritative and carry
        // independent durable receipts so an interrupted claim can safely resume.
        let data: { ok?: boolean; alreadyClaimed?: boolean; treasuryAlreadyClaimed?: boolean; personalAlreadyClaimed?: boolean; error?: string; treasury?: Partial<VillageTreasury>; personal?: { alreadyClaimed?: boolean; granted?: { ryo: number; boneCharms: number; honorSeals: number }; balances?: { ryo: number; boneCharms: number; honorSeals: number } }; _saveVersion?: number };
        // The route assesses the day's occupation tax first and echoes it, on
        // refusals too (2026-10 rebalance, I-11).
        let villageTax: VillageTaxEcho | null = null;
        try {
            const res = await fetch("/api/village/claim-daily-agenda", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ playerName: character.name, village: character.village }),
            });
            data = await res.json().catch(() => ({}));
            villageTax = readVillageTaxEcho(data);
            if (villageTax?._saveVersion && (!res.ok || !data.ok)) onVersionedCharacter(characterWithVillageTax(character, villageTax), villageTax._saveVersion);
            const taxNotice = villageTaxNotice(villageTax);
            if (taxNotice) gameToast(taxNotice);
            if (!res.ok || !data.ok) return alert(data.error || "Could not claim the village agenda. Please try again.");
            if (!onServerVersion(data._saveVersion)) return;
        } catch {
            return alert("Could not claim the village agenda. Please try again.");
        }
        const serverTreasury = cleanVillageTreasury(data.treasury as Partial<VillageTreasury>);
        // The absolute personal balances are the authoritative post-claim view.
        // The per-half flags matter during retry recovery: combined
        // `alreadyClaimed` is false whenever either half was newly completed.
        const personalNewlyClaimed = Boolean(data.personal && !data.personal.alreadyClaimed && data.personal.granted);
        if (data.treasuryAlreadyClaimed) {
            // Treasury half already claimed today (another device) — sync it.
            updateVillageState(normalizeVillageState(character.village, { ...state, dailyAgenda: agenda, treasury: serverTreasury }));
        } else {
            const nextState = normalizeVillageState(character.village, { ...state, dailyAgenda: agenda, contributionPoints: state.contributionPoints + 15, treasury: serverTreasury });
            updateVillageState(addNotice(`${character.name} completed today's village agenda. Village treasury gained Honor Seals, ryo, and Bone Charms.`, nextState));
        }
        updateCharacter(prev => prev ? ({
            ...prev,
            claimedVillageAgendaDate: agenda.date,
            ...(data.personal?.balances ? {
                ryo: data.personal.balances.ryo,
                honorSeals: data.personal.balances.honorSeals,
                boneCharms: data.personal.balances.boneCharms,
            } : {}),
            // The reply's ryo is already post-tax; the bank balance is not in it.
            ...(villageTax?.applied ? { bankRyo: villageTax.bankRyo } : {}),
        }) : prev);
        if (data.alreadyClaimed && !personalNewlyClaimed) return alert("Today's village agenda was already claimed.");
    }
    const mapControlClaimed = character.claimedMapControlDate === currentDateKey();
    const mapControlRyo = heldSectorCount * 100;
    const mapControlHonor = heldSectorCount * 2;
    const mapControlBone = Math.floor(heldSectorCount / 3);
    // Mirror of api/_map-control-reward.ts: Honor Seals are Vanguard-only; every other profession gets 1 Fate Shard per 25 seals instead.
    const mapControlIsVanguard = character.profession === "vanguard";
    const mapControlFateShards = Math.floor(mapControlHonor / 25);
    async function claimMapControlRewards() {
        if (heldSectorCount <= 0) return alert("Your village does not control any sectors yet.");
        if (mapControlClaimed) return alert("You already claimed today's map control reward.");
        // The map-control reward is now server-authoritative (audit #7 / Stage 3
        // Phase 2): the server counts the village's owned world:territory:* sectors,
        // computes the payout (verbatim formula), and credits the player's save
        // under lock:save:<name> once per UTC day via an NX marker. We add the
        // returned `granted` delta to our OWN balance (preserving concurrent ryo
        // gains) and re-assert via autosave — converges with the server write. The
        // contributionPoints credit uses the SERVER sector count, so it can't be
        // inflated past the true owned-sector count.
        let data: { ok?: boolean; alreadyClaimed?: boolean; error?: string; sectors?: number; granted?: { ryo: number; honorSeals: number; boneCharms: number; fateShards: number }; balances?: { ryo: number; honorSeals: number; boneCharms: number; fateShards: number }; _saveVersion?: number };
        let villageTax: VillageTaxEcho | null = null;
        try {
            const res = await fetch("/api/village/claim-map-control", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ playerName: character.name, village: character.village }),
            });
            data = await res.json().catch(() => ({}));
            villageTax = readVillageTaxEcho(data);
            if (villageTax?._saveVersion && (!res.ok || !data.ok)) onVersionedCharacter(characterWithVillageTax(character, villageTax), villageTax._saveVersion);
            const taxNotice = villageTaxNotice(villageTax);
            if (taxNotice) gameToast(taxNotice);
            if (!res.ok || !data.ok) return alert(data.error || "Could not claim the map control reward. Please try again.");
            if (!onServerVersion(data._saveVersion)) return;
        } catch {
            return alert("Could not claim the map control reward. Please try again.");
        }
        const grant = (!data.alreadyClaimed && data.granted) ? data.granted : null;
        const serverSectors = Math.max(0, Math.floor(Number(data.sectors ?? 0)));
        // After a claim the server's own count is the one to show.
        if (data.sectors !== undefined) setWarSectorsHeld(serverSectors);
        updateCharacter(prev => prev ? ({
            ...prev,
            claimedMapControlDate: currentDateKey(),
            ...(data.balances ? {
                ryo: data.balances.ryo,
                honorSeals: data.balances.honorSeals,
                boneCharms: data.balances.boneCharms,
                fateShards: data.balances.fateShards,
            } : {}),
            ...(villageTax?.applied ? { bankRyo: villageTax.bankRyo } : {}),
        }) : prev);
        if (grant) {
            updateVillageState(addNotice(`${character.name} claimed map control rewards from ${serverSectors} village sector${serverSectors === 1 ? "" : "s"}.`, { ...state, contributionPoints: state.contributionPoints + serverSectors }));
        } else if (data.alreadyClaimed) {
            return alert("Today's map control reward was already claimed.");
        }
    }
    // Honor-Seal bands this player hired in THIS war, before the Town Hall hire
    // was retired (2026-10-08). Read-only history: hiring is on the Sector Map.
    const hiredMercTiers = hiredTiersForWar(character.warMercs, villageWarHireToken(primaryVillageWar));
    return <div className="card town-hall-screen civic-facility-screen">
        <FacilityHero
            tip={tip}
            facility="town-hall"
            eyebrow={`${character.village} · Village Command`}
            title="Town Hall"
            description="Lead the village. Claim today’s rewards, defend its borders, and shape its next upgrade."
            onBack={onBack}
            metrics={[
                { label: "Village level", value: villageLevel },
                { label: "Seated Kage", value: waitingForKage && !seat.seatedKage ? "Checking…" : displayedKage },
                { label: "Honor seals", value: (character.honorSeals ?? 0).toLocaleString(), tone: "good" },
            ]}
        />
        <nav className="town-tabs" aria-label="Town Hall sections">{TOWN_TABS.map(({ id, label, caption, icon }) => <button key={id} type="button" className={tab === id ? "active" : ""} aria-pressed={tab === id} onClick={() => setTab(id)}><GameArtIcon kind={icon as GameArtIconKind} className="town-tab-icon" size={25} /><span><strong>{label}</strong><small>{caption}</small></span></button>)}</nav>
        {tab === "war" && <><TownHallWarDisplay key={character.village} village={character.village} sectorMapOpen={sectorMapOpen} sectorMapStatus={sectorMapStatus} setScreen={setScreen} onDefend={() => setTab("guard")} /><VillageCampaignPanel character={character} sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter} /><WarPreparationPanel playerName={character.name} village={character.village} isKage={isSeatedKage} /></>}
        {tab === "status" && <div className="town-command">
            {supplyCall && <section className="summary-box town-supply-call" data-tone={supplyCall.tone} role="status"><div className="town-supply-call-copy"><p className="act-label">Village supply</p><h3>{supplyCall.headline}</h3><p>{supplyCall.body}</p></div><button type="button" className="town-supply-call-action" onClick={() => setScreen(supplyCall.screen)}>{supplyCall.actionLabel}</button></section>}
            {/* War operations live on the War tab only. Command opens with the village
                itself: its overview, then what is ready to do today. */}
            <div className="town-hall-grid">
                <section className="summary-box town-hall-panel town-overview">
                    <div className="town-council-view">
                        <h3><GameLettering text="Village overview" /></h3>
                        <div className="town-leader-row" data-npc={displayedKageIsNpc}><LeaderPortrait image={displayedKageImage} pending={waitingForKage} name={displayedKage} fallback={displayedKage.charAt(0).toUpperCase()} fallbackImage={kageSeatVacant ? KAGE_SEAT_VACANT_ART : undefined} /><div><small>Village leadership</small><strong>{displayedKage}</strong><p>{guardList.length.toLocaleString()} {guardList.length === 1 ? "guard" : "guards"} on duty · {state.contributionPoints.toLocaleString()} contribution points</p></div></div>{kageSeatVacant && <p className="hint town-seat-vacant">The seat stands empty. Claim it at the Shinobi Council Hall. <button type="button" className="town-seat-claim" onClick={() => setScreen("shinobiCouncil")}>Open the Council Hall</button></p>}
                    </div>
                    <div className="town-bonus-record">
                        <h4>Active village bonuses</h4>
                        <dl className="village-buff-list">
                            <div><dt><GameArtIcon kind={VILLAGE_UPGRADE_ART.training} size={23} /> Training</dt><dd>{signedPercent(getTrainingXpBonus(character), "+")}</dd></div>
                            <div><dt><GameArtIcon kind={VILLAGE_UPGRADE_ART.jutsuTraining} size={23} /> Jutsu</dt><dd>{signedPercent(getJutsuTrainingSpeedBonus(character), "+")}</dd></div>
                            <div><dt><GameArtIcon kind={VILLAGE_UPGRADE_ART.shop} size={23} /> Shop</dt><dd>{signedPercent(getShopDiscountPercent(character), "−")}</dd></div>
                            <div><dt><GameArtIcon kind={VILLAGE_UPGRADE_ART.townDefense} size={23} /> Guard</dt><dd>{signedPercent(getTownDefenseGuardBonus(character), "+")}</dd></div>
                            <div><dt><GameArtIcon kind={VILLAGE_UPGRADE_ART.petYard} size={23} /> Pet XP</dt><dd>{signedPercent(getPetXpBonus(character), "+")}</dd></div>
                            <div><dt><GameArtIcon kind={VILLAGE_UPGRADE_ART.bank} size={23} /> Bank</dt><dd>{signedPercent(getBankInterestPercent(character), "+")}</dd></div>
                            <div><dt><GameArtIcon kind={VILLAGE_UPGRADE_ART.missionHall} size={23} /> Missions</dt><dd>{signedPercent(getMissionRewardBonus(character), "+")}</dd></div>
                            <div><dt><GameArtIcon kind={VILLAGE_UPGRADE_ART.hospital} size={23} /> Hospital</dt><dd>{signedPercent(getHospitalDiscountPercent(character), "−")}</dd></div>
                        </dl>
                    </div>
                </section>
            </div>
            <section className="town-action-center"><div className="town-section-heading"><p className="act-label">Ready now</p><h3><GameLettering text="Village priorities" /></h3></div><div className="town-priority-grid">
                <article className="town-priority-card" data-state={agendaClaimed ? "done" : agendaComplete ? "ready" : "progress"}><div><span>Daily Agenda</span><strong>{agendaClaimed ? "Claimed" : agendaComplete ? "Rewards ready" : `${agenda.tasks.filter(task => agendaProgress(task) >= task.target).length}/${agenda.tasks.length} goals`}</strong></div><div className="town-task-list">{agenda.tasks.map(task => <span key={task.id}>{agendaLabel(task)}<b>{Math.min(agendaProgress(task), task.target).toLocaleString()} / {task.target.toLocaleString()}</b></span>)}</div><button disabled={!agendaComplete || agendaClaimed} onClick={claimVillageAgenda}>{agendaClaimed ? "Claimed today" : agendaComplete ? "Claim rewards" : "In progress"}</button></article>
                <article className="town-priority-card" data-state={mapControlClaimed ? "done" : heldSectorCount ? "ready" : "locked"}><div><span>Map Control</span><strong>{heldSectorCount} sector{heldSectorCount === 1 ? "" : "s"}</strong></div><p>+{mapControlRyo.toLocaleString()} ryo · {mapControlIsVanguard ? `+${mapControlHonor} Honor Seals` : `+${mapControlFateShards} Fate Shard${mapControlFateShards === 1 ? "" : "s"}`} · +{mapControlBone} Bone Charm{mapControlBone === 1 ? "" : "s"}</p><button disabled={!heldSectorCount || mapControlClaimed} onClick={claimMapControlRewards}>{mapControlClaimed ? "Claimed today" : heldSectorCount ? "Claim territory yield" : "No controlled sectors"}</button></article>
                <article className="town-priority-card" data-state={character.guardQueued ? "ready" : "progress"}><div><span>Village Guard</span><strong>{character.guardQueued ? "On duty" : `${guardList.length} active`}</strong></div><p>Town defense bonus +{getTownDefenseGuardBonus(character).toFixed(2)}% while queued.</p><button onClick={() => setTab("guard")}>{character.guardQueued ? "Review guard post" : "Open guard post"}</button></article>
            </div></section>
            <div className="town-secondary-grid"><section className={seat.kageSystemUnlocked ? "summary-box kage-unlock-panel unlocked" : "summary-box kage-unlock-panel"}><h3>{seat.kageSystemUnlocked ? "Kage system open" : "Kage system sealed"}</h3><p>{seat.kageSystemUnlocked ? "Leadership, upgrades, war access, and policy control are active." : "Defeat the village’s level 100 Kage story encounter to unlock civic leadership."}</p>{seat.firstLiberator && <p><strong>First Liberator:</strong> {seat.firstLiberator}</p>}</section><section className="summary-box town-notice-board"><h3>Village notices</h3>{memberLoaded ? state.notices.map((notice, idx) => <p key={`${notice}-${idx}`}>• {notice}</p>) : <p className="hint" role="status">Reading the village record…</p>}</section></div>
            <section className="summary-box"><h3>War records</h3>{endedVillageWars.length === 0 ? <p className="hint">No village wars have ended yet.</p> : <div className="war-record-grid">{endedVillageWars.map((war, idx) => <div key={`${war.opponent}-${idx}`} className="war-record-card"><strong>{war.winner} vs {war.opponent}</strong><span>{war.finalScore}</span><small>{war.date} · MVP {war.topDefender}</small><small>{war.rewards}</small></div>)}</div>}</section>
        </div>}
        {tab === "upgrades" && <section className="summary-box town-upgrade-summary"><div className="town-section-heading"><p className="act-label">Development office</p><h3>Village Upgrades</h3></div><div className="town-upgrade-overview"><span><small>Authority</small><strong>{isSeatedKage ? "Kage access" : seat.seatedKage ?? "Seat unclaimed"}</strong></span><span><small>Development</small><strong>{totalUpgradeLevel} / {VILLAGE_UPGRADE_MAX_LEVEL * villageUpgradeDefinitions.length}</strong></span><span><small>Treasury funds</small><strong>{memberShown(`${(state.treasury?.honorSeals ?? 0).toLocaleString()} seals`)}</strong></span></div><p className="hint">Upgrades you can authorize now appear first. Future and completed projects follow.</p>
            <div className="town-upgrade-grid">
                <div className="town-upgrade-card hollow-gate-card" data-state={isSeatedKage && (state.treasury?.honorSeals ?? 0) >= HOLLOW_GATE_UNLOCK_COST ? "ready" : "locked"} style={{ order: isSeatedKage && (state.treasury?.honorSeals ?? 0) >= HOLLOW_GATE_UNLOCK_COST ? 0 : 1 }}>
                    <div className="town-upgrade-topline"><span className="town-upgrade-icon"><img src={HOLLOW_GATE_IMAGE} alt="Hollow Gate" /></span><div><strong>Hollow Gate</strong><p>{hollowGateOpen ? `Sealed Door Opened: ${hollowGateDaysLeft(state)}d left` : `Sealed Door: ${HOLLOW_GATE_UNLOCK_DAYS}-Day Unlock`}</p></div></div>
                    <p className="town-upgrade-desc">Spends village treasury Honor Seals to open the Hollow Gate dungeon from the World Map for {HOLLOW_GATE_UNLOCK_DAYS} days.</p>
                    <p className="town-upgrade-bonus">{hollowGateOpen ? <span style={{ color: "var(--green-300)" }}>Open until {new Date(hollowGateUntil).toLocaleDateString()} · re-break to add {HOLLOW_GATE_UNLOCK_DAYS} days.</span> : <>Cost: <strong>{HOLLOW_GATE_UNLOCK_COST.toLocaleString()} Honor Seals</strong> · {HOLLOW_GATE_UNLOCK_DAYS} days</>}</p>
                    <button disabled={townActionBusy !== null || !isSeatedKage || hollowGateSealsShort} onClick={purchaseHollowGateUnlock}>{townActionBusy === "hollow-gate" ? "Committing…" : !isSeatedKage ? "Kage only" : hollowGateSealsShort ? `Treasury needs ${HOLLOW_GATE_UNLOCK_COST.toLocaleString()} Honor Seals` : hollowGateOpen ? `Extend +${HOLLOW_GATE_UNLOCK_DAYS} days (${HOLLOW_GATE_UNLOCK_COST.toLocaleString()} Honor Seals)` : `Break the seal (${HOLLOW_GATE_UNLOCK_COST.toLocaleString()} Honor Seals)`}</button>
                </div>
                {villageUpgradeDefinitions.map((upgrade) => { const level = upgrades[upgrade.key]; const bonus = level * upgrade.perLevel; const cost = villageUpgradeCost(upgrade.key, level); const maxed = level >= VILLAGE_UPGRADE_MAX_LEVEL; const canAfford = (state.treasury?.honorSeals ?? 0) >= cost; const ready = isSeatedKage && canAfford && !maxed; return <div key={upgrade.key} className="town-upgrade-card" data-state={ready ? "ready" : maxed ? "done" : "locked"} style={{ order: ready ? 0 : maxed ? 2 : 1 }}><div className="town-upgrade-topline"><span className="town-upgrade-icon">{UPGRADE_IMAGES[upgrade.key] ? <img src={UPGRADE_IMAGES[upgrade.key]} alt="" /> : <GameArtIcon kind={VILLAGE_UPGRADE_ART[upgrade.key]} size={24} />}</span><div><strong>{upgrade.name}</strong><p>Level {level}/{VILLAGE_UPGRADE_MAX_LEVEL}</p></div></div><div className="town-upgrade-bar"><span style={{ width: `${level / VILLAGE_UPGRADE_MAX_LEVEL * 100}%` }} /></div><p className="town-upgrade-desc">{upgrade.description}</p><p className="town-upgrade-bonus">Current <strong>{bonus.toFixed(2)}{upgrade.unit}</strong></p><button disabled={townActionBusy !== null || !isSeatedKage || maxed || !canAfford} onClick={() => upgradeTownFeature(upgrade.key)}>{townActionBusy === upgrade.key ? "Upgrading…" : !isSeatedKage ? "Kage authorization required" : maxed ? "Complete" : canAfford ? `Upgrade · ${cost.toLocaleString()} seals` : `Need ${cost.toLocaleString()} seals`}</button></div>; })}
            </div>
            {warStructures && (
                <div className="town-war-structures" style={{ marginTop: "1.2rem" }}>
                    <h4><GameArtIcon kind="attack" size={18} /> Permanent War Structures</h4>
                    <p className="hint">Permanent projects spend treasury seals and add daily WR upkeep. Unfunded structures go dormant. Individual-war preparations are in the War tab and Sector Map.</p>
                    <div className="town-upgrade-grid">
                        {PERMANENT_WAR_STRUCTURES.map((s) => {
                            const level = warStructures![s.key] ?? 0;
                            const maxed = level >= 10;
                            const upkeepNow = warStructureUpkeepWr(level);
                            const upkeepNext = warStructureUpkeepWr(level + 1);
                            return (
                                <div key={s.key} className="town-upgrade-card" data-state={isSeatedKage && !maxed ? "ready" : maxed ? "done" : "locked"} style={{ order: isSeatedKage && !maxed ? 0 : maxed ? 2 : 1 }}>
                                    <div className="town-upgrade-topline"><span className="town-upgrade-icon">{STRUCTURE_IMAGES[s.key] ? <img src={STRUCTURE_IMAGES[s.key]} alt="" /> : <GameArtIcon kind="townHall" size={18} />}</span><div><strong>{s.name}</strong><p>Level {level}/10</p></div></div>
                                    <div className="town-upgrade-bar"><span style={{ width: `${(level / 10) * 100}%` }} /></div>
                                    <p className="town-upgrade-desc">{s.desc}</p>
                                    <p className="town-upgrade-bonus">Daily upkeep: <strong>{upkeepNow} WR/day</strong>{!maxed && <> · at L{level + 1}: <strong>{upkeepNext} WR/day</strong></>}</p>
                                    <button disabled={!isSeatedKage || warStructBusy === s.key || maxed} onClick={() => upgradeWarStruct(s.key)}>{!isSeatedKage ? "Kage only" : maxed ? "Max level" : warStructBusy === s.key ? "…" : "Upgrade (treasury Honor Seals)"}</button>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </section>}
        {tab === "treasury" && <section className="summary-box"><h3><GameArtIcon kind="bank" size={18} /> Village Treasury</h3><p className="hint">Honor Seals are the village war and boost reserve for Kage spending.</p><div className="treasury-grid"><p><strong>Ryo:</strong> {memberShown(state.treasury.ryo.toLocaleString())}</p><p><strong>Honor Seals:</strong> {memberShown(state.treasury.honorSeals.toLocaleString())}</p><p><strong>Fate Shards:</strong> {memberShown(state.treasury.fateShards)}</p><p><strong>Bone Charms:</strong> {memberShown(state.treasury.boneCharms)}</p><p><strong>Aura Stones:</strong> {memberShown(state.treasury.auraStones)}</p><p><strong>Mythic Seals:</strong> {memberShown(state.treasury.mythicSeals)}</p>{storesOpen && <><p className="town-store-row"><strong>Provisions:</strong> {storesLoaded ? `${storesView.provisions.toLocaleString()} rations` : "—"}</p><p className="town-store-row"><strong>Materials:</strong> {storesLoaded ? `${storesView.materialPoints.toLocaleString()} materials` : "—"}</p></>}<p><strong>Village Contribution:</strong> {memberShown(`${state.contributionPoints} points`)}</p></div><CacheTurnInButton character={character} cache="warResources" onVersionedCharacter={onVersionedCharacter} />{storesOpen && <>{!storesLoaded && <p className="hint" role="status">{storesFetch === "error" ? "The stores could not be read. Try again in a moment." : "Fetching the stores…"}</p>}{storesAuthorityLine && <p className="hint town-store-authority">{storesAuthorityLine}</p>}<p className="hint">Provisions feed sector wars, mercenary bands and fed garrisons, and 5% of them spoil nightly. Materials become War Resources at the Supply Depot ({DEPOT_CONVERSION_POINTS_PER_WR} materials = 1 War Resource) and pay for level 6+ structures.</p><p className="hint"><GameArtIcon kind="rations" size={16} /> Donated <b>ration packs</b> stock Provisions and <b>hunt materials / relics</b> stock Materials (up to {DAILY_RATION_DONATION_CAP} rations and {DAILY_CRAFT_POINT_DONATION_CAP.toLocaleString()} materials per player per day). Cook rations at the Noodle Den.</p><p className="hint">{villageDonateCapLine} Resets at midnight UTC.</p></>}<label htmlFor="village-ryo">Donate Ryo <small>(max {TREASURY_DONATE_MAX_RYO.toLocaleString()} per donation)</small></label><input id="village-ryo" type="number" min={1} max={TREASURY_DONATE_MAX_RYO} value={donation} onChange={(e) => setDonation(Math.min(TREASURY_DONATE_MAX_RYO, Math.max(0, Number(e.target.value))))} /><div className="menu"><button onClick={donateVillageRyo} disabled={donateBusy}>Donate ryo</button></div><label htmlFor="village-seals">Donate Honor Seals or Bone Charms</label><input id="village-seals" type="number" min={1} max={VILLAGE_SPECIAL_DONATE_MAX} value={specialDonation} onChange={(e) => setSpecialDonation(Math.min(VILLAGE_SPECIAL_DONATE_MAX, Math.max(0, Number(e.target.value))))} /><div className="menu">{(Object.keys(VILLAGE_SPECIAL_CURRENCY_LABELS) as VillageSpecialDonation[]).map((key) => <button key={key} onClick={() => donateVillageSpecial(key)} disabled={donateBusy}>Donate {specialCount.toLocaleString()} {VILLAGE_SPECIAL_CURRENCY_LABELS[key][specialCount === 1 ? "one" : "many"]}</button>)}</div><p className="hint town-donate-split">A charm counts as {VILLAGE_DONATION_RYO_VALUE.boneCharms} ryo and a seal as {VILLAGE_DONATION_RYO_VALUE.honorSeals} toward Merit, up to {VILLAGE_RARE_MERIT_DAILY_RYO.toLocaleString()} a day. You have used {villageRareMeritUsedToday(character).toLocaleString()}. Fate Shards, Aura Stones and gear go to your clan.</p><label htmlFor="village-supply">Donate Supplies</label><select id="village-supply" value={villageDonateItemId} onChange={(e) => setVillageDonateItemId(e.target.value)}><option value="">Choose item</option>{villageInventoryStacks.map(stack => <option key={stack.itemId} value={stack.itemId}>{stack.name} x{stack.count}</option>)}</select>{villageDonateGate.ok !== true && <p className="hint town-donate-reason" id="village-donate-reason" role="status">{villageDonateGate.reason}. The cap resets at midnight UTC.</p>}<button type="button" onClick={donateVillageItem} disabled={!villageDonateItemId || !villageDonateGate.ok || donateBusy} aria-describedby={villageDonateGate.ok ? undefined : "village-donate-reason"}>{villageDonateLabel}</button>{storesOpen && <><h4>Supply log</h4><p className="hint">{storesLedgerScopeLine(character.village)}</p>{storesFetch === "error" ? <p className="hint" role="status">The stores ledger could not be read. Try again in a moment.</p> : storesFetch === "loading" ? <p className="hint" role="status">Reading the supply log…</p> : storesLedgerView.length === 0 ? <p className="hint town-stores-log-empty">{storesLedgerEmptyLine(storesView)}</p> : <ul className="town-stores-log">{storesLedgerView.map((row) => <li key={row.key} data-kind={row.kind}><span className="town-stores-log-icon" aria-hidden="true"><GameArtIcon kind={row.icon as GameArtIconKind} size={16} /></span><span>{row.text}</span></li>)}</ul>}</>}<h4>Treasury Items</h4>{!memberLoaded ? <p className="hint" role="status">Reading the village record…</p> : villageTreasuryItems.length === 0 ? <p className="hint">No donated items yet.</p> : <div className="treasury-grid">{villageTreasuryItems.map(stack => <p key={stack.itemId}><strong>{itemDisplayName(stack.itemId, allVillageItems)}:</strong> x{stack.count}</p>)}</div>}{isSeatedKage && <section className="summary-box"><h3>Kage Gift Village Treasury</h3><p className="hint">The seated Kage can gift donated resources or items to village players. A {TREASURY_GIFT_TAX_LABEL} transit levy is burned on everything except Honor Seals, which move in full. Mythic Seals cannot be gifted and stay in the treasury.</p><label htmlFor="village-recipient">Recipient</label><select id="village-recipient" value={villageSendPlayer} onChange={(e) => setVillageSendPlayer(e.target.value)}><option value="">Choose village player</option>{villagePlayers.map(name => <option key={name} value={name}>{name}</option>)}</select><label htmlFor="village-resource">Resource</label><select id="village-resource" value={villageSendCurrency} onChange={(e) => { const next = e.target.value as VillageTreasuryCurrencyKey; setVillageSendCurrency(next); setVillageSendAmount((prev) => Math.max(prev, TREASURY_GIFT_MIN_AMOUNT[next] ?? 1)); }}><option value="ryo">Ryo</option><option value="honorSeals">Honor Seals</option><option value="fateShards">Fate Shards</option><option value="boneCharms">Bone Charms</option><option value="auraStones">Aura Stones</option></select><input aria-label="Amount to send" type="number" min={TREASURY_GIFT_MIN_AMOUNT[villageSendCurrency] ?? 1} value={villageSendAmount} onChange={(e) => setVillageSendAmount(Number(e.target.value))} /><div className="menu"><button onClick={sendVillageCurrency} disabled={!memberLoaded}>Gift resource</button></div><label htmlFor="village-item">Item</label><select id="village-item" value={villageSendItemId} onChange={(e) => setVillageSendItemId(e.target.value)}><option value="">Choose treasury item</option>{villageTreasuryItems.map(stack => <option key={stack.itemId} value={stack.itemId}>{itemDisplayName(stack.itemId, allVillageItems)} x{stack.count}</option>)}</select><button onClick={sendVillageItem} disabled={!memberLoaded || !villageSendItemId}>Gift donated item</button></section>}</section>}
        {tab === "guard" && <section className="summary-box"><VillageCampaignPanel character={character} sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter} defenseOnly /><h3>Village Guard Queue</h3><p className="hint">Queue to apply your Town Defense bonus against all combat styles.</p><p>Defense bonus <strong>+{getTownDefenseGuardBonus(character).toFixed(2)}%</strong></p><button className={character.guardQueued ? "danger-button" : ""} onClick={toggleTownGuard} disabled={guardBusy}>{guardBusy ? "Updating…" : character.guardQueued ? "Leave guard queue" : "Queue as Village Guard"}</button><h4>Active Defenders</h4>{guardList.length === 0 ? <p className="hint">No active guards.</p> : <div className="clan-guard-list">{guardList.map(g => <div key={g.name} className="clan-guard-row"><span><GameArtIcon kind="roleDefender" size={18} /> <strong>{g.name}</strong></span><span className="clan-guard-lvl">Lv. {g.level}{g.defenseBonusPercent ? ` · DEF +${g.defenseBonusPercent.toFixed(1)}%` : ""}</span></div>)}</div>}</section>}
        {tab === "notices" && <section className="summary-box town-notice-board"><h3>Village Orders</h3><p className="hint">Kage, Anbu, and Elders can post and pin orders for {character.village}.</p>{!canPostVillageOrder && <p className="hint town-orders-locked" role="status">Orders are read-only. Only the seated Kage, Anbu, and current village Elders can post.</p>}{canPostVillageOrder && <div className="summary-box"><div className="treasury-grid"><div><label htmlFor="village-type">Type</label><select id="village-type" value={villageNoticeType} onChange={(event) => setVillageNoticeType(event.target.value as NoticePostType)}><option value="order">Leadership Order</option><option value="raid">Raid Target</option><option value="guard">Guard Request</option><option value="medic">Medic Request</option><option value="trade">Trade / Supply</option><option value="general">General</option></select></div><div><label htmlFor="village-sector">Sector</label><input id="village-sector" type="number" min={1} max={MAX_WILD_SECTOR} value={villageNoticeSector} onChange={(event) => setVillageNoticeSector(event.target.value)} placeholder="Optional" /></div></div><label htmlFor="village-title">Title</label><input id="village-title" value={villageNoticeTitle} maxLength={70} onChange={(event) => setVillageNoticeTitle(event.target.value)} placeholder="Defend Sector 18" /><label htmlFor="village-message">Message</label><textarea id="village-message" value={villageNoticeBody} maxLength={500} onChange={(event) => setVillageNoticeBody(event.target.value)} placeholder="Issue the order…" /><button onClick={postVillageNotice} disabled={villageOrderBusy || !villageNoticeTitle.trim() || !villageNoticeBody.trim()}>{villageOrderBusy ? "Saving…" : "Post order"}</button></div>}<div className="notice-board-list">{state.noticePosts.length === 0 ? <p className="hint">No active orders.</p> : state.noticePosts.map(notice => { const canEditNotice = canManageVillageNotice(notice.author); return <div key={notice.id} className={`notice-post ${notice.pinned ? "pinned" : ""}`}><div className="notice-post-head"><span>{notice.pinned ? "Pinned " : ""}{noticeTypeLabel(notice.type)}</span><small>{new Date(notice.createdAt).toLocaleString()} · {notice.author} · {notice.authorRole}</small></div><strong>{notice.title}</strong><p>{notice.body}</p>{notice.sector && <small>Sector {notice.sector}</small>}{canEditNotice && <div className="menu"><button disabled={villageOrderBusy} onClick={() => toggleVillageNoticePin(notice.id)}>{notice.pinned ? "Unpin" : "Pin"}</button><button disabled={villageOrderBusy} className="danger-button" onClick={() => removeVillageNotice(notice.id)}>Delete</button></div>}</div>; })}</div></section>}
        {tab === "mercenaries" && <section className="summary-box"><VillageWarMercPanel character={character} /><h3><GameArtIcon kind="attack" size={18} /> War Mercenaries</h3><p className="hint">View sector-war mercenary bands here or on the Sector Map. Hiring uses the village’s War Resources. When an enemy attacks a Combat sector, the Kage and Elders can hire up to 3 bands to defend it. Five-day village campaigns earn War Points through player battles and capped support operations; mercenary bands do not score campaign points.</p>{primaryVillageWar && hiredMercTiers.length > 0 && <p className="hint">Bands you hired with Honor Seals in the war against {activeWarEnemyVillage}: <strong>{hiredMercTiers.map(mercTierName).join(", ")}</strong>.</p>}<div className="town-war-actions"><button onClick={() => setScreen("villageWarMap")} disabled={!sectorMapOpen} title={!sectorMapOpen ? sectorMapStatus : undefined}><GameArtIcon kind="worldMap" size={18} /> Open the Sector Map</button></div></section>}
        {tab === "politics" && <>
            <section className="summary-box town-council-panel">
                <div className="town-council-heading">
                    <div><p className="act-label">Council chamber</p><h3>Village Elder Council</h3><p className="hint">First Elder: appointed by the Kage. Second Elder: most PvP wins. Third Elder: most PvE wins. All seats reset every 30 days; earned seats use wins from the completed term. Each player holds one Elder seat. Wins count when their rewards are confirmed by the server. AI elders grant no focus or bonus.</p></div>
                    <span className="town-focus-summary" data-active={Boolean(selectedElderFocus)}>{selectedElderFocus ? `${selectedElderFocus[0].toUpperCase()}${selectedElderFocus.slice(1)} focus` : "No focus selected"}</span>
                </div>
                {elderTerm && <p className="hint town-elder-term">Next reselection: <strong>{new Date(elderTerm.nextSelectionAt).toLocaleString()}</strong>. The Kage must reappoint the First Elder. Your current term: {elderProgress.pvp.toLocaleString()} PvP wins · {elderProgress.pve.toLocaleString()} PvE wins. Ties use player name; if one player leads both, the next eligible PvE player takes the Third Elder seat.</p>}
                <div className="town-leader-row town-kage-card" data-npc={displayedKageIsNpc}><LeaderPortrait image={displayedKageImage} pending={waitingForKage} name={displayedKage} fallback={displayedKage.charAt(0).toUpperCase()} fallbackImage={kageSeatVacant ? KAGE_SEAT_VACANT_ART : undefined} /><p><small>Presiding seat</small><strong>{displayedKage}</strong>{kageActivity && <><br /><small>{kageActivity.lastActive}</small></>}{kageActivity?.warning && <><br /><small className="town-kage-warning"><GameArtIcon kind="warning" size={14} /> {kageActivity.warning}</small></>}</p></div>
                {kageSeatVacant && <p className="hint town-seat-vacant">The seat stands empty. Claim it at the Shinobi Council Hall. <button type="button" className="town-seat-claim" onClick={() => setScreen("shinobiCouncil")}>Open the Council Hall</button></p>}
                <div className="elder-seat-grid">{ELDER_FOCUS_OPTIONS.map((option, index) => {
                    const appointee = elderSeats[index];
                    const available = elderSeatsReady && Boolean(appointee);
                    const active = available && selectedElderFocus === option.key;
                    const busy = elderFocusBusy === option.key;
                    const elderName = appointee || leadership.elders[index] || option.role;
                    const selectionRule = ["First Elder · Kage-appointed", "Second Elder · PvP wins", "Third Elder · PvE wins"][index];
                    const civicRole = appointee ? (index === 0 ? "Appointed Elder" : "Elected Elder") : "AI Elder";
                    return <article key={option.key} className={`elder-card${active ? " elder-card-active" : ""}`} data-focus={option.key} data-active={active}>
                        <span className="town-elder-state">{!elderSeatsReady ? "Checking seat…" : !available ? "AI elder · No focus" : active ? "Selected focus" : "Player elder · Focus available"}</span>
                        <div className="town-elder-portrait" data-npc={!appointee}><LeaderPortrait image={appointee ? getLeaderImage(appointee, "") : leadershipImages.elders?.[index]} name={elderName} fallback="?" /></div>
                        <small>{selectionRule}</small>
                        {index > 0 && <small>{appointee ? `${elderTerm?.winningScores[index - 1] ?? 0} wins last term` : "Awaiting the next 30-day election"}</small>}
                        <span className="town-elder-role">{civicRole} · {option.role}</span>
                        <strong className="town-elder-name">{elderName}</strong>
                        <p className="town-elder-brief">{option.brief}</p>
                        <small className="town-elder-bonus">{available ? option.bonus : "0 bonus · No focus"}</small>
                        {!available
                            ? <div className="town-elder-locked" role="status">{elderSeatsReady ? "Requires a player elder" : "Checking appointments…"}</div>
                            : active
                            ? <div className="town-elder-selected" role="status"><GameArtIcon kind="crown" size={18} /> Current focus</div>
                            : <button type="button" disabled={elderFocusBusy !== null || elderAppointmentBusy !== null} onClick={() => supportVillageFocus(option.role, option.key)}>{busy ? "Selecting…" : "Select focus"}</button>}
                        {isSeatedKage && index === 0 && <div className="town-elder-appointment">
                            <label htmlFor={`elder-appointee-${option.key}`}>Appoint {option.role.replace("doctrine", "elder")}</label>
                            <select id={`elder-appointee-${option.key}`} value={elderAppointmentInputs[index]} disabled={!elderSeatsReady || elderAppointmentBusy !== null} onChange={event => setElderAppointmentInputs(inputs => inputs.map((value, seat) => seat === index ? event.target.value : value))}>
                                <option value="">Choose village player</option>
                                {villagePlayers.filter(name => name.toLowerCase() !== character.name.toLowerCase() && !elderSeats.some((held, seat) => seat !== index && held.toLowerCase() === name.toLowerCase())).map(name => <option key={name} value={name}>{name}</option>)}
                            </select>
                            <div className="menu">
                                <button type="button" disabled={!elderSeatsReady || !elderAppointmentInputs[index] || elderAppointmentBusy !== null || elderFocusBusy !== null} onClick={() => void manageElderSeat(option.key, "appoint", index)}>{elderAppointmentBusy === option.key ? "Updating…" : "Appoint"}</button>
                                <button type="button" disabled={!available || elderAppointmentBusy !== null || elderFocusBusy !== null} onClick={() => void manageElderSeat(option.key, "clear", index)}>Clear seat</button>
                            </div>
                        </div>}
                    </article>;
                })}</div>
            </section>
            <section className="summary-box"><h3>Anbu Black Ops</h3><p className="hint">Seats 1–3 are Kage-appointed; 4–10 rank by monthly PvP kills ({currentHushMonth}), with at least 1 kill required. All occupied seats grant Anbu field authority. The Kage and the Elders cannot also serve.</p><datalist id="hush-player-options">{anbuCandidates.map(name => <option key={name} value={name} />)}</datalist>{isSeatedKage && <div className="treasury-grid">{[0, 1, 2].map(index => <div key={index}><label htmlFor={`hush-seat-${index}`}>Seat {index + 1}</label><input id={`hush-seat-${index}`} list="hush-player-options" value={hushAppointmentInputs[index] ?? ""} onChange={(event) => updateHushAppointmentInput(index, event.target.value)} placeholder="Choose player" /><div className="menu"><button disabled={hushBusy} onClick={() => void manageHushSeat(index, "appoint")}>Appoint</button><button className="danger-button" disabled={hushBusy} onClick={() => void manageHushSeat(index, "clear")}>Clear</button></div></div>)}</div>}<div className="contrib-rank-grid">{hushSlots.map((slot, idx) => <div key={`hush-${idx}-${slot || "empty"}`} className="clan-guard-row"><span>#{idx + 1} <strong>{slot || "Open seat"}</strong></span><span>{slot ? `${idx < 3 ? "Appointed" : "Earned"} · ${idx < 3 ? "Kage selection" : "Monthly PvP"}` : "Vacant"}</span></div>)}</div><h4>Field authority</h4><div className="contrib-rank-grid"><div className="clan-guard-row"><span>Recon sectors</span><span>Reveal defenses</span></div><div className="clan-guard-row"><span>Guard sectors</span><span>Village-wide access</span></div><div className="clan-guard-row"><span>Support raids</span><span>Clan pressure</span></div></div></section>
            <section className="summary-box"><h3>Kage Challenge</h3><p className="hint">Each player has a separate 24-hour response clock. Only the player who owes acceptance loses time, and only while both players are online. There is no calendar deadline. The seat gate is <strong>Village Merit</strong>, a personal record separate from the village contribution total. Donations earn 1 merit per 1,000 ryo of value, up to 25 a donation: ration packs and supply bundles count 500 ryo each, the materials the Village Stores take (hunt materials, spare relics, outgrown upgrade gear) their shop sale value, and other items nothing.</p><div className="contrib-rank-grid">{kageEligibility(character, kageNow).map(req => <div key={req.label} className="clan-guard-row"><span><GameArtIcon kind={req.ok ? "crown" : "key"} size={14} /> {req.label}</span><span>{req.detail ?? ""}</span></div>)}</div>{kageChallenge ? <div className={`notice-post ${kageChallenge.status === "accepted" ? "pinned" : ""}`}><div className="notice-post-head"><span>{kageChallenge.status.toUpperCase()}</span><small>{new Date(kageChallenge.createdAt).toLocaleString()}</small></div><strong>{kageChallenge.challenger} vs {serverKage?.seatedKage}</strong><p>Kage response <strong>{formatObligation(kageChallenge.obligationRemainingMs)}</strong> · Challenger response <strong>{formatObligation(kageChallenge.challengerRemainingMs ?? 86_400_000)}</strong></p>
                {kageChallenge.status === "accepted" ? <p className="hint">Both players accepted. The official duel decides the seat; normal combat turn timers now apply.</p> : <>
                    <p className="hint">{kageChallenge.kageAcceptedAt === undefined ? "Waiting for the Kage to accept." : "The Kage accepted. Waiting for the challenger to accept the official duel."} {kageChallenge.clockRunning ? "Both players are online; the response clock is running." : kageChallenge.clockPauseReason === "kage-unavailable" ? "Response clocks are paused while the Kage is busy in combat or traveling." : "Response clocks are paused until both players are online."}</p>
                    <p className="hint">If the Kage's clock reaches zero, the challenger takes the seat. If the challenger's clock reaches zero, the Kage keeps the seat and the challenge stake is forfeited.</p>
                    {isSeatedKage && <button disabled={kageChallengeBusy} onClick={() => void sendKageDuel()}>{kageChallengeBusy ? "Sending…" : kageChallenge.kageAcceptedAt === undefined ? "Accept challenge & send duel" : "Resend official duel"}</button>}
                    {isKageChallenger && kageChallenge.kageAcceptedAt !== undefined && <button disabled={kageChallengeBusy} onClick={() => void reopenKageInvitation()}>Reopen official duel invitation</button>}
                </>}</div> : <><button onClick={() => void declareChallenge()} disabled={!serverKage?.kageSystemUnlocked || isSeatedKage}>Declare challenge · {KAGE_CHALLENGE_RYO_COST.toLocaleString()} ryo</button><p className="hint">{isSeatedKage ? "You hold the Kage seat." : "No active challenge."}</p></>}</section>
        </>}
    </div>;
}

// Shop family (shop, card packs, grand marketplace) moved to ./components/Shop.
