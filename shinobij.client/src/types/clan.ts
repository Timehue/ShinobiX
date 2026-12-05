/*
 * Clan data shapes — membership, notice board, treasury, upgrades, war
 * records, and the persisted/enhanced clan document.
 *
 * Pure type declarations extracted verbatim from App.tsx (erased at compile
 * time, so this move carries no runtime behavior). These types were App-local
 * (never on the "../App" surface); App.tsx now type-imports them back. Lifting
 * them here unblocks extracting the pure clan-math helpers into lib/.
 */

import type { TreasuryItemStack } from "../lib/items";
import type { ClanDoctrine } from "../lib/clan-doctrines";
import type {ClanCampaignRecord,ClanCampaignPrestige} from '../../../shared/clan-campaign-history';
import type {ClanProgram} from '../../../shared/clan-program';

export type ClanMemberEntry = {
    name: string; village: string; level: number; specialty: string;
    battleContrib: number; eventContrib: number; missionContrib: number;
    isFounder: boolean; month: string;
};
export type ClanData = {
    name: string; village: string; founderName: string;
    image?: string;
    doctrine?: ClanDoctrine;
    /** A sealed tailed beast (server-owned; shared/beast-seal.ts). */
    beastSeal?: unknown;
    recruitment?: string; // leader-written pitch shown to clan-seekers in the browse
    createdAt: number; members: ClanMemberEntry[];
    campaignHistory?:ClanCampaignRecord[];
    campaignPrestige?:ClanCampaignPrestige;
    program?:ClanProgram;
};
export type ClanJoinRequest = ClanMemberEntry & { requestedAt: number };
export type NoticePostType = "order" | "clan" | "raid" | "guard" | "medic" | "trade" | "general";
export type NoticePost = {
    id: string;
    type: NoticePostType;
    title: string;
    body: string;
    author: string;
    authorRole: string;
    createdAt: number;
    pinned?: boolean;
    sector?: number;
};
export type ClanRole = "Founder" | "Leader" | "Officer" | "Elite Member" | "Member" | "Recruit";
export type ClanUpgradeKey = "trainingGrounds" | "warRoom" | "treasury" | "petDen" | "medicalWing" | "blacksmith" | "scoutNetwork";
export type ClanUpgradeLevels = Record<ClanUpgradeKey, number>;
// provisions = the clan mirror of Village Stores rations (server-credited only; api/_clan-save-validate.ts).
export type ClanTreasury = { ryo: number; fateShards: number; boneCharms: number; auraStones: number; mythicSeals: number; warSupply: number; provisions?: number; items: TreasuryItemStack[]; };
export type ClanTreasuryCurrencyKey = Exclude<keyof ClanTreasury, "items" | "warSupply" | "provisions">;
export type ClanWarRecord = { opponent: string; result: "Won" | "Lost" | "Draw"; finalScore: string; topAttacker: string; topDefender: string; mvpClan: string; reward: string; date: string; endedAt?: number; warCrateId?: string; };
export type EnhancedClanData = ClanData & { level: number; xp: number; treasury: ClanTreasury; upgrades: ClanUpgradeLevels; warHistory: ClanWarRecord[]; activeWar?: { opponentClan: string; enemyVillage: string; ourScore: number; enemyScore: number; startedAt: number; endsAt: number; }; roleOverrides?: Record<string, ClanRole>; joinRequests: ClanJoinRequest[]; notices: NoticePost[]; };
