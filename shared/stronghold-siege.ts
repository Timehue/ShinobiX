export const ANBU_WINDOW_MS = 12 * 60 * 60 * 1000;
export type Infiltration = { target: number; cycle: number; completed: string[]; until: number };
export type SiegeView = Omit<Infiltration, 'completed'> & { count: number; instance: string; attacker: string; endsAt: number };
export type FieldOrder = {
    id: string; cycle: number; kind: number; stage: number; route: number; steps: number;
    patrolWon?: boolean; alarm?: boolean;
};

export function newInfiltration(active: number): Infiltration {
    return { target: active <= 5 ? 3 : active <= 15 ? 5 : active <= 30 ? 8 : active <= 50 ? 12 : active <= 100 ? 18 : 25,
        cycle: 1, completed: [], until: 0 };
}

export function infiltrationAt(state: Infiltration, now: number): Infiltration {
    return state.until && now >= state.until ? { ...state, cycle: state.cycle + 1, completed: [], until: 0 } : state;
}

export function creditOrder(state: Infiltration, order: FieldOrder, now: number, endsAt: number): Infiltration {
    const current = infiltrationAt(state, now);
    if (now >= endsAt || current.until || current.cycle !== order.cycle || current.completed.includes(order.id)) return current;
    const completed = [...current.completed, order.id];
    return { ...current, completed, until: completed.length >= current.target ? Math.min(endsAt, now + ANBU_WINDOW_MS) : 0 };
}

export function siegeHash(text: string) {
    let h = 2166136261;
    for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return h;
}

/** The two north/south crossings in each wing. Keep the original map seed stable. */
export function siegePassages(instance: string) {
    const pairs = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]] as const;
    const seed = siegeHash(instance);
    return [pairs[seed % pairs.length]!, pairs[(seed >>> 8) % pairs.length]!] as const;
}

export const ORDERS = [
    { name: 'The false ledger', start: [3, 7], middle: [6, 9], end: 0, scout: 'Compare the courier’s seal with the duty log', task: 'Recover the original dispatch', finish: 'Smuggle the dispatch outside' },
    { name: 'Breaking the seals', start: [9, 6], middle: [8, 3], end: 10, scout: 'Read the ward sequence', task: 'Break the first binding', finish: 'Sever the inner binding' },
    { name: 'Empty wagons', start: [1, 6], middle: [2, 4], end: 8, scout: 'Intercept the quartermaster’s route', task: 'Mark the genuine shipment', finish: 'Flood the marked channel' },
    { name: 'Captain hunt', start: [5, 1], middle: [7, 10], end: 0, scout: 'Identify the captain’s watch', task: 'Intercept the watch and defeat the next patrol', finish: 'Deliver the captain’s insignia' },
    { name: 'The missing courier', start: [7, 3], middle: [8, 5], end: 0, scout: 'Steal the cell register', task: 'Release the courier', finish: 'Escort the courier out without entering the Armory' },
    { name: 'Silent entry', start: [1, 4], middle: [3, 9], end: 6, scout: 'Learn the sentries’ blind spot', task: 'Silence the alarm', finish: 'Enter the archives before the next patrol' },
    { name: 'Finding the mask', start: [6, 8], middle: [1, 7], end: 10, scout: 'Recover the masked roster', task: 'Expose the decoy', finish: 'Trace the real watch to the inner guard' },
] as const;

export function orderOffers(instance: string, cycle: number, serial: number) {
    const tag = `${instance}/${cycle}/${serial}`;
    return ORDERS.map((_, i) => i).sort((a, b) => siegeHash(tag + '-' + a * 997) - siegeHash(tag + '-' + b * 997)).slice(0, 3);
}

export const WATCH_MARKS = ['Crane', 'Moon', 'Pine', 'Fox'] as const;
export function orderClue(order: FieldOrder) {
    const { original, copy } = orderObjective(order);
    const ring = (offset: number) => WATCH_MARKS[(original + offset) % 4];
    const wheel = 'Crane → Moon → Pine → Fox → Crane';
    const seals = [...WATCH_MARKS];
    switch (order.kind) {
        case 1: return { options: seals, clue: 'Undo the bindings from last to first. Which seal comes off first?',
            evidence: [ring(2), ring(3), ring(1), ring(0)].join(' → ') };
        case 2: {
            const loads = [16, 20, 24, 28];
            const crates = order.route ? 4 : 2;
            const tare = 4 + 4 * order.route;
            return { options: loads.map(n => n + ' stone'), clue: 'Identify the loaded wagon by its total weight.',
                evidence: 'Empty wagon · ' + tare + ' stone. Manifest · ' + crates + ' crates at ' + ((loads[original]! - tare) / crates) + ' stone each.' };
        }
        case 3: return { options: seals, clue: 'Of the officers on duty, only the captain is outside the barracks. Whose watch is out?',
            evidence: 'On leave · ' + ring(2) + '. In quarters · ' + ring(1) + ' and ' + ring(3) + '.' };
        case 4: return { options: seals, clue: 'The courier was moved into the cell opposite ' + ring(2) + '. Free the courier.',
            evidence: 'Cells, clockwise · ' + wheel };
        case 5: return { options: seals, clue: 'Mute the next bell. Reach the archives before another patrol arrives.',
            evidence: 'Last bell · ' + ring(3) + '. Watch order · ' + wheel };
        case 6: return { options: seals, clue: 'The imposter signed both logs. Which name appears twice?',
            evidence: 'At the gate · ' + ring(1) + ' and ' + ring(0) + '. Inside · ' + ring(0) + ' and ' + ring(3) + '.' };
        default: return { options: seals, clue: 'The decoy bears the ' + WATCH_MARKS[copy] + ' mark. The true seal is ' +
            (order.route ? 'two places' : 'one place') + ' earlier on the watch wheel.', evidence: wheel };
    }
}
export function orderObjective(order: FieldOrder, instance?: string) {
    const spec = ORDERS[order.kind]!;
    let room: number = order.stage === 0 ? spec.start[order.route]! : order.stage === 1 ? spec.middle[order.route]! : spec.end;
    let task: string = order.stage === 0 ? spec.scout : order.stage === 1 ? spec.task : spec.finish;
    if (instance && (order.kind === 4 || order.kind === 5)) {
        const [north, south] = siegePassages(instance);
        // Both paths to the entrance pass through the Armory in this layout.
        if (order.kind === 4 && order.stage === 2 && north[0] === 2) {
            room = 7;
            task = 'Escort the courier to the east hatch without entering the Armory';
        }
        // Move the bell one chamber closer when even a fresh patrol cycle
        // would run out before the archives. Leave the corridors untouched.
        if (order.kind === 5 && order.stage === 1) {
            if (!order.route && north[1] === 1) room = 2;
            if (order.route && south[0] === 0 && south[1] === 3) room = 10;
        }
    }
    const original = siegeHash(order.id) % 4;
    const copy = (original + 1 + order.route) % 4;
    return { room, task, original, copy };
}
