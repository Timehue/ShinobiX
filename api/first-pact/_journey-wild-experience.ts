import { readFirstPactProgress, updateFirstPactProgress } from './_state.js';
import { journeyOptions, buildJourneyMember } from './_journey-party.js';
import { withStoredCompanions } from './_journey-storage.js';
import { journeyLevelNews } from './_journey-battle.js';
import { earnedJourneyLevel, type JourneyProgress, type JourneyTrainingNews, type JourneyWildTraining } from '../../shared/first-pact-journey.js';
import { applyJourneyExperience, journeyTrainingLimit, wildJourneyExperience, type JourneyExperience } from '../../shared/first-pact-experience.js';
import { groveWildLevel, wildSlotLevel } from '../../shared/first-pact-wild-levels.js';
import { journeyHealthBegun, journeyHealthShare, sealJourneyHealth, settleJourneyHealth, startAtJourneyHealth, type JourneyVitals } from '../../shared/first-pact-health.js';
import { GROVE_AREA } from '../../shared/first-pact-grove.js';
import type { Pet } from '../_pet-sim/pet-types.js';

/** One companion as it stood when the fight began. */
export type WildPartyMember = {
    /** Its id in the battle. */
    id: string; key: string; name: string; level: number; xp?: number;
    /** What each level it could reach here would teach, by level. */
    news?: Record<number, JourneyTrainingNews>;
};
export type WildTrainingProof = {
    area: string;
    slot: string;
    species: string;
    revision: number;
    /** The lead's result alone. Battles sealed before the whole party came along pay this.
     * Its `wildLevel` is the level a recruit joins at, never above the training limit. */
    training: JourneyWildTraining;
    recruit?: string;
    party?: WildPartyMember[];
    /** The animal's own level, which decides the XP. */
    wildLevel?: number;
    limit?: number;
    rare?: boolean;
    /** The health each companion arrived with, by member key. Only a fight that has it settles health. */
    health?: Record<string, number>;
};

/** The level sealed when the animal was approached. Encounters opened before
 * levels belonged to the place read the same number the map shows. */
function sealedWildLevel(j: JourneyProgress, encounter: Record<string, unknown>) {
    const sealed = encounter.journeyLevel;
    if (Number.isInteger(sealed)) return Math.max(1, Math.min(100, Number(sealed)));
    if (encounter.journeyArea === GROVE_AREA) {
        return groveWildLevel(j.groveVisitor?.template ?? String((encounter.pet as Record<string, unknown>)?.templateId));
    }
    return wildSlotLevel(j.position.area, Number(encounter.journeySlot), j.wildVisit) ?? 1;
}

/** Seal the whole traveling party, lead first. An empty `petId` sends out the
 * first ready companion. Busy reserves stay behind; a busy named lead is refused.
 * An active road discovery locks journey changes until the encounter closes.
 * Old discoveries without a saved party record retain the carried-pet path. */
export async function journeyWildChallenger(player: string, character: Record<string, unknown>, token: string,
    encounter: Record<string, unknown>, petId: string) {
    const { journey: j } = await readFirstPactProgress(player);
    const slot = String(encounter.journeySlot);
    if (!j || j.position.area !== encounter.journeyArea || j.wildVisit?.slots[slot] !== token) return null;
    if (!j.members.some(member => j.party.includes(member.key))) return undefined;
    const traveler = await withStoredCompanions(player, character, j.party, { recheck: true });
    const options = journeyOptions(traveler, j);
    const ready = j.party.flatMap(key => {
        const member = j.members.find(row => row.key === key);
        const choice = options.find(row => row.key === key && !row.disabled);
        if (!member || !choice) return [];
        // The browser knows an owned companion by its plain id.
        const id = choice.owned ? key.slice('owned:'.length) : key;
        const pet: Pet = { ...buildJourneyMember(choice, member, traveler), id };
        return [{ member, choice, pet }];
    });
    const lead = petId ? ready.find(row => row.pet.id === petId) : ready[0];
    if (!lead) return null;
    const team = [lead, ...ready.filter(row => row !== lead)];
    const limit = journeyTrainingLimit(earnedJourneyLevel(j), !!j.finalists);
    const wild = encounter.pet as Record<string, unknown>;
    const wildLevel = sealedWildLevel(j, encounter), rare = wild.rarity === 'rare';
    const party = team.map(({ member, pet }): WildPartyMember => {
        // Fighting alone pays the most, so it also reaches the highest level.
        const most = wildJourneyExperience(member, limit, wildLevel, rare);
        const news: Record<number, JourneyTrainingNews> = {};
        if (most) for (let to = most.from + 1; to <= most.to; to++) news[to] = journeyLevelNews(pet, most.from, to);
        return { id: pet.id, key: member.key, name: pet.name, level: member.level, ...(member.xp !== undefined && { xp: member.xp }),
            ...(Object.keys(news).length && { news }) };
    });
    const proof: WildTrainingProof = {
        area: j.position.area, revision: j.revision, slot, species: String(wild.templateId ?? wild.id),
        party, wildLevel, limit, rare, training: { name: lead.pet.name },
        ...(journeyHealthBegun(j) && { health: sealJourneyHealth(j, party.map(row => row.key)) }),
    };
    proof.training = { ...wildPartyTraining(proof, []), wildLevel: Math.min(wildLevel, limit) };
    return { pet: lead.pet, pets: team.map(row => row.pet), loan: !lead.choice.owned, wildLevel, proof };
}

