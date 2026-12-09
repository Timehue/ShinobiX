/*
 * The hunter's Tracked Whistle trail as the coast world reads it, and the
 * capture at its den (api/coast/_whistle.ts). CoastWhistleDen.tsx draws it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Character } from "../../types/character";
import type { Pet } from "../../types/pet";
import { startWildPetEncounter, wildPetEncounterFailureMessage } from "../../lib/wild-pet-encounter-api";
import { askCoastWhistle, type CoastWhistleTrail } from "../../lib/coast-whistle-api";

export type WhistleDen = {
    /** The trail, when it ends in the sector the hunter stands in. */
    here: CoastWhistleTrail | null;
    busy: boolean;
    note: string;
    capture: () => void;
    /** Read the trail again (after an encounter ends). */
    reload: () => void;
};

/** The hunter's whistle trail, read on each arrival, and the capture at its den. */
export function useWhistleDen(character: Character, sector: number, meet: (token: string, pet: Pet) => void): WhistleDen {
    const playerName = character.name;
    const hunter = character.coastPledge?.faction === "wild";
    const [trail, setTrail] = useState<CoastWhistleTrail | null>(null);
    const [busy, setBusy] = useState(false);
    // A note belongs to the sector it was written in, so walking on clears it.
    const [noted, setNoted] = useState({ sector: 0, text: "" });
    const note = noted.sector === sector ? noted.text : "";
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

    const reload = useCallback(() => {
        if (!hunter) return;
        void askCoastWhistle(playerName, { action: "whistle" })
            .then(({ data }) => { if (mounted.current) setTrail(data?.whistle?.trail ?? null); })
            .catch(() => undefined);
    }, [hunter, playerName]);
    // Read again on each arrival, so a trail marked at the broker shows at its den.
    useEffect(() => { reload(); }, [reload, sector]);

    const here = hunter && trail && trail.sector === sector ? trail : null;
    const capture = () => {
        if (busy || !here) return;
        const den = here, at = sector;
        const say = (text: string) => setNoted({ sector: at, text });
        setBusy(true); say("");
        void startWildPetEncounter(playerName, den.sector, den.requestId, undefined, undefined, den.id).then(found => {
            if (!mounted.current) return;
            if (found.kind === "hit") meet(found.token, found.pet);
            else if (found.kind === "blocked") say(wildPetEncounterFailureMessage(found));
            else { say(found.kind === "resolved" ? "You have already met the beast in this den." : "The trail went cold before you reached the den."); reload(); }
        }).catch(() => { if (mounted.current) say("The den could not be reached. Try again."); })
            .finally(() => { if (mounted.current) setBusy(false); });
    };
    return { here, busy, note, capture, reload };
}
