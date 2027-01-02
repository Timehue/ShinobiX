import {legacyNoMargin,legacyPanelPadding,legacyTitleMargin,legacyLeftGap,legacyWideField,legacyMutedNote,legacyCompactNote} from '../lib/admin-legacy-styles';
/*
 * Admin Legacy dashboard (docs/legacy-system-plan.md §16) — the operator's
 * console for the Legacy system: player inspection + eligibility, Sage
 * controls, the audited emergency correction, runtime tuning overlay, the
 * Era dashboard, custom-title review/revoke, Hall corrections, and the
 * suspects queue. Full-admin only (the endpoint enforces it; the tab is
 * hidden from content admins like Moderation).
 */
import { useCallback, useEffect, useState } from "react";
import { playerSlug } from "../lib/utils";
import { useAdminView } from "../lib/use-admin-view";
import { gameConfirm } from "../components/GameAlert";
import { AdminWorldCrisisControls } from "../components/AdminWorldCrisisControls";
import { AdminWorldCrisis80Controls } from "../components/AdminWorldCrisis80Controls";
import { RARITY_COLORS, type LegacyRarity } from "../lib/legacy";

type AdminLegacyDef = {
    id: string; name: string; rarity: LegacyRarity; category: string;
    title: string; flavor: string;
};

type AdminView = {
    player: string;
    stats: Record<string, unknown>;
    legacy: { legacyId: string; stage: number; titles: string[] } | null;
    customTitle?: string;
    sealed: { legacyId: string } | null;
    offer: { status: string; offers: Array<{ legacyId: string }>; sector: number } | null;
    trial: { legacyId: string; kind: string; objectives: Array<{ stat: string; delta: number }> } | null;
    events: Array<{ ts: number; type: string; key?: string }>;
    eligible: Array<{ legacyId: string; name: string; rarity: LegacyRarity; score: number }>;
    nearMisses: Array<{ legacyId: string; name: string; rarity: LegacyRarity; score: number; missing: string[] }>;
};

type EraView = {
    id: string; number: number; name: string; status: string;
    milestones: Array<{ metric: string; label: string; required: number; current: number; done: boolean }>;
    trigger: { label: string; fired: boolean; firedBy?: string } | null;
    unlockedBy: string | null; unlockedAt: number | null;
};

type Suspect = { player: string; ts: number; flags: number };
type Title = { ts: number; player: string; title: string };
type Metric = { date: string; offers: number; accepts: number; declines: number };
type HallRow = { id: number; title: string; status: string; player?: string; ts: number };
type Settings = { definitions: AdminLegacyDef[]; enabled: boolean };
type Fields = Record<string, unknown>;
const record = (row: unknown): row is Fields => !!row && typeof row === "object" && !Array.isArray(row);
const label = (v: unknown): v is string => typeof v === "string" && !!v.trim();
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const statuses = ['locked', 'admin_available', 'milestone_active', 'unlocked'];
const invalid = () => new Error("Incomplete Legacy response. Refresh and review the record.");

function checkedList<T>(rows: unknown, valid: (row: T) => boolean): T[] {
    if (!Array.isArray(rows) || !rows.every(row => record(row) && valid(row as T))) throw invalid();
    return rows;
}

function validPlayer(view: AdminView, player: string) {
    return view.player === player && record(view.stats) && (!view.customTitle || label(view.customTitle))
        && (!view.sealed || label(view.sealed.legacyId))
        && (!view.legacy || (label(view.legacy.legacyId) && count(view.legacy.stage)
            && Array.isArray(view.legacy.titles) && view.legacy.titles.every(label)))
        && (!view.offer || (label(view.offer.status) && Array.isArray(view.offer.offers) && view.offer.offers.every(o => label(o?.legacyId))))
        && (!view.trial || (label(view.trial.kind) && label(view.trial.legacyId)))
        && Array.isArray(view.events) && view.events.every(e => count(e?.ts) && label(e?.type) && (e.key == null || typeof e.key === "string"))
        && Array.isArray(view.eligible) && view.eligible.every(e => label(e?.legacyId) && label(e.name) && label(e.rarity) && Number.isFinite(e.score))
        && Array.isArray(view.nearMisses) && view.nearMisses.every(e => label(e?.legacyId) && label(e.name) && Array.isArray(e.missing) && e.missing.every(label));
}
function validEra(e: EraView) {
    return label(e.id) && label(e.name) && statuses.includes(e.status) && (!e.unlockedBy || label(e.unlockedBy))
        && (!e.trigger || (label(e.trigger.label) && typeof e.trigger.fired === "boolean" && (!e.trigger.firedBy || label(e.trigger.firedBy))))
        && Array.isArray(e.milestones) && e.milestones.every(m => label(m?.metric) && label(m.label)
            && count(m.required) && Number.isFinite(m.current) && typeof m.done === "boolean");
}

