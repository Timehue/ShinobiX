import { useCallback, useEffect, useState } from "react";
import { useAdminView } from "../lib/use-admin-view";
import { gameConfirm } from "./GameAlert";

type Action = "arm" | "stand-down" | "awaken-now" | "resolve" | "set-target";
type CrisisProjection = {
    crisisId: string;
    runId: string;
    status: "dormant" | "armed" | "active" | "resolved";
    phase: string;
    revision: number;
    targetPerVillage: number;
    totalDefenses: number;
    totalTarget: number;
    awakenedBy: string | null;
    totalShinobiDefenses?: number;
    totalCompanionDefenses?: number;
};

export type AdminWorldCrisisConfig = {
    endpoint: string;
    crisisId: string;
    rearmAfterResolution?: boolean;
    targetRange: [number, number];
    title: string;
    description: string;
    loadingLabel: string;
    loadError: string;
    actionError: string;
    armLabel: string;
    creditPlaceholder: string;
    awakenedLabel: string;
    panelColors: [string, string, string];
    confirm: Record<"awaken-now" | "resolve" | "stand-down", string>;
    showOperationSplit?: boolean;
};

function isCrisis(value: unknown, config: AdminWorldCrisisConfig): value is CrisisProjection {
    const crisis = value as CrisisProjection | null;
    if (crisis?.crisisId !== config.crisisId || typeof crisis.runId !== "string" || !crisis.runId
        || !["dormant", "armed", "active", "resolved"].includes(crisis.status)
        || typeof crisis.phase !== "string" || !crisis.phase
        || (crisis.awakenedBy !== null && typeof crisis.awakenedBy !== "string")
        || !Number.isSafeInteger(crisis.revision) || crisis.revision < 1
        || !Number.isSafeInteger(crisis.targetPerVillage) || crisis.targetPerVillage < config.targetRange[0]
        || crisis.targetPerVillage > config.targetRange[1] || crisis.totalTarget !== crisis.targetPerVillage * 4
        || !Number.isSafeInteger(crisis.totalDefenses) || crisis.totalDefenses < 0 || crisis.totalDefenses > crisis.totalTarget) return false;
    if (!config.showOperationSplit) return true;
    const shinobi = crisis.totalShinobiDefenses;
    const pets = crisis.totalCompanionDefenses;
    return typeof shinobi === "number" && typeof pets === "number"
        && Number.isSafeInteger(shinobi) && shinobi >= 0 && Number.isSafeInteger(pets) && pets >= 0
        && shinobi + pets === crisis.totalDefenses;
}

type Override = { action: Action; targetPerVillage: number; creditPlayer?: string; reason: string };

function expectedChange(old: CrisisProjection, next: CrisisProjection, input: Override, config: AdminWorldCrisisConfig) {
    const expectedStatus: Record<Action, CrisisProjection["status"]> = {
        arm: "armed", "stand-down": "dormant", "awaken-now": "active", resolve: "resolved", "set-target": old.status,
    };
    const newRun = input.action === "arm" && config.rearmAfterResolution === true;
    return next.revision > old.revision && next.status === expectedStatus[input.action]
        && (newRun ? next.runId !== old.runId : next.runId === old.runId)
        && next.targetPerVillage === input.targetPerVillage;
}