/** What one sealed companion earns when `entered` of them took part. */
export function wildMemberExperience(proof: WildTrainingProof, id: string, entered: number): JourneyExperience | undefined {
    const member = proof.party?.find(row => row.id === id);
    return member && wildJourneyExperience(member, proof.limit ?? 1, proof.wildLevel ?? 1, !!proof.rare, entered);
}

/** The result for everyone who took the field, fallen companions included. Built only
 * from the sealed proof, so a retry reads the same numbers. */
export function wildPartyTraining(proof: WildTrainingProof, entered: readonly string[]): JourneyWildTraining {
    if (!proof.party?.length) return proof.training;
    const known = [...new Set(entered)].flatMap(id => proof.party!.find(row => row.id === id) ?? []);
    const team = known.length ? known : [proof.party[0]];
    const rows = team.map(({ id, key, name, news }) => {
        const gain = wildMemberExperience(proof, id, team.length);
        return { key, name, ...(gain && { gain, ...(gain.to > gain.from && news?.[gain.to]) }) };
    });
    const { key: _key, ...lead } = rows.find(row => row.key === proof.party![0].key) ?? rows[0];
    return { ...lead, wildLevel: proof.training.wildLevel, ...(rows.length > 1 && { team: rows }) };
}

/** The browser knows an owned companion by its plain id. The journey knows it by its key. */
const memberKey = (proof: WildTrainingProof) => (id: string) => proof.party?.find(row => row.id === id)?.key ?? id;
const vitalsByKey = (proof: WildTrainingProof, pets: readonly JourneyVitals[]) =>
    pets.map(({ id, hp, maxHp }) => ({ id: memberKey(proof)(id), hp, maxHp }));
/** Set the battle's companions to the health sealed for them. */
export function startWildHealth(pets: JourneyVitals[], proof: WildTrainingProof) {
    if (proof.health) startAtJourneyHealth(pets, proof.health, memberKey(proof));
}
/** The journey still stands where the fight was sealed, so nothing has settled it yet. */
const unsettled = (j: JourneyProgress, token: string, proof: WildTrainingProof) => j.revision === proof.revision
    && j.position.area === proof.area && j.wildVisit?.slots[proof.slot] === token && j.lastWild?.token !== token;

/** Consume only a win sealed for this exact slot and revision. Re-reading a
 * finished battle or losing an acknowledgement must never train a pet twice. */
export function recordWildVictory(j: JourneyProgress, token: string, proof: WildTrainingProof, bound: boolean,
    pets: readonly JourneyVitals[] = []): JourneyProgress {
    if (!unsettled(j, token, proof)) return j;
    const { gain, team } = proof.training;
    const gains = team ? team.flatMap(row => row.gain ?? []) : gain ? [gain] : [];
    const species = proof.species;
    const sighting = j.sightings?.[species] ?? { name: species, seen: 1, bound: 0, defeated: 0 };
    const record = bound ? { ...sighting, bound: sighting.bound + 1 } : { ...sighting, defeated: sighting.defeated + 1 };
    const members = applyJourneyExperience(j.members, gains);
    // The sealed opponent keeps its level on the road, up to the training limit.
    // The regular roster grant remains a level-one pet. A companion stored in
    // the Sanctuary receives the same invitation.
    const recruit = bound && proof.recruit;
    const welcome = recruit && !members.some(member => member.key === recruit)
        ? [...members, { key: recruit, level: proof.training.wildLevel ?? 1 }] : members;
    return settleJourneyHealth({
        ...j, revision: j.revision + 1, members: welcome,
        sightings: { ...j.sightings, [species]: record },
        lastWild: { token, ...proof.training, ...(recruit && { recruit }) },
    }, proof.health, vitalsByKey(proof, pets));
}

/** The animal slipped away, everyone fell, or the traveler walked off. Only health is written,
 * and the party stays where it is. A fight that hurt nobody leaves the journey untouched. */
export function recordWildRetreat(j: JourneyProgress, token: string, proof: WildTrainingProof,
    pets: readonly JourneyVitals[]): JourneyProgress {
    if (!proof.health || !unsettled(j, token, proof)) return j;
    const next = settleJourneyHealth(j, proof.health, vitalsByKey(proof, pets));
    const same = j.members.every(({ key }) => journeyHealthShare(next, key) === journeyHealthShare(j, key));
    return same ? j : { ...next, revision: j.revision + 1 };
}

/** What settling reads from a saved wild battle. */
export type FinishedWildBattle = {
    finished?: boolean; outcome?: string | null; participationIds?: string[]; player?: JourneyVitals[];
    wild?: { lastAttempt?: { success?: boolean }; journeyProof?: WildTrainingProof };
};

/** Settle a finished road battle once, however it ended. Whoever releases the discovery
 * calls this first, because the journey may move on as soon as the discovery is gone.
 * Returns the training that a win paid. */
export async function settleWildBattle(player: string, token: string, battle: FinishedWildBattle) {
    const sealed = battle.wild?.journeyProof, pets = battle.player ?? [];
    if (!battle.finished || !sealed) return undefined;
    if (battle.outcome !== 'win') {
        if (sealed.health) await updateFirstPactProgress(player, progress => progress.journey
            ? { ...progress, journey: recordWildRetreat(progress.journey, token, sealed, pets) } : progress);
        return undefined;
    }
    const proof = { ...sealed, training: wildPartyTraining(sealed, battle.participationIds ?? []) };
    const saved = await updateFirstPactProgress(player, progress => progress.journey
        ? { ...progress, journey: recordWildVictory(progress.journey, token, proof, !!battle.wild?.lastAttempt?.success, pets) } : progress);
    return saved.journey?.lastWild?.token === token ? proof.training : undefined;
}
