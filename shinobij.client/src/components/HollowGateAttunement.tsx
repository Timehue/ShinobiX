/**
 * Hollow Gate — Shrine Attunement panel (Phase 3B). A between-runs modal for
 * spending banked Hollow Shards on permanent shrine upgrades. Buy logic is the
 * pure lib/hollow-gate-attunement; this is the UI. Hosted by WorldMap.
 */
import { useCallback, useRef, useState } from "react";
import type { Character, VersionedCharacterCommit } from "../types/character";
import { ATTUNEMENT_NODES, attunementRank, attunementNextCost, keyForgeUnlocked, KEY_FORGE_COST } from "../lib/hollow-gate-attunement";
import { forgeHollowGateKeyServer as forgeHollowGateKey } from "../lib/hollow-gate-forge-api";
import { buyHollowGateAttunementServer } from "../lib/hollow-gate-attunement-api";
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { gameConfirm } from "./GameAlert";
import { Modal } from "./ui/Modal";
import { GameArtIcon } from "./GameArtIcon";
import "./underground/expedition-ui.css";
import "./shrine.css";

type Props = { character: Character; onClose: () => void; onVersionedCharacter: VersionedCharacterCommit };

export function HollowGateAttunement({ character, onClose, onVersionedCharacter }: Props) {
    const [status, setStatus] = useState<{ text: string; ok: boolean } | null>(null);
    const [forgeBusy, setForgeBusy] = useState(false);
    const [attuneBusy, setAttuneBusy] = useState(false);
    const forgeBusyRef = useRef(false);
    const shards = character.hollowShards ?? 0;

    async function buy(id: string) {
        if (!requireServerSettlement("hollowGateAttunement")) return;
        if (attuneBusy || forgeBusyRef.current) return;
        setAttuneBusy(true);
        setStatus(null);
        try {
            const result = await buyHollowGateAttunementServer(character.name, id);
            if (!result.character) {
                setStatus({ text: result.error || "The attunement did not return an updated save.", ok: false });
                return;
            }
            if (!onVersionedCharacter(result.character, result._saveVersion)) return;
            setStatus({ text: "Attunement purchased.", ok: true });
        } finally {
            setAttuneBusy(false);
        }
    }

    async function forge() {
        if (!requireServerSettlement("hollowGateKeyForge")) return;
        if (forgeBusyRef.current || attuneBusy) return;
        if (shards < KEY_FORGE_COST) {
            setStatus({ text: `You need ${KEY_FORGE_COST} Hollow Shards to forge a key.`, ok: false });
            return;
        }
        forgeBusyRef.current = true;
        setForgeBusy(true);
        const confirmed = await gameConfirm(
            `Forge 1 Hollow Gate Key for ${KEY_FORGE_COST} Hollow Shards? The shards are spent immediately and cannot be refunded.`,
            { title: "Forge Hollow Gate Key", confirmLabel: "Forge key" },
        );
        if (!confirmed) {
            forgeBusyRef.current = false;
            setForgeBusy(false);
            return;
        }
        setStatus(null);
        try {
            const r = await forgeHollowGateKey(character.name, "hollowShards");
            if (!r.character) {
                setStatus({ text: r.error || "The key forge did not return an updated save. Refresh before retrying.", ok: false });
                return;
            }
            if (!onVersionedCharacter(r.character, r._saveVersion)) return;
            setStatus({ text: "Forged 1 Hollow Gate Key.", ok: true });
        } catch {
            setStatus({ text: "The key forge response was lost. Refresh your save before retrying so you can confirm whether the key was forged.", ok: false });
        } finally {
            forgeBusyRef.current = false;
            setForgeBusy(false);
        }
    }

    /*
     * Not gated on forgeBusyRef: an escape hatch a busy flag can disable is no hatch at
     * all. Escape, the header close button and the backdrop all went dead together while
     * forgeHollowGateKey was in flight, and that call has no timeout, so one
     * stalled connection trapped the player here with only a refresh out.
     * Closing mid-forge is safe in the sense that already applies here: the
     * catch below tells the player to refresh and confirm whether the key was
     * forged, so a lost receipt is a state this screen already handles — being
     * unable to leave at all was not.
     *
     * Note forgeBusyRef is also set before the gameConfirm above, so this used
     * to disable the exits merely while that confirm was open.
     * The backdrop stays guarded because it is easy to hit by accident and is
     * not the only way out.
     */
    const close = useCallback(() => { onClose(); }, [onClose]);

    return (
        <Modal open onClose={close} title="Shrine Attunement" size="md" disableBackdropClose={forgeBusy || attuneBusy}>
            <div className="expedition-ui shrine-blessings">
                <div className="shrine-purse">
                    <GameArtIcon kind="hollowShard" size={34} />
                    <div><strong>{shards.toLocaleString()} Hollow Shards</strong> <small>Spend on permanent shrine blessings</small></div>
                </div>
                {status && <p role="status" data-error={!status.ok || undefined}>{status.text}</p>}
                <div className="expedition-menu">
                    {ATTUNEMENT_NODES.map((n) => {
                        const rank = attunementRank(character, n.id);
                        const cost = attunementNextCost(character, n.id);
                        const maxed = rank >= n.maxRank;
                        const canBuy = !n.comingSoon && !maxed && cost != null && shards >= cost;
                        const actionLabel = n.comingSoon ? "Coming soon" : maxed ? "Maxed"
                            : (canBuy ? "Attune · " : "Need ") + cost + " Shards";
                        return <section key={n.id} className="shrine-blessing">
                            <div>
                                <strong>{n.label} <span>{rank}/{n.maxRank}</span></strong>
                                <small>{n.desc}</small>
                            </div>
                            <button type="button" aria-label={actionLabel + " · " + n.label}
                                disabled={!canBuy || attuneBusy || forgeBusy} onClick={() => { void buy(n.id); }}>
                                {actionLabel}
                            </button>
                        </section>;
                    })}
                    {keyForgeUnlocked(character) && (
                        <button type="button" onClick={() => { void forge(); }}
                            disabled={attuneBusy || forgeBusy || shards < KEY_FORGE_COST}>
                            {forgeBusy ? "Forging key…" : <><GameArtIcon kind="key" size={22} /> Forge 1 Hollow Gate Key · {KEY_FORGE_COST} Shards</>}
                        </button>
                    )}
                </div>
            </div>
        </Modal>
    );
}
