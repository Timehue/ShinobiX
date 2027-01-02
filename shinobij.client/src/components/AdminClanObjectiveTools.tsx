import { useState } from "react";
import { clanSlug } from "../lib/clan-api";
import { useAdminView } from "../lib/use-admin-view";
import { gameConfirm } from "./GameAlert";

/*
 * Admin: one clan's objective state, with the narrow repairs the server
 * allows (api/admin/_clan-objective-admin.ts). Each repair changes one field,
 * moves no currency, needs a confirm and a reason, and is audited.
 */
type ObjectiveState = {
    clan: string; level: number;
    hallTier: { stored: number; allowedByLevel: number };
    run: { runId: string; name: string; status: string; startedAt: number; payout?: { paidAt?: number } } | null;
    finale: { active?: { towerRunId: string } } | null; rival: { clan?: string } | null;
    blade: { name: string | null; holder: { slug: string; until: number } | null } | null;
    blade2?: { name: string | null; holder: { slug: string; until: number } | null } | null;
    beastSeal: { beastId: string; tails: number; until: number; hosts: string[] } | null;
};
const HALLS = ["Camp", "Dojo", "Compound", "Fortress", "Citadel"];
const when = (at: number) => new Date(at).toISOString().slice(0, 16);
const URL = "/api/admin/clan-boss-operations";

type Change = {
    action?: "reset-clan-objective";
    repair?: "set-hall-tier" | "clear-blade-holder" | "clear-rival" | "end-beast-seal";
    hallTier?: number;
};
const validTime = (time: number) => Number.isFinite(time) && Math.abs(time) <= 8.64e15;

function validObjective(s: ObjectiveState | null, clan: string): s is ObjectiveState {
    if (!s || typeof s.clan !== "string" || clanSlug(s.clan) !== clanSlug(clan) || !Number.isFinite(s.level)) return false;
    const hall = s.hallTier;
    if (!hall || !Number.isInteger(hall.stored) || !Number.isInteger(hall.allowedByLevel)
        || hall.stored < 0 || hall.stored > hall.allowedByLevel || hall.allowedByLevel >= HALLS.length) return false;
    if (s.run !== null && (!s.run || typeof s.run.name !== "string" || !validTime(s.run.startedAt)
        || typeof s.run.runId !== "string" || !s.run.runId || !["filling", "finale", "won"].includes(s.run.status))) return false;
    const fight = s.finale?.active?.towerRunId;
    if (s.finale?.active && (typeof fight !== "string" || !fight)) return false;
    if (s.rival !== null && typeof s.rival?.clan !== "string") return false;
    for (const blade of [s.blade, s.blade2]) {
        if (blade != null && blade.holder !== null && (typeof blade.holder?.slug !== "string" || !validTime(blade.holder.until))) return false;
    }
    const seal = s.beastSeal;
    return s.blade !== undefined && (seal === null || (!!seal && typeof seal.beastId === "string" && validTime(seal.until)
        && Number.isFinite(seal.tails) && Array.isArray(seal.hosts) && seal.hosts.every(host => typeof host === "string")));
}

function repaired(before: ObjectiveState, change: Change, next: ObjectiveState) {
    switch (change.repair) {
        case "clear-blade-holder": return !next.blade?.holder && !next.blade2?.holder;
        case "clear-rival": return next.rival === null;
        case "end-beast-seal": return next.beastSeal === null;
        case "set-hall-tier": return next.hallTier.stored === change.hallTier;
        default: return change.action === "reset-clan-objective" && !next.finale
            && (before.run?.status === "won" ? next.run === null
                : next.run?.runId === before.run?.runId && next.run?.status === "filling");
    }
}

