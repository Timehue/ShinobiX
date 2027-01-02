import { GameLettering } from "../components/GameLettering";
/* eslint-disable react-hooks/exhaustive-deps, react-hooks/set-state-in-effect, react-hooks/purity */
import { displayPlayerName } from "../../../shared/player-name";
import { beastBoostOf, boostedBuildingLevel } from "../../../shared/beast-seal";
import { Suspense, useMemo, useState, useEffect, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { lazyWithRetry } from "../lib/lazyWithRetry";
import { playerLensDiscipline } from "../lib/player-lens-discipline";
import "../styles/index/29-clan-exchange-storefront.css";

// Mirrors TREASURY_GIFT_TAX_PCT in api/_treasury-gift-tax.ts and the ryo cap in
// api/clan/treasury/donate.ts. Display only — the server is authoritative — but
// both numbers must be shown, or the levy and the cap surface as failures.
const CLAN_GIFT_TAX_LABEL = "10%";
const CLAN_DONATE_MAX_RYO = 200_000;
// Mirrors TREASURY_GIFT_MIN_AMOUNT in api/_treasury-gift-tax.ts: a single Fate
// Shard, Bone Charm or Aura Stone would pass the levy untaxed, so the server
// refuses it. Checked here first so the leader sees why before sending.
// Mythic Seals keep their row for the parity test but are not offered: the
// server refuses every Mythic Seal gift (I-8).
const CLAN_GIFT_MIN_AMOUNT: Record<ClanTreasuryCurrencyKey, number> = { ryo: 1, fateShards: 2, boneCharms: 2, auraStones: 2, mythicSeals: 1 };
// Player-facing names for the non-ryo treasury currencies (matching the
// Treasury tab), so a refusal never shows a save-field key.
const CLAN_SPECIAL_CURRENCY_LABELS: Record<Exclude<ClanTreasuryCurrencyKey, "ryo">, string> = {
    fateShards: "Fate Shards", boneCharms: "Bone Charms", auraStones: "Aura Stones", mythicSeals: "Mythic Seals",
};
import { CLAN_ROLE_COLOR, CLAN_UPGRADE_MAX_LEVEL, clanMissionDefinitions } from "../constants/clan";
import type { ClanDonationCurrency } from "../../../shared/treasury-donation-split";
import { isVillageSupplyGood } from "../../../shared/gathering-materials";
import { GameArtIcon, type GameArtIconKind } from "../components/GameArtIcon";
const CLAN_ROLE_ART: Record<string, GameArtIconKind> = {
    Founder: "clanHall", Leader: "crown", Officer: "vanguard", "Elite Member": "fateShard", Member: "roleDefender", Recruit: "missionHall",
};
import { CLAN_UPGRADE_DEFS, clanUpgradeCost, isClanUpgradeMaxed } from "../lib/clan-upgrades";
import { MAX_WILD_SECTOR } from "../../../shared/sector-geo";
import { COAST_MIN_LEVEL } from "../../../shared/world-maps";
import type { BeginWalletReceipt, Character, VersionedCharacterCommit } from "../types/character";
import { ClanImageMark } from "../components/Marks";
import type { CurrencyGift, ItemGift } from "../lib/treasury-gifts";
import { useTreasuryGifts } from "../lib/use-treasury-gifts";
import { gameConfirm } from "../components/GameAlert";
import type { ClanJoinRequest, ClanMemberEntry, ClanRole, ClanTreasury, ClanTreasuryCurrencyKey, ClanUpgradeKey, EnhancedClanData, NoticePostType } from "../types/clan";
import { ClanSealPool } from "../screens/ClanSealPool";
import { ClanRankings } from "./ClanRankings";
import { ClanChat } from "./ClanChat";
import { useCapabilityViewAvailability } from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed } from "../lib/live-capability-admission";
import type { BattleHistoryEntry } from "../types/character";
import type { GameItem, SavedBloodline } from "../types/combat";
import { buildHostLoadout } from "../lib/host-loadout";
import { TERRITORY_CAPTURE_SCROLLS, TERRITORY_CONTROL_SCROLL_ID } from "../constants/game";
import type { Screen } from "../types/core";
import { serverNow } from "../lib/server-clock";
import { clanMissionProgress, clanMonthlyRoster, clanWeekKey } from "../lib/clan-math";
import {
    CLAN_WAR_RATIONS_PER_DAY, clanRationCreditLine, clanRationDonateBlock, clanRationDonateLabel,
    clanRationDonationCapLine, clanRationDonationCount, clanRationsHeldLabel,
} from "../lib/clan-stores";
import { RATION_ITEM_ID, storesDonationBucket, storesDonationGate } from "../lib/village-stores";
import { CLAN_DOCTRINES, doctrineName, type ClanDoctrine } from "../lib/clan-doctrines";
import { DoctrineCrest } from "../components/DoctrineCrest";
import { ClanHallTierArt } from "../components/ClanHallTierArt";
import { ClanUpgradeIcon } from "../components/ClanUpgradeIcon";
import { ClanMissionIcon } from "../components/ClanMissionIcon";
import { fetchMentorView, assignStudent, claimMentor, releaseStudent, MENTOR_MILESTONE_LABEL, type MentorView } from "../lib/clan-mentor";
import { canManageClan, clanContribTotal, clanHallTierFor, clanRoleOf, clanXpMemberScale, clanXpNeeded, clanXpScaleTiers, cleanClanTreasury, enhanceClanData, CLAN_DONATION_XP_WEEKLY_CAP, CLAN_POINTS_WEEKLY_CAP, clanDonationXpThisWeek, clanPointsThisWeek } from "../lib/clan-math";
import { clanLore } from "../data/clan-lore";
import { hasPendingTreasuryDonation, postClanTreasuryDonation, postClanUpgradePurchase, postClanKick, postClanLeave, fetchClanMissionBoard, postClanMissionClaim, type ClanMissionBoard } from "../lib/player-api";
import { clampNumber, playerSlug } from "../lib/utils";
import { clanSlug, fetchClanDataDetailed, fetchVillageClans, postGuardQueue, syncClanMember, writeClanData, writeClanUpdate } from "../lib/clan-api";
import { cleanTreasuryItems, getAllItems, inventoryItemStacks, itemDisplayName } from "../lib/items";
import { ownsItem } from "../lib/inventory";
import { getTownDefenseGuardBonus } from "../lib/village-upgrades";
import { makeNoticePost, normalizeNoticePosts, noticeTypeLabel } from "../lib/clan-notices";
import { readImageFile } from "../lib/shared-images";
import { ClanWarsPanel } from "../components/ClanWarsPanel";
import {ClanCampaignHistory} from '../components/ClanCampaignHistory';
import {ClanOverview} from '../components/ClanOverview';
import type {CwChallenge} from '../lib/clan-war-api';
import { BackToVillageButton } from "../components/BackToVillageButton";
import { ClanExchange } from "../components/ClanExchange";
import { applyWarCrateGrants, claimServerWarCrates, territoryScrollCount, villageOwnedTerritories, villageTerritoryWarSupply } from "../lib/world-state";
import { warCrateServerAuthEnabled } from "../lib/war-crate-flag";
import { gameToast } from "../components/GameToast";
import { CacheTurnInButton } from "../features/hushInfiltration/CacheTurnInButton";
import { CLAN_VIEW_REQUEST_EVENT } from "../lib/use-notifications";
import { useActivitySectionRequests } from "../lib/use-activity-section";

import { coastPost, type Landing } from "./world-map/coast-service";
const CoastClan = lazyWithRetry(() => import("./world-map/CoastClan"));
// Load the battle renderer on entering the ready room, before accepting a run.
const ClanBoss = lazyWithRetry(() => import("./ClanBoss").then(module => ({ default: module.ClanBoss })));
function sameMember(a: string, b: string) {
    return !!a && !!b && playerSlug(a) === playerSlug(b);
}

