import { useState } from "react";
import { usePanelConfirm } from "./GameAlert";

/*
 * Admin: one clan's objective state, with the narrow repairs the server
 * allows (api/admin/_clan-objective-admin.ts). Each repair changes one field,
 * moves no currency, needs a confirm and a reason, and is audited.
 */
type ObjectiveState = {
    clan: string; level: number;
    hallTier: { stored: number; allowedByLevel: number };
    run: { name: string; status: string; startedAt: number } | null;
    finale: unknown; rival: { clan?: string } | null;
    blade: { name: string | null; holder: { slug: string; until: number } | null } | null;
    blade2?: { name: string | null; holder: { slug: string; until: number } | null } | null;
    beastSeal: { beastId: string; tails: number; until: number; hosts: string[] } | null;
};
const HALLS = ["Camp", "Dojo", "Compound", "Fortress", "Citadel"];
const when = (at: number) => new Date(at).toISOString().slice(0, 16);
const URL = "/api/admin/clan-boss-operations";

export function AdminClanObjectiveTools({ adminPw, reason, box }: { adminPw: string; reason: string; box: React.CSSProperties }) {
    const [clan, setClan] = useState("");
    const [state, setState] = useState<ObjectiveState | null>(null);
    const ask = usePanelConfirm(state);
    const [status, setStatus] = useState("");
    const [tier, setTier] = useState(0);

    async function call(init?: RequestInit, label = "") {
        try {
            const r = await fetch(init ? URL : `${URL}?clan=${encodeURIComponent(clan.trim())}`, { ...init, headers: { "Content-Type": "application/json", "x-admin-password": adminPw } });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
            setState(data.objective);
            setTier(data.objective.hallTier.stored);
            setStatus(label && `${label}: done, audited.`);
        } catch (e) {
            setStatus(`X ${(e as Error).message}`);
        }
    }
    const post = async (label: string, body: Record<string, unknown>) => {
        if (state && await ask(`${label} for ${state.clan}?`, { title: "Clan objective", confirmLabel: "Apply change" })) {
            void call({ method: "POST", body: JSON.stringify({ action: "repair-clan-objective", ...body, clan: state.clan, reason, confirm: true }) }, label);
        }
    };
    const s = state;

    return (
        <div style={box}>
            <strong>Clan objective</strong>{" "}
            <input aria-label="Clan name" value={clan} onChange={(e) => setClan(e.target.value)} placeholder="Clan name" maxLength={64} />{" "}
            <button type="button" disabled={!adminPw || !clan.trim()} onClick={() => void call()}>Load</button>
            {status && <p role="status">{status}</p>}
            {s && (
                <div>
                    <p>{s.clan} · level {s.level} · hall {HALLS[s.hallTier.stored]} (max {HALLS[s.hallTier.allowedByLevel]}) · objective {s.run ? `${s.run.name}, ${s.run.status}, since ${when(s.run.startedAt)}` : "none"}{s.finale ? " · finale open" : ""} · rival {s.rival?.clan ?? "none"}</p>
                    <p>Blade holder {s.blade?.holder ? `${s.blade.holder.slug} until ${when(s.blade.holder.until)}` : "none"}{s.blade2 ? ` · second blade ${s.blade2.holder ? `${s.blade2.holder.slug} until ${when(s.blade2.holder.until)}` : "none"}` : ""} · beast {s.beastSeal ? `${s.beastSeal.beastId} (${s.beastSeal.tails}) until ${when(s.beastSeal.until)}, hosts ${s.beastSeal.hosts.join(", ") || "none"}` : "none"}</p>
                    <button type="button" disabled={!s.run} onClick={() => post("Reset the objective", { action: "reset-clan-objective" })}>Reset objective</button>{" "}
                    <button type="button" disabled={!s.blade?.holder && !s.blade2?.holder} onClick={() => post("Clear the blade holder", { repair: "clear-blade-holder" })}>Clear blade holder</button>{" "}
                    <button type="button" disabled={!s.beastSeal} onClick={() => post("End the beast seal", { repair: "end-beast-seal" })}>End beast seal</button>{" "}
                    <button type="button" disabled={!s.rival} onClick={() => post("Clear the rival", { repair: "clear-rival" })}>Clear rival</button>{" "}
                    <select aria-label="Clan hall tier" value={tier} onChange={(e) => setTier(Number(e.target.value))}>
                        {HALLS.slice(0, s.hallTier.allowedByLevel + 1).map((name, index) => <option key={name} value={index}>{name}</option>)}
                    </select>{" "}
                    <button type="button" disabled={tier === s.hallTier.stored} onClick={() => post(`Set the hall to ${HALLS[tier]}`, { repair: "set-hall-tier", hallTier: tier })}>Set hall</button>
                </div>
            )}
        </div>
    );
}
