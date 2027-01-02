import { useCallback } from "react";
import { checkedWarPetReplay } from "../lib/war-pet-replay";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { Screen } from "../types/core";
import {prepareClanWarReturn,readClanWarRoute} from '../lib/clan-war-navigation';
import { PetDuelReplayScreen } from "../components/PetDuelReplayScreen";
import { activeCarriedPets } from "../lib/entitlements";
import { useBreedingParentIds } from "../lib/use-breeding-parents";
import { playerSlug } from "../lib/utils";
import {
    submitClanWarPet,
    clanWarPetState,
    clanWarPetWatch,
    clanWarPetSideOf,
    type ClanWarPetSession,
} from "../lib/clan-war-pet-api";

/*
 * Clan War "Pet" challenge screen (pet1v1 / pet2v2).
 *
 * Both sides field a pet; the server resolves the duel on the SHOWDOWN engine
 * and finalizes the challenge itself (api/clan/war/pet.ts). The decided fight
 * is then WATCHED: the server re-derives its own event log and this screen
 * plays it through the same cinematic arena a live Showdown uses, so what you
 * watch cannot disagree with the recorded outcome. No win/loss is ever
 * reported from here — /api/clan/war/report refuses client-reported pet
 * results outright.
 */

export function ClanWarPetBattle({ character, setScreen, sharedImages, onVersionedCharacter }: {
    character: Character; setScreen: (s: Screen) => void; sharedImages?: Record<string, string>;
    onVersionedCharacter: VersionedCharacterCommit;
}) {
    const stash = readClanWarRoute();
    const warId = String(stash.warId ?? "");
    const challengeId = String(stash.challengeId ?? "");
    const mySide = clanWarPetSideOf(character.name, stash);
    const parents = useBreedingParentIds(character);
    const back = useCallback(() => setScreen(prepareClanWarReturn()), [setScreen]);

    return (
        <PetDuelReplayScreen<ClanWarPetSession>
            key={JSON.stringify([character.name, warId, challengeId])}
            pets={activeCarriedPets(character)} parents={parents}
            sharedImages={sharedImages}
            config={{
                title: "Clan War Pet Battle",
                intro: "Choose a companion to fight for your clan. Once both sides are ready, watch the battle here.",
                missingText: "No clan-war pet battle selected.",
                backLabel: "Return to Clan War",
                onBack: back,
                ready: !!warId && !!challengeId,
                submitLabel: "Send into battle",
                submitErrorText: "Could not send your pet into battle.",
                fetchState: async () => (await clanWarPetState(warId, challengeId)).session ?? null,
                submit: async petId => {
                    const result = await submitClanWarPet(warId, challengeId, petId);
                    if (result.character?.name && playerSlug(result.character.name) === playerSlug(character.name)
                        && Number.isSafeInteger(result._saveVersion)) {
                        onVersionedCharacter(result.character, result._saveVersion);
                    }
                    return result;
                },
                // The server owns the fight; this screen only plays its script.
                resolved: (s) => s.status === "done" && !!s.from.length && !!s.to.length,
                watch: async session => checkedWarPetReplay(
                    await clanWarPetWatch(warId, challengeId), `clanwar:${session.seed}`,
                    mySide && session.winner !== "draw" ? session.winner === `${mySide}-wins` ? "win" : "loss" : undefined,
                ),
                banner: (s) => s.winner === "draw"
                    ? stash.campaignVersion===2?"The pet battle ended in a draw. No War Points were awarded.":"The pet battle ended in a draw. No clan-war damage."
                    : mySide && s.winner === `${mySide}-wins`
                        ? stash.campaignVersion===2?"Your pets won. War Points were recorded for your clan!":"Your pets won the battle. The enemy clan takes damage!"
                        : mySide
                            ? "Your pets were defeated."
                            : `${s.winner === "from-wins" ? "The challenging clan" : "The defending clan"} took the battle.`,
                waiting: (s) => {
                    const mine = mySide === "to" ? s.to : s.from;
                    const needed = s.mode === "pet2v2" ? 2 : 1;
                    if (s.status === "done" || !mine.some(f => playerSlug(f.name) === playerSlug(character.name))) return null;
                    if (mine.length < needed) return {
                        headline: "Waiting for your teammate to send their pet…",
                        detail: "Your pet is ready. Each teammate sends their own pet before the battle begins.",
                    };
                    return {
                        headline: `Waiting for the opposing clan to send ${needed > 1 ? "their pets" : "their pet"}…`,
                        detail: `${mine.map((f) => f.pet?.name).filter(Boolean).join(" & ")} stands ready. The battle resolves on the server the moment they answer, then replays here.`,
                    };
                },
            }}
        />
    );
}
