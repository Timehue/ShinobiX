import { RALLY_CHECKPOINT_INPUT_LIMIT, replayRallyCheckpoint } from '../../../../shared/sunscar/rally-simulation';
import type { RallyAction, RallyState } from '../../../../shared/sunscar/rally-types';

type Input = RallyAction['kind'];

/** A tick can carry only one instance of each control. Burst follows the last physical edge. */
export function queueRallyInput(queue: Input[], kind: Input) {
    if (kind === 'burst-on' || kind === 'burst-off') {
        const previous = queue.findIndex(input => input === 'burst-on' || input === 'burst-off');
        if (previous >= 0) queue.splice(previous, 1);
    }
    if (!queue.includes(kind)) queue.push(kind);
}

/** A newer checkpoint can carry a held button from another device. Release it on the next recorded tick. */
export function reconcileRallyBurst(queue: Input[], localBurst: boolean, savedBurst: boolean) {
    if (savedBurst && !localBurst && !queue.includes('burst-on')) queueRallyInput(queue, 'burst-off');
}

/** Keep every input on a given tick together, even when several controls fire at once. */
export function rallyInputBatch(from: number, target: number, pending: readonly RallyAction[]) {
    const end = Math.min(target, from + 300);
    const inputs = pending.filter(action => action.tick >= from && action.tick < end);
    const to = inputs[RALLY_CHECKPOINT_INPUT_LIMIT]?.tick ?? end;
    if (to <= from) throw new Error('The race desk could not group these inputs. Resume from the last checkpoint.');
    return { to, actions: to === end ? inputs : inputs.filter(action => action.tick < to) };
}

/** A reply may arrive with more than one batch predicted locally. Reapply all unconfirmed ticks. */
export function replayPendingRallyInputs(saved: RallyState, target: number, pending: readonly RallyAction[], difficulty: number) {
    let state = saved;
    while (state.tick < target && !state.finished) {
        const { to, actions } = rallyInputBatch(state.tick, target, pending);
        state = replayRallyCheckpoint(state, to, actions, difficulty);
    }
    return state;
}
