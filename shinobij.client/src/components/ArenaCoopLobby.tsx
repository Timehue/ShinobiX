/*
 * Co-op Beastbound Warfront lobby (client). Friends team up for a 4v4 formation
 * match. One player hosts and invites up to three others by name,
 * each locks in two pets, the host starts. The server (api/arena/lobby.ts) is
 * authoritative — it validates pet ownership, mints the seed, and seals the
 * rosters; this UI just drives the handshake and, once the match is sealed,
 * hands the identical {blue, red, seed} to PetArenaMatch so every client runs
 * the SAME deterministic replay. Preview only — no rewards.
 */
import { useState, useEffect, useMemo, useRef, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { visiblePoll } from "../lib/poll";
import type { Character } from "../types/character";
import { readLobbyReply, type ArenaInvite, type PublicLobby } from "../lib/arena-coop-reply";
import { isPetAvailableForWarfront, petDisplayName } from "../lib/pet";
import { useBreedingParentIds } from "../lib/use-breeding-parents";
import { petScenicPortraitImage as petCardImage } from "../lib/pet-scenic-portrait";
import { petVisualVariantClass } from "../lib/pet-visual-variant";
import coopHero from "../assets/coliseum/coop-hero.webp";
import { GameArtIcon } from "./GameArtIcon";
import { activeCarriedPets } from "../lib/entitlements";
import { normalizeCoopWarfrontMatch } from "../lib/pet-coop-warfront";
import { InvitePlayers, IncomingInvitations } from "./PlayerInvitations";

// The sealed co-op match plays as the Hollow Warfront Rite. It renders as a
// SPECTATOR: no formation panel and no re-form, because a shared replay cannot
// take one client's decisions and still be identical on every machine. That
// keeps the match a pure function of {blue, red, seed} — the same
// shared-determinism contract the retired lane-war renderer relied on.
const PetWarfrontRite = lazy(() => import("./PetWarfrontRite").then((m) => ({ default: m.PetWarfrontRite })));

type Team = "blue" | "red";
async function lobbyApi(name: string, action: string, extra: Record<string, unknown> = {}) {
    // Hard 12s deadline (same as the PvP move submit): this component is a
    // full-screen portal, so a hung request must resolve into the error line
    // rather than hold `busy` forever. The throw is the flow's normal error path.
    let res: Response;
    try {
        res = await fetch("/api/arena/lobby", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, action, ...extra }),
            signal: AbortSignal.timeout(12_000),
        });
    } catch (cause) {
        if (cause instanceof DOMException && (cause.name === "TimeoutError" || cause.name === "AbortError")) {
            throw new Error("The lobby server did not respond in time. Try again.", { cause });
        }
        throw cause;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data?.error || "Request failed."), { status: res.status });
    return readLobbyReply(data, name, action, extra);
}

const PANEL: React.CSSProperties = { background: "var(--slate-900)", border: "1px solid var(--slate-800)", borderRadius: 10, padding: "0.7rem 0.85rem" };
const TEAM_COLOR: Record<Team, string> = { blue: "var(--sj-gold-bright)", red: "var(--danger)" };

type LobbyProps = {
    character: Character; sharedImages: Record<string, string>; onExit: () => void;
};

export function ArenaCoopLobby(props: LobbyProps) {
    return <CoopRoom key={props.character.name} {...props} />;
}

