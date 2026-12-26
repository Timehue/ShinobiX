/*
 * The Hollow Shard shop, inside the Catacombs entrance. The server owns every
 * price, limit and reward (api/catacombs/_shop.ts); this only names a shelf.
 */
import { useEffect, useRef, useState } from "react";
import {
    buyCatacombsShop, CatacombsError, fetchCatacombsShop, newCatacombsRequestId,
    type CatacombsShopReveal, type CatacombsShopShelf, type CatacombsShopView,
} from "../../lib/catacombs-api";
import { getAllTileCards, type TileCard } from "../../data/tile-cards";
import { SchematicChoice } from "../../components/SchematicParts";
import { GameArtIcon } from "../../components/GameArtIcon";
import { NAMED_ITEM_LEVEL_REQ } from "../../../../shared/item-level-gate";
import type { Character } from "../../types/character";
import { starterItemArtworkFor } from "../../data/starter-items";
import { schematicEffects, schematicItemId } from "../../../../shared/schematic-roll";
import { expectGearDropReveal } from "../../lib/gear-drop-store";
import weaponCache from "../../assets/clan-exchange/weaponCache.webp";
import armorCache from "../../assets/clan-exchange/armorCache.webp";

const ARMOR_SLOTS = ["head", "body", "waist", "legs", "feet", "hand"];
/** What the Inscribed shelf can carry: every legendary effect, as the schematic's item id. */
const INSCRIBED_CHOICES = (["weapon", "armor"] as const).map((kind) => ({ kind,
    options: schematicEffects("legendary", kind).map((effect) => ({ value: schematicItemId("legendary", kind, effect), label: effect === "Lifesteal" ? "Life Steal" : effect })) }));
const FIRST_CHOICE = INSCRIBED_CHOICES[0].options[0].value;

/** A shelf's picture, from art the game already has: the item's own, the pack's, or the Exchange's weapon and armor caches. */
const shelfArt = (reward: CatacombsShopShelf["reward"]) => reward.kind === "items" ? starterItemArtworkFor(reward.itemId)
    : reward.kind === "inscribedSchematic" ? starterItemArtworkFor(FIRST_CHOICE)
    // The pack's wrapper, by the path packArtUrl (lib/card-pack-reveal.ts) gives; importing that module here costs its whole chunk.
    : reward.kind === "cardPack" ? `/chronicle/packs/${reward.pack === "epic" ? "elite" : reward.pack}-cardgame.webp?v=2` : reward.gear === "armor" ? armorCache : weaponCache;