async function requestLegacy(adminPw: string, body: Fields, signal: AbortSignal): Promise<Fields> {
    const res = await fetch(body.action === 'roll' ? '/api/legacy/sage' : '/api/admin/legacy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': adminPw },
        body: JSON.stringify(body), signal,
    });
    const data: unknown = await res.json().catch(() => null);
    signal.throwIfAborted();
    if (!record(data)) throw invalid();
    if (!res.ok || data.error || data.ok === false) {
        throw new Error(label(data.error) ? data.error : label(data.reason) ? data.reason : res.ok ? "Change declined." : "HTTP " + res.status);
    }
    return data;
}

export function AdminLegacyPanel({ adminPw }: { adminPw: string }) {
    const { view, request, busy, message } = useAdminView<Settings>(adminPw);
    const load = useCallback(() => request(async signal => {
        const data = await requestLegacy(adminPw, { action: 'definitions' }, signal);
        if (typeof data.enabled !== "boolean") throw invalid();
        const definitions = checkedList<AdminLegacyDef>(data.definitions, d => label(d.id) && label(d.name) && label(d.rarity));
        return { definitions, enabled: data.enabled };
    }), [adminPw, request]);
    useEffect(() => { void load(); }, [load]);

    return <div className="card" style={{ display: 'grid', gap: 14 }}>
        <h3 style={legacyNoMargin}>🌠 Legacy Operations</h3>
        <AdminWorldCrisisControls adminPw={adminPw} />
        <AdminWorldCrisis80Controls adminPw={adminPw} />
        {message && <p role={busy ? "status" : "alert"}>{message}</p>}
        {view ? <LegacyTools adminPw={adminPw} settings={view} />
            : <button disabled={!adminPw || busy} onClick={() => void load()}>Reload Legacy</button>}
    </div>;
}

