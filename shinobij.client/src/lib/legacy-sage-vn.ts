/*
 * Runtime VN script for the Wandering Sage's Legacy offer. Built from the
 * server's offer payload (api/legacy/sage.ts) and rendered by the existing
 * <TriggeredVisualNovel>. The VN is PRESENTATION ONLY — the actual choice
 * happens afterwards in <SageOfferModal> (accept goes through the server's
 * permanent-lock transaction, never a VN trait).
 *
 * Speaker "Wandering Sage" auto-resolves to /portraits/wandering-sage.webp;
 * the event id resolves the backdrop to /scenes/legacy-sage-offer.png
 * (both generated — docs/legacy-assets.md). A page's `scene` is the caption
 * the reader prints, so it holds prose, never an image path.
 */
import type { CreatorEvent } from "../types/vn";
import { type SageOfferView } from "./legacy";

export const SAGE_VN_EVENT_ID = "legacy-sage-offer";
const SPEAKER = "Wandering Sage";

export function buildSageVnEvent(offer: SageOfferView, playerName: string): CreatorEvent {
    // The Sage names each path in-character, weaving in its favored village and
    // the signature it yields, so the VN isn't a flat echo of the offer cards.
    // Uses only fields already on the offer (no rank/rarity).
    const offerLines = offer.offers.map((o) => {
        const villagePart = o.villageAffinity ? ` I found the clearest reports of it in ${o.villageAffinity}.` : "";
        const sigPart = (o.signature ? ` If you take the name and pass its trial, I will teach you ${o.signature.name} when you reach the Awakened stage.` : "")
            + (o.trialActivities?.length ? ` Its trials will involve ${o.trialActivities.join(', ')}. You can ask me to reroll an unfinished trial for another proof. Its progress starts anew. Completed stages remain yours.` : "");
        return `${SPEAKER}: ${o.name}. ${o.flavor}${villagePart}${sigPart}`;
    });
    const pages: NonNullable<CreatorEvent["vnPages"]> = [
        {
            title: "A Stranger on the Road",
            scene: "Moonlight lies across the village road. A robed stranger in a wide straw hat leans on his staff beside a carved waystone.",
            speaker: SPEAKER,
            dialogue: [
                `${SPEAKER}: I've walked a long way asking about you, ${playerName}. The people who saw what you did can't agree on why you did it. I like that. It means nobody told you to.`,
                `Player: What did you come for, then?`,
                `${SPEAKER}: I look for what you choose again when it costs you more the second time. There are several things like that in your record, so I've brought the names that fit.`,
            ],
        },
        {
            title: "The Paths Before You",
            scene: "He names each path slowly, one at a time, and watches your face while you hear it.",
            speaker: SPEAKER,
            dialogue: [
                `${SPEAKER}: The Sunken Court took people's choices from them, and some refused to hand theirs over. We still have names for a hundred of the ways those people lived. We call the names Legacies. These are the ones your deeds fit:`,
                ...offerLines,
            ],
        },
        {
            title: "The Weight of the Choice",
            scene: "The paper seals on his staff hang still. He waits for your answer and does not press for one.",
            speaker: SPEAKER,
            dialogue: [
                `${SPEAKER}: Before you touch a seal, hear the terms plainly. You may accept one Legacy in your lifetime. It's a name for what you already do. No ancestor, soul, or Bloodline enters you.`,
                `${SPEAKER}: If the trial beats you, train and come back. You can take it as often as you need. What you can't do is trade the name for another one once you've accepted it.`,
                `${SPEAKER}: Or turn them all down, and I'll be on my way. If you do something that changes my mind about you, I may come back with different names.`,
            ],
        },
    ];
    return {
        id: SAGE_VN_EVENT_ID,
        name: "The Wandering Sage",
        biome: "central",
        icon: "roleSage",
        eventKind: "visualNovel",
        vnPages: pages,
        levelReq: 0,
        xpReward: 0,
        ryoReward: 0,
        staminaReward: 0,
        dialogue: [],
    };
}
