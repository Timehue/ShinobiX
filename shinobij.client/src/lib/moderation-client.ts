import type { PaymentReversal } from "../components/PaymentReversalsList";
import { canonicalAdminPlayerKey } from "./admin-player-save-owner";

type ModBanRecord = { until: number; reason: string; by: string; at: number; permanent?: boolean };
type ModSilenceRecord = { until: number; reason: string; by: string; at: number };
type ModIpRecord = { lastIp: string; ips: string[]; lastSeenAt: number };
type ModFpRecord = { lastFp: string; fps: string[]; lastSeenAt: number };
type ModAuditEntry = { ts: number; actor: string; action: string; target: string; detail?: string };
type ModLookupResult = {
    target: string;
    ipRecord: ModIpRecord | null;
    fpRecord: ModFpRecord | null;
    linkedByIp: string[];
    linkedByFp: string[];
    linkedByBoth: string[];
    perIp: Array<{ ip: string; names: string[] }>;
    perFp: Array<{ fp: string; names: string[] }>;
};
type ModSnapshot = {
    target: string;
    exists: boolean;
    snapshot?: {
        level: number; village: string; clan: string; specialty: string; rank: string;
        ryo: number; xp: number; totalPvpKills: number; totalAiKills: number;
        hospitalized: boolean; createdAt: unknown; lastSeenAt: number; currentSector: number; online: boolean;
    };
    ban?: ModBanRecord | null;
    silence?: ModSilenceRecord | null;
};
export type ModChatMessage = { author: string; text: string; ts: number; rank?: string; level?: number };
export type ModReport = {
    id: string; createdAt: number; reporter: string;
    targetType: string; category: string;
    targetName: string | null; targetId: string | null;
    targetVersion?: string;
    context: string | null; note: string | null; status: string;
    /** Server copy of a reported sector chat line (those fade within the hour). */
    evidence?: { name: string; text: string; ts: number };
};

type Entry = Record<string, unknown>;
type Standing<T> = { name: string; record: T };
export type ModerationLists = {
    bans: Standing<ModBanRecord>[];
    silences: Standing<ModSilenceRecord>[];
    audit: ModAuditEntry[];
    paymentReversals: PaymentReversal[];
    paymentReversalsUnavailable?: boolean;
};
export type PlayerReview = { lookup: ModLookupResult; snapshot: ModSnapshot };
export type SignalSearch = { kind: "ip" | "fp"; value: string; names: string[] };

function object(value: unknown): value is Entry {
    return !!value && typeof value === "object" && !Array.isArray(value);
}
function strings(value: unknown): value is string[] {
    return Array.isArray(value) && value.every(name => typeof name === "string");
}
function rows(value: unknown, valid: (item: Entry) => boolean): boolean {
    return Array.isArray(value) && value.every(item => object(item) && valid(item));
}
function textFields(item: Entry, ...keys: string[]): boolean {
    return keys.every(k => typeof item[k] === "string");
}
function restriction(record: unknown) {
    return object(record) && (record.permanent === true || Number.isFinite(record.until)) && textFields(record, "reason", "by");
}
function invalid(): never {
    throw new Error("The server sent an incomplete or mismatched response. Refresh and try again.");
}

