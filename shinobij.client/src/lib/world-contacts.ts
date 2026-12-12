import { OUTSKIRTS_SECTORS } from "../../../shared/sector-geo";
import { sectorExits } from "../../../shared/sector-links";
import { ROAD_CLERK } from "../../../shared/wanderer-quest-offer";
import type { Character } from "../types/character";
import { SCRIBE_SECTOR } from "./chronicle-lock";
import { scribeWandererFor } from "./chronicle-scribe";
import { nextRift, synthRiftGiver } from "./hollow-rifts";
import { synthSageWanderer } from "./legacy";
import { rollEmissarySpawn } from "./legacy-emissaries";
import { isAcademyOnboardingActive } from "./onboarding-step";
import { fieldLessonFor, PET_MENTOR_SECTOR, petMentorWandererFor } from "./pet-tutorial-mentor";
import { QUEST_BOOK } from "./questbook";
import { visibleStoryReckonings } from "./story-reckonings";
import type { StoryRoadEvent } from "../data/story-road-events";
import { nextRoadEvent, synthRoadWanderer } from "./story-road-events";
import { sectorWandererHomeTile } from "./wanderer-placement";
import { isWandererOnCooldown, sectorWandererCast, type Wanderer } from "./wanderers";
import { canOfferEpic, epicActorId, epicPosts, riftPosts, roadPost } from "./world-posts";

export type FieldContact = { sector: number; w: Wanderer; topic: string };
type ContactContext = {
    now: number; bucket: number; atWar: boolean; tomoePortrait: string;
    roadEvents: readonly StoryRoadEvent[];
    boatWaiting: boolean; appointment?: number | null;
    /** Undefined while disabled/loading. Null means the pre-acceptance rotation. */
    emissaryCategory?: string | null;
};

export const BOAT_SAGE_SECTOR = 7;

/** Resolve the player's destinations once, independent of the board in view.
 * First appointment wins the location. Each topic keeps its original action id. */
export function worldContacts(character: Character, ctx: ContactContext): FieldContact[] {
    const contacts: FieldContact[] = [];
    const postFor = (name: string, fallback: number) => contacts.find(c => c.w.name === name)?.sector ?? fallback;
    function add(sector: number, w: Wanderer, topic: string) {
        contacts.push({ sector, w, topic });
    }
    if (character.activeWandererQuest) {
        const { sector, id } = ROAD_CLERK;
        const homeTile = sectorWandererHomeTile(id, sector);
        add(sector, {
            id, name: "Errand Clerk", archetype: "sage", avatarKey: "sage", verb: "quest", level: 1,
            homeTile, waypoints: [homeTile], movement: "stationary", tellTint: "#c4b5fd",
            greeting: "The sages send their ledgers here. Let me check your errand against the register.",
        }, "Record House · Check or turn in your errand");
    }
    if (ctx.appointment || ctx.boatWaiting) {
        const sector = ctx.appointment ?? BOAT_SAGE_SECTOR;
        add(sector, synthSageWanderer(sector), [ctx.boatWaiting && "The Shuttered Boat", ctx.appointment && "Your Legacy"].filter(Boolean).join(" · "));
    }
    if (character.level >= 25) for (const sector of OUTSKIRTS_SECTORS) {
        for (const w of visibleStoryReckonings(character, sector)) {
            add(sector, w, character.activeStoryReckoning?.id === w.id ? "Your reckoning" : "Story reckoning");
        }
    }
    for (const w of scribeWandererFor(character, SCRIBE_SECTOR)) add(SCRIBE_SECTOR, w, "Receive your first deck");
    const event = nextRoadEvent(character, ctx.roadEvents);
    if (event && !isWandererOnCooldown(character.wandererCooldowns, event.id, ctx.now)) {
        const sector = postFor(event.npcName, roadPost(event.slug, character.village));
        add(sector, synthRoadWanderer(event, sector), event.title);
    }
    const rift = nextRift(character, ctx.now);
    if (rift) {
        const sector = postFor(rift.giverName, riftPosts[rift.id] ?? 56);
        const w = synthRiftGiver(rift, sector);
        if (!isWandererOnCooldown(character.wandererCooldowns, w.id, ctx.now)) add(sector, w, "Rift report · " + rift.bossName);
    }
    if (ctx.emissaryCategory !== undefined) {
        const teacher = rollEmissarySpawn(character.name, character.level, ctx.emissaryCategory, ctx.bucket);
        if (teacher) add(teacher.sector, teacher.wanderer, "Legacy emissary");
    }
    for (const q of Object.values(QUEST_BOOK)) {
        const held = q.id === character.activeQuestbook?.id;
        const mentor = q.id === "qb-gauntlet";
        const teaches = mentor && !isAcademyOnboardingActive(character.onboardingStep) && character.pets.length > 0;
        const available = canOfferEpic(q, character, ctx.atWar, ctx.now);
        if (!held && (mentor ? !teaches : !available)) continue;
        const { sector, art, greeting } = epicPosts[q.id];
        const id = epicActorId(q.id);
        const home = sectorWandererHomeTile(id, sector);
        const lesson = teaches && fieldLessonFor(character);
        const w: Wanderer = (lesson && petMentorWandererFor(character, PET_MENTOR_SECTOR)[0]) || {
            id, name: q.giver, archetype: art, avatarKey: art, verb: "quest",
            homeTile: home, waypoints: [home], movement: "stationary", greeting, level: Math.max(1, q.bandMin), tellTint: "#c4b5fd",
        };
        if (mentor) w.avatarImage = ctx.tomoePortrait;
        const topic = [held || available ? q.title : "", lesson ? lesson.shortTitle : teaches ? "Pet guide" : ""].filter(Boolean).join(" · ");
        if (held || lesson) contacts.unshift({ sector, w, topic });
        else add(sector, w, topic);
    }
    return contacts;
}

/** The same rolled, off-cooldown sage the server can meet. Only search when
 * opening directions with an errand in hand. Walk the roads in distance order. */
export function nearestRoadSage(origin: number, character: Pick<Character, "wandererCooldowns" | "wandererMoves">) {
    const queue = new Set([origin]);
    for (const sector of queue) {
        const sage = sectorWandererCast(sector, character.wandererCooldowns, character.wandererMoves).find(w => w.verb === "quest");
        if (sage) return { sector, name: sage.name, topic: "Your road errand" };
        for (const exit of sectorExits(sector)) queue.add(exit.destinationSector);
    }
    return null;
}

/** A full board still lists every contact in Sector Info. */
export function localContacts(contacts: FieldContact[], sector: number, courier: Wanderer[], trail: Wanderer[], errandCast: Wanderer[] = []): FieldContact[] {
    return [
        ...courier.map(w => ({ w, sector, topic: "Deliver the package" })),
        ...trail.map(w => ({ w, sector, topic: "Follow the trail" })),
        ...errandCast.filter(w => w.verb === "quest").map(w => ({ w, sector, topic: "Your road errand" })),
        ...contacts.filter(c => c.sector === sector),
    ];
}

export function contactBodies(contacts: FieldContact[]): Wanderer[] {
    return contacts.filter((c, index) => contacts.findIndex(other => other.w.name === c.w.name) === index).map(c => c.w);
}

export function nearbyChallenges(sector: number, cast: Wanderer[], visible: Wanderer[]): FieldContact[] {
    return cast.filter(w => w.verb === "petDuel" && !!w.roadBeastArt && !visible.some(v => v.id === w.id))
        .map(w => ({ sector, w, topic: w.greeting }));
}