type Operation = (signal: AbortSignal) => Promise<string>;
type Reload = (signal: AbortSignal) => Promise<void>;
function LegacyTools({ adminPw, settings }: { adminPw: string; settings: Settings }) {
    const { definitions: defs, enabled } = settings;
    const { view: notice, request, busy, message } = useAdminView<string>(adminPw);
    const [inspectName, setInspectName] = useState("");
    const [view, setView] = useState<AdminView | null>(null);
    const [changeLegacyId, setChangeLegacyId] = useState("");
    const [changeReason, setChangeReason] = useState("");
    const [suspects, setSuspects] = useState<Suspect[]>();
    const [suspectReason, setSuspectReason] = useState("");
    const [titleLog, setTitleLog] = useState<Title[]>();
    const [revokeReason, setRevokeReason] = useState("");
    const [grantPlayer, setGrantPlayer] = useState("");
    const [grantTitle, setGrantTitle] = useState("");
    const [metrics, setMetrics] = useState<Metric[]>([]);
    const [annTitle, setAnnTitle] = useState("");
    const [annMessage, setAnnMessage] = useState("");
    const [annImportance, setAnnImportance] = useState("high");
    const [eras, setEras] = useState<EraView[]>([]);
    const [eraReason, setEraReason] = useState("");
    const [overlay, setOverlay] = useState<Fields>();
    const [overlayText, setOverlayText] = useState("");
    const [hallEntries, setHallEntries] = useState<HallRow[]>();
    const [hallReason, setHallReason] = useState("");

    const post = (body: Fields, signal: AbortSignal) => requestLegacy(adminPw, body, signal);
    function read(load: Reload, success: string) {
        void request(async signal => { await load(signal); return success; });
    }
    function review(title: string, confirmLabel: string, summary: string, operation: Operation) {
        void request(operation, result => result, signal => gameConfirm(summary, { title, confirmLabel, danger: true, signal }));
    }
    async function update(signal: AbortSignal, fields: Fields, verify?: (data: Fields) => boolean) {
        const data = await post(fields, signal);
        if (data.ok !== true || (verify && !verify(data))) throw invalid();
    }
    async function reload(signal: AbortSignal, success: string, load: Reload) {
        try { await load(signal); return success; }
        catch { return success + " Refresh failed. Reload the records before continuing."; }
    }
    function selectPlayer(name: string) {
        setInspectName(name);
        setView(null);
        setChangeLegacyId("");
        setChangeReason("");
    }
    const loadPlayer = (player: string): Reload => async signal => {
        setView(null);
        const data = await post({ action: 'view', player }, signal) as unknown as AdminView;
        if (!validPlayer(data, player)) throw invalid();
        setView(data);
    };
    function inspect(name = inspectName) {
        const player = playerSlug(name);
        if (!player) return;
        selectPlayer(name);
        read(loadPlayer(player), "Inspected " + player + ".");
    }
    function forceSpawnSage() {
        if (!enabled || !view) return;
        const player = view.player;
        review("Sage visit", "Force Visit", "Request a Sage visit for " + player + "? Eligibility still applies.", async signal => {
            const data = await post({ action: 'roll', playerName: player, force: true }, signal);
            if (data.spawn === false && label(data.reason)) return "No Sage visit for " + player + ". " + data.reason;
            if (data.spawn !== true || !record(data.offer) || !count(data.offer.sector)) throw invalid();
            const result = data.reason === "already-waiting" ? "The Sage was already waiting" : "Sage visit confirmed";
            return reload(signal, result + " for " + player + " in sector " + data.offer.sector + ".", loadPlayer(player));
        });
    }
    function emergencyChange(clear: boolean) {
        if (!enabled || !view || !changeReason.trim() || (!clear && !changeLegacyId)) return;
        const player = view.player, legacyId = clear ? null : changeLegacyId;
        const description = legacyId ? "Set " + player + " to " + legacyId + " at stage one" : "Clear the Legacy of " + player;
        review("Emergency Legacy Correction", "Apply Correction",
            description + "? This resets the trial and overrides a permanent choice. The audit will record “" + changeReason.trim() + "”.",
            async signal => {
                setView(null);
                await update(signal, { action: 'emergency-change', player, legacyId, reason: changeReason.trim(),
                    expectedLegacy: view.legacy, expectedSeal: view.sealed?.legacyId ?? null }, data => data.current === legacyId);
                setChangeLegacyId("");
                setChangeReason("");
                return reload(signal, "Legacy correction applied to " + player + ".", loadPlayer(player));
            });
    }

    const loadSuspects: Reload = async signal => {
        setSuspects(undefined);
        const data = await post({ action: 'suspects' }, signal);
        setSuspects(checkedList<Suspect>(data.suspects, s => label(s.player) && count(s.flags) && count(s.ts)));
    };
    function clearSuspicion(row: Suspect) {
        if (!suspectReason.trim()) return;
        review("Clear Suspicion", "Clear Flags", "Clear " + row.flags + " flags for " + row.player + "? Earned progress stays intact.", async signal => {
            setSuspects(undefined);
            if (view?.player === row.player) setView(null);
            await update(signal, { action: 'clear-suspicion', player: row.player, expectedAt: row.ts, reason: suspectReason.trim() });
            setSuspectReason("");
            return reload(signal, "Suspicion cleared for " + row.player + ".", loadSuspects);
        });
    }
    const loadTitleLog: Reload = async signal => {
        setTitleLog(undefined);
        const data = await post({ action: 'titles-log' }, signal);
        setTitleLog(checkedList<Title>(data.log, row => count(row.ts) && label(row.title) && label(row.player)));
    };
    function revokeTitle(player: string, title: string) {
        if (!revokeReason.trim() || !title) return;
        review("Revoke Custom Title", "Revoke + Refund", "Revoke “" + title + "” from " + player + " and refund 10 Fate Shards?", async signal => {
            const current = view?.player === player;
            if (current) setView(null);
            await update(signal, { action: 'title-revoke', player, expectedTitle: title, reason: revokeReason.trim() },
                data => data.previous === title && data.refunded === 10);
            setRevokeReason("");
            const success = "Title revoked for " + player + ". Refunded 10 Fate Shards.";
            return current ? reload(signal, success, loadPlayer(player)) : success;
        });
    }
    function grantTitleAction() {
        const player = playerSlug(grantPlayer), title = grantTitle.trim();
        if (!enabled || !player || !title || !revokeReason.trim()) return;
        review("Grant earned title", "Grant", "Add “" + title + "” to the earned titles of " + player + "?", async signal => {
            await update(signal, { action: 'title-grant', player, title, reason: revokeReason.trim() });
            setGrantPlayer(""); setGrantTitle(""); setRevokeReason("");
            return "Granted “" + title + "” to " + player + ".";
        });
    }
    const loadMetrics: Reload = async signal => {
        setMetrics([]);
        const data = await post({ action: 'metrics' }, signal);
        setMetrics(checkedList<Metric>(data.days, m => label(m.date) && count(m.offers) && count(m.accepts) && count(m.declines)));
    };
    function createAnnouncement() {
        const title = annTitle.trim(), body = annMessage.trim();
        if (!enabled || !title || !body) return;
        const reach = annImportance === "mythic" ? "the feed, all villages and the external webhook"
            : annImportance === "high" ? "the feed and all villages" : "the feed";
        review("Post Announcement", "Post It", "Publish “" + title + "” to " + reach + "?\n" + body, async signal => {
            await update(signal, { action: 'announce', importance: annImportance, title, message: body },
                data => record(data.announcement) && data.announcement.title === title && data.announcement.message === body
                    && data.announcement.importance === annImportance);
            setAnnTitle(""); setAnnMessage("");
            return "Announcement posted.";
        });
    }
    const loadEras: Reload = async signal => {
        setEras([]);
        const data = await post({ action: 'era-view' }, signal);
        setEras(checkedList<EraView>(data.eras, validEra));
    };
    function setEraStatus(era: EraView, next: string) {
        if (!enabled || next === era.status) return;
        review("Change Era Status", "Set Status", "Change " + era.name + " from " + era.status + " to " + next
            + "? Reactivating milestones can trigger an unlock.", async signal => {
            setEras([]);
            await update(signal, { action: 'era-set-status', eraId: era.id, status: next, expectedStatus: era.status });
            return reload(signal, era.name + " changed to " + next + ".", loadEras);
        });
    }
    function setEraMilestone(era: EraView, milestone: EraView["milestones"][number], required: number) {
        if (!enabled || !count(required) || required === milestone.required) return;
        const action = required === 0 ? "Waive" : "Change";
        review("Change Era Milestone", "Apply Milestone", action + " “" + milestone.label + "” for " + era.name
            + " from " + milestone.required + " to " + required + "? This can immediately unlock the Era.", async signal => {
            setEras([]);
            await update(signal, { action: 'era-set-milestone', eraId: era.id, metric: milestone.metric,
                required, expectedRequired: milestone.required, expectedStatus: era.status });
            return reload(signal, milestone.label + " changed to " + required + ".", loadEras);
        });
    }
    function forceUnlockEra(era: EraView) {
        if (!enabled || !eraReason.trim() || (inspectName.trim() && !view)) return;
        const player = view?.player;
        const credit = player ? "Credit " + player : "No player credit";
        review("Force Era Unlock", "Unlock Era", "Unlock " + era.name + "? " + credit
            + ". This can announce the unlock worldwide and add permanent Hall history.", async signal => {
            setEras([]);
            let applied = false;
            await update(signal, { action: 'era-force-unlock', eraId: era.id, player, reason: eraReason.trim(), expectedStatus: era.status },
                data => { applied = data.applied === true; return typeof data.applied === 'boolean'; });
            setEraReason("");
            return reload(signal, era.name + (applied ? " unlocked." : " was already unlocked."), loadEras);
        });
    }

    const loadOverlay: Reload = async signal => {
        setOverlay(undefined);
        const data = await post({ action: 'get-overlay' }, signal);
        if (!record(data.overlay)) throw invalid();
        setOverlay(data.overlay);
        setOverlayText(JSON.stringify(data.overlay, null, 2));
    };
    function saveOverlay() {
        if (!enabled || !overlay || !overlayText.trim()) return;
        let parsed: unknown;
        try { parsed = JSON.parse(overlayText); } catch { parsed = null; }
        if (!record(parsed)) {
            void request(async () => { throw Error("Enter a JSON object for the tuning overlay."); });
            return;
        }
        const description = Object.keys(parsed).length ? "Replace the tuning overlay" : "Clear all tuning overrides";
        review("Save Tuning Overlay", "Write Overlay", description + "? Eligibility and Sage settings change immediately for everyone.", async signal => {
            await update(signal, { action: 'set-overlay', overlay: parsed, expectedOverlay: overlay });
            setOverlay(parsed);
            setOverlayText(JSON.stringify(parsed, null, 2));
            return "Overlay saved.";
        });
    }

    const loadHall: Reload = async signal => {
        setHallEntries(undefined);
        const data = await post({ action: 'hall-list' }, signal);
        setHallEntries(checkedList<HallRow>(data.entries, h => count(h.id) && label(h.title) && (!h.player || label(h.player)) && count(h.ts)
            && ['active', 'corrected', 'revoked', 'hidden'].includes(h.status)));
    };
    function correctHall(row: HallRow, status: string) {
        if (!hallReason.trim()) return;
        const reason = hallReason.trim();
        review("Hall Correction", "Apply Correction", "Change #" + row.id + " “" + row.title + "” to " + status
            + "? This note may be public.\n" + reason, async signal => {
            setHallEntries(undefined);
            await update(signal, { action: 'hall-correct', entryId: row.id, status, expectedStatus: row.status, reason, correctionNote: reason },
                data => record(data.entry) && data.entry.id === row.id && data.entry.status === status && data.entry.correctionNote === reason);
            setHallReason("");
            return reload(signal, "Hall entry #" + row.id + " changed to " + status + ".", loadHall);
        });
    }

    const nonZeroStats = view ? Object.entries(view.stats).filter(([k, v]) => typeof v === 'number' && v > 0 && k !== 'updatedAt' && k !== 'bootstrappedAt' && k !== 'ringFlagAt') : [];

    return (
        <fieldset disabled={busy} style={{ display: 'grid', gap: 14, minWidth: 0, padding: 0, margin: 0, border: 0 }}>
            {!enabled && <p style={legacyMutedNote}>Legacy gameplay is off. Player inspection, moderation and history remain available.</p>}
            {(message || notice) && <p role={message && !busy ? "alert" : "status"} style={legacyCompactNote}>{message || notice}</p>}

            {/* Player inspector */}
            <section className="card" style={legacyPanelPadding}>
                <h4 style={legacyTitleMargin}>Player Inspector</h4>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <input aria-label="Player name" placeholder="player name" value={inspectName} onChange={(e) => selectPlayer(e.target.value)} />
                    <button disabled={busy || !playerSlug(inspectName)} onClick={() => inspect()}>Inspect</button>
                    {enabled && view && <button disabled={busy} onClick={forceSpawnSage}>Force-Spawn Sage</button>}
                </div>
                {view && (
                    <div style={{ marginTop: 10, display: 'grid', gap: 8, fontSize: '.78rem' }}>
                        <p style={legacyNoMargin}>
                            <b>{view.player}</b> · Sealed Legacy  {view.sealed?.legacyId ?? '— none —'}
                            {view.legacy && <> · stage {view.legacy.stage} · titles: {view.legacy.titles.join(', ') || '—'}</>}
                            {view.offer && <> · <b>offer:</b> {view.offer.status} ({view.offer.offers.map((o) => o.legacyId).join(', ')})</>}
                            {view.trial && <> · <b>trial:</b> {view.trial.kind} for {view.trial.legacyId}</>}
                        </p>
                        {view.customTitle && (
                            <p style={legacyNoMargin}>
                                <b>Worn title:</b> «{view.customTitle}»
                                <button
                                    disabled={busy || !revokeReason.trim()}
                                    style={{ marginLeft: 8, fontSize: '.72rem' }}
                                    title="Clears the title and refunds the 10 shards (audited). Enter a reason in the moderation box below first."
                                    onClick={() => revokeTitle(view.player, view.customTitle!)}
                                >Revoke title</button>
                            </p>
                        )}
                        <details>
                            <summary>Server counters ({nonZeroStats.length})</summary>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 3, marginTop: 6 }}>
                                {nonZeroStats.map(([k, v]) => <span key={k}>{k}: <b>{Number(v).toLocaleString()}</b></span>)}
                            </div>
                        </details>
                        <details>
                            <summary>Eligible ({view.eligible.length}) + near misses ({view.nearMisses.length})</summary>
                            {view.eligible.map((e) => (
                                <p key={e.legacyId} style={{ margin: '2px 0', color: RARITY_COLORS[e.rarity] }}>✓ {e.name} (score {e.score})</p>
                            ))}
                            {view.nearMisses.map((e) => (
                                <p key={e.legacyId} style={{ margin: '2px 0', color: '#9aa3b2' }}>✗ {e.name} — missing: {e.missing.slice(0, 2).join('; ')}</p>
                            ))}
                        </details>
                        <details>
                            <summary>Recent events ({view.events.length})</summary>
                            {view.events.slice(0, 20).map((ev, i) => (
                                <p key={i} style={{ margin: '2px 0' }}>{new Date(ev.ts).toLocaleString()} — {ev.type}{ev.key ? ` (${ev.key})` : ''}</p>
                            ))}
                        </details>
                        {enabled && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                            <select aria-label="Choose legacy" value={changeLegacyId} onChange={(e) => setChangeLegacyId(e.target.value)}>
                                <option value="">— emergency legacy —</option>
                                {defs.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.rarity})</option>)}
                            </select>
                            <input aria-label="Change reason" placeholder="reason (required, audited)" value={changeReason} onChange={(e) => setChangeReason(e.target.value)} style={{ minWidth: 220 }} />
                            <button className="danger-button" disabled={busy || !changeLegacyId || !changeReason.trim()} onClick={() => void emergencyChange(false)}>Emergency Set</button>
                            <button className="danger-button" disabled={busy || !changeReason.trim()} onClick={() => emergencyChange(true)}>Emergency Clear</button>
                        </div>}
                    </div>
                )}
            </section>

            {/* Suspects */}
            <section className="card" style={legacyPanelPadding}>
                <h4 style={legacyTitleMargin}>Suspicion Queue <button style={legacyLeftGap} onClick={() => read(loadSuspects, "Suspects refreshed.")}>Refresh</button></h4>
                <input aria-label="Reason to clear suspicion" placeholder="clear-suspicion reason (required, audited)" value={suspectReason} onChange={(e) => setSuspectReason(e.target.value)} style={legacyWideField} />
                {!suspects ? <p style={legacyMutedNote}>Refresh to load flagged players.</p> : suspects.length === 0 ? <p style={legacyMutedNote}>No flagged players.</p>
                    : suspects.map((s) => (
                        <p key={s.player} style={legacyCompactNote}>
                            ⚠ <b>{s.player}</b> — {s.flags} flag{s.flags === 1 ? '' : 's'} · {new Date(s.ts).toLocaleString()}
                            <button style={legacyLeftGap} onClick={() => inspect(s.player)}>Inspect</button>
                            <button style={{ marginLeft: 4 }} disabled={!suspectReason.trim()} onClick={() => clearSuspicion(s)}>Clear Flags</button>
                        </p>
                    ))}
            </section>

            {/* Custom titles */}
            <section className="card" style={legacyPanelPadding}>
                <h4 style={legacyTitleMargin}>Custom Titles <button style={legacyLeftGap} onClick={() => read(loadTitleLog, "Title log refreshed.")}>Refresh</button></h4>
                <input aria-label="Revocation reason" placeholder="revocation reason or grant reason (required, audited)" value={revokeReason} onChange={(e) => setRevokeReason(e.target.value)} style={legacyWideField} />
                {!titleLog ? <p style={legacyMutedNote}>Refresh to review recent titles.</p> : titleLog.length === 0 ? <p style={legacyMutedNote}>No recent custom titles.</p>
                    : titleLog.slice(0, 30).map((t, i) => (
                        <p key={i} style={legacyCompactNote}>
                            <b>{t.player}</b>: “{t.title}” · {new Date(t.ts).toLocaleDateString()}
                            <button className="danger-button" style={legacyLeftGap} disabled={!revokeReason.trim()} onClick={() => revokeTitle(t.player, t.title)}>Revoke + Refund</button>
                        </p>
                    ))}
                {enabled && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, borderTop: '1px solid rgba(148,163,184,.15)', paddingTop: 8 }}>
                    <input aria-label="Player to receive title" placeholder="player" value={grantPlayer} onChange={(e) => setGrantPlayer(e.target.value)} style={{ width: 130 }} />
                    <input aria-label="Registered title" placeholder="registered earned title (exact)" value={grantTitle} onChange={(e) => setGrantTitle(e.target.value)} style={{ minWidth: 200 }} />
                    <button disabled={!playerSlug(grantPlayer) || !grantTitle.trim() || !revokeReason.trim()} onClick={grantTitleAction}>Grant Title</button>
                </div>}
            </section>

            {/* Sage funnel (launch-week observability) */}
            <section className="card" style={legacyPanelPadding}>
                <h4 style={legacyTitleMargin}>Sage Funnel <button style={legacyLeftGap} onClick={() => read(loadMetrics, "Sage funnel refreshed.")}>Refresh</button></h4>
                {metrics.length === 0
                    ? <p style={legacyMutedNote}>Daily offers / accepts / declines — press Refresh after launch to watch the Sage work.</p>
                    : metrics.map((m) => (
                        <p key={m.date} style={legacyCompactNote}>
                            <b>{m.date}</b>: {m.offers} offers · {m.accepts} accepted · {m.declines} declined
                        </p>
                    ))}
            </section>

            {enabled && <>
            {/* Manual announcement */}
            <section className="card" style={legacyPanelPadding}>
                <h4 style={legacyTitleMargin}>Post Announcement</h4>
                <div style={{ display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <select aria-label="Announcement importance" value={annImportance} onChange={(e) => setAnnImportance(e.target.value)}>
                            {['low', 'medium', 'high', 'mythic'].map((i) => <option key={i} value={i}>{i}</option>)}
                        </select>
                        <input aria-label="Announcement headline" placeholder="headline" maxLength={120} value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
                    </div>
                    <textarea aria-label="Announcement message" rows={2} placeholder="message" maxLength={500} value={annMessage} onChange={(e) => setAnnMessage(e.target.value)} />
                    <button disabled={!annTitle.trim() || !annMessage.trim()} onClick={createAnnouncement}>Post to the World</button>
                </div>
            </section>

            {/* Eras */}
            <section className="card" style={legacyPanelPadding}>
                <h4 style={legacyTitleMargin}>World Eras <button style={legacyLeftGap} onClick={() => read(loadEras, "Eras refreshed.")}>Refresh</button></h4>
                <input aria-label="Era action reason" placeholder="era action reason (required for force-unlock)" value={eraReason} onChange={(e) => setEraReason(e.target.value)} style={legacyWideField} />
                {eras.length === 0 && (
                    <p style={legacyMutedNote}>Press <b>Refresh</b> to load the five world eras and their live milestone counters.</p>
                )}
                {eras.map((e) => (
                    <div key={e.id} style={{ borderTop: '1px solid rgba(148,163,184,.15)', padding: '8px 0', fontSize: '.78rem' }}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                            <b>{e.name}</b>
                            <select aria-label={`Status for ${e.name}`} value={e.status} onChange={(ev) => setEraStatus(e, ev.target.value)}>
                                {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                            {e.status !== 'unlocked' && <button className="danger-button" disabled={!eraReason.trim() || (!!inspectName.trim() && !view)} onClick={() => forceUnlockEra(e)}>Force Unlock</button>}
                            {e.unlockedBy && <span style={{ color: '#c084fc' }}>unlocked by {e.unlockedBy}</span>}
                        </div>
                        {e.trigger && <p style={{ margin: '4px 0 0', color: e.trigger.fired ? '#86efac' : '#9aa3b2' }}>Trigger: {e.trigger.label} — {e.trigger.fired ? `FIRED by ${e.trigger.firedBy}` : 'waiting'}</p>}
                        {e.milestones.map((m) => (
                            <p key={m.metric} style={{ margin: '2px 0', color: m.done ? '#86efac' : '#cbd5e1' }}>
                                {m.label}: {m.current.toLocaleString()} / {' '}
                                <MilestoneField era={e} milestone={m} onApply={required => setEraMilestone(e, m, required)} />
                            </p>
                        ))}
                    </div>
                ))}
            </section>

            {/* Overlay */}
            <section className="card" style={legacyPanelPadding}>
                <h4 style={legacyTitleMargin}>
                    Tuning Overlay (shared:legacy-defs)
                    <button style={legacyLeftGap} onClick={() => read(loadOverlay, "Overlay loaded.")}>Load</button>
                    <button style={{ marginLeft: 4 }} disabled={!overlay || !overlayText.trim() || overlayText === JSON.stringify(overlay, null, 2)} onClick={saveOverlay}>Save</button>
                </h4>
                <p style={{ margin: '0 0 6px', fontSize: '.72rem', color: '#9aa3b2' }}>
                    thresholds[legacyId][stat] retunes a requirement floor (0 waives it); disabled[] hides legacies; sage{'{}'} tunes spawn odds/pity/caps.
                </p>
                <textarea aria-label="Legacy settings in JSON" rows={8} disabled={!overlay} value={overlayText} onChange={(e) => setOverlayText(e.target.value)} style={{ width: '100%', fontFamily: 'monospace', fontSize: '.72rem' }} />
            </section>

            </>}
            {/* Hall corrections */}
            <section className="card" style={legacyPanelPadding}>
                <h4 style={legacyTitleMargin}>Hall of Legends Corrections <button style={legacyLeftGap} onClick={() => read(loadHall, "Hall history refreshed.")}>Refresh</button></h4>
                <input aria-label="Correction note" placeholder="correction note / reason (required, shown publicly on revoked entries)" maxLength={300} value={hallReason} onChange={(e) => setHallReason(e.target.value)} style={legacyWideField} />
                {!hallEntries ? <p style={legacyMutedNote}>Refresh to load Hall history.</p> : hallEntries.length === 0 ? <p style={legacyMutedNote}>No hall entries yet.</p>
                    : hallEntries.slice(0, 30).map((h) => (
                        <p key={h.id} style={legacyCompactNote}>
                            #{h.id} <b>{h.title}</b>{h.player ? ` — ${h.player}` : ''} · {h.status} · {new Date(h.ts).toLocaleDateString()}
                            {['revoked', 'hidden', 'active'].filter((s) => s !== h.status).map((s) => (
                                <button key={s} style={{ marginLeft: 6 }} className={s === 'active' ? '' : 'danger-button'} disabled={!hallReason.trim()} onClick={() => correctHall(h, s)}>{s}</button>
                            ))}
                        </p>
                    ))}
            </section>
        </fieldset>
    );
}

function MilestoneField({ era, milestone, onApply }: {
    era: EraView; milestone: EraView["milestones"][number]; onApply: (required: number) => void;
}) {
    const [raw, setRaw] = useState(String(milestone.required));
    const value = /^[0-9]+$/.test(raw) ? Number(raw) : NaN;
    return <>
        <input type="number" aria-label={`${era.name} target for ${milestone.label}`}
            value={raw} min={0} step={1} onChange={event => setRaw(event.target.value)} style={{ width: 90 }} />
        <button type="button" disabled={!count(value) || value === milestone.required} onClick={() => onApply(value)}>
            Review milestone
        </button>
    </>;
}
