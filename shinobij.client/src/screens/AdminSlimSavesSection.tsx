import { useState } from "react";
import { gameConfirm } from "../components/GameAlert";
import { runSlimSaves } from "./admin-slim-saves";

/** Admin Panel section: check every save, then slim the old ones after confirmation. */
export default function AdminSlimSavesSection({ adminPw }: { adminPw: string }) {
    const [message, setMessage] = useState("");
    const [running, setRunning] = useState(false);

    async function slimSaves() {
        if (running) return;
        setRunning(true);
        try {
            await runSlimSaves({ adminPw, setMessage, confirm: gameConfirm });
        } finally {
            setRunning(false);
        }
    }

    return (
        <section className="summary-box">
            <h4>Slim Old Saves</h4>
            <p className="hint">Saves from before October still hold their own copy of all admin content (events, AIs, pets, cards), about 590 KB each, and it grows with every piece you add. Saves fail past 1 MB. This removes those copies. Players keep everything they own, and the game already reads that content from the admin catalog.</p>
            <p className="hint">It checks every save first without writing, then asks you to confirm. A save whose fights would change is left alone.</p>
            <button
                style={{ marginTop: 8, width: "100%", padding: "10px", opacity: adminPw && !running ? 1 : 0.5 }}
                onClick={() => void slimSaves()}
                disabled={!adminPw || running}
            >Check and slim old saves</button>
            {message && (
                <p className="hint" style={{
                    marginTop: 8,
                    color: message.startsWith("✅") ? "#4ade80" : message.startsWith("❌") ? "#f87171" : "#fbbf24",
                }}>{message}</p>
            )}
        </section>
    );
}