export function AdminClanObjectiveTools({ adminPw, reason, box }: { adminPw: string; reason: string; box: React.CSSProperties }) {
    const [clan, setClan] = useState("");
    const [selection, setSelection] = useState<number | null>(null);
    const { request, view: s, message: status, busy } = useAdminView<ObjectiveState>(adminPw, clan);
    const tier = selection ?? s?.hallTier.stored ?? 0;
    const pending = s?.run?.status === "won" && !!s.run.payout && !s.run.payout.paidAt;

    function call(change?: Change, label = "") {
        if (!adminPw || busy || clanSlug(clan) === "clan-") return;
        if (change && (!s || !reason || (change.action && pending))) return;
        const body = change && s ? {
            action: "repair-clan-objective", ...change, clan: s.clan, reason, confirm: true,
            ...(change.action ? { expectedRunId: s.run?.runId, expectedStatus: s.run?.status,
                expectedFight: s.finale?.active?.towerRunId ?? null } : {}),
        } : null;
        void request(async signal => {
            setSelection(null);
            const headers = { "Content-Type": "application/json", "x-admin-password": adminPw };
            const r = await fetch(body ? URL : `${URL}?clan=${encodeURIComponent(clan.trim())}`,
                body ? { method: "POST", headers, signal, body: JSON.stringify(body) } : { headers, signal });
            const data = await r.json();
            if (!r.ok || data?.ok !== true) throw new Error(data?.error ?? `HTTP ${r.status}`);
            if (!validObjective(data.objective, clan) || (change && s
                && (data.clan !== s.clan || !repaired(s, change, data.objective)))) throw new Error("Clan objective details did not match.");
            return data.objective;
        }, label && `${label}: done, audited.`, change && s ? signal => gameConfirm(`${label} for ${s.clan}?`, {
            title: "Clan objective", confirmLabel: "Apply change", danger: true, initialFocus: "cancel", signal,
        }) : undefined);
    }
    const post = (label: string, change: Change) => call(change, label);

    return (
        <div style={box}>
            <strong>Clan objective</strong>{" "}
            <input aria-label="Clan name" disabled={busy} value={clan} onChange={(e) => { setClan(e.target.value); setSelection(null); }} placeholder="Clan name" maxLength={64} />{" "}
            <button type="button" disabled={!adminPw || busy || clanSlug(clan) === "clan-"} onClick={() => call()}>Load</button>
            {status && <p role="status">{status}</p>}
            {s && (
                <div>
                    <p>{s.clan} · level {s.level} · hall {HALLS[s.hallTier.stored]} (max {HALLS[s.hallTier.allowedByLevel]}) · objective {s.run ? `${s.run.name}, ${s.run.status}, since ${when(s.run.startedAt)}` : "none"}{s.finale ? " · finale open" : ""} · rival {s.rival?.clan ?? "none"}</p>
                    <p>Blade holder {s.blade?.holder ? `${s.blade.holder.slug} until ${when(s.blade.holder.until)}` : "none"}{s.blade2 ? ` · second blade ${s.blade2.holder ? `${s.blade2.holder.slug} until ${when(s.blade2.holder.until)}` : "none"}` : ""} · beast {s.beastSeal ? `${s.beastSeal.beastId} (${s.beastSeal.tails}) until ${when(s.beastSeal.until)}, hosts ${s.beastSeal.hosts.join(", ") || "none"}` : "none"}</p>
                    {pending && <p role="status">Finale rewards are pending. Settle the win before resetting the objective.</p>}
                    <button type="button" disabled={busy || !s.run || pending} onClick={() => post("Reset the objective", { action: "reset-clan-objective" })}>Reset objective</button>{" "}
                    <button type="button" disabled={busy || (!s.blade?.holder && !s.blade2?.holder)} onClick={() => post("Clear the blade holder", { repair: "clear-blade-holder" })}>Clear blade holder</button>{" "}
                    <button type="button" disabled={busy || !s.beastSeal} onClick={() => post("End the beast seal", { repair: "end-beast-seal" })}>End beast seal</button>{" "}
                    <button type="button" disabled={busy || !s.rival} onClick={() => post("Clear the rival", { repair: "clear-rival" })}>Clear rival</button>{" "}
                    <select aria-label="Clan hall tier" disabled={busy} value={tier} onChange={(e) => setSelection(Number(e.target.value))}>
                        {HALLS.slice(0, s.hallTier.allowedByLevel + 1).map((name, index) => <option key={name} value={index}>{name}</option>)}
                    </select>{" "}
                    <button type="button" disabled={busy || tier === s.hallTier.stored} onClick={() => post(`Set the hall to ${HALLS[tier]}`, { repair: "set-hall-tier", hallTier: tier })}>Set hall</button>
                </div>
            )}
        </div>
    );
}