// Mutations require a positive receipt. A failed read must stay distinguishable
// from an empty queue, including when a proxy returns a successful HTML page.
async function request(adminPw: string, path: string, method: "GET" | "POST" | "DELETE", body?: Entry) {
    if (!adminPw) throw new Error("Admin password missing.");
    const res = await fetch(path, {
        method,
        headers: { "x-admin-password": adminPw, ...(body && { "Content-Type": "application/json" }) },
        ...(body && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(20_000),
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok || (object(data) && (data.ok === false || data.error))) {
        throw new Error(object(data) && typeof data.error === "string" && data.error
            ? data.error : res.ok ? "The request was declined." : `HTTP ${res.status}`);
    }
    return object(data) ? data : invalid();
}

const endpoint = "/api/admin/moderation";
function send(adminPw: string, kind: string, fields: Entry) {
    return request(adminPw, endpoint, "POST", { ...fields, kind, password: adminPw, actor: "admin" });
}

export async function moderationLists(adminPw: string): Promise<ModerationLists> {
    const data = await request(adminPw, endpoint, "GET");
    const standing = (row: Entry) => typeof row.name === "string" && !!row.name && restriction(row.record);
    if (!rows(data.bans, standing) || !rows(data.silences, standing)
        || !rows(data.audit, row => Number.isFinite(row.ts) && textFields(row, "actor", "action", "target")
            && (row.detail == null || typeof row.detail === "string"))) invalid();
    // This lookup can fail independently of the rest of the desk.
    if (data.paymentReversalsUnavailable || !rows(data.paymentReversals, row =>
        textFields(row, "transactionId", "state", "kind", "playerName") && Number.isFinite(row.shortfall)
        && (row.note == null || typeof row.note === "string"))) {
        data.paymentReversalsUnavailable = true;
        data.paymentReversals = [];
    }
    return data as ModerationLists;
}

export async function openReports(adminPw: string): Promise<ModReport[]> {
    const { reports } = await request(adminPw, "/api/report", "GET");
    if (!rows(reports, r => textFields(r, "id", "reporter", "category", "targetType") && !!r.id
        && Number.isFinite(r.createdAt) && ["targetName", "targetId", "context", "note"].every(k => r[k] == null || typeof r[k] === "string")
        && (r.evidence == null || (object(r.evidence) && textFields(r.evidence, "name", "text") && Number.isFinite(r.evidence.ts))))) invalid();
    return reports as ModReport[];
}

export async function reviewPlayer(adminPw: string, target: string): Promise<PlayerReview> {
    const key = canonicalAdminPlayerKey(target);
    if (!key) throw new Error("Enter a player name.");
    const [lookup, snapshot] = await Promise.all([
        send(adminPw, "lookup", { target }),
        send(adminPw, "snapshot", { target }),
    ]);
    const { ipRecord, fpRecord } = lookup;
    const stats = snapshot.snapshot;
    if (lookup.target !== key || snapshot.target !== key
        || ![lookup.linkedByIp, lookup.linkedByFp, lookup.linkedByBoth].every(strings)
        || !rows(lookup.perIp, row => typeof row.ip === "string" && strings(row.names))
        || !rows(lookup.perFp, row => typeof row.fp === "string" && strings(row.names))
        || (ipRecord != null && (!object(ipRecord) || typeof ipRecord.lastIp !== "string" || !Number.isFinite(ipRecord.lastSeenAt)))
        || (fpRecord != null && (!object(fpRecord) || typeof fpRecord.lastFp !== "string" || !strings(fpRecord.fps)))
        || typeof snapshot.exists !== "boolean"
        || (snapshot.exists && (!object(stats) || !textFields(stats, "village", "clan", "specialty", "rank")
            || ![stats.level, stats.ryo, stats.totalPvpKills, stats.totalAiKills, stats.lastSeenAt, stats.currentSector].every(Number.isFinite)))
        || (snapshot.ban != null && !restriction(snapshot.ban)) || (snapshot.silence != null && !restriction(snapshot.silence))) invalid();
    return { lookup: lookup as ModLookupResult, snapshot: snapshot as ModSnapshot };
}

export async function findAccounts(adminPw: string, kind: "ip" | "fp", value: string): Promise<SignalSearch> {
    const key = kind === "fp" ? value.toLowerCase() : value;
    const data = await send(adminPw, `reverse-${kind}`, { [kind]: key });
    if (data[kind] !== key || !strings(data.names)) invalid();
    return { kind, value, names: data.names };
}

export async function villageMessages(adminPw: string, village: string): Promise<ModChatMessage[]> {
    const data = await send(adminPw, "fetch-village-chat", { village });
    if (data.village !== village || !rows(data.messages, m => textFields(m, "author", "text") && Number.isFinite(m.ts))) invalid();
    return data.messages as ModChatMessage[];
}

export async function resolvePlayerReport(adminPw: string, id: string) {
    const data = await request(adminPw, "/api/report", "DELETE", { id });
    if (data.ok !== true) invalid();
}

export async function submitModeration(adminPw: string,
    kind: "ban" | "unban" | "silence" | "unsilence" | "kick" | "delete-chat-message", fields: Entry) {
    const data = await send(adminPw, kind, fields);
    if (data.ok !== true) invalid();
    return { releaseIncomplete: Array.isArray(data.releaseFailures) && data.releaseFailures.length > 0 };
}
