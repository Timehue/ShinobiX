/* eslint-disable react-hooks/purity */
import { useState, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { villages } from "../data/sectors";
import { GLOBAL_CHAT_ROOM } from "../../../shared/chat-push";
import { isPlayerModel, type PlayerModel } from "../lib/player-model";
import { ModerationModelReport } from "../components/ModerationModelReport";
import { AvatarModelOperations } from "../components/AvatarModelOperations";
import { PaymentReversalsList } from "../components/PaymentReversalsList";
import { gameConfirm } from "../components/GameAlert";
import { canonicalAdminPlayerKey } from "../lib/admin-player-save-owner";
import {
    findAccounts, moderationLists, openReports, resolvePlayerReport, reviewPlayer, submitModeration, villageMessages,
    type ModerationLists, type ModChatMessage, type ModReport, type PlayerReview, type SignalSearch,
} from "../lib/moderation-client";

function message(error: unknown) {
    return error instanceof Error ? error.message : "The server did not respond.";
}

// The five read surfaces are independent. Clear an old selection synchronously
// and publish its replacement only if the same request still owns the surface.
function useStaffQuery<T>() {
    const epoch = useRef(0);
    const [state, setState] = useState<{ value?: T; error?: string; busy?: boolean }>({});
    useLayoutEffect(() => () => { epoch.current++; }, []);
    const clear = useCallback(() => {
        epoch.current++;
        setState({});
    }, []);
    const read = useCallback(async (load: () => Promise<T>) => {
        const current = ++epoch.current;
        setState({ busy: true });
        try {
            const value = await load();
            if (epoch.current === current) setState({ value });
        } catch (e) {
            if (epoch.current === current) setState({ error: message(e) });
        }
    }, []);
    return { ...state, read, clear };
}

export function ModerationPanel({ adminPw }: { adminPw: string }) {
    return adminPw ? <ModerationSession key={adminPw} adminPw={adminPw} /> : <p role="alert">Admin password missing.</p>;
}

function ModerationSession({ adminPw }: { adminPw: string }) {
    const { read: readLists, value: lists, error: listError, busy: fetchingLists } = useStaffQuery<ModerationLists>();
    const { read: readReports, value: reports, error: reportError, busy: fetchingReports } = useStaffQuery<ModReport[]>();
    const { read: readPlayer, clear: clearPlayer, value: player, error: playerError, busy: findingPlayer } = useStaffQuery<PlayerReview>();
    const { read: readSignal, clear: clearSignal, value: signalResult, error: signalError, busy: findingSignal } = useStaffQuery<SignalSearch>();
    const { read: readChat, clear: clearChat, value: chatMessages, error: chatError } = useStaffQuery<ModChatMessage[]>();
    const { lookup, snapshot } = player ?? {};
    const { bans = [], silences = [], audit = [] } = lists ?? {};
    const [modelReview, setModelReview] = useState<{ owner: string; model: PlayerModel } | null>(null);
    const [searchName, setSearchName] = useState("");
    const [searchSignal, setSearchSignal] = useState("");
    const [signalKind, setSignalKind] = useState<"ip" | "fp">("ip");
    const [reason, setReason] = useState("");
    const [chatVillage, setChatVillage] = useState("");
    const [feedback, setFeedback] = useState<{ area: "lists" | "player" | "reports" | "chat"; text: string; warn?: boolean }>();
    const [loading, setLoading] = useState(false);
    const writing = useRef<AbortController | null>(null);
    useLayoutEffect(() => () => writing.current?.abort(), []);

    const refreshLists = useCallback(() => readLists(() => moderationLists(adminPw)), [adminPw, readLists]);
    const refreshReports = useCallback(() => readReports(() => openReports(adminPw)), [adminPw, readReports]);
    useEffect(() => {
        void refreshLists();
        void refreshReports();
    }, [refreshLists, refreshReports]);

    function pivotTo(name: string) {
        const target = name.trim();
        if (!target || writing.current) return;
        setSearchName(target);
        setReason("");
        setFeedback(undefined);
        void readPlayer(() => reviewPlayer(adminPw, target));
    }

    function doSignalSearch() {
        const value = searchSignal.trim();
        if (value) void readSignal(() => findAccounts(adminPw, signalKind, value));
    }

    function loadVillageChat(village: string) {
        setChatVillage(village);
        if (!village) clearChat();
        else return readChat(() => villageMessages(adminPw, village));
    }

    function reviewModel(report: ModReport) {
        const model = { assetId: report.targetId, version: report.targetVersion };
        if (report.targetName && isPlayerModel(model)) setModelReview({ owner: report.targetName, model });
        else setFeedback({ area: "reports", warn: true, text: "This report has no valid model version to review." });
    }

    async function act(
        area: NonNullable<typeof feedback>["area"], label: string, question: string,
        send: () => Promise<string>, refresh: () => Promise<unknown>, confirmLabel = label,
    ) {
        if (writing.current) return;
        const owner = new AbortController();
        writing.current = owner;
        setLoading(true);
        setFeedback(undefined);
        try {
            const confirmed = await gameConfirm(question, { title: confirmLabel, confirmLabel, danger: true, signal: owner.signal });
            if (!confirmed || owner.signal.aborted) return;
            try {
                const warning = await send();
                if (owner.signal.aborted) return;
                setFeedback({ area, text: warning || `${label} confirmed.`, warn: !!warning });
                if (area === "player") setReason("");
            } catch (e) {
                if (owner.signal.aborted) return;
                setFeedback({ area, text: `${label} was not confirmed. ${message(e)}`, warn: true });
            }
            // A lost acknowledgement may still have committed. Reload the affected
            // state without claiming success or repeating the write.
            await refresh();
        } finally {
            writing.current = null;
            if (!owner.signal.aborted) setLoading(false);
        }
    }

    function resolveReport(id: string) {
        return act("reports", "Resolve report", "Remove this report from the open queue?", async () => {
            await resolvePlayerReport(adminPw, id);
            return "";
        }, refreshReports);
    }

    function deleteChatMessage(village: string, author: string, ts: number) {
        return act("chat", "Delete message", `Delete the message by ${author} in ${village}?`, async () => {
            await submitModeration(adminPw, "delete-chat-message", { village, author, ts });
            return "";
        }, () => Promise.all([refreshLists(), loadVillageChat(village)]));
    }

    function moderate(area: "lists" | "player" | "chat", kind: "ban" | "silence" | "kick" | "unban" | "unsilence",
        target: string, days?: number | "permanent") {
        const duration = days === "permanent" ? " permanently" : days ? ` for ${days} day${days > 1 ? "s" : ""}` : "";
        const action = kind[0].toUpperCase() + kind.slice(1);
        const label = action + " " + target + duration;
        const detail = days === "permanent" ? " This also releases their seats, clan standing and listings." : "";
        // A shortcut beside a chat message must never borrow another player's reason.
        const note = area === "player" ? reason.slice(0, kind === "kick" ? 200 : 500) : "";
        const fields = { target, ...(days && { days }), ...((days || kind === "kick") && { reason: note }) };
        return act(area, label, `${label}?${detail}${note ? "\n" + note : ""}`, async () => {
            const result = await submitModeration(adminPw, kind, fields);
            return result.releaseIncomplete ? `Ban confirmed for ${target}. Some seats, clan records or listings still need review.` : "";
        }, () => Promise.all([
            refreshLists(),
            lookup && lookup.target === canonicalAdminPlayerKey(target)
                ? readPlayer(() => reviewPlayer(adminPw, lookup.target)) : undefined,
        ]), days === "permanent" ? "Ban permanently" : action);
    }

    function notice(area: NonNullable<typeof feedback>["area"]) {
        return feedback?.area === area && <p className="hint" role={feedback.warn ? "alert" : "status"}>{feedback.text}</p>;
    }

    function fmtUntil(rec: { until: number; permanent?: boolean }) {
        if (rec.permanent) return "permanent";
        const ms = rec.until - Date.now();
        if (ms <= 0) return "expired";
        const days = Math.floor(ms / 86400000);
        const hours = Math.floor((ms % 86400000) / 3600000);
        if (days) return `${days}d ${hours}h left`;
        return hours ? `${hours}h left` : `${Math.ceil(ms / 60000)}m left`;
    }

    return (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", overflowWrap: "anywhere", gap: "1rem" }}>
            <AvatarModelOperations adminPw={adminPw} />
            <section className="summary-box">
                <h3>🛡 Player Lookup</h3>
                <p className="hint">Search by name to inspect a single account, or paste an IP / fingerprint hash to find every account using it.</p>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                    <input
                        value={searchName}
                        disabled={loading}
                        aria-label="Player name"
                        onChange={(e) => { clearPlayer(); setSearchName(e.target.value); setReason(""); setFeedback(undefined); }}
                        placeholder="Player name (e.g. Alice)"
                        style={{ flex: 1, minWidth: 200, padding: "0.4rem" }}
                        onKeyDown={(e) => { if (e.key === "Enter") pivotTo(searchName); }}
                    />
                    <button onClick={() => pivotTo(searchName)} disabled={loading || !searchName.trim()}>Search Name</button>
                </div>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.5rem" }}>
                    <select aria-label="Signal type" value={signalKind} onChange={(e) => { clearSignal(); setSearchSignal(""); setSignalKind(e.target.value as "ip" | "fp"); }} style={{ padding: "0.4rem" }}>
                        <option value="ip">IP</option>
                        <option value="fp">Fingerprint</option>
                    </select>
                    <input
                        value={searchSignal}
                        aria-label="Signal value"
                        onChange={(e) => { clearSignal(); setSearchSignal(e.target.value); }}
                        placeholder={signalKind === "ip" ? "Paste an IP (e.g. 203.0.113.42)" : "Paste a fingerprint hash"}
                        style={{ flex: 1, minWidth: 200, padding: "0.4rem", fontFamily: "monospace" }}
                        onKeyDown={(e) => { if (e.key === "Enter") void doSignalSearch(); }}
                    />
                    <button onClick={doSignalSearch} disabled={loading || !searchSignal.trim()}>Find accounts</button>
                </div>
                {findingSignal && <p role="status">Finding accounts…</p>}
                {signalError && <p role="alert">Account search failed. {signalError}</p>}
                {signalResult && (
                    <div style={{ background: "#0a0a1a", borderRadius: 6, padding: "0.5rem", marginTop: "0.5rem" }}>
                        <strong>{signalResult.names.length}</strong> account{signalResult.names.length === 1 ? "" : "s"} on <code style={{ color: signalResult.kind === "ip" ? "#facc15" : "#a78bfa" }}>{signalResult.value}</code>:
                        <div style={{ marginTop: 4 }}>
                            {signalResult.names.length === 0
                                ? <em style={{ color: "#64748b" }}>None recorded.</em>
                                : signalResult.names.map(n => (
                                    <button key={n} onClick={() => pivotTo(n)} style={{ margin: 2, padding: "0.2rem 0.6rem", fontSize: "0.85rem" }}>{n}</button>
                                ))
                            }
                        </div>
                    </div>
                )}
                {findingPlayer && <p role="status">Looking up {searchName}…</p>}
                {playerError && <p role="alert">Player lookup failed. {playerError}</p>}
                {!lookup && notice("player")}
            </section>

            {snapshot && snapshot.exists && snapshot.snapshot && (
                <section className="summary-box">
                    <h3>👤 {snapshot.target} — Account Snapshot</h3>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.5rem", marginTop: "0.4rem" }}>
                        <div><strong>Level:</strong> {snapshot.snapshot.level}</div>
                        <div><strong>Village:</strong> {snapshot.snapshot.village || <em style={{ color: "#64748b" }}>none</em>}</div>
                        <div><strong>Clan:</strong> {snapshot.snapshot.clan || <em style={{ color: "#64748b" }}>none</em>}</div>
                        <div><strong>Rank:</strong> {snapshot.snapshot.rank || <em style={{ color: "#64748b" }}>unknown</em>}</div>
                        <div><strong>Specialty:</strong> {snapshot.snapshot.specialty || <em style={{ color: "#64748b" }}>n/a</em>}</div>
                        <div><strong>Ryo:</strong> {snapshot.snapshot.ryo.toLocaleString()}</div>
                        <div><strong>PvP kills:</strong> {snapshot.snapshot.totalPvpKills}</div>
                        <div><strong>AI kills:</strong> {snapshot.snapshot.totalAiKills}</div>
                        <div>
                            <strong>Status:</strong>{" "}
                            {snapshot.snapshot.online
                                ? <span style={{ color: "#4ade80" }}>● online (sector {snapshot.snapshot.currentSector})</span>
                                : <span style={{ color: "#64748b" }}>○ offline</span>}
                        </div>
                        {snapshot.snapshot.lastSeenAt > 0 && (
                            <div><strong>Last seen:</strong> {new Date(snapshot.snapshot.lastSeenAt).toLocaleString()}</div>
                        )}
                        {snapshot.snapshot.hospitalized && (
                            <div style={{ color: "#f87171" }}>🏥 Hospitalized</div>
                        )}
                    </div>
                    {(snapshot.ban || snapshot.silence) && (
                        <div style={{ marginTop: "0.6rem", padding: "0.5rem", background: "#1c0606", borderRadius: 6 }}>
                            {snapshot.ban && (
                                <div style={{ color: "#f87171" }}>
                                    🚫 <strong>BANNED</strong> {snapshot.ban.permanent ? "permanently" : `until ${new Date(snapshot.ban.until).toLocaleString()}`} — {snapshot.ban.reason || <em>no reason</em>} <small>(by {snapshot.ban.by})</small>
                                </div>
                            )}
                            {snapshot.silence && (
                                <div style={{ color: "#fbbf24", marginTop: snapshot.ban ? 4 : 0 }}>
                                    🔇 <strong>SILENCED</strong> until {new Date(snapshot.silence.until).toLocaleString()} — {snapshot.silence.reason || <em>no reason</em>} <small>(by {snapshot.silence.by})</small>
                                </div>
                            )}
                        </div>
                    )}
                </section>
            )}
            {snapshot && !snapshot.exists && (
                <section className="summary-box">
                    <p className="hint">No save found for <strong>{snapshot.target}</strong>. The IP / fingerprint data below may still be useful.</p>
                </section>
            )}

            {lookup && (
                <section className="summary-box">
                    <h3>📍 {lookup.target}</h3>
                    {(lookup.ipRecord || lookup.fpRecord) ? (
                        <>
                            {lookup.ipRecord && (
                                <p><strong>Last IP:</strong> <code>{lookup.ipRecord.lastIp}</code> · <strong>Last seen:</strong> {new Date(lookup.ipRecord.lastSeenAt).toLocaleString()}</p>
                            )}
                            {lookup.fpRecord && (
                                <p><strong>Last fingerprint:</strong> <code>{lookup.fpRecord.lastFp.slice(0, 16)}…</code> · <strong>Fingerprints ever used:</strong> {lookup.fpRecord.fps.length}</p>
                            )}

                            {lookup.linkedByBoth.length > 0 && (
                                <div style={{ background: "#1c0606", border: "1px solid #f87171", borderRadius: 6, padding: "0.6rem", margin: "0.6rem 0" }}>
                                    <strong style={{ color: "#f87171" }}>⚠ Shared network and browser signals. Check for shared devices before acting.</strong>
                                    <div style={{ marginTop: 4 }}>
                                        {lookup.linkedByBoth.map(n => (
                                            <button
                                                key={n}
                                                onClick={() => pivotTo(n)}
                                                style={{ margin: "2px", padding: "0.2rem 0.6rem", fontSize: "0.85rem", background: "#7f1d1d", borderColor: "#f87171" }}
                                            >{n}</button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <h4 style={{ marginTop: "0.8rem", marginBottom: "0.3rem" }}>🌐 Linked by IP ({lookup.linkedByIp.length})</h4>
                            <p className="hint" style={{ marginTop: 0, fontSize: "0.8rem" }}>Same network. Weaker signal — shared cafe / home / corporate IPs trigger this.</p>
                            <div style={{ background: "#0a0a1a", borderRadius: 6, padding: "0.5rem" }}>
                                {lookup.perIp.length === 0
                                    ? <em style={{ color: "#64748b" }}>No IPs recorded yet.</em>
                                    : lookup.perIp.map(({ ip, names }) => (
                                        <div key={ip} style={{ marginBottom: "0.4rem" }}>
                                            <code style={{ color: "#facc15" }}>{ip}</code>
                                            {names.length > 0 ? (
                                                <div style={{ paddingLeft: "1rem", fontSize: "0.9rem" }}>
                                                    also used by: {names.map(n => (
                                                        <button
                                                            key={n}
                                                            onClick={() => pivotTo(n)}
                                                            style={{ marginLeft: 4, padding: "0 6px", fontSize: "0.85rem", background: lookup.linkedByBoth.includes(n) ? "#7f1d1d" : undefined, borderColor: lookup.linkedByBoth.includes(n) ? "#f87171" : undefined }}
                                                        >{n}{lookup.linkedByFp.includes(n) ? " ★" : ""}</button>
                                                    ))}
                                                </div>
                                            ) : (
                                                <span style={{ paddingLeft: "1rem", color: "#64748b" }}> — unique to {lookup.target}</span>
                                            )}
                                        </div>
                                    ))
                                }
                            </div>

                            <h4 style={{ marginTop: "0.8rem", marginBottom: "0.3rem" }}>🖥 Linked by Fingerprint ({lookup.linkedByFp.length})</h4>
                            <p className="hint" style={{ marginTop: 0, fontSize: "0.8rem" }}>A shared browser can link different people. Check each account before acting.</p>
                            <div style={{ background: "#0a0a1a", borderRadius: 6, padding: "0.5rem" }}>
                                {lookup.perFp.length === 0
                                    ? <em style={{ color: "#64748b" }}>No fingerprints recorded yet.</em>
                                    : lookup.perFp.map(({ fp, names }) => (
                                        <div key={fp} style={{ marginBottom: "0.4rem" }}>
                                            <code style={{ color: "#a78bfa" }}>{fp.slice(0, 16)}…</code>
                                            {names.length > 0 ? (
                                                <div style={{ paddingLeft: "1rem", fontSize: "0.9rem" }}>
                                                    also used by: {names.map(n => (
                                                        <button
                                                            key={n}
                                                            onClick={() => pivotTo(n)}
                                                            style={{ marginLeft: 4, padding: "0 6px", fontSize: "0.85rem", background: lookup.linkedByBoth.includes(n) ? "#7f1d1d" : undefined, borderColor: lookup.linkedByBoth.includes(n) ? "#f87171" : undefined }}
                                                        >{n}{lookup.linkedByIp.includes(n) ? " ★" : ""}</button>
                                                    ))}
                                                </div>
                                            ) : (
                                                <span style={{ paddingLeft: "1rem", color: "#64748b" }}> — unique to {lookup.target}</span>
                                            )}
                                        </div>
                                    ))
                                }
                            </div>
                            <p className="hint" style={{ marginTop: "0.4rem", fontSize: "0.8rem" }}>★ = also linked by the other signal.</p>
                        </>
                    ) : (
                        <p className="hint">No records yet — player must heartbeat / login at least once.</p>
                    )}
                    <h4 style={{ marginTop: "1rem" }}>Actions on {lookup.target}</h4>
                    <label style={{ display: "block", marginBlock: "0.6rem" }}>
                        Reason for ban, silence or kick
                        <input value={reason} disabled={loading} onChange={e => setReason(e.target.value)}
                            style={{ width: "100%", padding: "0.4rem" }} maxLength={500} />
                    </label>
                    {notice("player")}
                    <div style={{ display: "grid", gap: "0.3rem", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
                        <button onClick={() => moderate("player", "ban", lookup.target, 1)} disabled={loading}>🚫 Ban 1d</button>
                        <button onClick={() => moderate("player", "ban", lookup.target, 3)} disabled={loading}>🚫 Ban 3d</button>
                        <button onClick={() => moderate("player", "ban", lookup.target, 7)} disabled={loading}>🚫 Ban 7d</button>
                        <button onClick={() => moderate("player", "ban", lookup.target, "permanent")} disabled={loading} className="danger-button">⛔ Ban Forever</button>
                        <button onClick={() => moderate("player", "silence", lookup.target, 1)} disabled={loading}>🔇 Silence 1d</button>
                        <button onClick={() => moderate("player", "silence", lookup.target, 3)} disabled={loading}>🔇 Silence 3d</button>
                        <button onClick={() => moderate("player", "silence", lookup.target, 7)} disabled={loading}>🔇 Silence 7d</button>
                        <button onClick={() => moderate("player", "kick", lookup.target)} disabled={loading}>👢 Force Kick</button>
                        <button onClick={() => moderate("player", "unban", lookup.target)} disabled={loading} style={{ background: "#1e3a1e" }}>✅ Unban</button>
                        <button onClick={() => moderate("player", "unsilence", lookup.target)} disabled={loading} style={{ background: "#1e3a1e" }}>🔊 Unsilence</button>
                    </div>
                </section>
            )}

            <section className="summary-box">
                <h3>💬 Village Chat Viewer</h3>
                <p className="hint">Pick a village to see its current chat backlog. Click 🗑 to delete a message or 🔇 to silence the author for a day.</p>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                    <select aria-label="Village chat" value={chatVillage} disabled={loading} onChange={(e) => { setFeedback(undefined); void loadVillageChat(e.target.value); }} style={{ padding: "0.4rem", flex: 1 }}>
                        <option value="">— Choose a village —</option>
                        {villages.map(v => <option key={v} value={v}>{v}</option>)}
                        {/* The server-wide tavern room shares the same chat endpoint and delete action. */}
                        <option value={GLOBAL_CHAT_ROOM}>{GLOBAL_CHAT_ROOM}</option>
                    </select>
                    <button onClick={() => loadVillageChat(chatVillage)} disabled={!chatVillage || loading}>Refresh</button>
                </div>
                {notice("chat")}
                {chatError && <p role="alert">Chat unavailable. {chatError}</p>}
                {chatVillage && !chatMessages && !chatError && <p role="status">Loading messages…</p>}
                {chatVillage && chatMessages && (
                    <div style={{ maxHeight: 320, overflowY: "auto", background: "#0a0a1a", borderRadius: 6, padding: "0.5rem", marginTop: "0.5rem" }}>
                        {chatMessages.length === 0
                            ? <em style={{ color: "#64748b" }}>No recent messages in {chatVillage}.</em>
                            : chatMessages.slice().reverse().map(m => (
                                <div key={`${m.author}:${m.ts}`} style={{ padding: "0.3rem 0", borderBottom: "1px solid #1f2937", display: "flex", alignItems: "flex-start", gap: "0.4rem" }}>
                                    <div style={{ flex: 1, fontFamily: "monospace", fontSize: "0.85rem" }}>
                                        <span style={{ color: "#94a3b8" }}>{new Date(m.ts).toLocaleTimeString()}</span> ·{" "}
                                        <button onClick={() => pivotTo(m.author)} style={{ background: "transparent", border: 0, color: "#facc15", cursor: "pointer", padding: 0, fontWeight: 700, textDecoration: "underline dotted" }}>{m.author}</button>
                                        {m.level != null && <span style={{ color: "#94a3b8" }}> (lvl {m.level})</span>}: <span>{m.text}</span>
                                    </div>
                                    <button onClick={() => moderate("chat", "silence", m.author, 1)} disabled={loading || findingPlayer} title="Silence author 1d" style={{ padding: "0.1rem 0.4rem", fontSize: "0.75rem", background: "#1a2a3a" }}>🔇</button>
                                    <button onClick={() => deleteChatMessage(chatVillage, m.author, m.ts)} disabled={loading} title="Delete this message" style={{ padding: "0.1rem 0.4rem", fontSize: "0.75rem", background: "#3a1a1a" }}>🗑</button>
                                </div>
                            ))
                        }
                    </div>
                )}
            </section>

            <section className="summary-box">
                <h3>🚩 Player Reports{reports && " (" + reports.length + ")"}</h3>
                <button type="button" disabled={fetchingReports || loading} onClick={refreshReports}>Refresh reports</button>
                {notice("reports")}
                {reportError && <p role="alert">Reports unavailable. {reportError}</p>}
                {fetchingReports && <p role="status">Loading reports…</p>}
                {modelReview && <ModerationModelReport key={modelReview.owner + ":" + modelReview.model.assetId + ":" + modelReview.model.version} adminPw={adminPw} owner={modelReview.owner}
                    model={modelReview.model} onClose={() => setModelReview(null)} />}
                {!reports ? null : reports.length === 0
                    ? <p className="hint">No open reports.</p>
                    : (
                        <div style={{ display: "grid", gap: 6, maxHeight: 340, overflowY: "auto" }}>
                            {reports.map((rep) => (
                                <div key={rep.id} style={{ padding: "0.4rem 0.55rem", background: "#241206", borderRadius: 4, borderLeft: "3px solid #f59e0b" }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                                        <span>
                                            <strong style={{ color: "#fbbf24" }}>{rep.category}</strong>
                                            <span style={{ color: "#94a3b8" }}> · {rep.targetType}</span>
                                            {rep.targetName && <>{" · "}<button onClick={() => pivotTo(rep.targetName!)} style={{ background: "transparent", border: 0, color: "#fca5a5", cursor: "pointer", padding: 0, fontWeight: 700, textDecoration: "underline dotted" }}>{rep.targetName}</button></>}
                                        </span>
                                        <span style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                            {rep.targetType === "player-model" && <button type="button" onClick={() => reviewModel(rep)}>Review model</button>}
                                            <button onClick={() => void resolveReport(rep.id)} disabled={loading} style={{ background: "#1e3a1e", fontSize: "0.8rem", padding: "0.2rem 0.6rem" }}>Resolve</button>
                                        </span>
                                    </div>
                                    <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: 2 }}>
                                        by {rep.reporter} · {new Date(rep.createdAt).toLocaleString()}{rep.context ? ` · ${rep.context}` : ""}{rep.targetId ? ` · id ${rep.targetId}` : ""}
                                    </div>
                                    {rep.evidence && <blockquote style={{ margin: "4px 0 0", padding: "0.25rem 0.5rem", borderLeft: "2px solid #94a3b8", color: "#e2e8f0", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                                        <span style={{ color: "#94a3b8", fontSize: "0.75rem" }}>Said by {rep.evidence.name} · {new Date(rep.evidence.ts).toLocaleString()}</span><br />{rep.evidence.text}
                                    </blockquote>}
                                    {rep.note && <div style={{ marginTop: 4, color: "#cbd5e1", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{rep.note}</div>}
                                </div>
                            ))}
                        </div>
                    )
                }
            </section>

            <section className="summary-box">
                <h3>🚫 Active Bans{lists && " (" + bans.length + ")"}</h3>
                <button type="button" disabled={fetchingLists || loading} onClick={refreshLists}>Refresh moderation lists</button>
                {notice("lists")}
                {listError && <p role="alert">Moderation lists unavailable. {listError}</p>}
                {fetchingLists && <p role="status">Loading moderation lists…</p>}
                {!lists ? null : bans.length === 0
                    ? <p className="hint">None.</p>
                    : (
                        <div style={{ display: "grid", gap: 4 }}>
                            {bans.map(({ name, record }) => (
                                <div key={name} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.3rem 0.5rem", background: "#1c0606", borderRadius: 4 }}>
                                    <span>
                                        <button onClick={() => pivotTo(name)} style={{ background: "transparent", border: 0, color: "#fca5a5", cursor: "pointer", padding: 0, fontWeight: 700, textDecoration: "underline dotted" }}>{name}</button>
                                        {" — "}{record.reason || <em>no reason</em>} <small style={{ color: "#94a3b8" }}>(by {record.by}, {fmtUntil(record)})</small>
                                    </span>
                                    <button onClick={() => moderate("lists", "unban", name)} disabled={loading || findingPlayer} style={{ background: "#1e3a1e", fontSize: "0.85rem", padding: "0.2rem 0.6rem" }}>Unban</button>
                                </div>
                            ))}
                        </div>
                    )
                }
            </section>

            {lists && <>
                <section className="summary-box">
                    <h3>🔇 Active Silences ({silences.length})</h3>
                    {silences.length === 0
                        ? <p className="hint">None.</p>
                        : (
                            <div style={{ display: "grid", gap: 4 }}>
                                {silences.map(({ name, record }) => (
                                    <div key={name} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0.3rem 0.5rem", background: "#0a1a2a", borderRadius: 4 }}>
                                        <span>
                                            <button onClick={() => pivotTo(name)} style={{ background: "transparent", border: 0, color: "#fde68a", cursor: "pointer", padding: 0, fontWeight: 700, textDecoration: "underline dotted" }}>{name}</button>
                                            {" — "}{record.reason || <em>no reason</em>} <small style={{ color: "#94a3b8" }}>(by {record.by}, {fmtUntil(record)})</small>
                                        </span>
                                        <button onClick={() => moderate("lists", "unsilence", name)} disabled={loading || findingPlayer} style={{ background: "#1e3a1e", fontSize: "0.85rem", padding: "0.2rem 0.6rem" }}>Unsilence</button>
                                    </div>
                                ))}
                            </div>
                        )
                    }
                </section>

                {lists.paymentReversalsUnavailable
                    ? <p role="alert">Payment reversals unavailable. Refresh the moderation lists to try again.</p>
                    : <PaymentReversalsList rows={lists.paymentReversals} onPivot={pivotTo} />}

                <section className="summary-box">
                    <h3>📜 Audit Log (last {Math.min(50, audit.length)})</h3>
                    {audit.length === 0
                        ? <p className="hint">No mod actions recorded yet.</p>
                        : (
                            <div style={{ maxHeight: 280, overflowY: "auto", fontFamily: "monospace", fontSize: "0.85rem" }}>
                                {audit.slice(0, 50).map((entry, i) => (
                                    <div key={i} style={{ padding: "0.2rem 0", borderBottom: "1px solid #1f2937" }}>
                                        <span style={{ color: "#94a3b8" }}>{new Date(entry.ts).toLocaleString()}</span> · <strong style={{ color: "#facc15" }}>{entry.action}</strong> ·{" "}
                                        <button onClick={() => pivotTo(entry.target)} style={{ background: "transparent", border: 0, color: "#e2e8f0", cursor: "pointer", padding: 0, fontWeight: 700, textDecoration: "underline dotted", fontFamily: "monospace" }}>{entry.target}</button>
                                        {" · "}<em style={{ color: "#94a3b8" }}>by {entry.actor}</em>
                                        {entry.detail && <div style={{ paddingLeft: "1rem", color: "#cbd5e1" }}>{entry.detail}</div>}
                                    </div>
                                ))}
                            </div>
                        )
                    }
                </section>
            </>}
        </div>
    );
}
