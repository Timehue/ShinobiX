import { COAST_SHOP } from '../../shared/coast-expeditions.js';
import { isCoastWarlordRun } from '../../shared/coast-warlord-trials.js';
import {
    coastExpeditionDef, coastExpRunLive, coastFreightWaiting, coastPartyHurt, refuse,
    type CoastExpeditionRun, type CoastExpRefusal,
} from './_expedition.js';

/** A recommendation can never choose for the party. Only offer choices that
 * exist at this stop. A freight inspection is separate from banking at camp. */
function options(run: CoastExpeditionRun) {
    if (run.members.length < 2 || run.status !== 'active' || run.fight) return;
    const hurt = coastPartyHurt(run);
    switch (run.stage) {
        case 'route': return { decision: run.stage, allowed: Object.keys(coastExpeditionDef(run).routes) };
        case 'shrine': return run.shrine && {
            decision: run.stage, allowed: [...run.shrine.offers.filter(id => hurt || id !== 'second-wind'), 'favour'],
        };
        case 'check1':
        case 'check2':
        case 'check3': {
            if (run.stage === 'check1' && coastFreightWaiting(run)) return { decision: 'freight', allowed: ['direct', 'detour'] };
            const available = hurt && COAST_SHOP.some(item => item.healPct > 0 && run.spoils >= item.spoils && (run.shop[item.id] ?? 0) < item.perRun);
            const allowed = ['continue'];
            if (available) allowed.push('rest');
            if (!isCoastWarlordRun(run.expedition)) allowed.push('bank');
            return { decision: run.stage, allowed };
        }
    }
}

export function coastAdviceView(run: CoastExpeditionRun) {
    const current = options(run);
    if (!current) return null;
    const picks = run.advice?.decision === current.decision
        ? run.advice.picks.filter(pick => current.allowed.includes(pick.option)) : [];
    return { ...current, picks };
}

type Result = CoastExpRefusal | { ok: true; changed: boolean; run: CoastExpeditionRun };

/** Called under the run lock. Compare the sender's old pick, never the other
 * members' picks. An out-of-order reply cannot overwrite a newer suggestion.
 * Advice does not evict the leader's economic request receipts. */
export function adviseCoastParty(run: CoastExpeditionRun, slug: string, input: {
    runId: unknown; decision: unknown; option: unknown; prior: unknown;
}, now: number): Result {
    if (run.id !== input.runId || !coastExpRunLive(run, now)) return refuse(409, 'run-over', 'This expedition has ended.');
    if (!run.members.some(member => member.slug === slug)) return refuse(403, 'not-member', 'Only this party can recommend a choice.');
    const view = coastAdviceView(run);
    if (!view || view.decision !== input.decision) return refuse(409, 'moved-on', 'The party has moved on.');
    const option = input.option;
    if (typeof option !== 'string' || (option !== '' && !view.allowed.includes(option))) {
        return refuse(400, 'invalid-advice', 'Choose an option at this stop.');
    }
    const prior = view.picks.find(pick => pick.slug === slug)?.option ?? '';
    if (option === prior) return { ok: true, changed: false, run };
    if (prior !== input.prior) return refuse(409, 'advice-changed', 'Your suggestion has changed. Check the party before choosing again.');
    const picks = view.picks.filter(pick => pick.slug !== slug);
    if (option) picks.push({ slug, option });
    return { ok: true, changed: true, run: { ...run, advice: { decision: view.decision, picks } } };
}