export function AdminWorldCrisisControlPanel({ adminPw, config }: { adminPw: string; config: AdminWorldCrisisConfig }) {
    const { view: crisis, request, busy, message } = useAdminView<CrisisProjection>(adminPw, config.endpoint);
    const refresh = useCallback(() => request(async signal => {
        const response = await fetch(`${config.endpoint}?fresh=1`, { cache: "no-store", signal });
        const data = await response.json().catch(() => null);
        if (!response.ok || !isCrisis(data?.crisis, config)) throw new Error(data?.error ?? config.loadError);
        return data.crisis;
    }), [config, request]);
    useEffect(() => {
        const start = window.setTimeout(() => { void refresh(); }, 0);
        return () => window.clearTimeout(start);
    }, [refresh]);

    function apply(input: Override) {
        if (!crisis || busy) return;
        const { action } = input;
        const question = action === "arm" && crisis.status === "resolved"
            ? "Arm a new crisis? This starts a new run with empty defense totals."
            : action === "awaken-now" || action === "resolve" || action === "stand-down" ? config.confirm[action] : "";
        void request(async signal => {
            const response = await fetch(config.endpoint, {
                method: "POST", signal,
                headers: { "Content-Type": "application/json", "x-admin-password": adminPw },
                body: JSON.stringify({ ...input, expectedRunId: crisis.runId, expectedRevision: crisis.revision }),
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || data?.ok !== true || !isCrisis(data.crisis, config)
                || !expectedChange(crisis, data.crisis, input, config)) throw new Error(data?.error ?? config.actionError);
            return data.crisis;
        }, next => `✓ ${action} applied at revision ${next.revision}.`, question ? signal => gameConfirm(question, {
            title: `${config.title} Override`, confirmLabel: "Apply Override", danger: true, signal,
        }) : undefined);
    }

    const [borderColor, background, headingColor] = config.panelColors;
    return (
        <section className="card" style={{ padding: 12, borderColor, background }}>
            <h4 style={{ margin: "0 0 5px", color: headingColor }}>{config.title}{" "}
                <button type="button" disabled={!adminPw || busy || (!crisis && !message)} onClick={() => void refresh()}>Refresh</button>
            </h4>
            <p style={{ margin: "0 0 9px", color: "#9aa3b2", fontSize: ".72rem" }}>{config.description}</p>
            {crisis && <CrisisControls key={crisis.runId + ":" + crisis.revision} crisis={crisis} config={config} apply={apply} busy={busy} />}
            {!crisis && adminPw && !message && <p>{config.loadingLabel}</p>}
            {message && <p role={busy || crisis ? "status" : "alert"} style={{ margin: "8px 0 0", color: busy ? "#9aa3b2" : crisis ? "#86efac" : "#f87171", fontSize: ".74rem" }}>{message}</p>}
        </section>
    );
}

function CrisisControls({ crisis, config, apply, busy }: {
    crisis: CrisisProjection; config: AdminWorldCrisisConfig; apply: (input: Override) => void; busy: boolean;
}) {
    const [target, setTarget] = useState(String(crisis.targetPerVillage));
    const [creditPlayer, setCreditPlayer] = useState("");
    const [reason, setReason] = useState("");
    const [min, max] = config.targetRange;
    const valid = Number.isInteger(Number(target)) && Number(target) >= min && Number(target) <= max;
    const changed = Number(target) !== crisis.targetPerVillage;
    const adjustable = crisis.status === "armed" || crisis.status === "dormant";
    const canArm = crisis.status === "dormant" || (config.rearmAfterResolution && crisis.status === "resolved");

    function act(action: Action) {
        if (busy || (action === "set-target" && !valid)
            || ((action === "resolve" || action === "stand-down") && !reason.trim())) return;
        apply({
            action, reason: reason.trim(), targetPerVillage: action === "set-target" ? Number(target) : crisis.targetPerVillage,
            creditPlayer: action === "awaken-now" ? creditPlayer.trim() || undefined : undefined,
        });
    }

    return (
        <div style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontSize: ".76rem" }}>
                <span><b>Status</b> {crisis.status}</span><span><b>Phase</b> {crisis.phase}</span><span><b>Progress</b> {crisis.totalDefenses}/{crisis.totalTarget}</span>
                {config.showOperationSplit && <><span><b>Shinobi</b> {crisis.totalShinobiDefenses}</span><span><b>Companions</b> {crisis.totalCompanionDefenses}</span></>}
                <span><b>{config.awakenedLabel}</b> {crisis.awakenedBy ?? "waiting"}</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <input type="number" min={min} max={max} value={target} disabled={busy || !adjustable}
                    onChange={event => setTarget(event.target.value)} aria-label="Defense target per village" aria-invalid={!valid} style={{ width: 110 }} />
                <button type="button" disabled={busy || !adjustable || !valid} onClick={() => act("set-target")}>Set Target / Village</button>
                {crisis.status === "armed" && <input value={creditPlayer} disabled={busy} onChange={event => setCreditPlayer(event.target.value)}
                    aria-label="Player to credit" placeholder={config.creditPlaceholder} style={{ minWidth: 200 }} />}
                {canArm && <button type="button" disabled={busy || changed} onClick={() => act("arm")}>{config.armLabel}</button>}
                {crisis.status === "armed" && <button type="button" disabled={busy || changed} onClick={() => act("awaken-now")}>Awaken Now</button>}
            </div>
            {changed && <small>{valid ? "Save the new target before arming or awakening." : `Enter a whole number from ${min} to ${max}.`}</small>}
            {(crisis.status === "armed" || crisis.status === "active") && <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                <input value={reason} disabled={busy} maxLength={300} onChange={event => setReason(event.target.value)}
                    aria-label="Override reason" placeholder="override reason (required for stand-down / resolve)" style={{ flex: 1, minWidth: 260 }} />
                {crisis.status === "armed" && <button type="button" className="danger-button" disabled={busy || !reason.trim()} onClick={() => act("stand-down")}>Stand Down</button>}
                {crisis.status === "active" && <button type="button" className="danger-button" disabled={busy || !reason.trim()} onClick={() => act("resolve")}>Resolve All Fronts</button>}
            </div>}
        </div>
    );
}