function CoopRoom({ character, sharedImages, onExit }: LobbyProps) {
    const myName = character.name;
    const breedingPetIds = useBreedingParentIds(character);
    const availablePets = activeCarriedPets(character).filter((pet) => isPetAvailableForWarfront(pet, breedingPetIds));
    const [lobby, setLobby] = useState<PublicLobby | null>(null);
    // A tab may reload after an invitation has already been consumed. This
    // hint only locates the room. Poll verifies the signed-in player's seat.
    const resumeKey = "warfront.coop." + myName.toLowerCase();
    const [resumeId, setResumeId] = useState(() => {
        try { return sessionStorage.getItem(resumeKey) || ""; } catch { return ""; }
    });
    const [target, setTarget] = useState("");
    const [invites, setInvites] = useState<ArenaInvite[]>([]);
    const [pollError, setPollError] = useState("");
    const revision = useRef(0);
    const pending = useRef(false);
    const leaving = useRef(false);
    const submittedPicks = useRef<string[] | null>(null);
    const [draft, setDraft] = useState<string[] | null>(null);
    const locked = lobby?.yourPetIds ?? [];
    // Rehydrate after reload. A pet that went away must not occupy a hidden slot.
    const picks = (draft ?? locked).filter(id => availablePets.some(pet => pet.id === id));
    const confirmed = picks.length === 2 && picks.every((id, i) => id === locked[i]);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const sealedMatch = lobby?.match;
    const match = useMemo(() => sealedMatch ? normalizeCoopWarfrontMatch(sealedMatch) : null, [sealedMatch]);

    const roomId = lobby?.code || resumeId;
    const restoring = !!roomId && !lobby;
    useEffect(() => {
        try {
            if (roomId) sessionStorage.setItem(resumeKey, roomId);
            else sessionStorage.removeItem(resumeKey);
        } catch { /* The live seat still works with tab storage blocked. */ }
    }, [resumeKey, roomId]);
    useEffect(() => {
        if (lobby?.state === "running" || busy) return;
        let active = true;
        const poll = async () => {
            if (pending.current || leaving.current) return;
            const epoch = revision.current;
            try {
                const data = await lobbyApi(myName, roomId ? "poll" : "invitations", { code: roomId });
                if (!active || epoch !== revision.current) return;
                if (data.lobby) {
                    const room = data.lobby;
                    setLobby(room);
                    // The server can accept a join or pair even if its reply was lost.
                    if (restoring || submittedPicks.current?.every((id, i) => id === room.yourPetIds[i])) {
                        submittedPicks.current = null;
                        setDraft(null);
                        setError("");
                    }
                }
                if (data.invitations) setInvites(data.invitations);
                setPollError("");
            } catch (e) {
                if (!active || epoch !== revision.current) return;
                if (roomId && [400, 403, 404].includes((e as { status?: number }).status ?? 0)) {
                    setResumeId("");
                    setLobby(null);
                    setDraft(null);
                    setInvites([]);
                    setPollError("");
                    setError((e as Error).message);
                } else setPollError("Reconnecting to the arena…");
            }
        };
        const stop = visiblePoll(poll, roomId ? 2000 : 4000, .1, { immediate: !roomId || restoring });
        return () => { active = false; stop(); };
    }, [roomId, restoring, lobby?.state, myName, busy]);

    const run = async (fn: () => Promise<void>) => {
        if (pending.current || leaving.current) return;
        pending.current = true;
        submittedPicks.current = null;
        revision.current++;
        setBusy(true); setError(""); setPollError("");
        try { await fn(); } catch (e) { setError((e as Error).message); } finally { pending.current = false; setBusy(false); }
    };
    function enterRoom(room: PublicLobby) {
        // Closing while a room opens must not strand a host or guest in it.
        if (leaving.current) void lobbyApi(myName, "leave", { code: room.code }).catch(() => {});
        else setLobby(room);
    }
    const create = () => run(async () => {
        const d = await lobbyApi(myName, "create");
        if (d.lobby) enterRoom(d.lobby);
    });
    const respond = (action: "join" | "decline", inviteId: string) => run(async () => {
        const code = invites.find(invite => invite.id === inviteId)?.room;
        // A lost join reply may still have consumed the invitation.
        if (action === "join" && code) setResumeId(code);
        const d = await lobbyApi(myName, action, { inviteId, code });
        if (d.lobby) enterRoom(d.lobby);
        if (d.invitations) setInvites(d.invitations);
    });
    const invite = (action: "invite" | "revoke-invite", name: string) => run(async () => {
        const d = await lobbyApi(myName, action, { code: roomId, target: name });
        if (d.lobby) setLobby(d.lobby);
        if (action === "invite") setTarget("");
    });
    const lockIn = () => run(async () => {
        if (!lobby || picks.length !== 2 || confirmed) return;
        submittedPicks.current = picks;
        const d = await lobbyApi(myName, "pets", { code: lobby.code, petIds: picks });
        if (d.lobby) { submittedPicks.current = null; setLobby(d.lobby); setDraft(null); }
    });
    const startMatch = () => run(async () => {
        if (!lobby || !confirmed) return;
        const d = await lobbyApi(myName, "start", { code: lobby.code, petIds: picks });
        if (d.lobby) setLobby(d.lobby);
    });
    const exit = () => {
        try { sessionStorage.removeItem(resumeKey); } catch { /* optional tab state */ }
        onExit();
    };
    const leave = () => {
        leaving.current = true;
        revision.current++;
        if (roomId) void lobbyApi(myName, "leave", { code: roomId }).catch(() => {});
        exit();
    };

    const togglePick = (id: string) => {
        if (pending.current) return;
        submittedPicks.current = null;
        if (picks.includes(id)) setDraft(picks.filter(x => x !== id));
        else if (picks.length < 2) setDraft([...picks, id]);
    };

    // ── Running → run the sealed replay (identical on every client) ────────────
    if (lobby?.state === "running" && match) {
        return (
            <Suspense fallback={<Overlay><div style={{ color: "var(--text-dim)" }}>Loading the Warfront…</div></Overlay>}>
                <PetWarfrontRite blue={match.blue} red={match.red} seed={match.seed} sharedImages={sharedImages} spectator onExit={exit} />
            </Suspense>
        );
    }

    const mySeat = lobby?.seats.find((s) => s.isYou) ?? null;
    const iAmHost = !!mySeat && lobby?.host === mySeat.name;
    const readyToStart = confirmed && !!mySeat?.ready && lobby?.seats.every(s => !s.name || s.ready);

    return (
        <Overlay>
            <div role="dialog" aria-label="Co-op Arena" style={{ width: "min(560px, 94vw)", maxHeight: "90dvh", overflowY: "auto", ...PANEL, background: "#0b1120" }}>
                <div style={{ position: "relative", height: 108, borderRadius: 10, overflow: "hidden", marginBottom: "0.7rem", border: "1px solid var(--slate-800)", backgroundImage: `url(${coopHero})`, backgroundSize: "cover", backgroundPosition: "center 32%" }}>
                    <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(8,12,22,0.2) 0%, rgba(8,12,22,0.55) 55%, rgba(8,12,22,0.9) 100%)" }} />
                    {/* Never disabled: Close is the only way out of this full-screen
                        portal, so it must work even while a request is in flight. */}
                    <button onClick={leave} style={{ position: "absolute", top: 8, right: 8, zIndex: 1, background: "rgba(15,23,42,0.85)" }}>✕ Close</button>
                    <strong style={{ position: "absolute", left: 14, bottom: 10, zIndex: 1, fontSize: "1.2rem", letterSpacing: "0.04em", textShadow: "0 2px 6px rgba(0,0,0,0.95)" }}><GameArtIcon kind="petTamer" size={24} /> Co-op Arena</strong>
                </div>

                {pollError && <p role="status">{pollError}</p>}
                {restoring && !pollError && <p role="status">Checking your seat…</p>}
                {!lobby && !restoring && (
                    <div style={{ display: "grid", gap: "0.7rem" }}>
                        <p style={{ color: "var(--text-dim)", margin: 0, fontSize: "0.85rem" }}>
                            Host a 4v4 Beastbound Warfront or accept a friend's invitation.
                            Each player brings two pets. AI fills empty seats.
                        </p>
                        <div style={PANEL}>
                            <button onClick={create} disabled={busy} style={{ background: "var(--sj-surface-high)", width: "100%" }}><GameArtIcon kind="arena" size={17} /> Create a lobby</button>
                        </div>
                        <IncomingInvitations invitations={invites} busy={busy}
                            accept={id => void respond("join", id)} decline={id => void respond("decline", id)} />
                    </div>
                )}

                {lobby && (
                    <div style={{ display: "grid", gap: "0.7rem" }}>
                        {iAmHost && <InvitePlayers target={target} change={setTarget} busy={busy}
                            send={name => void invite("invite", name)} revoke={name => void invite("revoke-invite", name)}
                            pending={lobby.invited} full={lobby.seats.filter(seat => !seat.name).length <= lobby.invited.length} />}

                        {/* Seats */}
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 175px), 1fr))", gap: "0.5rem" }}>
                            {(["blue", "red"] as Team[]).map((team) => (
                                <div key={team} style={{ ...PANEL, borderColor: TEAM_COLOR[team] }}>
                                    <div style={{ color: TEAM_COLOR[team], fontWeight: 700, fontSize: "0.8rem", marginBottom: "0.3rem" }}>
                                        {team === "blue" ? "Blue Team" : "Red Team"}
                                    </div>
                                    {lobby.seats.filter((s) => s.team === team).map((s) => (
                                        <div key={s.slot} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.85rem", padding: "0.15rem 0" }}>
                                            <span style={{ width: 8, height: 8, borderRadius: "50%", background: s.name ? (s.ready ? "var(--success)" : "#d1a758") : "var(--slate-600)", flexShrink: 0 }} />
                                            <span style={{ color: s.name ? "var(--slate-200)" : "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                                {s.name ? `${s.name}${s.isYou ? " (you)" : ""}` : "Open (AI)"}
                                            </span>
                                            {s.name && <span style={{ marginLeft: "auto", color: s.ready ? "var(--success)" : "var(--text-dim)", fontSize: "0.75rem" }}>{s.ready ? "ready" : "picking…"}</span>}
                                        </div>
                                    ))}
                                </div>
                            ))}
                        </div>

                        {/* My pet picker */}
                        <div style={PANEL}>
                            <div style={{ display: "flex", alignItems: "center", marginBottom: "0.35rem" }}>
                                <strong aria-live="polite" aria-atomic="true" style={{ fontSize: "0.85rem" }}>
                                    {confirmed ? "Your pets ✓ locked in" : `Your pets (${picks.length}/2)`}
                                </strong>
                                <button onClick={lockIn} disabled={busy || picks.length !== 2 || confirmed}
                                    style={{ marginLeft: "auto", background: mySeat?.ready ? "var(--slate-700)" : "var(--sj-surface-high)" }}>
                                    {mySeat?.ready ? "Change picks" : "Lock in 2 pets"}
                                </button>
                            </div>
                            {picks.length === 2 && (
                                <p style={{ fontSize: "0.78rem", margin: "0 0 0.4rem", overflowWrap: "anywhere" }}>
                                    {picks.map((id, i) => `${i + 1}. ${petDisplayName(availablePets.find(p => p.id === id)!)}`).join(" · ")}
                                </p>
                            )}
                            {mySeat?.ready && !confirmed && (
                                <p role="status">Your last pair stays locked until you confirm your changes.</p>
                            )}
                            {availablePets.length < 2 ? (
                                <p style={{ color: "var(--gold-2)", margin: 0, fontSize: "0.8rem" }}>You need two carried pets free from breeding and expeditions.</p>
                            ) : (
                                <div role="group" aria-label="Choose two pets" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(72px, 1fr))", gap: "0.35rem" }}>
                                    {availablePets.map((pet) => {
                                        const sel = picks.includes(pet.id);
                                        const img = petCardImage(pet, sharedImages);
                                        return (
                                            <button key={pet.id} className={petVisualVariantClass(pet)} aria-pressed={sel} disabled={busy || (!sel && picks.length === 2)} onClick={() => togglePick(pet.id)}
                                                style={{ padding: "0.25rem", background: sel ? "var(--sj-surface-high)" : "var(--slate-800)", border: sel ? "2px solid var(--sj-gold)" : "2px solid transparent", borderRadius: 8, display: "grid", justifyItems: "center", gap: 2 }}>
                                                {img
                                                    ? <img src={img} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "contain" }} />
                                                    : <div style={{ width: 40, height: 40, borderRadius: "50%", background: "var(--slate-700)" }} />}
                                                <span style={{ fontSize: "0.62rem", maxWidth: 64, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{petDisplayName(pet)}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Actions */}
                        <div style={{ display: "flex", gap: "0.5rem" }}>
                            {iAmHost && (
                                <button onClick={startMatch} disabled={busy || !readyToStart} style={{ background: "var(--sj-surface-high)", flex: 1 }}>▶ Start match</button>
                            )}
                            <button onClick={leave} style={{ background: "var(--sj-seal)" }}>Leave lobby</button>
                        </div>
                        {confirmed && (!iAmHost || !readyToStart) && <p role="status" style={{ color: "var(--text-muted)", margin: 0, fontSize: "0.85rem", textAlign: "center" }}>
                            {iAmHost ? "Waiting for all players to lock in their pets…" : "Waiting for the host to start…"}
                        </p>}
                    </div>
                )}

                {error && <p role="alert" style={{ color: "var(--red-400)", marginTop: "0.6rem", marginBottom: 0, fontSize: "0.85rem" }}>{error}</p>}
            </div>
        </Overlay>
    );
}

function Overlay({ children }: { children: React.ReactNode }) {
    // Portaled to <body> at the house z-index of 1000000. At its old 210 this
    // full-screen lobby sat under the mobile bottom nav (1000) and the desktop rail
    // (999999), so nav chrome punched through the overlay and stayed clickable.
    return createPortal(
        <div style={{ position: "fixed", inset: 0, zIndex: 1000000, background: "rgba(5,6,10,0.92)", display: "grid", placeItems: "center", padding: "1rem" }}>
            {children}
        </div>,
        document.body,
    );
}
