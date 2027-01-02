import type { Character } from "../types/character";
import { isFirstContractRoute, nextFirstContractRoute, readFirstContract, type FirstContractRoute } from "../../../shared/first-contract";
import { resolveAcademyStep } from "../../../shared/academy-path";
import { capturePlayerSession } from "../authFetch";
import { confirmedEconomySave } from "./economy-request-intent";

export type AcademyNarrativeAction = "incident" | "trace" | "seal" | "logbook" | "complete" | "skip" | "combat" | "discovery" | "companion" | "contract-acknowledge" | "contract-return";

/** A replay can confirm a previous trace or an already finished tutorial.
 * An accepted request can also be a no-op, including an early journal return. */
function confirmsMilestone(
    character: Character, action: AcademyNarrativeAction, replayed: boolean,
    sector?: number, route?: FirstContractRoute,
): boolean {
    const done = character.onboardingStep === "done";
    switch (action) {
        case "incident": return character.academyIncidentSeen === true;
        case "trace": return character.academySectorVisited === true && (replayed ||
            (Number.isSafeInteger(sector) && Number(sector) > 0 && character.academyTraceSector === sector));
        case "seal": return character.academyFieldSeal === true;
        case "logbook": return done || (!!character.onboardingStep && resolveAcademyStep(character.onboardingStep) === "sectorReturn");
        case "skip": return done;
    }
    if (!done) return false;
    const contract = readFirstContract(character.firstContract);
    if (action === "complete") return character.academyFieldSeal === true && (!route || contract?.route === route);
    if (isFirstContractRoute(action)) return contract?.route === action;
    if (!contract?.completedAt || nextFirstContractRoute(contract)) return false;
    const stamp = action === "contract-return" ? contract.returnedAt : contract.acknowledgedAt;
    return Number.isSafeInteger(stamp) && Number(stamp) > 0;
}

export async function commitAcademyNarrativeAction(
    playerName: string,
    action: AcademyNarrativeAction,
    sector?: number,
    route?: FirstContractRoute,
): Promise<{ character: Character; _saveVersion: number }> {
    const currentSession = capturePlayerSession();
    const signal = AbortSignal.timeout(15_000);
    let response: Response;
    try {
        response = await fetch("/api/player/academy-narrative", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, action, sector, route }),
            signal,
        });
    } catch {
        throw new Error("Could not confirm your Academy progress. Please try again.");
    }
    const data = await response.json().catch(() => null) as {
        ok?: boolean;
        action?: AcademyNarrativeAction;
        replayed?: boolean;
        error?: string;
        character?: Character;
        _saveVersion?: number;
    } | null;
    if (!currentSession()) throw new Error("Your session changed. Reopen the Academy to continue.");
    if (!response.ok || data?.ok !== true || data.error || data.action !== action || typeof data.replayed !== "boolean" ||
        !data.character || !confirmedEconomySave(data, playerName) ||
        !confirmsMilestone(data.character, action, data.replayed, sector, route)) {
        throw new Error(typeof data?.error === "string" && data.error || "Could not confirm this Academy step. Please try again.");
    }
    return { character: data.character, _saveVersion: Number(data._saveVersion) };
}
