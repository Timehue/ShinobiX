import { useAdminMaintenance } from "./use-admin-maintenance";
import { runServerReset } from "./admin-server-reset";

export default function AdminServerResetSection({ adminPw, onPlayersCleared }: { adminPw: string; onPlayersCleared: () => void }) {
    const { run, running, message: serverResetMsg } = useAdminMaintenance(adminPw);
    return (
        <section className="summary-box" style={{ borderColor: "#450a0a", background: "#1c0606" }}>
            <h4 style={{ color: "#fca5a5" }}>💀 Full Server Reset</h4>
            <p className="hint">Deletes <strong>ordinary player accounts and saves</strong>. Protected accounts are kept. Returning players create new characters and choose a village again. Resets Kage seats, village wars, clans, ladders and tower clears, legacy progress, currency ledgers, world and economy tallies, village chats, presence, PvP sessions, and player passwords.</p>
            <p className="hint" style={{ color: "#4ade80" }}>✅ Preserved: All uploaded images (kage portraits, elder portraits, pets, weapons, avatars), all admin-created game content (jutsus, missions, AIs, events, pets, cards, visual novels), save snapshots, moderation records and audit logs. Village Leaders tab configuration is kept.</p>
            <p className="hint">Pressing the button runs a <strong>preview first</strong> — you confirm against the real record counts before anything is deleted.</p>
            {!adminPw && (
                <p className="hint" style={{ color: "#f87171", marginBottom: 6 }}>⚠️ Session restored without password. Please log out and log back in to enable server actions.</p>
            )}
            <button
                className="danger-button"
                style={{ marginTop: 8, width: "100%", padding: "10px", fontSize: "1rem", background: adminPw ? "#7f1d1d" : "#4a1a1a", opacity: adminPw && !running ? 1 : 0.5 }}
                onClick={() => void run(options => runServerReset({ ...options, onPlayersCleared }))}
                disabled={!adminPw || running}
                aria-busy={running}
            >Preview full server reset</button>
            {serverResetMsg && (
                <p className="hint" role="status" style={{
                    marginTop: 8,
                    color: serverResetMsg.startsWith("✅") ? "#4ade80" : serverResetMsg.startsWith("❌") ? "#f87171" : "#fbbf24"
                }}>{serverResetMsg}</p>
            )}
        </section>
    );
}
