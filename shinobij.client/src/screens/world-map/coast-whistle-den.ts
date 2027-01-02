/*
 * The hunter's Tracked Whistle trail as the coast world reads it, and the
 * capture at its den (api/coast/_whistle.ts). CoastWhistleDen.tsx draws it.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Character } from "../../types/character";
import type { Pet } from "../../types/pet";
import { startWildPetEncounter, wildPetEncounterFailureMessage } from "../../lib/wild-pet-encounter-api";
import { useCoastWhistle } from "../../lib/use-coast-whistle";
import type { CoastWhistleTrail } from "../../lib/coast-whistle-api";

export type WhistleDen = {
    /** The trail, when it ends in the sector the hunter stands in. */
    here: CoastWhistleTrail | null;
    busy: boolean;
    failed: boolean;
    note: string;
    capture: () => void;
    /** Read the trail again (after an encounter ends). */
    reload: () => void;
};

/** The hunter's whistle trail, read on each arrival, and the capture at its den. */
export function useWhistleDen(character: Character, sector: number, meet: (token: string, pet: Pet) => void): WhistleDen {
    const playerName = character.name;
    const hunter = character.coastPledge?.faction === "wild";
    const { view, reload, failed } = useCoastWhistle(hunter ? playerName : "", sector);
    const visit = useMemo(() => ({ playerName, sector, hunter }), [playerName, sector, hunter]);
    const pending = useRef<typeof visit | null>(null);
    const [approaching, setApproaching] = useState<typeof visit | null>(null);
    const [notice, setNotice] = useState<{ visit: typeof visit; text: string } | null>(null);
    useLayoutEffect(() => () => { pending.current = null; }, [visit]);

    const here = hunter && view?.trail?.sector === sector ? view.trail : null;
    const capture = () => {
        if (pending.current || !here) return;
        pending.current = visit;
        setApproaching(visit);
        setNotice(null);
        const say = (text: string) => setNotice({ visit, text });
        void startWildPetEncounter(playerName, here.sector, here.requestId, undefined, undefined, here.id).then(found => {
            if (pending.current !== visit) return;
            if (found.kind !== "blocked" && (found.requestId !== here.requestId || found.sector !== here.sector)) {
                say("The encounter did not match this den. Check the trail and try again.");
                void reload();
                return;
            }
            if (found.kind === "hit") meet(found.token, found.pet);
            else if (found.kind === "blocked") {
                say(wildPetEncounterFailureMessage(found));
                if (found.reason === "trail-cold") void reload();
            } else {
                say(found.kind === "resolved" ? "You have already met the beast in this den." : "The trail went cold before you reached the den.");
                void reload();
            }
        }).catch(() => {
            if (pending.current === visit) say("The den could not be reached. Try again.");
        }).finally(() => {
            if (pending.current !== visit) return;
            pending.current = null;
            setApproaching(null);
        });
    };
    const note = failed ? "The whistle trail could not be checked." : notice?.visit === visit ? notice.text : "";
    return { here, busy: approaching === visit, note, capture, reload, failed };
}
