/*
 * PatchNotesModal — the in-game "What's New" delivery for the patch-notes
 * registry (data/patch-notes.ts). Two ways in:
 *   • Auto-popup: once per device for any established player (level ≥ MIN_LEVEL),
 *     via a localStorage version gate.
 *   • Manual: any "What's New" button dispatches a `shinobix:open-patch-notes`
 *     window event; this listens and opens regardless of seen-state.
 *
 * The level gate (not account age) is deliberate: createdAt is backfilled to
 * first-save time, so a returning veteran logging in fresh after the deploy
 * would look "new" and miss the note — exactly the audience it's for. A level
 * gate catches every established player and just avoids interrupting the opening
 * minutes of a brand-new account, mirroring DailyBriefingModal's MIN_LEVEL.
 *
 * Hosted by LeftProfileCard (has `character`, always mounted) and rendered via
 * the canonical <Modal> (portals to <body>) — no App.tsx line-budget cost.
 * Pure client + localStorage: no server, save, or schema change.
 */
import { useEffect, useState } from "react";
import type { Character } from "../types/character";
import { Modal } from "./ui/Modal";
import { Button } from "./ui/Button";
import { LATEST_PATCH_NOTE } from "../data/patch-notes";
import { firstSessionQuiet, firstSessionQuietEndsAt } from "../lib/first-session-quiet";
import { GameArtIcon } from "./GameArtIcon";
import "./PatchNotesModal.css";

const SEEN_KEY = "patchNotes.lastSeenVersion.v1";
const MIN_LEVEL = 5; // don't interrupt brand-new onboarding; matches DailyBriefingModal

export function PatchNotesModal({ character, storyActive }: { character: Character; storyActive: boolean }) {
    // Decide the one-time auto-popup at mount (lazy init, not an effect): show
    // the latest unseen note once per device to any established player.
    const [autoOpenPending, setAutoOpenPending] = useState<boolean>(() => {
        if (!LATEST_PATCH_NOTE || character.level < MIN_LEVEL) return false;
        let lastSeen: string | null;
        try { lastSeen = window.localStorage?.getItem(SEEN_KEY) ?? null; } catch { lastSeen = null; }
        return lastSeen !== LATEST_PATCH_NOTE.version;
    });
    const [open, setOpen] = useState(false);
    // Re-checks the first-session hold when its 30-minute cap runs out.
    const [quietTick, setQuietTick] = useState(0);

    useEffect(() => {
        if (!autoOpenPending || storyActive) return;
        // The level gate is read once at mount, but the Academy Trial lifts a
        // player past it mid-tutorial, so a refresh there used to open these
        // notes over the coach. Hold them through the Academy and the first
        // field-journal step, exactly as the Daily Briefing does.
        if (firstSessionQuiet(character, Date.now())) {
            const endsAt = firstSessionQuietEndsAt(character);
            if (endsAt === null) return; // still in the Academy: re-runs when the step changes
            const timer = window.setTimeout(() => setQuietTick((tick) => tick + 1), Math.max(1_000, endsAt - Date.now()));
            return () => window.clearTimeout(timer);
        }
        function openWhenClear() {
            if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
            setAutoOpenPending(false);
            setOpen(true);
        }
        function onDailyBriefingClosed() {
            window.requestAnimationFrame(openWhenClear);
        }
        const frame = window.requestAnimationFrame(openWhenClear);
        window.addEventListener("shinobix:daily-briefing-closed", onDailyBriefingClosed);
        return () => {
            window.cancelAnimationFrame(frame);
            window.removeEventListener("shinobix:daily-briefing-closed", onDailyBriefingClosed);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the fields the hold reads
    }, [autoOpenPending, storyActive, character.onboardingStep, character.firstContract, quietTick]);

    // Manual re-open from any "What's New" button.
    useEffect(() => {
        function onOpen() { setOpen(true); }
        window.addEventListener("shinobix:open-patch-notes", onOpen);
        return () => window.removeEventListener("shinobix:open-patch-notes", onOpen);
    }, []);

    function close() {
        setOpen(false);
        if (LATEST_PATCH_NOTE) {
            try { window.localStorage?.setItem(SEEN_KEY, LATEST_PATCH_NOTE.version); } catch { /* private mode — skip */ }
        }
    }

    if (!LATEST_PATCH_NOTE) return null;
    const note = LATEST_PATCH_NOTE;

    return (
        <Modal open={open && !storyActive} onClose={close} title={<span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><GameArtIcon kind="scroll" size={18} />{note.title}</span>} size="lg">
            <div className="patch-notes">
                <p className="patch-notes-date">{note.date}</p>
                {note.intro && <p className="patch-notes-intro">{note.intro}</p>}
                {note.sections.map((s) => (
                    <div className="patch-notes-section" key={s.heading}>
                        <h4>{s.heading}</h4>
                        <p>{s.body}</p>
                    </div>
                ))}
                <div className="patch-notes-actions">
                    <Button variant="primary" onClick={close}>Got it</Button>
                </div>
            </div>
        </Modal>
    );
}
