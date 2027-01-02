/**
 * Hollow Gate — in-run Hollow Shard relic bar. Lets the player spend their
 * banked Hollow Shards on the run consumables (Reignite Torch, Skeleton Key,
 * Hollow Ward, Diviner's Eye, Sanctify Loot, Second Wind). The spend/effect
 * catalog/availability projection lives in lib/hollow-gate-shards; all spend and
 * gameplay effects are committed by the server-owned run endpoint.
 */
import { useState } from "react";
import type { Character, HollowGateShrineRun, VersionedCharacterCommit } from "../types/character";
import { HOLLOW_SHARD_CONSUMABLES, shardConsumableAvailable } from "../lib/hollow-gate-shards";
import { activateHollowGateConsumable, hasPendingRelic, type HollowGateConsumableScope } from "../lib/hollow-gate-consumable-confirmation";
import { GameArtIcon } from "./GameArtIcon";

type Props = {
    run: HollowGateShrineRun;
    character: Character;
    currentScope: () => HollowGateConsumableScope | null;
    setRun: React.Dispatch<React.SetStateAction<HollowGateShrineRun | null>>;
    onVersionedCharacter: VersionedCharacterCommit;
    pushLog: (line: string) => void;
};

export function HollowGateShardBar({ run, character, currentScope, setRun, onVersionedCharacter, pushLog }: Props) {
    const shards = character.hollowShards ?? 0;

    const [buying, setBuying] = useState<string | null>(null);
    async function buy(id: string) {
        if (buying) return;
        setBuying(id);
        try {
            await activateHollowGateConsumable(id, { run, playerName: character.name }, {
                current: currentScope, updateRun: setRun, onVersionedCharacter, pushLog,
            });
        } finally {
            setBuying(null);
        }
    }

    return (
        <div style={{ marginTop: 10, padding: "8px 10px", borderRadius: 8, background: "rgba(46,16,84,0.35)", border: "1px solid var(--sj-surface-low)" }}>
            <div style={{ fontSize: 12, color: "var(--sj-gold-bright)", marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
                <GameArtIcon kind="fateShard" size={18} />
                <span>Hollow Shards: <strong style={{ color: "var(--sj-gold-bright)" }}>{shards}</strong></span>
                <span style={{ opacity: 0.6 }}>· spend on shrine relics</span>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {HOLLOW_SHARD_CONSUMABLES.filter((c) => !c.comingSoon).map((c) => {
                    const retry = hasPendingRelic(character.name, run, c.id);
                    const avail = !buying && (retry || shardConsumableAvailable(c, run, character));
                    return (
                        <button
                            key={c.id}
                            onClick={() => { void buy(c.id); }}
                            disabled={!avail}
                            aria-busy={buying === c.id}
                            title={c.desc}
                            style={{
                                padding: "5px 9px", borderRadius: 6, fontSize: 12, cursor: avail ? "pointer" : "default",
                                background: avail ? "var(--sj-surface-high)" : "var(--sj-surface)",
                                border: `1px solid ${avail ? "var(--sj-gold-bright)" : "var(--sj-border-soft)"}`,
                                color: avail ? "var(--sj-gold-bright)" : "var(--sj-text-secondary)", opacity: avail ? 1 : 0.55,
                            }}
                        >
                            {buying === c.id ? "Checking " : retry ? "Retry " : ""}{c.label} · {c.cost} Shards
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
