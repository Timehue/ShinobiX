import { useEffect, useState } from 'react';
import type { HollowGateEventConfig } from '../../types/character';
import { GameArtIcon } from '../../components/GameArtIcon';
import { TrailInvite } from '../../components/TrailInvite';

/** The map owns admission and overlay state; this leaf renders the gate choices. */
export function HollowGateEntryMenu({ playerName, hollowGateEventConfig, onEnterHollowGateEvent, onEnterHollowGate, onEnterCatacombs, onClose, onShowAttunement }: {
    playerName: string;
    hollowGateEventConfig?: HollowGateEventConfig | null;
    onEnterHollowGateEvent?: (config: HollowGateEventConfig) => void;
    onEnterHollowGate?: (relayCode?: string) => void;
    onEnterCatacombs: () => void;
    onClose: () => void;
    onShowAttunement: () => void;
}) {
    // What the server says of this player's Catacombs: a run still open (and when it ends), or the mode closed.
    const [catacombs, setCatacombs] = useState<{ inRun?: boolean; minutes?: number; closed?: boolean }>({});
    useEffect(() => {
        let alive = true;
        void import('../../lib/catacombs-api').then((api) => api.fetchCatacombsParty(playerName))
            .then(({ entry }) => { if (alive) setCatacombs({
                inRun: !!entry.activeRunId, closed: entry.closed,
                minutes: entry.activeRunEndsAt ? Math.max(1, Math.round((entry.activeRunEndsAt - Date.now()) / 60_000)) : 0,
            }); })
            .catch(() => { /* offline: the plain entry still leads in */ });
        return () => { alive = false; };
    }, [playerName]);
    const inRun = !!catacombs.inRun;
    const [relayCode, setRelayCode] = useState('');
    return (
                <div onClick={() => onClose()} style={{ position: "fixed", inset: 0, zIndex: 8999, background: "rgba(2,6,23,0.8)", display: "grid", placeItems: "center", padding: 16 }}>
                    <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--sj-surface-low)", border: "1px solid var(--sj-gold)", padding: 20, maxWidth: 380, width: "100%", maxHeight: "90dvh", overflowY: "auto", boxSizing: "border-box", textAlign: "center" }}>
                        <h3 style={{ marginTop: 0, color: "var(--sj-gold-bright)" }}><img src="/landmarks/shrine-hollowgate.webp" alt="" width={22} height={22} /> The Hollow Gate</h3>
                        <p style={{ color: "var(--sj-gold-bright)", fontSize: 14 }}>The broken torii waits. Steel yourself, or attune to the shrine with the Hollow Shards you've torn from its depths.</p>
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            {hollowGateEventConfig?.active && (
                                <button
                                    onClick={() => { onClose(); onEnterHollowGateEvent?.(hollowGateEventConfig); }}
                                    style={{ padding: 8, borderRadius: 8, border: "1px solid #e6c477", background: "var(--sj-surface-high)", color: "var(--sj-text-primary)", fontWeight: 700, cursor: "pointer" }}
                                >
                                    <GameArtIcon kind="crown" size={16} /> Event: {hollowGateEventConfig.label || "Event Gate"}
                                    <span style={{ display: "block", fontSize: 11, fontWeight: 400, color: "var(--gold-300)" }}>
                                        {Math.max(1, hollowGateEventConfig.maxFloor ?? 1)} floor{(hollowGateEventConfig.maxFloor ?? 1) === 1 ? "" : "s"}
                                        {hollowGateEventConfig.bossName ? ` · Boss: ${hollowGateEventConfig.bossName}` : ""}
                                        {(hollowGateEventConfig.keyCost ?? 1) === 0 ? " · Free entry" : " · 1 Key"}
                                    </span>
                                </button>
                            )}
                            <TrailInvite value={relayCode} change={setRelayCode} />
                            <button onClick={() => { onClose(); onEnterHollowGate?.(relayCode || undefined); }} style={{ minHeight: 44, border: "1px solid var(--sj-gold)", background: "var(--sj-surface-high)", color: "var(--sj-gold-bright)", fontWeight: 600, cursor: "pointer" }}>{relayCode ? 'Enter with party' : 'Enter the shrine'}</button>
                            <button onClick={() => { onClose(); onEnterCatacombs(); }} data-testid="hollow-gate-catacombs" style={{ padding: 8, borderRadius: 8, border: `1px solid ${inRun ? "#e6c477" : "var(--sj-gold-bright)"}`, background: "transparent", color: "var(--sj-gold-bright)", fontWeight: 600, cursor: "pointer" }}>
                                {inRun ? "Return to your Catacombs run" : "The Catacombs"}
                                <span style={{ display: "block", fontSize: 11, fontWeight: 400, color: inRun ? "var(--gold-300)" : "var(--sj-gold-bright)" }}>
                                    {inRun ? `Run in progress${catacombs.minutes ? ` · about ${catacombs.minutes} min left` : ""}` : catacombs.closed ? "Closed for now" : "Party of 2 or 3 · Level 50 · 30 minutes"}
                                </span>
                            </button>
                            <button onClick={() => { onClose(); onShowAttunement(); }} style={{ padding: 8, borderRadius: 8, border: "1px solid var(--sj-gold)", background: "transparent", color: "var(--sj-gold-bright)", cursor: "pointer" }}><GameArtIcon kind="fateShard" size={16} /> Shrine attunement</button>
                            <button onClick={() => onClose()} style={{ padding: 6, borderRadius: 8, border: "1px solid var(--slate-600)", background: "transparent", color: "var(--text-dim)", cursor: "pointer" }}>Cancel</button>
                        </div>
                    </div>
                </div>
            );
}
