// An optional simulation policy. Both seats decide independently with the
// same information as a player. The live match never delegates either seat.
import { estimateShowdownMoveDamage, sanitizeCommand } from '../../api/_pet-showdown/engine.ts';
import { SHOWDOWN_GUARD_COST, SHOWDOWN_GUARD_MULT } from '../../shared/pet-showdown-contract.ts';

function bestAttack(battle, pet, foes) {
    let best;
    // The engine checks availability after advancing into the next round.
    const nextRound = { ...battle, round: battle.round + 1 };
    for (const [i, move] of [...pet.moves, pet.signatureMove].entries()) {
        const superCast = i === pet.moves.length;
        if (!superCast && move.cost > pet.stamina) continue;
        for (const target of foes) {
            const command = { petId: pet.id, abilityId: move.abilityId, targetId: target.id,
                ...(superCast ? { kind: 'super' } : { kind: 'move', moveIndex: i }) };
            if (sanitizeCommand(nextRound, pet, command) !== command) continue;
            const damage = estimateShowdownMoveDamage(battle, pet, target, move, superCast);
            const value = Math.min(target.hp, damage) + (damage >= target.hp ? target.maxHp * 0.22 : 0);
            if (damage && (!best || value > best.value)) best = { command, value, damage };
        }
    }
    return best;
}

export function withPartnerCover(battle, side, orders) {
    if (!battle.coverRules || orders.length !== 2 || orders.some(c => c.kind === 'switch')) return orders;
    const active = p => !p.benched && !p.ko;
    const canAct = p => !p.winded && !p.statuses.some(s => s.kind === 'stun');
    const team = battle[side].filter(active);
    if (team.length !== 2 || !team.every(canAct)) return orders;
    const [ward, helper] = team.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
    // The helper has to give up its own attack. Never spend a signature or
    // throw away a certain knockout to keep another attacker on the field.
    const action = orders.find(o => o.petId === helper.id);
    const planned = orders.find(o => o.petId === ward.id);
    if (helper.stamina < SHOWDOWN_GUARD_COST || helper.hp < .45 * helper.maxHp
        || ward.hp > .48 * ward.maxHp || action.kind === 'super' || action.kind === 'guard'
        || planned.kind === 'rest' || (planned.kind === 'move' && ward.moves[planned.moveIndex]?.kind === 'protect')) return orders;
    const foes = battle[side === 'player' ? 'enemy' : 'player'].filter(active);
    const danger = foes.filter(canAct).map(foe => bestAttack(battle, foe, [ward])?.damage ?? 0);
    const worst = Math.max(0, ...danger), total = danger.reduce((a, b) => a + b, 0);
    if (total < .9 * ward.hp || worst * SHOWDOWN_GUARD_MULT >= ward.hp) return orders;
    const counter = bestAttack(battle, ward, foes);
    const trade = bestAttack(battle, helper, foes);
    if (!counter || (trade && trade.value > counter.value * .90)) return orders;
    return orders.map(o => o.petId === helper.id
        ? { kind: 'guard', petId: helper.id, coverId: ward.id }
        : o.kind === 'guard' ? counter.command : o);
}
