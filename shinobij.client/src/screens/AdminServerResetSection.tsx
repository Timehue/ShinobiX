import { useState } from "react";
import { gameConfirm } from "../components/GameAlert";
import { runServerReset } from "./admin-server-reset";

/** Admin Panel section: the full server reset (moved verbatim out of AdminPanel.tsx). */
export default function AdminServerResetSection({ adminPw, onPlayersCleared }: { adminPw: string; onPlayersCleared: () => void }) {
    const [serverResetMsg, setServerResetMsg] = useState("");
    async function serverReset() {
        await runServerReset({
            adminPw,
            setMessage: setServerResetMsg,
            onPlayersCleared,
            confirm: gameConfirm,
        });
    }
    return (
        <section className="summary-box" style={{ borderColor: "#450a0a", background: "#1c0606" }}>
            <h4 style={{ color: "#fca5a5" }}>💀 Full Server Reset</h4>
            <p className="hint">Wipes <strong>every player account</strong> back to Level 1. Everyone chooses their village fresh. Resets Kage seats, village wars, clans, ladders and tower clears, legacy progress, currency ledgers, world and economy tallies, village chats, presence, PvP sessions, and player passwords.</p>
            <p className="hint" style={{ color: "#4ade80" }}>✅ Preserved: All uploaded images (kage portraits, elder portraits, pets, weapons, avatars), all admin-created game content (jutsus, missions, AIs, events, pets, cards, visual novels), save snapshots, moderation records and audit logs. Village Leaders tab configuration is kept.</p>
            <p className="hint">Pressing the button runs a <strong>preview first</strong> — you confirm against the real record counts before anything is deleted.</p>
            {!adminPw && (
                <p className="hint" style={{ color: "#f87171", marginBottom: 6 }}>⚠️ Session restored without password. Please log out and log back in to enable server actions.</p>
            )}
            <button
                className="danger-button"
                style={{ marginTop: 8, width: "100%", padding: "10px", fontSize: "1rem", background: adminPw ? "#7f1d1d" : "#4a1a1a", opacity: adminPw ? 1 : 0.5 }}
                onClick={serverReset}
                disabled={!adminPw}
            >💀 Reset Entire Server (All Players → Level 0)</button>
            {serverResetMsg && (
                <p className="hint" style={{
                    marginTop: 8,
                    color: serverResetMsg.startsWith("✅") ? "#4ade80" : serverResetMsg.startsWith("❌") ? "#f87171" : "#fbbf24"
                }}>{serverResetMsg}</p>
            )}
        </section>
    );
}
