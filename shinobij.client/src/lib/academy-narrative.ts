import type { Character } from "../types/character";
import type { Screen } from "../types/core";
import type { CanonicalOnboardingStep } from "./onboarding-step";

export type AcademyVow = NonNullable<Character["academyVow"]>;

export type AcademyVowDefinition = {
    id: AcademyVow;
    title: string;
    quote: string;
    meaning: string;
    shiranuiResponse: string;
    companionCallback: string;
    sparCallback: string;
    keepsakeLine: string;
};

// The answer to "What matters most to you?" (the intro's vow screen), asked
// right after Shiranui warns that the Gate quietly takes things from people.
// Owner, 2026-12-07, picked "things to keep": something you refuse to let it
// take. Listed in screen order. The ids are what saves store, so they stay.
export const ACADEMY_VOWS: readonly AcademyVowDefinition[] = [
    {
        id: "seeker",
        title: "My Memories",
        quote: "I won't forget who I am.",
        meaning: "The Gate takes quietly. You will notice.",
        shiranuiResponse: "Then remember on purpose. Each night, go over who you are. If a piece is ever missing, you will know the Gate has been near.",
        companionCallback: "If you ever forget something, I'll remember it for you. That's a promise.",
        sparCallback: "I won't forget who I am.",
        keepsakeLine: "The open ring on your seal marks your promise never to forget who you are.",
    },
    {
        id: "unbound",
        title: "My Dream",
        quote: "I'm going to be somebody.",
        meaning: "No machine gets to decide how far you go.",
        shiranuiResponse: "Then hold on to it. The Gate reads people and decides what they will become. It failed with you, so do not let anyone else do it either.",
        companionCallback: "You're going to be somebody? Then I'll be right beside you when it happens.",
        sparCallback: "I'm going to be somebody.",
        keepsakeLine: "The broken ring on your seal marks your promise to choose your own future.",
    },
    {
        id: "guardian",
        title: "My People",
        quote: "I'll keep the people I love safe.",
        meaning: "If the Gate wants them, it goes through you.",
        shiranuiResponse: "Then hold on to them. The Gate's pipes run under every village, so keep your people close, and watch who leads them.",
        companionCallback: "Then they're my people too now. We'll keep them safe together.",
        sparCallback: "I'll keep the people I love safe.",
        keepsakeLine: "The sheltered flame on your seal marks your promise to keep your people safe.",
    },
] as const;

const VOW_BY_ID = new Map(ACADEMY_VOWS.map((vow) => [vow.id, vow]));

export function isAcademyVow(value: unknown): value is AcademyVow {
    return value === "unbound" || value === "seeker" || value === "guardian";
}

export function academyVowDefinition(value: unknown): AcademyVowDefinition {
    return VOW_BY_ID.get(isAcademyVow(value) ? value : "unbound") ?? ACADEMY_VOWS[1];
}

export type AcademyStoryMomentId = "sparOmen" | "fieldTrace" | "returnCeremony";

/**
 * One source of truth for the three authored interruptions in the Academy path.
 * Keeping this pure makes the important negative cases explicit: opening the
 * World Map at the village (sector 0) is not a field discovery, and reaching a
 * sector does not count until the player acknowledges the trace. Arriving is
 * not enough either: the trace waits until the player presses Explore there
 * (`traceSearched`), so the first sector visit teaches the Explore button.
 */
export function academyStoryMomentFor({
    step,
    screen,
    currentSector,
    incidentSeen,
    sectorVisited,
    traceSearched,
}: {
    step: CanonicalOnboardingStep;
    screen: Screen;
    currentSector: number;
    incidentSeen: boolean;
    sectorVisited: boolean;
    traceSearched: boolean;
}): AcademyStoryMomentId | null {
    if (step === "cafeteria" && !incidentSeen) return "sparOmen";
    if (step !== "sectorReturn") return null;
    if (screen === "worldMap" && currentSector >= 1 && !sectorVisited && traceSearched) return "fieldTrace";
    if (screen === "village" && sectorVisited) return "returnCeremony";
    return null;
}

export type AcademyCeremony = {
    rite: string;
    witness: string;
    fieldReport: string;
    opening: string;
    villagePromise: string;
};

const CEREMONIES: Record<string, AcademyCeremony> = {
    "Stormveil Village": {
        rite: "Stormveil First-Return Rite",
        witness: "Keeper of the Challenge Board",
        fieldReport: "You describe three moving rings around an old road marker. Your companion confirms that they shifted when you repeated your vow.",
        opening: "I recorded the ring pattern and sent someone to mark the road stone for investigation. Take this field seal in recognition of your first assignment.",
        villagePromise: "Stormveil trusts you to answer a challenge without letting the crowd choose your reason.",
    },
    "Ashen Leaf Village": {
        rite: "Ashen Leaf First-Return Rite",
        witness: "Keeper of the Branch Register",
        fieldReport: "You describe three moving rings around an old road marker. Your companion confirms that they shifted when you repeated your vow.",
        opening: "I made a clay copy of the ring pattern for the road surveyor. Take this field seal in recognition of your first assignment.",
        villagePromise: "Ashen Leaf will record what you do out there. The rest is up to you.",
    },
    "Frostfang Village": {
        rite: "Frostfang First-Return Rite",
        witness: "Warden of the Storm Bell",
        fieldReport: "You describe three moving rings around an old road marker. Your companion confirms that they shifted when you repeated your vow.",
        opening: "I marked the sector on the rescue chart and warned the next patrol not to touch the light. The storm bell sounded once when you returned. I counted both your names.",
        villagePromise: "Frostfang trusts you to cross the rope line and bring everyone in your care home again.",
    },
    "Moonshadow Village": {
        rite: "Moonshadow First-Return Rite",
        witness: "Custodian of Sealed Roads",
        fieldReport: "You describe three moving rings around an old road marker. Your companion confirms that they shifted when you repeated your vow.",
        opening: "I recorded the location and the ring pattern. I have kept your name, your companion's name, and your vow out of the public report to protect you both. Take this field seal.",
        villagePromise: "Keep the details of your encounter private while we investigate the Gate.",
    },
};

const FALLBACK_CEREMONY: AcademyCeremony = {
    rite: "First Field-Return Rite",
    witness: "Village Field Warden",
    fieldReport: "You describe three moving rings around an old road marker. Your companion confirms that they shifted when you repeated your vow.",
    opening: "I waited at the gate until you and your companion crossed the threshold together.",
    villagePromise: "Your village trusts you to go out past its walls and bring back the truth.",
};

export function academyCeremony(village: string): AcademyCeremony {
    return CEREMONIES[village] ?? FALLBACK_CEREMONY;
}