export function CatacombsShop({ character, creatorCards, onVersionedCharacter }: {
    character: Character; creatorCards?: TileCard[]; onVersionedCharacter?: (character: Character, saveVersion: number) => boolean;
}) {
    const me = character.name;
    const [shop, setShop] = useState<CatacombsShopView | null>(null);
    const [note, setNote] = useState("");
    const [picked, setPicked] = useState("");
    const [busy, setBusy] = useState(false);
    const [name, setName] = useState("");
    const [line, setLine] = useState("");
    const [slot, setSlot] = useState("body");
    const [choice, setChoice] = useState(FIRST_CHOICE);
    // A purchase whose reply never arrived is asked for again by the same id, so it is paid once.
    const pending = useRef<{ itemId: string; requestId: string } | null>(null);

    useEffect(() => {
        let alive = true;
        fetchCatacombsShop(me).then((next) => { if (alive) setShop(next); }).catch(() => { if (alive) setNote("The shop did not answer."); });
        return () => { alive = false; };
    }, [me]);

    const told = (reveal: CatacombsShopReveal, item: CatacombsShopShelf) => {
        if (reveal.kind === "namedRoll") return `You rolled ${reveal.item?.name || "a named piece"}. It is in your bag.`;
        if (reveal.kind === "items") return `${item.name} bought. It is in your bag.`;
        const cards = getAllTileCards(creatorCards ?? []);
        const names = reveal.cards.map((id) => cards.find((card) => card.id === id)?.name ?? "a card").join(", ");
        const back = [reveal.refund.chroniclePoints && `${reveal.refund.chroniclePoints} Chronicle Points`, reveal.refund.fateShards && `${reveal.refund.fateShards} Fate Shards`].filter(Boolean).join(" and ");
        return `The pack held ${names}.${back ? ` A card you already own was turned into ${back}.` : ""}`;
    };

    const buy = async (item: CatacombsShopShelf) => {
        if (busy) return;
        setBusy(true); setNote("");
        const requestId = pending.current?.itemId === item.id ? pending.current.requestId : newCatacombsRequestId();
        pending.current = { itemId: item.id, requestId };
        try {
            const reply = await buyCatacombsShop(me, { itemId: item.id, requestId, ...(item.reward.kind === "namedRoll" ? { name, flavorText: line, slot } : {}),
                ...(item.reward.kind === "inscribedSchematic" ? { choice } : {}) });
            pending.current = null;
            // A bought schematic is not a drop: keep the drop card quiet for it.
            if (item.reward.kind === "inscribedSchematic") expectGearDropReveal(choice);
            else if (item.reward.kind === "items") expectGearDropReveal(item.reward.itemId);
            onVersionedCharacter?.(reply.character, reply._saveVersion);
            setShop((current) => current && { shards: reply.shards,
                items: current.items.map((entry) => entry.id === item.id ? { ...entry, bought: reply.bought, remaining: reply.remaining } : entry) });
            setPicked("");
            setNote(told(reply.reveal, item));
        } catch (error) {
            // A refusal spent nothing, so the next try is a new purchase.
            if (error instanceof CatacombsError && error.status < 500) pending.current = null;
            setNote(error instanceof Error ? error.message : "That did not go through.");
        } finally { setBusy(false); }
    };

    return (
        <section className="catacombs-members" aria-label="Hollow Shard shop" data-testid="catacombs-shop">
            <div className="catacombs-bounty"><GameArtIcon kind="hollowShard" size={36} /><strong data-testid="catacombs-shards">{(shop?.shards ?? character.hollowShards ?? 0).toLocaleString()}</strong> Hollow Shards</div>
            {note && <p className="catacombs-note" role="status">{note}</p>}
            {shop?.items.map((item) => {
                const named = item.reward.kind === "namedRoll";
                const period = item.limit.kind === "weekly" ? "week" : "month";
                const why = item.remaining < 1 ? `None left this ${period}`
                    : named && character.level < NAMED_ITEM_LEVEL_REQ ? `Needs level ${NAMED_ITEM_LEVEL_REQ}`
                    : item.levelReq && character.level < item.levelReq ? `Needs level ${item.levelReq}`
                    : shop.shards < item.cost ? `${(item.cost - shop.shards).toLocaleString()} shards short` : "";
                return (
                    <div className="catacombs-row" key={item.id} data-testid={`catacombs-shelf-${item.id}`}>
                        <span className="catacombs-shelf">
                            <img className="catacombs-shelf-art" src={shelfArt(item.reward)} alt="" width={44} height={44} loading="lazy" />
                            <span><b>{item.name}</b> <span className="catacombs-price">{item.cost.toLocaleString()} shards</span>
                                <span className="catacombs-muted"><br />{item.description}{!item.unlimited && <> <span className="catacombs-stock">{item.remaining} of {item.limit.count} left this {period}.</span></>}</span></span>
                        </span>
                        {picked !== item.id ? <button className="secondary" disabled={!!why || busy} onClick={() => { setPicked(item.id); setNote(""); }}>{why || "Buy"}</button> : (
                            <span className="catacombs-inline catacombs-checkout">
                                {named && <>
                                    <input aria-label="Name for the piece" placeholder="Name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
                                    <input aria-label="A line about it" placeholder="A line about it" value={line} maxLength={300} onChange={(event) => setLine(event.target.value)} />
                                    {item.reward.kind === "namedRoll" && item.reward.gear === "armor" && (
                                        <select aria-label="Armor slot" value={slot} onChange={(event) => setSlot(event.target.value)}>
                                            {ARMOR_SLOTS.map((entry) => <option key={entry}>{entry}</option>)}
                                        </select>
                                    )}
                                </>}
                                {item.reward.kind === "inscribedSchematic" && (
                                    <span className="catacombs-inscribe">{INSCRIBED_CHOICES.map(({ kind, options }) => <SchematicChoice key={kind}
                                        legend={kind === "weapon" ? "Weapon effect" : "Armor effect"} options={options} value={choice} onChange={setChoice} disabled={busy} />)}</span>
                                )}
                                <button disabled={busy} onClick={() => void buy(item)}>{busy ? "Paying…" : `Pay ${item.cost.toLocaleString()} shards`}</button>
                                <button className="secondary" disabled={busy} onClick={() => setPicked("")}>Cancel</button>
                            </span>
                        )}
                    </div>
                );
            })}
            {!shop && !note && <p className="catacombs-muted">Opening the shop…</p>}
        </section>
    );
}