export function ClanHall({ character, updateCharacter, beginWalletReceipt, onVersionedCharacter, creatorItems, setCreatorItems, savedBloodlines, setScreen, sharedImages, onRecordBattle,onLaunchClanWarBattle }: { character: Character; updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>; onVersionedCharacter: VersionedCharacterCommit; beginWalletReceipt: BeginWalletReceipt; creatorItems: GameItem[]; setCreatorItems: Dispatch<SetStateAction<GameItem[]>>; savedBloodlines: SavedBloodline[]; setScreen: (s: Screen) => void; sharedImages?: Record<string, string>; onRecordBattle?: (entry: BattleHistoryEntry) => void;onLaunchClanWarBattle?:(challenge:CwChallenge,warId:string)=>void }) {
    const towerHostLoadout = useMemo(() => buildHostLoadout(character, savedBloodlines, creatorItems), [character, savedBloodlines, creatorItems]);
    const lore = clanLore[character.village];
    const isInClan = !!character.clan;
    const [coastOpen, setCoastOpen] = useState(false);
    const [clanName, setClanName] = useState("");
    const [clanImage, setClanImage] = useState("");
    const [clanDoctrine, setClanDoctrine] = useState<ClanDoctrine>("warmonger");
    const [mentorView, setMentorView] = useState<MentorView | null>();
    const mentorRequest = useRef(0);
    const [mentorStudentInput, setMentorStudentInput] = useState("");
    const [recruitmentDraft, setRecruitmentDraft] = useState("");
    const [view, setView] = useState<"overview" | "exchange" | "roster" | "guard" | "treasury" | "boosts" | "upgrades" | "missions" | "wars" | "rankings" | "boss" | "territory" | "notices" | "hall" | "mentor" | "chat">(() => {
        try {
            const initial = sessionStorage.getItem("clan.initialView");
            // A one-shot hint from a notification (territory) or an activity
            // recommendation (the Boss ready room, the clan's goal board).
            return initial === "boss" || initial === "territory" || initial === "missions" || initial === "wars" || initial === "exchange" ? initial : "overview";
        } catch { return "overview"; }
    });
    const bossTabAvailability = useCapabilityViewAvailability("clanBoss");
    useActivitySectionRequests<"boss" | "missions">("clan.initialView", ["boss", "missions"], setView);
    // The clan ration burn rides the war-map campaign: api/_war-daily.ts returns
    // before the clan block when it is off, and the Noodle Den cook endpoint is
    // closed too. So the stores copy hides rather than advertising a door that
    // is shut — failing CLOSED, exactly as TownHall does for the same copy.
    const clanStoresOpen = capabilityAdmissionAllowed(useCapabilityViewAvailability("villageWar"));
    const bossTabEnabled = bossTabAvailability === "available";
    useEffect(() => {
        if (bossTabAvailability === "unavailable" && view === "boss") setView("overview");
    }, [bossTabAvailability, view]);
    // Register before paint so a mobile notification cannot be tapped in the
    // narrow frame between Clan Hall rendering and a passive effect attaching.
    useLayoutEffect(() => {
        // Consume only after the mount commits. React Strict Mode may invoke a
        // state initializer more than once; removing the value inside that
        // initializer made the committed render fall back to Exchange.
        try { sessionStorage.removeItem("clan.initialView"); } catch { /* initial tab already resolved */ }
        const openRequestedView = (event: Event) => {
            const requestedView = (event as CustomEvent<{ view?: string }>).detail?.view;
            if (requestedView !== "territory") return;
            try { sessionStorage.removeItem("clan.initialView"); } catch { /* tab still opens */ }
            setView("territory");
        };
        window.addEventListener(CLAN_VIEW_REQUEST_EVENT, openRequestedView);
        return () => window.removeEventListener(CLAN_VIEW_REQUEST_EVENT, openRequestedView);
    }, []);
    const [loading, setLoading] = useState(false);
    const [clanRefresh, setClanRefresh] = useState(0);
    const [clanData, setClanData] = useState<EnhancedClanData | null>(null);
    const [missionBoard, setMissionBoard] = useState<ClanMissionBoard | null>();
    const [missionRefresh, setMissionRefresh] = useState(0);
    // The `territory` mission is met by the sector the clan holds on the coast (api/clan/mission/claim.ts).
    // The Hall's own data carries no coast land, so it is asked for when the goal board opens.
    const [coastHeld, setCoastHeld] = useState(false);
    useEffect(() => {
        if (view !== "missions" || !character.clan) return;
        let live = true;
        coastPost<Landing>("landing", { action: "status" }).then(reply => { if (live) setCoastHeld(!!reply.holds); }).catch(() => undefined);
        return () => { live = false; };
    }, [view, character.clan]);
    const [clanMissionClaimBusy, setClanMissionClaimBusy] = useState<string | null>(null);
    const clanMissionClaimBusyRef = useRef(false);
    // "ok" while data loaded fine, "notFound" when the server has no record
    // for this clan (e.g. it was wiped by a reset), "error" for transient
    // failures (network down, 5xx). Used to pick a clearer error UI.
    const [clanLoadStatus, setClanLoadStatus] = useState<"ok" | "notFound" | "notMember" | "error">("ok");
    const [availableClans, setAvailableClans] = useState<EnhancedClanData[]>([]);
    const [clanListLoading, setClanListLoading] = useState(false);
    const [clanListError, setClanListError] = useState(false);
    const [guardList, setGuardList] = useState<{ name: string; level: number; defenseBonusPercent?: number }[]>([]);
    const [guardBusy, setGuardBusy] = useState(false);
    const guardBusyRef = useRef(false);
    const [donation, setDonation] = useState(1000);
    // In-flight guard for treasury donations — blocks the double-tap that would
    // POST the donation twice and double-credit the clan treasury.
    const [donateBusy, setDonateBusy] = useState(false);
    const donateBusyRef = useRef(false);
    const [clanDonateItemId, setClanDonateItemId] = useState("");
    const [clanSendItemId, setClanSendItemId] = useState("");
    const [clanSendPlayer, setClanSendPlayer] = useState("");
    const [clanSendCurrency, setClanSendCurrency] = useState<ClanTreasuryCurrencyKey>("ryo");
    const [clanSendAmount, setClanSendAmount] = useState(1);
    const clanGifts = useTreasuryGifts({ kind: "clan", player: character.name, name: clanData?.name ?? "" }, view === "treasury" && !!clanData, CLAN_GIFT_TAX_LABEL);
    const clanTransferBusy = clanGifts.busy;
    const giftTreasuryRead = useRef(0);
    const displayedTreasury = useRef(clanData?.treasury);
    useLayoutEffect(() => { displayedTreasury.current = clanData?.treasury; }, [clanData?.treasury]);
    const [territoryRefresh, setTerritoryRefresh] = useState(0);
    const [clanNoticeType, setClanNoticeType] = useState<NoticePostType>("clan");
    const [clanNoticeTitle, setClanNoticeTitle] = useState("");
    const [clanNoticeBody, setClanNoticeBody] = useState("");
    const [clanNoticeSector, setClanNoticeSector] = useState("");
    const [upgradeBusy, setUpgradeBusy] = useState<ClanUpgradeKey | "">("");
    // Tails of the clan's live sealed beast, read at clan load (0 when none).
    const [beastTails, setBeastTails] = useState(0);
    const upgradeBusyRef = useRef(false);
    const [clanDeleteBusy, setClanDeleteBusy] = useState(false);
    const clanDeleteBusyRef = useRef(false);
    const clanSaveBusyRef = useRef(false);
    // Mirrors clanSaveBusyRef for the controls that start a clan save, so a
    // double tap is a disabled control instead of an "already saving" alert.
    const [clanSaveBusy, setClanSaveBusy] = useState(false);
    // The one-shot clan requests (create, join, kick, leave, war supply, mentor)
    // run one at a time; the key names the button showing its busy verb.
    const [clanActionBusy, setClanActionBusy] = useState("");
    const clanActionBusyRef = useRef(false);
    // A list refresh can accept the player into a clan while a name check is
    // still waiting. Leaving the hall also invalidates any pending reads.
    const membershipEpoch = useRef(0);
    const clanListRequest = useRef(0);
    useLayoutEffect(() => {
        setMentorView(undefined);
        setAvailableClans([]);
        setClanListLoading(false);
        setClanListError(false);
        setMentorStudentInput("");
        return () => { membershipEpoch.current++; mentorRequest.current++; };
    }, [character.name, character.village, character.clan]);
    function sameMembership(prev: Character | null): prev is Character {
        return !!prev && prev.name === character.name && prev.village === character.village
            && (prev.clan || "") === (character.clan || "");
    }
    // Idle regen replaces `character` every second while a vital is below max;
    // inventoryItemStacks reads only inventory + itemStacks, so key on those.
    const allClanItems = useMemo(() => getAllItems(creatorItems), [creatorItems]);
    const { inventory: carriedInventory, itemStacks: carriedItemStacks } = character;
    const clanInventoryStacks = useMemo(
        // Village supplies go only to the Town Hall (api/clan/treasury/donate.ts refuses them).
        () => inventoryItemStacks(character, allClanItems).filter((stack) => !isVillageSupplyGood(stack.itemId)),
        [carriedInventory, carriedItemStacks, allClanItems],
    );
    const clanTreasuryItems = cleanTreasuryItems(clanData?.treasury.items);
    // ── Village Stores clan mirror (display) ────────────────────────────────
    // Donated ration packs land in clanTreasury.provisions and the daily pass
    // burns them per active clan war. `provisions` is OPTIONAL on the treasury:
    // undefined means the clan has never stocked any, which is not the number
    // zero — so it is passed through as-is and the copy layer decides.
    const [storesNow, setStoresNow] = useState(serverNow);
    useEffect(() => {
        const id = setInterval(() => setStoresNow(serverNow()), 60_000);
        return () => clearInterval(id);
    }, []);
    const clanProvisions = clanData?.treasury.provisions;
    const clanRationsHeld = clanRationsHeldLabel(clanProvisions);
    const clanRationsCarried = clanInventoryStacks.find(stack => stack.itemId === RATION_ITEM_ID)?.count ?? 0;
    const clanRationSendCount = clanRationDonationCount(character, clanRationsCarried, storesNow);
    const clanRationBlock = clanRationDonateBlock(character, clanRationsCarried, storesNow);
    // The generic Donate Item select can carry a ration pack too, so it gets the
    // same daily-allowance guard and says where the item is actually going.
    // ONLY the ration leg: the clan mirror routes provisions and nothing else
    // (api/clan/treasury/donate.ts passes `{ materialPoints: false }`), so a
    // hunt material spent at the Town Hall must not block a clan item donation.
    const clanDonateBucket = storesDonationBucket(clanDonateItemId);
    const clanDonateGate = clanDonateBucket === "provisions" ? storesDonationGate(character, clanDonateItemId, 1, storesNow) : { ok: true as const };
    const clanDonateLabel = clanDonateBucket === "provisions" ? "Donate to Provisions" : "Donate item";

    // A string, so the member-sync effect below never re-runs on a new array identity.
    const memberDiscipline = playerLensDiscipline(character, savedBloodlines);
    function myMemberEntry(): ClanMemberEntry {
        return { name: character.name, village: character.village, level: character.level, specialty: memberDiscipline,
            battleContrib: 0, eventContrib: 0, missionContrib: 0, isFounder: !!character.clanFounder, month: new Date(serverNow()).toISOString().slice(0, 7) };
    }
    // Apply the edit to a fresh snapshot. The server checks each edited
    // field again under the clan lock before accepting the patch.
    async function saveClan(change: (latest: EnhancedClanData) => EnhancedClanData): Promise<boolean> {
        if (!clanData) return false;
        if (clanSaveBusyRef.current || clanDeleteBusyRef.current || clanActionBusyRef.current) {
            alert("Another clan change is still saving. Wait for it to finish and try again.");
            return false;
        }
        clanSaveBusyRef.current = true;
        setClanSaveBusy(true);
        const epoch = membershipEpoch.current;
        try {
            const latest = await fetchClanDataDetailed(clanData.name);
            if (epoch !== membershipEpoch.current) return false;
            if (latest.ok !== true) {
                alert(latest.reason === "notFound" ? "This clan no longer exists." : "Couldn't reach the clan server, so nothing was changed. Please retry.");
                return false;
            }
            const before = enhanceClanData(latest.data);
            const enhanced = change(before);
            await writeClanUpdate(enhanced, before, latest.data);
            if (epoch !== membershipEpoch.current) return false;
            setClanData(enhanced);
            return true;
        } catch (e) {
            if (epoch === membershipEpoch.current) alert(e instanceof Error ? e.message : "Clan changes couldn't be saved. Please retry.");
            return false;
        } finally {
            clanSaveBusyRef.current = false;
            setClanSaveBusy(false);
        }
    }

    // Claim a completed clan mission. The server recomputes progress + credits
    // the shared treasury / clan XP authoritatively; we mirror the returned
    // treasury + xp/level onto local display state (no writeClanData round-trip —
    // the server already persisted, so it would only be a zero-delta write).
    const missionPeriod = clanWeekKey(storesNow) + new Date(storesNow).toISOString().slice(0, 7);
    const missionStatus = missionBoard?.clan === clanData?.name ? missionBoard : undefined;

    async function claimClanMission(missionKey: string) {
        if (!clanData || !missionStatus || clanMissionClaimBusyRef.current) return;
        clanMissionClaimBusyRef.current = true;
        setClanMissionClaimBusy(missionKey);
        try {
            const result = await postClanMissionClaim(character.name, clanData.name, missionKey, missionStatus.weekKey);
            if (!result) {
                setMissionRefresh(n => n + 1);
                return;
            }
            // A stale (refused) commit is still a paid claim: mark it claimed and
            // confirm it. Only its clan totals may be older than those shown.
            const current = !result.character || onVersionedCharacter(result.character, result._saveVersion);
            setMissionBoard(prev => {
                if (!prev || prev.clan !== clanData.name || prev.weekKey !== missionStatus.weekKey) return prev;
                const paidThisWeek = Array.from(new Set([...prev.paidThisWeek, ...result.paidThisWeek]));
                return { ...prev, paidThisWeek, pending: prev.pending.filter(key => !paidThisWeek.includes(key)) };
            });
            if (current) setClanData((prev) => prev?.name === clanData.name ? enhanceClanData({
                ...prev,
                xp: result.xp,
                level: result.level,
                treasury: { ...prev.treasury, ...(result.treasury as Partial<ClanTreasury>) },
            }) : prev);
            const def = clanMissionDefinitions.find((m) => m.key === missionKey);
            gameToast(`Clan mission reward claimed.${def ? ` ${def.reward}` : ""}`);
        } finally {
            clanMissionClaimBusyRef.current = false;
            setClanMissionClaimBusy(null);
        }
    }

    // Contributions reset monthly, while each payout has its own weekly record.
    useEffect(() => {
        const name = clanData?.name;
        if (!name || view !== "missions") return;
        let active = true;
        setMissionBoard(undefined);
        fetchClanMissionBoard(name).then(board => { if (active) setMissionBoard(board); });
        return () => { active = false; };
    }, [clanData?.name, view, missionPeriod, missionRefresh]);

    async function loadAvailableClans() {
        const epoch = membershipEpoch.current;
        const request = ++clanListRequest.current;
        const isCurrent = () => epoch === membershipEpoch.current && request === clanListRequest.current;
        setClanListLoading(true);
        try {
            const data = await fetchVillageClans(character.village);
            if (!isCurrent()) return;
            if (!data) { setClanListError(true); return; }
            const clans = data.map(enhanceClanData);
            setClanListError(false);
            setAvailableClans(clans);
            const acceptedClan = clans.find((clan) => clan.members.some((member) => sameMember(member.name, character.name)));
            if (acceptedClan && !character.clan) {
                // Functional updater: this write lands after the fetch awaits, so a
                // concurrent regen/heartbeat setState could otherwise be clobbered.
                updateCharacter((prev) => prev?.name === character.name && prev.village === character.village && !prev.clan ? ({ ...prev, clan: acceptedClan.name, clanFounder: sameMember(acceptedClan.founderName, prev.name) }) : prev);
            }
        } catch {
            if (isCurrent()) setClanListError(true);
        } finally {
            if (isCurrent()) setClanListLoading(false);
        }
    }

    useEffect(() => {
        if (!character.clan) { setClanData(null); setClanLoadStatus("ok"); setLoading(false); return; }
        let current = true;
        setLoading(true);
        fetchClanDataDetailed(character.clan).then(result => {
            if (!current) return;
            if (result.ok === false) {
                setClanData(null);
                setClanLoadStatus(result.reason);
                setLoading(false);
                return;
            }
            const enhanced = enhanceClanData(result.data);
            const exists = enhanced.members.find(m => sameMember(m.name, character.name));
            if (!exists) {
                setClanData(null);
                setClanLoadStatus("notMember");
                setLoading(false);
                return;
            }
            const isFounder = sameMember(exists.name, enhanced.founderName);
            const myEntry = { ...exists, level: character.level, village: character.village, specialty: memberDiscipline, isFounder };
            const synced = { ...enhanced, members: enhanced.members.map(m => m === exists ? myEntry : m) };
            setClanData(synced); setClanLoadStatus("ok");
            // Stamp the clan's upgrade-building levels onto the character so the
            // per-character bonus helpers can apply the clan member-passives
            // (training/pet XP, shop/hospital discounts). Only write on change.
            // The sealed-beast boost rides along; the server re-checks it against the clan record.
            const beastBoost = beastBoostOf(synced.beastSeal, serverNow());
            setBeastTails(beastBoost?.tails ?? 0);
            if (!!character.clanFounder !== isFounder || JSON.stringify(character.clanUpgradeLevels ?? {}) !== JSON.stringify(synced.upgrades) || character.clanDoctrine !== synced.doctrine
                || JSON.stringify(character.clanBeastBoost ?? null) !== JSON.stringify(beastBoost)) {
                // Functional updater: runs inside the fetchClanDataDetailed().then
                // callback, after the fetch resolved — a concurrent regen/heartbeat
                // setState could otherwise be clobbered by the stale capture.
                updateCharacter((prev) => prev?.name === character.name && prev.clan === character.clan ? ({ ...prev, clanFounder: isFounder, clanUpgradeLevels: synced.upgrades, clanDoctrine: synced.doctrine, clanBeastBoost: beastBoost }) : prev);
            }
            // Background member-sync write — non-fatal if it fails (the next
            // clan load re-syncs), so don't let a rejection block setLoading.
            syncClanMember(synced.name, myEntry).then(counts => {
                if (!current) return;
                // Keep newer reads, edits and treasury deliveries. Only this row
                // from this refresh can receive the membership-adjusted counts.
                if (counts) setClanData(prev => prev?.members.includes(myEntry) ? {
                    ...prev, members: prev.members.map(m => m === myEntry ? { ...m, ...counts } : m),
                } : prev);
                setMissionRefresh(n => n + 1);
            }).catch(() => { /* re-syncs on next load */ });
            setLoading(false);
        });
        return () => { current = false; };
    }, [clanRefresh, character.clan, character.name, character.level, character.village, character.specialty, memberDiscipline, character.clanBattleContrib, character.clanEventContrib, character.clanMissionContrib, character.clanContribMonth]);

    useEffect(() => {
        if (!character.clan) void loadAvailableClans();
    }, [character.clan, character.name, character.village]);

    // Clan war crate distribution — fires whenever clanData loads or updates.
    // If the most recent war was a win and this player hasn't claimed the crate yet,
    // add it to their inventory automatically.
    useEffect(() => {
        if (!clanData) return;
        // P0.2c: server-authoritative clan-war winner crates (warCrateServerAuth.v1),
        // including older wins from warHistory that aged out of the shared cache. The
        // functional updateCharacter composes on the latest state; endpoint is idempotent.
        if (warCrateServerAuthEnabled()) {
            void claimServerWarCrates(character, clanData).then(({ ids, character: granted, _saveVersion }) => {
                const accepted = granted && onVersionedCharacter(granted, _saveVersion);
                if (!ids.length) return; // A recovered receipt can include an already-opened crate.
                if (!accepted) {
                    updateCharacter((prev) => prev?.name === character.name ? applyWarCrateGrants(prev, ids).character : prev);
                }
                alert(`You received ${ids.length} Legendary War Crate${ids.length > 1 ? "s" : ""} from a clan war victory! Check your inventory.`);
            });
        }
    }, [clanData?.warHistory?.[0]?.warCrateId]);

    useEffect(() => {
        if (!isInClan || view !== "guard") return;
        fetch("/api/village-guard/list", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ village: character.village }) })
            .then(r => r.ok ? r.json() : []).then(list => setGuardList(Array.isArray(list) ? list : [])).catch(() => setGuardList([]));
    }, [isInClan, view, character.village, character.guardQueued]);
    function refreshMentors() {
        const request = ++mentorRequest.current;
        setMentorView(undefined);
        void fetchMentorView(character.name).then(next => {
            if (request === mentorRequest.current) setMentorView(next);
        });
    }
    useEffect(() => {
        if (!isInClan || (view !== "mentor" && view !== "overview")) return;
        refreshMentors();
    }, [isInClan, view, character.name, character.village, character.clan]);
    async function runClanAction(key: string, action: () => Promise<unknown>) {
        if (clanActionBusyRef.current || clanSaveBusyRef.current || clanDeleteBusyRef.current) return;
        clanActionBusyRef.current = true;
        setClanActionBusy(key);
        try { await action(); }
        finally {
            clanActionBusyRef.current = false;
            setClanActionBusy("");
        }
    }
    async function doAssignStudent() {
        const target = mentorStudentInput.trim();
        if (!target) return alert("Choose a clan member to mentor.");
        const epoch = membershipEpoch.current;
        const result = await assignStudent(character.name, target);
        if (epoch !== membershipEpoch.current) return;
        refreshMentors();
        if (!result.ok) return alert(result.error);
        setMentorStudentInput("");
        gameToast(`You're now mentoring ${target}.`);
    }
    async function doClaimMentor(student: string) {
        const epoch = membershipEpoch.current;
        const r = await claimMentor(character.name, student);
        // A completed payment still belongs to this account after navigation.
        // The save coordinator checks account and version before applying it.
        if (r.character) onVersionedCharacter(r.character, r._saveVersion);
        if (epoch !== membershipEpoch.current) return;
        refreshMentors();
        if (!r.ok) return alert(r.error);
        if (r.claimed === 0) return alert("No new milestones to claim yet.");
        gameToast(`Mentor reward for ${student}'s progress: +${r.seals} Honor Seals, +${r.contrib} clan contribution.`);
    }
    async function doReleaseStudent(student: string) {
        const epoch = membershipEpoch.current;
        if (!(await gameConfirm(`Stop mentoring ${student}?`, { danger: true, confirmLabel: "Release" })) || epoch !== membershipEpoch.current) return;
        await releaseStudent(character.name, student, message => {
            if (epoch === membershipEpoch.current) alert(message);
        });
        if (epoch === membershipEpoch.current) refreshMentors();
    }
    // Seed the recruitment-pitch editor from the loaded clan (keyed by clan name
    // so it doesn't clobber the leader's in-progress typing on every clan update).
    useEffect(() => { setRecruitmentDraft(clanData?.recruitment ?? ""); }, [clanData?.name]);
    async function saveRecruitment() {
        if (!clanData) return;
        if (await saveClan((latest) => ({ ...latest, recruitment: recruitmentDraft.slice(0, 300) }))) {
            gameToast("Recruitment pitch updated.");
        }
    }

    async function createClan() {
        const name = clanName.trim(); if (name.length < 3) return alert("Clan name must be at least 3 characters.");
        const epoch = membershipEpoch.current;
        const existing = await fetchClanDataDetailed(name);
        if (epoch !== membershipEpoch.current) return;
        if (existing.ok === true) return alert("That clan already exists.");
        if (existing.reason !== "notFound") return alert("Could not verify the clan name. Try again.");
        const newClan = enhanceClanData({ name, image: clanImage, doctrine: clanDoctrine, village: character.village, founderName: character.name, createdAt: Date.now(), members: [{ ...myMemberEntry(), isFounder: true }] });
        // Only flip the character into the new clan once the server has
        // actually persisted the record — otherwise a failed write leaves the
        // player pointing at a clan that doesn't exist ("can't reach clan server").
        try { await writeClanData(newClan); }
        catch (e) { return alert(e instanceof Error ? e.message : "Couldn't create the clan. Please retry."); }
        // Functional updater: lands after the writeClanData await, so a concurrent
        // regen/heartbeat setState could otherwise be clobbered by the stale capture.
        updateCharacter((prev) => sameMembership(prev) ? { ...prev, clan: name, clanFounder: true } : prev);
        if (epoch === membershipEpoch.current) setClanData(newClan);
    }
    function showRequestedClan(updated: EnhancedClanData) {
        // A list that started before this confirmation has an older request list.
        clanListRequest.current++;
        setClanListLoading(false);
        setAvailableClans(clans => clans.map(clan => clanSlug(clan.name) === clanSlug(updated.name) ? updated : clan));
    }
    async function requestJoinClan(targetClan: EnhancedClanData) {
        if (targetClan.village !== character.village) return alert("You can only request clans from your own village.");
        const epoch = membershipEpoch.current;
        // Append to the clan as it stands NOW, not the browser list's copy: a
        // request someone else sent since that list loaded would be missing from
        // it, and the server reverts a list that drops another player's request —
        // taking this one with it, while the toast below said it was sent.
        const latest = await fetchClanDataDetailed(targetClan.name);
        if (epoch !== membershipEpoch.current) return;
        if (latest.ok !== true) return alert(latest.reason === "notFound" ? "That clan no longer exists." : "Couldn't reach the clan server. Please retry.");
        const fresh = enhanceClanData(latest.data);
        if (fresh.village !== character.village) return alert("You can only request clans from your own village.");
        if (fresh.members.some(member => sameMember(member.name, character.name))) {
            updateCharacter(prev => sameMembership(prev) ? { ...prev, clan: fresh.name, clanFounder: sameMember(fresh.founderName, prev.name) } : prev);
            return;
        }
        if (fresh.joinRequests.some(request => sameMember(request.name, character.name))) {
            showRequestedClan(fresh);
            return alert("You already requested to join this clan.");
        }
        const request: ClanJoinRequest = { ...myMemberEntry(), isFounder: false, requestedAt: Date.now() };
        const updated = { ...fresh, joinRequests: [...fresh.joinRequests, request] };
        try { await writeClanUpdate(updated, fresh, latest.data); }
        catch (e) { if (epoch === membershipEpoch.current) alert(e instanceof Error ? e.message : "Couldn't send the join request. Please retry."); return; }
        if (epoch !== membershipEpoch.current) return;
        showRequestedClan(updated);
        gameToast(`Join request sent to ${updated.name}. Clan leadership can accept it in the Clan Hall.`);
    }
    async function reviewJoinRequest(request: ClanJoinRequest, accept: boolean) {
        await saveClan(latest => {
            const pending = latest.joinRequests.find(row => sameMember(row.name, request.name) && row.requestedAt === request.requestedAt);
            if (!pending) throw new Error("This request has changed. Reopen the hall to check pending requests.");
            const alreadyJoined = latest.members.some(m => sameMember(m.name, pending.name));
            return {
                ...latest,
                members: accept && !alreadyJoined ? [...latest.members, { ...pending, isFounder: false }] : latest.members,
                joinRequests: latest.joinRequests.filter(row => row !== pending),
            };
        });
    }
    async function kickMember(member: ClanMemberEntry) {
        if (!clanData || sameMember(member.name, clanData.founderName)) return;
        const epoch = membershipEpoch.current;
        if (!(await gameConfirm(`Remove ${displayPlayerName(member.name)} from "${clanData.name}"? They'll lose clan access immediately.`, { danger: true, confirmLabel: "Remove" }))) return;
        if (epoch !== membershipEpoch.current) return;
        try {
            await postClanKick(character.name, clanData.name, member.name);
            if (epoch === membershipEpoch.current) setClanRefresh(n => n + 1);
        } catch (e) {
            if (epoch === membershipEpoch.current) alert((e as Error).message);
        }
    }
    async function setMemberRole(member: ClanMemberEntry, role: "Leader" | "Officer" | "Member") {
        if (!clanData || myRole !== "Founder" || sameMember(member.name, clanData.founderName)) return;
        await saveClan(latest => {
            const row = latest.members.find(m => sameMember(m.name, member.name));
            if (!row || sameMember(row.name, latest.founderName)) throw new Error("Reopen the hall to check the roster.");
            const overrides: Record<string, ClanRole> = { ...(latest.roleOverrides ?? {}) };
            for (const name of Object.keys(overrides)) if (sameMember(name, row.name)) delete overrides[name];
            if (role !== "Member") overrides[row.name] = role;
            return { ...latest, roleOverrides: overrides };
        });
    }
    async function leaveClan() {
        if (!character.clan) return;
        const epoch = membershipEpoch.current;
        const founderWarning = clanData && sameMember(character.name, clanData.founderName)
            ? "\n\nYou're the founder. Leadership passes to the highest-ranked eligible member. If no one is eligible, the clan will be left without a leader."
            : "";
        if (!(await gameConfirm(`Leave "${character.clan}"?${founderWarning}\n\nTo return, you'll need to ask to join again or be re-invited.`, { danger: true, confirmLabel: "Leave" }))) return;
        if (epoch !== membershipEpoch.current) return;
        try {
            const left = await postClanLeave(character.name, character.clan);
            if (epoch !== membershipEpoch.current) return;
            // The save coordinator reads back a stale reply. Clearing a newer
            // save here would undo a rejoin or erase the next clan's bonuses.
            const current = onVersionedCharacter(left.character, left._saveVersion);
            if (current) setClanData(null);
            if (current && left.newFounder) alert(`You've left ${character.clan}. ${displayPlayerName(left.newFounder)} now leads the clan.`);
            else gameToast(`Departure from ${character.clan} confirmed.`);
        } catch (e) {
            if (epoch === membershipEpoch.current) alert((e as Error).message);
        }
    }
    // Reclaim a clan name that exists on the player's character but has been
    // wiped from the server (e.g. by a server reset). One-click recreate:
    // skip the dead-record write that leaveClan does, then immediately write
    // a fresh clan record with this player as founder and update local state.
    async function reclaimClan() {
        if (!character.clan) return;
        const targetName = character.clan;
        const epoch = membershipEpoch.current;
        // Belt-and-suspenders: make sure nothing currently exists under that
        // name before we recreate. If somehow a record reappeared between
        // load and click, fall through to a regular reload rather than
        // clobbering it.
        const existing = await fetchClanDataDetailed(targetName);
        if (epoch !== membershipEpoch.current) return;
        if (existing.ok === true) {
            setClanData(enhanceClanData(existing.data));
            setClanLoadStatus("ok");
            return;
        }
        if (existing.reason !== "notFound") return alert("Could not verify the clan name. Try again.");
        const newClan = enhanceClanData({
            name: targetName,
            image: "",
            village: character.village,
            founderName: character.name,
            createdAt: Date.now(),
            members: [{ ...myMemberEntry(), isFounder: true }],
        });
        try { await writeClanData(newClan); }
        catch (e) { return alert(e instanceof Error ? e.message : "Couldn't reclaim the clan. Please retry."); }
        // Functional updater: lands after the fetchClanData/writeClanData awaits,
        // so a concurrent regen/heartbeat setState could otherwise be clobbered.
        updateCharacter((prev) => sameMembership(prev) ? { ...prev, clan: targetName, clanFounder: true } : prev);
        if (epoch !== membershipEpoch.current) return;
        setClanData(newClan);
        setClanLoadStatus("ok");
    }
    async function deleteClan() {
        if (!character.clan || myRole !== "Founder" || clanDeleteBusyRef.current || clanSaveBusyRef.current || clanActionBusyRef.current) return;
        const epoch = membershipEpoch.current;
        clanDeleteBusyRef.current = true;
        const clanNameToDelete = character.clan;
        try {
            if (!(await gameConfirm(`Delete "${clanNameToDelete}"? This permanently dissolves the clan, removes every member, releases its territory, forfeits active clan wars, and deletes the hall, treasury, roster, and upgrades. This data cannot be recovered.`, { danger: true, confirmLabel: "Delete" }))) return;
            if (epoch !== membershipEpoch.current) return;
            setClanDeleteBusy(true);
            let response: Response;
            try {
                response = await fetch(`/api/save/${clanSlug(clanNameToDelete)}`, { method: "DELETE" });
            } catch {
                if (epoch === membershipEpoch.current) alert("The clan server did not confirm whether deletion completed. Refresh the game to check before trying again.");
                return;
            }
            const data = await response.json().catch(() => ({})) as { ok?: boolean; error?: string };
            if (epoch !== membershipEpoch.current) return;
            if (!response.ok || !data || data.ok !== true || data.error) {
                alert(data?.error || `Clan deletion failed (HTTP ${response.status}). Nothing was changed locally.`);
                return;
            }
            // Functional updater: lands after the verified DELETE response, so a concurrent
            // regen/heartbeat setState cannot be clobbered by the stale capture.
            updateCharacter((prev) => sameMembership(prev) ? ({ ...prev, clan: undefined, clanFounder: false, guardQueued: false, clanUpgradeLevels: undefined, clanDoctrine: undefined, clanBeastBoost: undefined }) : prev);
            setClanData(null);
        } finally {
            clanDeleteBusyRef.current = false;
            setClanDeleteBusy(false);
        }
    }
    async function toggleGuard() {
        if (guardBusyRef.current) return;
        const epoch = membershipEpoch.current;
        const queued = character.guardQueued ?? false;
        guardBusyRef.current = true;
        setGuardBusy(true);
        try {
            await postGuardQueue(queued ? "dequeue" : "queue", queued
                ? { name: character.name, village: character.village }
                : { name: character.name, village: character.village, level: character.level, defenseBonusPercent: getTownDefenseGuardBonus(character) });
            // Only reflect a status the server accepted. Functional update also
            // preserves any regen/heartbeat write that landed while awaiting it.
            updateCharacter((prev) => sameMembership(prev) ? ({ ...prev, guardQueued: !queued }) : prev);
        } catch (error) {
            if (epoch === membershipEpoch.current) alert(error instanceof Error ? error.message : "Guard queue update failed. Your local status was not changed.");
        } finally {
            guardBusyRef.current = false;
            setGuardBusy(false);
        }
    }
    async function donateRyo() {
        if (donateBusyRef.current) return;
        if (!clanData) return; const amount = Math.max(1, Math.floor(donation));
        // An unconfirmed identical donation may already be charged; its retry
        // finishes it without charging again (lib/economy-request-intent).
        if (character.ryo < amount && !hasPendingTreasuryDonation("clan", character.name, clanData.name, { currency: "ryo", amount })) return alert("Not enough ryo.");
        donateBusyRef.current = true;
        setDonateBusy(true);
        try {
            const result = await postClanTreasuryDonation(character.name, clanData.name, { currency: "ryo", amount });
            if (!result) return;
            if (!onVersionedCharacter(result.character, result._saveVersion)) return;
            setClanData(enhanceClanData({ ...clanData, treasury: cleanClanTreasury(result.treasury as Partial<ClanTreasury>), xp: result.xp, level: result.level }));
        } finally {
            donateBusyRef.current = false;
            setDonateBusy(false);
        }
    }
    async function donateSpecial(currency: Exclude<ClanDonationCurrency, "ryo">, amount: number) {
        if (donateBusyRef.current) return;
        if (!clanData) return; const current = character[currency] ?? 0;
        if (current < amount && !hasPendingTreasuryDonation("clan", character.name, clanData.name, { currency, amount })) return alert(`Not enough ${CLAN_SPECIAL_CURRENCY_LABELS[currency]}.`);
        donateBusyRef.current = true;
        setDonateBusy(true);
        try {
            const result = await postClanTreasuryDonation(character.name, clanData.name, { currency, amount });
            if (!result) return;
            if (!onVersionedCharacter(result.character, result._saveVersion)) return;
            setClanData(enhanceClanData({ ...clanData, treasury: cleanClanTreasury(result.treasury as Partial<ClanTreasury>), xp: result.xp, level: result.level }));
        } finally {
            donateBusyRef.current = false;
            setDonateBusy(false);
        }
    }
    async function donateClanItem() {
        if (donateBusyRef.current) return;
        if (!clanData) return;
        if (!clanDonateItemId) return alert("Choose an item to donate.");
        // An unconfirmed identical donation may already have taken the item and
        // the allowance; its retry finishes it without taking them again.
        const retrying = hasPendingTreasuryDonation("clan", character.name, clanData.name, { itemId: clanDonateItemId });
        if (!retrying && !ownsItem(character, clanDonateItemId)) return alert("You do not have that item.");
        // Mirror of the server's per-donor daily ration allowance. Without it
        // the only feedback on a 40-ration day is a bare 429.
        if (!retrying && clanDonateGate.ok !== true) return alert(`${clanDonateGate.reason}. The allowance resets at midnight UTC.`);
        donateBusyRef.current = true;
        setDonateBusy(true);
        try {
            const result = await postClanTreasuryDonation(character.name, clanData.name, { itemId: clanDonateItemId });
            if (!result) return;
            // A stale (refused) commit is still a settled donation, so confirm it.
            // Only its clan totals may be older than those shown; keep those.
            if (onVersionedCharacter(result.character, result._saveVersion)) setClanData(enhanceClanData({ ...clanData, treasury: cleanClanTreasury(result.treasury as Partial<ClanTreasury>), xp: result.xp, level: result.level }));
            // A ration pack does not stay an item — it becomes Provisions. Say
            // so, and say what the clan holds now; anything else donates fine
            // and keeps its existing (silent) behaviour.
            if (result.stores) {
                gameToast(clanRationCreditLine(clanData.name, 1, result.stores.provisions ?? null), { kind: "success" });
            }
        } finally {
            donateBusyRef.current = false;
            setDonateBusy(false);
        }
    }
    // Donate ration packs straight into the clan's war stores. Sends as many as
    // the shared daily allowance still permits in ONE call — the server is
    // still the authority on the cap, the credit and the burn.
    async function donateClanRations() {
        if (donateBusyRef.current) return;
        if (!clanData) return;
        const blocked = clanRationDonateBlock(character, clanRationsCarried);
        if (blocked) return alert(blocked);
        const count = clanRationDonationCount(character, clanRationsCarried);
        if (count <= 0) return;
        donateBusyRef.current = true;
        setDonateBusy(true);
        try {
            const result = await postClanTreasuryDonation(character.name, clanData.name, { itemId: RATION_ITEM_ID, count });
            if (!result) return;
            // Settled even if refused as stale; keep the shown totals then (see donateClanItem).
            const nextTreasury = cleanClanTreasury(result.treasury as Partial<ClanTreasury>);
            if (onVersionedCharacter(result.character, result._saveVersion)) setClanData(enhanceClanData({ ...clanData, treasury: nextTreasury, xp: result.xp, level: result.level }));
            gameToast(
                clanRationCreditLine(clanData.name, count, result.stores ? (result.stores.provisions ?? nextTreasury.provisions ?? null) : null),
                { kind: "success" },
            );
        } finally {
            donateBusyRef.current = false;
            setDonateBusy(false);
        }
    }
    async function donateAllTerritoryScrollsToClan() {
        if (donateBusyRef.current) return;
        if (!clanData) return;
        const count = territoryScrollCount(character);
        if (count <= 0) return alert("You do not have any Territory Control Scrolls.");
        donateBusyRef.current = true;
        setDonateBusy(true);
        try {
            const result = await postClanTreasuryDonation(character.name, clanData.name, { itemId: TERRITORY_CONTROL_SCROLL_ID, count });
            if (!result) return;
            // Settled even if refused as stale; keep the shown totals then (see donateClanItem).
            if (onVersionedCharacter(result.character, result._saveVersion)) setClanData(enhanceClanData({ ...clanData, treasury: cleanClanTreasury(result.treasury as Partial<ClanTreasury>), xp: result.xp, level: result.level }));
            gameToast(`Donated ${count} Territory Control Scroll${count === 1 ? "" : "s"} to the clan hall.`);
        } finally {
            donateBusyRef.current = false;
            setDonateBusy(false);
        }
    }
    async function refreshGiftTreasury() {
        if (!clanData) return;
        const epoch = membershipEpoch.current;
        const read = ++giftTreasuryRead.current;
        const before = displayedTreasury.current;
        const latest = await fetchClanDataDetailed(clanData.name);
        if (membershipEpoch.current !== epoch || read !== giftTreasuryRead.current) return;
        const stored = latest.ok && (latest.data as Partial<EnhancedClanData>).treasury;
        if (!stored || !Number.isFinite(stored.ryo)) {
            gameToast("Gift confirmed. Reopen the Clan Hall to refresh the balance.");
            return;
        }
        // Another receipt may already have updated this treasury. Never
        // subtract twice, or replace newer changes to the rest of the clan.
        const treasury = cleanClanTreasury(stored);
        setClanData(current => current?.name === clanData.name && current.treasury === before
            ? { ...current, treasury } : current);
    }
    async function sendClanCurrency(retry?: CurrencyGift, retryId?: string) {
        if (!clanData || !canManageClan(myRole)) return;
        const gift = retry ?? { recipientName: clanSendPlayer, currency: clanSendCurrency, amount: Math.floor(clanSendAmount) };
        const key = gift.currency as ClanTreasuryCurrencyKey;
        const label = key === "ryo" ? "ryo" : CLAN_SPECIAL_CURRENCY_LABELS[key];
        const min = CLAN_GIFT_MIN_AMOUNT[key];
        if (!gift.recipientName) return alert("Choose a clan member.");
        if (!Number.isSafeInteger(gift.amount) || gift.amount < min) return alert(`Gift at least ${min} ${label}.`);
        if (!retryId && clanData.treasury[key] < gift.amount) return alert("Not enough treasury resources.");
        const data = await clanGifts.send(gift, label, retryId);
        if (!data) return;
        if (data.character) onVersionedCharacter(data.character, data._saveVersion);
        const burn = data.burned ? ` (${data.burned.toLocaleString()} burned in transit)` : "";
        gameToast(`Sent ${data.amount.toLocaleString()} ${label} to ${gift.recipientName}${burn}.`);
        void refreshGiftTreasury();
    }
    async function sendClanItem(retry?: ItemGift, retryId?: string) {
        if (!clanData || !canManageClan(myRole)) return;
        const gift = retry ?? { recipientName: clanSendPlayer, itemId: clanSendItemId };
        if (!gift.recipientName) return alert("Choose a clan member.");
        if (!gift.itemId) return alert("Choose an item.");
        if (!retryId && !clanTreasuryItems.some(stack => stack.itemId === gift.itemId && stack.count > 0)) return alert("That item is not in the clan treasury.");
        const label = itemDisplayName(gift.itemId, allClanItems);
        const data = await clanGifts.send(gift, label, retryId);
        if (!data) return;
        if (data.character) onVersionedCharacter(data.character, data._saveVersion);
        const item = data.item;
        if (item) setCreatorItems(current => [...current.filter(entry => entry.id !== item.id), item]);
        gameToast(`Sent ${label} to ${gift.recipientName}.`);
        void refreshGiftTreasury();
    }
    async function purchaseUpgrade(key: ClanUpgradeKey) {
        if (!clanData || upgradeBusyRef.current) return;
        upgradeBusyRef.current = true;
        setUpgradeBusy(key);
        try {
            const epoch = membershipEpoch.current;
            const result = await postClanUpgradePurchase(character.name, clanData.name, key, clanData.upgrades[key] ?? 0);
            if (epoch !== membershipEpoch.current) return;
            if (!result) {
                // A rival purchase or lost reply changes the price. Read the
                // actual level again without repeating the charge.
                setClanRefresh(n => n + 1);
                return;
            }
            const upgrades = { ...clanData.upgrades, ...result.upgrades };
            setClanData(previous => previous?.name === clanData.name
                ? { ...previous, upgrades, treasury: cleanClanTreasury(result.treasury) } : previous);
            updateCharacter(previous => sameMembership(previous) ? { ...previous, clanUpgradeLevels: upgrades } : previous);
        } finally {
            upgradeBusyRef.current = false;
            setUpgradeBusy("");
        }
    }
    async function collectTerritoryWarSupply() {
        if (!clanData || !canSpendTerritoryScrolls) return alert("Only the clan leader or Clan Elders can collect sector war supply.");
        // Server-authoritative: the endpoint scans owned sectors, accrues +
        // zeroes them, and credits the clan treasury under locks. We re-assert
        // the returned treasury (zero delta into the validator) instead of
        // crediting client-side. The next world-state poll reconciles the
        // sector displays.
        let data: { ok?: boolean; error?: string; treasury?: Partial<ClanTreasury>; collected?: number };
        try {
            const res = await fetch("/api/clan/territory/collect-supply", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ playerName: character.name, clan: clanData.name }),
            });
            data = await res.json().catch(() => ({}));
            if (!res.ok || !data.ok) return alert(data.error || "Could not collect war supply. Please try again.");
        } catch {
            return alert("Could not collect war supply. Please try again.");
        }
        if (!data.collected || data.collected <= 0) return alert("Your clan\u2019s sector has not produced War Supply yet. It makes 100 for each whole day held.");
        // The endpoint already credited the treasury; adopt its figures locally.
        // Re-saving the clan here would only replay the rest of this copy.
        setClanData((previous) => previous ? enhanceClanData({ ...previous, treasury: cleanClanTreasury(data.treasury as Partial<ClanTreasury>) }) : previous);
        refreshTerritoryPanel();
        gameToast(`Collected ${data.collected.toLocaleString()} War Supply from the clan\u2019s sector.`);
    }
    function refreshTerritoryPanel() { setTerritoryRefresh(value => value + 1); }
    async function postClanNotice() {
        if (!clanData) return;
        const title = clanNoticeTitle.trim();
        const body = clanNoticeBody.trim();
        if (!title || !body) return alert("Add a title and message for the clan notice.");
        const canPin = canManageClan(myRole);
        const sector = clanNoticeSector ? clampNumber(Math.floor(Number(clanNoticeSector)), 1, MAX_WILD_SECTOR) : undefined;
        const notice = makeNoticePost(clanNoticeType, title, body, character.name, myRole, canPin, sector);
        // Keep the draft when the save fails, so the leader can retry it.
        if (!(await saveClan((latest) => ({ ...latest, notices: normalizeNoticePosts([notice, ...latest.notices]) })))) return;
        setClanNoticeTitle("");
        setClanNoticeBody("");
        setClanNoticeSector("");
    }

    async function removeClanNotice(id: string) {
        if (!clanData) return;
        await saveClan((latest) => ({ ...latest, notices: latest.notices.filter(notice => notice.id !== id) }));
    }

    async function toggleClanNoticePin(id: string) {
        if (!clanData) return;
        await saveClan((latest) => ({ ...latest, notices: normalizeNoticePosts(latest.notices.map(notice => notice.id === id ? { ...notice, pinned: !notice.pinned } : notice)) }));
    }

    if (!isInClan) return <div className="card clan-hall-screen"><BackToVillageButton onClick={() => setScreen("village")} /><div className="clan-create-hero"><div><p className="act-label">{character.village}</p><h2><GameLettering text="Clan Hall" /></h2><p className="hint">{lore?.motto}</p></div><ClanImageMark image={clanImage} name={clanName || "Clan"} village={character.village} /></div><p>{lore?.lore}</p><div className="clan-join-grid"><div className="summary-box"><h3>Create Clan</h3><p className="hint">Become founder, open a clan treasury, unlock member-count boosts, missions, wars, and a growing clan hall.</p><label htmlFor="clan-name">Clan Name</label><input id="clan-name" value={clanName} onChange={e => setClanName(e.target.value)} placeholder="Example: Fated Reunion" /><label htmlFor="clan-symbol-upload">Clan Image</label><input id="clan-symbol-upload" type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) readImageFile(file, setClanImage, 100); }} />{clanImage && <div className="admin-event-list-preview"><img src={clanImage} alt={clanName || "Clan"} /></div>}<strong id="clan-doctrine-label">Clan Doctrine</strong><p className="hint">Pick the perk that fits how your clan plays. You choose it once, when the clan is created.</p><div className="clan-doctrine-pick" role="group" aria-labelledby="clan-doctrine-label">{CLAN_DOCTRINES.map(d => <button key={d.id} type="button" aria-pressed={clanDoctrine === d.id} className={`clan-doctrine-option${clanDoctrine === d.id ? " active" : ""}`} onClick={() => setClanDoctrine(d.id)}><span><DoctrineCrest doctrine={d.id} size={26} /> <strong>{d.name}</strong></span><small>{d.effect}</small></button>)}</div><button onClick={() => void runClanAction("create", createClan)} disabled={Boolean(clanActionBusy)}>{clanActionBusy === "create" ? "Creating…" : "Create clan"}</button></div><div className="summary-box clan-browse-panel"><div className="clan-section-title"><div><h3>Current Clans</h3><p className="hint">Request to join any clan from your village. Leaders and Clan Elders approve requests in their Clan Hall.</p></div><button onClick={loadAvailableClans} disabled={clanListLoading}>{clanListLoading ? "Loading…" : "Refresh"}</button></div>{clanListError && <p role="alert">Couldn’t refresh the clan list. Try Refresh again.</p>}{availableClans.length === 0 ? !clanListError && <p className="hint">{clanListLoading ? "Loading clans..." : "No clans from your village exist yet."}</p> : <div className="clan-request-list">{availableClans.map(clan => { const requested = clan.joinRequests.some(request => sameMember(request.name, character.name)); return <div className="clan-request-card" key={clan.name}><ClanImageMark image={clan.image} name={clan.name} village={clan.village} /><div><strong>{clan.name}</strong><small>{clan.village} · Lv.{clan.level} · {clan.members.length} members</small><small>Founder: {clan.founderName}</small><small><DoctrineCrest doctrine={clan.doctrine ?? "none"} size={18} /> {doctrineName(clan.doctrine ?? "none")}</small>{clan.recruitment ? <small className="clan-pitch">{clan.recruitment}</small> : null}</div><button disabled={requested || Boolean(clanActionBusy)} onClick={() => void runClanAction(`join:${clan.name}`, () => requestJoinClan(clan))}>{requested ? "Request sent" : clanActionBusy === `join:${clan.name}` ? "Sending…" : "Request join"}</button></div>; })}</div>}</div></div></div>;
    if (loading) return <div className="card"><p style={{ color: "var(--sj-text-secondary)" }}>Loading clan data…</p></div>;
    if (!clanData) {
        const isMissing = clanLoadStatus === "notFound";
        return (
            <div className="card">
                <BackToVillageButton onClick={() => setScreen("village")} />
                <h2><GameLettering text="Clan Hall" /></h2>
                {clanLoadStatus === "notMember" ? (
                    <p>You're no longer on the roster for <strong>{character.clan}</strong>. Leave to clear the old membership from your character.</p>
                ) : isMissing ? (
                    <>
                        <p>The clan <strong>{character.clan}</strong> no longer exists on the server. It may have been deleted by its founder or wiped during a server reset.</p>
                        <p className="hint">Reclaim the name to instantly recreate the clan with you as founder, or leave it to free up your slot for a different clan.</p>
                    </>
                ) : (
                    <>
                        <p>Could not reach the clan server. This is usually a temporary network or storage hiccup.</p>
                        <p className="hint">Try refreshing in a moment. If the problem persists, leaving the clan will clear it from your character so you can rejoin or create another.</p>
                    </>
                )}
                <div className="menu">
                    {isMissing && (
                        <button onClick={() => void runClanAction("reclaim", reclaimClan)} disabled={Boolean(clanActionBusy)}>{clanActionBusy === "reclaim" ? "Reclaiming…" : `Reclaim "${character.clan}"`}</button>
                    )}
                    {!isMissing && (
                        <button onClick={() => setClanRefresh(n => n + 1)}>Retry</button>
                    )}
                    <button className="danger-button" onClick={() => void runClanAction("leave", leaveClan)} disabled={Boolean(clanActionBusy)}>{clanActionBusy === "leave" ? "Leaving…" : "Leave clan"}</button>
                </div>
            </div>
        );
    }

    const roster = clanMonthlyRoster(clanData.members, storesNow);
    const founderEntry = roster.find(m => sameMember(m.name, clanData.founderName));
    const nonFounders = roster.filter(m => m !== founderEntry).sort((a, b) => clanContribTotal(b) - clanContribTotal(a));
    const sortedMembers = founderEntry ? [founderEntry, ...nonFounders] : nonFounders;
    const myEntry = roster.find(m => sameMember(m.name, character.name)) ?? myMemberEntry();
    const myRole = clanRoleOf(myEntry, clanData);
    const canReviewJoinRequests = canManageClan(myRole);
    const canSpendTerritoryScrolls = canManageClan(myRole);
    const myContrib = clanContribTotal(myEntry);
    // Both weekly clan limits, shown where they apply (economy rebalance 2026-10).
    const myClanPointsWeek = clanPointsThisWeek(character, storesNow);
    const myDonationXpWeek = clanDonationXpThisWeek(character, storesNow);
    const hall = clanHallTierFor(clanData.level, (clanData as { hallTier?: unknown }).hallTier);
    const xpNeed = clanXpNeeded(clanData.level);
    const clanXpScalePercent = Math.round(clanXpMemberScale(clanData.members.length) * 100);
    const personalTerritoryScrolls = territoryScrollCount(character);
    const clanTerritoryScrolls = clanTreasuryItems.find(stack => stack.itemId === TERRITORY_CONTROL_SCROLL_ID)?.count ?? 0;
    const villageSectorCount = villageOwnedTerritories(character.village).length;
    const villageSectorWarSupply = villageTerritoryWarSupply(character.village);

    return <div className="card clan-hall-screen">
        <BackToVillageButton onClick={() => setScreen("village")} />
        <div className="clan-header"><div className="clan-title-block"><ClanImageMark image={clanData.image} name={clanData.name} village={clanData.village} frame={!!character.clanExchangePurchases?.oneTime?.clanBannerFrame||!!clanData.campaignPrestige?.earnedBanners?.length} /><div><h2 style={{ margin: 0 }}>{clanData.name}</h2><p className="hint" style={{ margin: "2px 0 0" }}>{clanData.village} · {clanData.members.length} {clanData.members.length === 1 ? "member" : "members"} · Level {clanData.level}</p><div className="clan-xp-track"><span style={{ width: `${Math.min(100, (clanData.xp / xpNeed) * 100)}%` }} /></div><small>{clanData.xp.toLocaleString()} / {xpNeed.toLocaleString()} Clan XP</small></div></div><div className="clan-my-badge"><span className="clan-rank-badge"><GameArtIcon kind={CLAN_ROLE_ART[myRole] ?? "missionHall"} size={17} /> {myRole}</span><span className="clan-my-contrib">{myContrib} pts this month</span><span className="clan-my-contrib" title="Awards past the weekly cap pay only the points left.">{myClanPointsWeek.toLocaleString()} / {CLAN_POINTS_WEEKLY_CAP.toLocaleString()} Clan Points this week</span></div></div>
        {view !== "overview" && <div className="clan-buff-banner"><strong>Clan XP Rewards</strong><span>{clanXpScalePercent}% of base Clan XP at every roster size</span><span>Character training stats, mission rewards, and ryo are not changed by roster size.</span></div>}

        <div className="clan-tabs expanded-tabs"><button className={view==='overview'?'active':''} onClick={()=>setView('overview')}><GameArtIcon kind="clanHall" size={18}/>Overview</button><button className={view === "exchange" ? "active" : ""} onClick={() => setView("exchange")}><GameArtIcon kind="clanExchange" size={18} />Exchange</button><button className={view === "roster" ? "active" : ""} onClick={() => setView("roster")}><GameArtIcon kind="clanRoster" size={18} />Roster</button><button className={view === "treasury" ? "active" : ""} onClick={() => setView("treasury")}><GameArtIcon kind="ryo" size={18} />Treasury</button><button className={view === "boosts" ? "active" : ""} onClick={() => setView("boosts")}><GameArtIcon kind="clanBoost" size={18} />Boosts</button><button className={view === "upgrades" ? "active" : ""} onClick={() => setView("upgrades")}><GameArtIcon kind="blacksmith" size={18} />Upgrades</button><button className={view === "missions" ? "active" : ""} onClick={() => setView("missions")}><GameArtIcon kind="scroll" size={18} />Missions</button><button className={view === "wars" ? "active" : ""} onClick={() => setView("wars")}><GameArtIcon kind="attack" size={18} />Wars</button><button className={view === "rankings" ? "active" : ""} onClick={() => setView("rankings")}><GameArtIcon kind="crown" size={18} />Rankings</button>{bossTabEnabled && <button className={view === "boss" ? "active" : ""} onClick={() => setView("boss")}><GameArtIcon kind="clanBoss" size={18} />Boss</button>}<button className={view === "territory" ? "active" : ""} onClick={() => setView("territory")}><GameArtIcon kind="worldMap" size={18} />Territory</button><button className={view === "guard" ? "active" : ""} onClick={() => setView("guard")}><GameArtIcon kind="roleDefender" size={18} />Guard</button><button className={view === "notices" ? "active" : ""} onClick={() => setView("notices")}><GameArtIcon kind="clanNotices" size={18} />Notices</button><button className={view === "hall" ? "active" : ""} onClick={() => setView("hall")}><GameArtIcon kind="clanHall" size={18} />Hall</button><button className={view === "mentor" ? "active" : ""} onClick={() => setView("mentor")}><GameArtIcon kind="clanMentor" size={18} />Mentor</button><button className={view === "chat" ? "active" : ""} onClick={() => setView("chat")}><GameArtIcon kind="clanChat" size={18} />Chat</button></div>
        {view === "exchange" && <ClanExchange key={`${character.name}:${clanData.name}`} character={character} clanData={clanData} allItems={allClanItems} onVersionedCharacter={onVersionedCharacter} setClanData={setClanData} />}
        {view === "roster" && <div className="clan-roster">
            {canReviewJoinRequests && <section className="summary-box clan-join-requests"><h3>Join Requests</h3>{clanData.joinRequests.length === 0 ? <p className="hint">No pending join requests.</p> : <div className="clan-request-list">{clanData.joinRequests.map(request => <div className="clan-request-card" key={request.name}><div><strong>{request.name}</strong><small>Lv.{request.level} · {request.specialty} · {request.village}</small><small>Requested {new Date(request.requestedAt).toLocaleString()}</small></div><div className="menu"><button onClick={() => reviewJoinRequest(request, true)} disabled={clanSaveBusy}>Accept</button><button className="danger-button" onClick={() => reviewJoinRequest(request, false)} disabled={clanSaveBusy}>Deny</button></div></div>)}</div>}</section>}
            {sortedMembers.map((member, idx) => {
                const role = clanRoleOf(member, clanData);
                const contrib = clanContribTotal(member);
                const isMe = sameMember(member.name, character.name);
                const isFounderRow = role === "Founder";
                const roleColor = CLAN_ROLE_COLOR[role] ?? "var(--sj-text-secondary)";
                return <div key={member.name} className={`clan-member-row-v2${isMe ? " clan-member-me" : ""}`}>
                    <span className="clan-member-pos">#{idx + 1}</span>
                    <div className="clan-member-info"><span className="clan-member-name">{displayPlayerName(member.name)}{isMe ? <small className="clan-member-you">YOU</small> : ""}</span><span className="clan-member-sub">Lv.{member.level} · {member.specialty}</span></div>
                    <span className="clan-rank-badge" style={{ background: roleColor + "1a", color: roleColor, borderColor: roleColor + "44" }}><GameArtIcon kind={CLAN_ROLE_ART[role] ?? "missionHall"} size={16} /> {role}</span>
                    <div className="clan-contrib-col"><span className="clan-contrib-total">{contrib} pts</span><span className="clan-contrib-breakdown"><GameArtIcon kind="attack" size={14} />{member.battleContrib} <GameArtIcon kind="event" size={14} />{member.eventContrib} <GameArtIcon kind="mission" size={14} />{member.missionContrib}</span></div>
                    <div className="clan-member-actions">
                        {myRole === "Founder" && !isFounderRow && <select className="clan-role-select" aria-label={`Set ${displayPlayerName(member.name)}'s role`} value={role === "Leader" || role === "Officer" ? role : "Member"} disabled={clanSaveBusy} onChange={e => void setMemberRole(member, e.target.value as "Leader" | "Officer" | "Member")}><option value="Member">Member</option><option value="Officer">Officer</option><option value="Leader">Leader</option></select>}
                        {canManageClan(myRole) && !isMe && !isFounderRow && (myRole === "Founder" || role === "Member") && <button className="danger-button clan-kick-btn" title={`Remove ${displayPlayerName(member.name)}`} disabled={Boolean(clanActionBusy)} onClick={() => void runClanAction(`kick:${member.name}`, () => kickMember(member))}>{clanActionBusy === `kick:${member.name}` ? "Removing…" : "Kick"}</button>}
                    </div>
                </div>;
            })}
            <div className="summary-box clan-rank-legend"><strong style={{ fontSize: "0.8rem", color: "var(--sj-text-secondary)" }}>How ranks work</strong><p className="hint">The <strong>Founder</strong> appoints <strong>Leaders</strong> and <strong>Officers</strong>. Leadership can approve join requests, manage the treasury, raise clan buildings, and declare clan wars. Everyone else is a <strong>Member</strong>. Contribution points earned through battles, events, and missions set the roster order.</p></div>
            <div className="menu clan-membership-actions">
                <button className="danger-button" onClick={() => void runClanAction("leave", leaveClan)} disabled={Boolean(clanActionBusy)}>{clanActionBusy === "leave" ? "Leaving…" : "Leave clan"}</button>
            </div>
        </div>}
        {view === "treasury" && <div className="summary-box"><h3><GameArtIcon kind="ryo" size={18} />Clan Treasury</h3><div className="treasury-grid"><p><strong>Ryo:</strong> {clanData.treasury.ryo.toLocaleString()}</p><p><strong>Fate Shards:</strong> {clanData.treasury.fateShards}</p><p><strong>Bone Charms:</strong> {clanData.treasury.boneCharms}</p><p><strong>Aura Stones:</strong> {clanData.treasury.auraStones}</p><p><strong>Mythic Seals:</strong> {clanData.treasury.mythicSeals}</p><p><strong>War Supply:</strong> {clanData.treasury.warSupply.toLocaleString()}</p>{(clanStoresOpen || Number(clanProvisions)>0) && <p><strong>Provisions:</strong> {clanRationsHeld ?? "None stocked yet"}</p>}</div>{clanStoresOpen && <p className="hint"><GameArtIcon kind="rations" size={16} /> Donated <b>ration packs</b> stock <b>Provisions</b>, the clan's war rations. Campaign provisions are optional: leadership may authorize <b>{CLAN_WAR_RATIONS_PER_DAY} rations per war day</b> on the <b>Wars</b> tab for +10% match Clan Points. Existing HP wars keep their daily feeding rule. Cook ration packs at the Noodle Den.</p>}{clanStoresOpen && <p className="hint">{clanRationDonationCapLine(character, storesNow)}</p>}<p className="hint" id="clan-donate-xp-budget">Clan XP from your donations this week: <b>{myDonationXpWeek.toLocaleString()} / {CLAN_DONATION_XP_WEEKLY_CAP.toLocaleString()}</b>. Past the budget, donations still reach the treasury without adding clan XP. It resets Monday 00:00 UTC.</p><label htmlFor="clan-ryo">Donate Ryo <small>(max {CLAN_DONATE_MAX_RYO.toLocaleString()} per donation)</small></label><input id="clan-ryo" type="number" min={1} max={CLAN_DONATE_MAX_RYO} value={donation} onChange={(e) => setDonation(Math.min(CLAN_DONATE_MAX_RYO, Math.max(0, Number(e.target.value))))} /><div className="menu"><button onClick={donateRyo} disabled={donateBusy}>Donate ryo</button><button onClick={() => donateSpecial("fateShards", 1)} disabled={donateBusy}>Donate 1 Fate Shard</button><button onClick={() => donateSpecial("auraStones", 1)} disabled={donateBusy}>Donate 1 Aura Stone</button></div><p className="hint clan-donate-split">Items earn clan XP at sale value, up to 50 a donation. Bone Charms and village supplies go to your Town Hall.</p><label htmlFor="clan-supply">Donate Item</label><select id="clan-supply" value={clanDonateItemId} onChange={(e) => setClanDonateItemId(e.target.value)}><option value="">Choose item</option>{clanInventoryStacks.map(stack => <option key={stack.itemId} value={stack.itemId}>{stack.name} x{stack.count}</option>)}</select>{clanDonateGate.ok !== true && <p className="hint" role="status" id="clan-donate-reason" style={{ color: "#e6c477" }}>{clanDonateGate.reason}. The allowance resets at midnight UTC.</p>}<button type="button" onClick={donateClanItem} disabled={!clanDonateItemId || donateBusy || !clanDonateGate.ok} aria-describedby={clanDonateGate.ok ? undefined : "clan-donate-reason"}>{clanDonateLabel}</button>{clanStoresOpen && <><h4>Donate Rations</h4><p className="hint">You are carrying <b>{clanRationsCarried.toLocaleString()}</b> ration pack{clanRationsCarried === 1 ? "" : "s"}. Every pack becomes one ration in the clan's Provisions.</p>{clanRationBlock && <p className="hint" role="status" id="clan-ration-reason" style={{ color: "#e6c477" }}>{clanRationBlock}</p>}<div className="menu"><button type="button" onClick={donateClanRations} disabled={donateBusy || Boolean(clanRationBlock)} aria-describedby={clanRationBlock ? "clan-ration-reason" : undefined}>{clanRationDonateLabel(clanRationSendCount)}</button></div></>}<h4>Treasury Items</h4>{clanTreasuryItems.length === 0 ? <p className="hint">No donated items yet.</p> : <div className="treasury-grid">{clanTreasuryItems.map(stack => <p key={stack.itemId}><strong>{itemDisplayName(stack.itemId, allClanItems)}:</strong> x{stack.count}</p>)}</div>}{canManageClan(myRole) && <section className="summary-box"><h3>Send Treasury Resources</h3><p className="hint">Clan leadership can send donated resources or items to clan members. A {CLAN_GIFT_TAX_LABEL} transit levy is burned on every resource gift. Mythic Seals cannot be gifted and stay in the treasury.</p>{clanGifts.pending.map(({ gift, requestId }) => (
                        <button key={requestId} onClick={() => void ("itemId" in gift ? sendClanItem(gift, requestId) : sendClanCurrency(gift, requestId))}>
                            Retry gift to {gift.recipientName} · {"itemId" in gift ? itemDisplayName(gift.itemId, allClanItems) : gift.amount.toLocaleString() + " " + (gift.currency === "ryo" ? "ryo" : CLAN_SPECIAL_CURRENCY_LABELS[gift.currency as Exclude<ClanTreasuryCurrencyKey, "ryo">])}
                        </button>
                    ))}
                    <label htmlFor="clan-gift-recipient">Recipient</label><select id="clan-gift-recipient" disabled={!!clanTransferBusy} value={clanSendPlayer} onChange={(e) => setClanSendPlayer(e.target.value)}><option value="">Choose clan member</option>{sortedMembers.map(member => <option key={member.name} value={member.name}>{member.name}</option>)}</select><label htmlFor="clan-gift-resource">Resource</label><select id="clan-gift-resource" disabled={!!clanTransferBusy} value={clanSendCurrency} onChange={(e) => { const next = e.target.value as ClanTreasuryCurrencyKey; setClanSendCurrency(next); setClanSendAmount((prev) => Math.max(prev, CLAN_GIFT_MIN_AMOUNT[next] ?? 1)); }}><option value="ryo">Ryo</option><option value="fateShards">Fate Shards</option><option value="boneCharms">Bone Charms</option><option value="auraStones">Aura Stones</option></select><input type="number" aria-label="Gift amount" min={CLAN_GIFT_MIN_AMOUNT[clanSendCurrency] ?? 1} disabled={!!clanTransferBusy} value={clanSendAmount} onChange={(e) => setClanSendAmount(Number(e.target.value))} /><div className="menu"><button onClick={() => void sendClanCurrency()} disabled={Boolean(clanTransferBusy)}>{clanTransferBusy === "currency" ? "Sending…" : "Send resource"}</button></div><label htmlFor="clan-gift-item">Item</label><select id="clan-gift-item" disabled={!!clanTransferBusy} value={clanSendItemId} onChange={(e) => setClanSendItemId(e.target.value)}><option value="">Choose treasury item</option>{clanTreasuryItems.map(stack => <option key={stack.itemId} value={stack.itemId}>{itemDisplayName(stack.itemId, allClanItems)} x{stack.count}</option>)}</select><button onClick={() => void sendClanItem()} disabled={!clanSendItemId || Boolean(clanTransferBusy)}>{clanTransferBusy === "item" ? "Sending…" : "Send item"}</button></section>}<ClanSealPool key={`${character.name}:${character.clan}`} character={character} beginWalletReceipt={beginWalletReceipt} /></div>}
        {view === "boosts" && <div className="clan-upgrade-grid">{clanXpScaleTiers.map(tier => { const active = clanData.members.length >= tier.min && clanData.members.length <= tier.max; const label = tier.min === 1 && !Number.isFinite(tier.max) ? "All roster sizes" : Number.isFinite(tier.max) ? `${tier.min}-${tier.max} members` : `${tier.min}+ members`; const percent = Math.round(tier.multiplier * 100); return <div key={label} className={`town-upgrade-card clan-upgrade-card ${active ? "active" : ""}`}><div className="town-upgrade-topline"><span className="town-upgrade-icon"><GameArtIcon kind="clanBoost" size={18} /></span><div><strong>{label}</strong><p>{active ? "Full Clan XP" : "Recruitment Tier"}</p></div></div><div className="town-upgrade-bar"><span style={{ width: active ? "100%" : "0%" }} /></div><p className="town-upgrade-desc">Clan mission, war, and boss awards grant {percent}% of their base Clan XP at every roster size. Character rewards are unchanged; Hall buildings provide separate gameplay bonuses.</p><p className="town-upgrade-bonus">Clan XP: <strong>{percent}%</strong></p></div>; })}</div>}
        {view === "upgrades" && <div className="clan-upgrade-grid">
            <div className="summary-box clan-upgrade-intro" style={{ gridColumn: "1 / -1" }}><strong><GameArtIcon kind="blacksmith" size={18} />Clan Buildings</strong><p className="hint">Clan leadership spends the treasury to raise buildings, paid for with Ryo + War Supply (earned from owned territory). Treasury: <strong>{clanData.treasury.ryo.toLocaleString()}</strong> Ryo · <strong>{clanData.treasury.warSupply.toLocaleString()}</strong> War Supply</p></div>
            {CLAN_UPGRADE_DEFS.map(def => {
                const level = clanData.upgrades?.[def.key] ?? 0;
                // A sealed tailed beast lifts built buildings; costs stay on the real level.
                const effective = boostedBuildingLevel(level, beastTails);
                const maxed = isClanUpgradeMaxed(level);
                const cost = clanUpgradeCost(level);
                const canAfford = clanData.treasury.ryo >= cost.ryo && clanData.treasury.warSupply >= cost.warSupply;
                const isLeader = canManageClan(myRole);
                return <div key={def.key} className={`town-upgrade-card clan-upgrade-card ${level > 0 ? "active" : ""}`}>
                    <div className="town-upgrade-topline"><ClanUpgradeIcon upgradeKey={def.key} icon={def.icon} /><div><strong>{def.name}</strong><p>Level {level}{maxed ? " · Max" : ` / ${CLAN_UPGRADE_MAX_LEVEL}`}{effective > level ? ` · counts as ${effective} (sealed beast)` : ""}</p></div></div>
                    <div className="town-upgrade-bar"><span style={{ width: `${(level / CLAN_UPGRADE_MAX_LEVEL) * 100}%` }} /></div>
                    <p className="town-upgrade-desc">{def.desc}</p>
                    <p className="town-upgrade-bonus">Current: <strong>{def.effectLabel(effective)}</strong></p>
                    {!maxed && <p className="hint">Next level: {cost.ryo.toLocaleString()} Ryo + {cost.warSupply} War Supply</p>}
                    {isLeader
                        ? <div className="menu"><button disabled={maxed || !canAfford || Boolean(upgradeBusy)} onClick={() => purchaseUpgrade(def.key)}>{maxed ? "Maxed" : upgradeBusy === def.key ? "Upgrading…" : canAfford ? "Upgrade" : "Not enough"}</button></div>
                        : !maxed && <p className="hint">Only clan leadership can upgrade.</p>}
                </div>;
            })}
        </div>}
        {view === "overview" && character.level >= COAST_MIN_LEVEL && <details open={coastOpen} onToggle={e => setCoastOpen(e.currentTarget.open)}><summary>Coast holdings and Clan Landing</summary>{coastOpen && <Suspense fallback={<p>Reading the coast records…</p>}><CoastClan key={character.name + character.clan} character={character} commit={onVersionedCharacter} /></Suspense>}</details>}
        {view==='overview'&&<ClanOverview key={`${character.name}:${clanData.name}`} character={character} clan={clanData} mentor={mentorView ?? null} bossAvailable={bossTabEnabled} canManage={canManageClan(myRole)} fight={{sharedImages,onRecordBattle,onInventory:()=>setScreen("inventory")}} onOpen={setView} onVersionedCharacter={onVersionedCharacter} onClanChanged={async()=>{const fresh=await fetchClanDataDetailed(clanData.name);if(fresh.ok)setClanData(enhanceClanData(fresh.data));}}/>}
        {view === "missions" && <>
            <p className="hint">Rewards reset weekly. After a claim, only new contributions within the month count toward that goal. Active guards still count.</p>
            {missionBoard === null
                ? <p role="alert">Could not load clan missions. <button onClick={() => setMissionRefresh(n => n + 1)}>Retry</button></p>
                : !missionStatus ? <p role="status">Checking clan missions…</p>
                : <div className="clan-mission-grid">
                {clanMissionDefinitions.map((mission) => {
                    const claimed = missionStatus.paidThisWeek.includes(mission.key);
                    const pending = missionStatus.pending.includes(mission.key);
                    const progress = claimed || pending ? mission.target : Math.max(
                        clanMissionProgress(clanData, mission.key, storesNow, missionStatus.progressSinceClaim[mission.key]),
                        mission.key === "territory" && coastHeld ? 1 : 0,
                    );
                    const complete = progress >= mission.target;
                    const claimable = mission.key !== "territory";

                    return (
                        <div key={mission.key} className="summary-box clan-mission-card">
                            <div className="clan-mission-heading">
                                <ClanMissionIcon missionKey={mission.key} />
                                <div>
                                    <h3>{mission.name}</h3>
                                    <p className="clan-mission-description">{mission.description}</p>
                                </div>
                            </div>
                            <div className="town-upgrade-bar">
                                <span style={{ width: `${Math.min(100, (progress / mission.target) * 100)}%` }} />
                            </div>
                            <p><strong>{Math.min(progress, mission.target).toLocaleString()}</strong> / {mission.target.toLocaleString()}</p>
                            <p className="hint">Reward: {mission.reward}</p>
                            {claimable && (claimed
                                ? <p className="hint" style={{ color: "var(--green-300)", fontWeight: 600 }}>✓ Reward claimed</p>
                                : complete && canManageClan(myRole)
                                    ? <div className="menu"><button onClick={() => void claimClanMission(mission.key)} disabled={clanMissionClaimBusy !== null}>{clanMissionClaimBusy === mission.key ? "Claiming…" : pending ? "Finish claim" : "Claim reward"}</button></div>
                                    : complete
                                        ? <p className="hint">Complete. Clan leadership can claim it.</p>
                                        : null)}
                        </div>
                    );
                })}
            </div>}
        </>}
        {view === "wars" && <><ClanWarsPanel character={character} clanName={clanData.name} provisions={clanProvisions} storesOpen={clanStoresOpen} onOpenTreasury={() => setView("treasury")} setScreen={setScreen} onLaunchBattle={onLaunchClanWarBattle} canProvision={canManageClan(myRole)}/><ClanCampaignHistory history={clanData.campaignHistory} prestige={clanData.campaignPrestige}/></>}
        {view === "rankings" && <ClanRankings character={character} />}
        {view === "boss" && bossTabAvailability !== "unavailable" && (
            <Suspense fallback={<p role="status">Loading the Clan Boss ready room…</p>}>
                <ClanBoss key={JSON.stringify([character.name, character.clan])} character={character} clanmates={clanData.members.filter(m => m.name !== character.name).map(m => m.name)} hostLoadout={towerHostLoadout} sharedImages={sharedImages} onRecordBattle={onRecordBattle} onVersionedCharacter={onVersionedCharacter} />
            </Suspense>
        )}
        {view === "chat" && <ClanChat playerName={character.name} clan={clanData.name} />}
        {view === "mentor" && <div className="summary-box">
            <h3><GameArtIcon kind="clanMentor" size={18} />Mentorship</h3>
            <p className="hint">Guide a recent clan recruit at level 15 or below. When they graduate, reach level 20 or 40, or win their first ranked battle, you earn Honor Seals and clan contribution. They receive Ryo. Sharing a connection voids rewards.</p>
            {mentorView === undefined ? <p role="status">Checking students…</p>
                : mentorView === null ? <div role="alert">Could not load your students. <button onClick={refreshMentors}>Retry students</button></div>
                : <>
                    {mentorView.asStudent.sensei && <p>Your sensei: <strong>{mentorView.asStudent.sensei}</strong></p>}
                    <h4>Your Students</h4>
                    {mentorView.asSensei.students.length === 0 ? <p className="hint">You're not mentoring anyone yet.</p>
                        : <div className="clan-request-list">{mentorView.asSensei.students.map(s => <div className="clan-request-card" key={s.student}>
                            <div>
                                <strong>{s.student}</strong>
                                <small>Claimed: {s.claimed.length === 0 ? "none" : s.claimed.map(m => MENTOR_MILESTONE_LABEL[m] ?? m).join(", ")}</small>
                                {s.claimable.length > 0 && <small style={{ color: "var(--sj-gold-bright)" }}>Ready to claim: {s.claimable.map(m => MENTOR_MILESTONE_LABEL[m] ?? m).join(", ")}</small>}
                            </div>
                            <div className="menu">
                                <button disabled={s.claimable.length === 0 || Boolean(clanActionBusy)} onClick={() => void runClanAction(`mentor-claim:${s.student}`, () => doClaimMentor(s.student))}>
                                    {clanActionBusy === `mentor-claim:${s.student}` ? "Claiming…" : s.claimable.length > 0 ? "Claim" : "No rewards"}
                                </button>
                                <button className="danger-button" disabled={Boolean(clanActionBusy)} onClick={() => void runClanAction(`mentor-release:${s.student}`, () => doReleaseStudent(s.student))}>
                                    {clanActionBusy === `mentor-release:${s.student}` ? "Releasing…" : "Release"}
                                </button>
                            </div>
                        </div>)}</div>}
                    <label htmlFor="mentor-student">Take on a Student</label>
                    <input id="mentor-student" list="mentor-student-options" value={mentorStudentInput} onChange={e => setMentorStudentInput(e.target.value)} placeholder="New clan member name" disabled={Boolean(clanActionBusy)} />
                    <datalist id="mentor-student-options">{sortedMembers.filter(m => m.name !== character.name && m.level <= 15).map(m => <option key={m.name} value={m.name} />)}</datalist>
                    <div className="menu"><button disabled={Boolean(clanActionBusy)} onClick={() => void runClanAction("mentor-assign", doAssignStudent)}>{clanActionBusy === "mentor-assign" ? "Assigning…" : "Take on student"}</button></div>
                </>}
        </div>}
        {view === "territory" && <div className="summary-box"><h3>Clan Territory Control</h3><p className="hint">Territory Control Scrolls come only from shinobi PvP victories in active Clan Wars: each win has a 20% chance to drop exactly 1. Clans hold land on the Unmapped Coast. Declaring a contest for a sector there takes {TERRITORY_CAPTURE_SCROLLS} scrolls from the clan hall, and withdrawing before the fighting opens returns them.</p><p><strong>Your Scrolls:</strong> {personalTerritoryScrolls} · <strong>Clan Hall Scrolls:</strong> {clanTerritoryScrolls} · <strong>Clan War Supply:</strong> {clanData.treasury.warSupply.toLocaleString()}</p><p className="hint">Your village has {villageSectorCount} reward-active sector{villageSectorCount === 1 ? "" : "s"} with {villageSectorWarSupply.toLocaleString()} uncollected War Supply.</p><div className="menu"><button disabled={personalTerritoryScrolls < 1 || donateBusy} onClick={donateAllTerritoryScrollsToClan}>Donate all Territory Scrolls to Clan Hall</button><CacheTurnInButton inline character={character} cache="warSupply" onVersionedCharacter={onVersionedCharacter} /><button disabled={!canSpendTerritoryScrolls || Boolean(clanActionBusy)} onClick={() => void runClanAction("supply", collectTerritoryWarSupply)}>{clanActionBusy === "supply" ? "Collecting…" : "Collect Sector War Supply"}</button></div><Suspense fallback={<p>Reading the coast records…</p>}><CoastClan key={character.name + character.clan + territoryRefresh} character={character} commit={onVersionedCharacter} /></Suspense></div>}
        {view === "notices" && <div className="summary-box town-notice-board"><h3>Clan Notice Board</h3><p className="hint">Clan Head, leaders, officers, and Clan Elders can post tactical clan notices for members.</p><div className="treasury-grid"><div><label htmlFor="clan-type">Type</label><select id="clan-type" value={clanNoticeType} onChange={(event) => setClanNoticeType(event.target.value as NoticePostType)}><option value="clan">Clan Notice</option><option value="raid">Raid Target</option><option value="guard">Guard Request</option><option value="trade">Trade / Supply</option><option value="general">General</option></select></div><div><label htmlFor="clan-sector">Sector Optional</label><input id="clan-sector" type="number" min={1} max={MAX_WILD_SECTOR} value={clanNoticeSector} onChange={(event) => setClanNoticeSector(event.target.value)} placeholder={`1-${MAX_WILD_SECTOR}`} /></div></div><label htmlFor="clan-title">Title</label><input id="clan-title" value={clanNoticeTitle} maxLength={70} onChange={(event) => setClanNoticeTitle(event.target.value)} placeholder="Example: Prepare Sector 33 raid team" /><label htmlFor="clan-message">Message</label><textarea id="clan-message" value={clanNoticeBody} maxLength={500} onChange={(event) => setClanNoticeBody(event.target.value)} placeholder="Post clan plans, resource needs, guard rotations, or war instructions." /><button onClick={() => void postClanNotice()} disabled={!clanNoticeTitle.trim() || !clanNoticeBody.trim()}>Post clan notice</button><div className="notice-board-list">{clanData.notices.length === 0 ? <p className="hint">No clan notices posted yet.</p> : clanData.notices.map(notice => { const canEditNotice = canManageClan(myRole) || notice.author === character.name; return <div key={notice.id} className={`notice-post ${notice.pinned ? "pinned" : ""}`}><div className="notice-post-head"><span>{notice.pinned ? "Pinned " : ""}{noticeTypeLabel(notice.type)}</span><small>{new Date(notice.createdAt).toLocaleString()} · {notice.author} · {notice.authorRole}</small></div><strong>{notice.title}</strong><p>{notice.body}</p>{notice.sector && <small>Sector {notice.sector}</small>}{canEditNotice && <div className="menu"><button onClick={() => void toggleClanNoticePin(notice.id)}>{notice.pinned ? "Unpin" : "Pin"}</button><button className="danger-button" onClick={() => void removeClanNotice(notice.id)}>Delete</button></div>}</div>; })}</div></div>}
        {view === "guard" && <div className="summary-box"><h3><GameArtIcon kind="roleDefender" size={18} />Village Guard</h3><p className="hint">Queue as a guard to defend <strong>{character.village}</strong>. Town Hall defense bonus applies while you are queued.</p><button className={character.guardQueued ? "danger-button" : ""} onClick={toggleGuard} disabled={guardBusy} style={{ marginBottom: 12 }}>{guardBusy ? "Updating…" : character.guardQueued ? "Leave guard queue" : "Queue as Village Guard"}</button><h4>Active Guards for {character.village} ({guardList.length})</h4>{guardList.length === 0 ? <p className="hint">No active guards. Village is undefended.</p> : <div className="clan-guard-list">{guardList.map(g => <div key={g.name} className="clan-guard-row"><span><GameArtIcon kind="roleDefender" size={18} /><strong>{g.name}</strong></span><span className="clan-guard-lvl">Lv. {g.level}{g.defenseBonusPercent ? ` · DEF +${g.defenseBonusPercent.toFixed(1)}%` : ""}</span></div>)}</div>}</div>}
        {view === "hall" && <div className="summary-box clan-visual-hall"><ClanImageMark image={clanData.image} name={clanData.name} village={clanData.village} frame={!!character.clanExchangePurchases?.oneTime?.clanBannerFrame||!!clanData.campaignPrestige?.earnedBanners?.length} /><ClanHallTierArt name={hall.name} icon={hall.icon} /><div><h3>{hall.name}</h3><p>{hall.desc}</p><p className="hint">Doctrine: <DoctrineCrest doctrine={clanData.doctrine ?? "none"} size={20} /> <strong>{doctrineName(clanData.doctrine ?? "none")}</strong></p><p className="hint">Hall tier grows automatically from clan level: Camp → Dojo → Compound → Fortress → Citadel.</p>{clanData.program?.hallRestored&&<p className="clan-overview-earned"><GameArtIcon kind="clanHall" size={22}/>Restored Hall · Built together by clan members</p>}</div></div>}
        {view === "hall" && canManageClan(myRole) && <div className="summary-box"><h3><GameArtIcon kind="mission" size={18} />Recruitment Pitch</h3><p className="hint">Shown to players browsing for a clan. Make your case (max 300 characters).</p><textarea aria-label="Recruitment message" value={recruitmentDraft} maxLength={300} rows={3} onChange={e => setRecruitmentDraft(e.target.value)} placeholder="e.g. Active war clan. We fight clan wars daily, and our veterans mentor newcomers. Join us!" /><div className="menu"><button onClick={() => void saveRecruitment()}>Save pitch</button></div></div>}
        {myRole === "Founder" && <div className="menu" style={{ marginTop: 12 }}>
            <button className="danger-button" onClick={deleteClan} disabled={clanDeleteBusy || clanSaveBusy || Boolean(clanActionBusy)}>{clanDeleteBusy ? "Deleting clan…" : "Delete clan"}</button>
        </div>}
    </div>;
}

// -- Expanded Town Hall state ----------------------------------------------
