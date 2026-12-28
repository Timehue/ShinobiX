/** Run with node --import tsx scripts/sim-first-pact-keepers.mjs [--fights 100] [--only id] [--procs 6].
 * Plays the real keeper, trainer and Fen battles many times and checks each win rate
 * against the range the design allows. Exits 1 when any range is missed.
 * --only keeps the rows whose encounter id contains the given text.
 * Careful and ordinary play are separate rows. Both sides are played by the battle AI, which reads
 * a keeper's signals less well than a person does, so read the trend and not the exact number.
 * The player's companions can land critical hits, except in replays. Every fight here starts at full health,
 * as a keeper's does. playtest-first-pact-campaign.mjs carries health from one fight to the next.
 */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
process.env.NODE_ENV ??= 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET ??= 'first-pact-keeper-simulation-key';
const { JOURNEY_ENCOUNTERS, journeyEncounter, newJourney } = await import('../shared/first-pact-journey.ts');
const { FRONTIER_ENCOUNTERS } = await import('../shared/first-pact-frontier.ts');
const { fenElement } = await import('../shared/first-pact-rival.ts');
const { allocateJourneyGrowth, chooseJourneyParty, journeyOptions, journeyTeam } = await import('../api/first-pact/_journey-party.ts');
const { createJourneyShowdown, resolveJourneyRound } = await import('../api/first-pact/_journey-battle.ts');
const { chooseShowdownAiCommands } = await import('../api/_pet-showdown/ai.ts');
const { createOwnedPet } = await import('../api/pet/_owned-pet.ts');

const args = process.argv.slice(2);
function option(name) {
    const at = args.indexOf(name);
    return at < 0 ? undefined : args[at + 1];
}
const fights = Number(option('--fights') ?? 100), only = option('--only'), procs = Number(option('--procs') ?? 6);
for (const [name, value] of [['--fights', fights], ['--procs', procs]])
    if (!Number.isInteger(value) || value < 1) throw new Error(name + ' needs a whole number of at least 1.');

const own = templates => ({ level: 50, pets: templates.map((template, i) =>
    createOwnedPet(template, { origin: 'wild', instanceId: 'sim-' + i, secureInt: min => min })) });
const STARTERS = ['Fire', 'Wind', 'Lightning', 'Earth', 'Water'];
// Each party grows from the same six, so a larger one is always the smaller one with company.
const PARTIES = {
    standards: ['standard-0', 'standard-1', 'standard-2', 'standard-3', 'standard-4', 'standard-23'],
    mixed: ['rare-10', 'standard-1', 'rare-33', 'standard-3', 'standard-24', 'rare-35'],
    travelers: ['starter-fire', 'standard-17', 'standard-8', 'standard-24', 'standard-46', 'rare-33'],
    rares: ['rare-24', 'rare-10', 'rare-33', 'rare-35', 'rare-3', 'rare-45'],
};
const FULL = Object.keys(PARTIES), SIZES = [1, 2, 3, 4, 5, 6];
for (const element of STARTERS) PARTIES[element] = ['starter-' + element.toLowerCase()];

/** How well the player fights, and how much of the earned growth is spent. */
const styles = {
    careful: { policy: 'champion', growth: 1 },
    ordinary: { policy: 'warrior', growth: .5 },
    careless: { policy: 'scrapper', growth: 0 },
};

const teams = new Map();
function teamAt(name, level, growth) {
    const id = [name, level, growth].join('/');
    if (teams.has(id)) return teams.get(id);
    const character = own(PARTIES[name]), keys = character.pets.map(pet => 'owned:' + pet.id);
    let journey = chooseJourneyParty(newJourney(), keys, journeyOptions(character));
    journey = { ...journey, members: journey.members.map(member => ({ ...member, level })) };
    const points = Math.floor((level - 1) * growth), agility = Math.floor(points / 2);
    if (points) for (const key of keys) journey = allocateJourneyGrowth(journey, key,
        { power: points, vitality: points, agility, guard: points - agility }, character);
    const team = journeyTeam(journey, keys, character);
    teams.set(id, team);
    return team;
}

/** A repeatable order for each fight, the same for every party size, so companions share the front. */
function lineup(count, fight) {
    const order = Array.from({ length: count }, (_, i) => i);
    let seed = 7919 * (fight + 1);
    for (let i = count - 1; i > 0; i--) {
        seed = Math.imul(seed ^ seed >>> 15, 0x2c1b3c6d) + 0x6d2b79f5 >>> 0;
        const other = (seed >>> 8) % (i + 1);
        [order[i], order[other]] = [order[other], order[i]];
    }
    return order;
}

function play({ id, party, size, style, level, replay, clears = 0, rival }) {
    const encounter = journeyEncounter(id), { policy, growth } = styles[style], team = teamAt(party, level, growth);
    let wins = 0, rounds = 0, judged = 0;
    for (let i = 0; i < fights; i++) {
        const formation = lineup(team.length, i).slice(0, size).map(index => structuredClone(team[index]));
        const session = createJourneyShowdown(encounter, formation, 'simulation', 'sim-' + i, 1009 + i * 137, replay, clears, undefined, rival, 50021 + i * 211);
        while (!session.finished) {
            if (session.round >= 150) throw new Error(id + ' did not settle');
            resolveJourneyRound(session, chooseShowdownAiCommands({ ...session, tier: policy }, 'player'));
        }
        if (session.outcome === 'win') wins++;
        if (session.player.some(pet => !pet.ko) && session.enemy.some(pet => !pet.ko)) judged++;
        rounds += session.round;
    }
    return { win: 100 * wins / fights, rounds: rounds / fights, judged: 100 * judged / fights };
}

if (process.env.FIRST_PACT_SIM_CHILD) {
    process.on('message', ({ index, job }) => process.send({ index, result: play(job) }));
    process.send({ ready: true });
} else await main();

function playAll(jobs) {
    return new Promise((resolve, reject) => {
        const results = Array(jobs.length);
        let next = 0, left = jobs.length;
        for (let i = 0; i < Math.min(procs, jobs.length); i++) {
            const child = fork(fileURLToPath(import.meta.url), args, { execArgv: process.execArgv, env: { ...process.env, FIRST_PACT_SIM_CHILD: '1' } });
            child.on('message', ({ index, result }) => {
                if (result) { results[index] = result; left--; }
                if (next < jobs.length) child.send({ index: next, job: jobs[next++] });
                else child.disconnect();
                if (!left) resolve(results);
            });
            child.on('exit', code => { if (code) reject(new Error('A simulation worker stopped with code ' + code + '.')); });
        }
    });
}

async function main() {
    const jobs = [], checks = [], misses = [];
    const wanted = id => !only || id.includes(only);
    /** Adds one cell of fights. A cell with a band is checked on its own. */
    function cell(id, party, size, style, options = {}, band) {
        const job = { id, party, size, style, level: options.replay ? 100 : journeyEncounter(id).level, ...options, band };
        jobs.push(job);
        return job;
    }
    const check = (label, value, low, high) => checks.push(() => {
        const found = value();
        if (found < low || found > high) misses.push(label + ' is ' + found.toFixed(1) + ', outside ' + low + ' to ' + high);
    });
    const mean = (cells, field = 'win') => cells.reduce((sum, job) => sum + job.result[field], 0) / cells.length;

    for (const { id, level, district } of JOURNEY_ENCOUNTERS.filter(e => e.kind === 'keeper' && wanted(e.id))) {
        const early = district < 2;
        function ladder(style, options = {}) {
            const name = [id, options.replay, style].filter(Boolean).join(' ');
            // Eda's lone companion is weighed by element, so all five starters stand in for the first step.
            const steps = SIZES.map(size => size === 1 && !district && !options.replay
                ? STARTERS.map(element => cell(id, element, 1, style, options)) : FULL.map(party => cell(id, party, size, style, options)));
            // The margin is what chance alone moves an average of four cells.
            steps.slice(1).forEach((step, i) => check(name + ', change from ' + (i + 1) + ' to ' + (i + 2) + ' companions',
                () => mean(step) - mean(steps[i]), -6, 100));
            return steps;
        }
        const careful = ladder('careful'), ordinary = ladder('ordinary'), hard = ladder('careful', { replay: 'hard' });
        const large = steps => steps.slice(3).flat();
        check(id + ' careful, four to six companions', () => mean(large(careful)), 65, 95);
        check(id + ' ordinary, four to six companions', () => mean(large(ordinary)), 25, early ? 95 : 70);
        check(id + ' careful, lowest cell with four to six', () => Math.min(...large(careful).map(job => job.result.win)), 45, 100);
        check(id + ' careful, one companion', () => mean(careful[0]), 5, 90);
        check(id + ' rounds', () => mean([...large(careful), ...large(ordinary)], 'rounds'), 8, 23);
        check(id + ' fights ending on the turn limit', () => mean([...large(careful), ...large(ordinary)], 'judged'), 0, 15);
        check(id + ' hard, four to six companions', () => mean(large(hard)), 60, 90);
        check(id + ' hard compared with the road', () => mean(large(hard)) - mean(large(careful)), -40, 0);
        for (const clears of [1, 2]) {
            const run = FULL.map(party => cell(id, party, 6, 'careful', { replay: 'unbroken', clears }));
            check(id + ' unbroken after ' + clears, () => mean(run), 10, 85);
        }
        cell(id, 'standards', 4, 'ordinary', { level: level + 3 }, [50, 100]);
        cell(id, 'standards', 4, 'careless', {}, district ? [0, 20] : undefined);
    }

    const sixes = FRONTIER_ENCOUNTERS.filter(e => e.size === 6 && wanted(e.id));
    const trainers = Object.fromEntries(['careful', 'ordinary'].map(style => [style, sixes.map(({ id }) => {
        const cells = FULL.map((party, i) => cell(id, party, 6, style, { rival: STARTERS[i] }));
        if (style === 'careful') check(id + ' careful', () => mean(cells), 40, 95);
        return cells;
    }).flat()]));
    if (sixes.length) {
        check('six-companion trainers, careful', () => mean(trainers.careful), 70, 90);
        check('six-companion trainers, ordinary', () => mean(trainers.ordinary), 40, 80);
        check('six-companion trainers, fights ending on the turn limit', () => mean(trainers.careful, 'judged'), 0, 15);
    }

    // The first road with one starter, at the level each stop is reached at.
    for (const element of STARTERS) for (const [id, level, low, high] of [['fen-first', 1, 55, 90],
        ['floodbell-road-linnet', 1, 75, 100], ['floodbell-road-linnet', 2, 80, 100], ['floodbell-road-bastin', 2, 60, 100],
        ['floodbell-handler', 1, 70, 100], ['floodbell-handler', 2, 80, 100], ['floodbell-road-maud', 4, 70, 100], ['floodbell-road-rafe', 5, 75, 100],
        ['floodbell-acolyte-a', 4, 55, 100], ['floodbell-acolyte-a', 5, 60, 100], ['floodbell-acolyte-b', 7, 55, 100], ['floodbell-acolyte-b', 8, 60, 100]]) {
        // A journey's data can be older than the recut road, so a trainer may not be there.
        if (!wanted(id) || !journeyEncounter(id)) continue;
        cell(id, element, 1, 'ordinary', { level, rival: fenElement(element) }, [low, high]);
        cell(id, element, 1, 'careful', { level, rival: fenElement(element) });
    }
    for (const { id } of FRONTIER_ENCOUNTERS.filter(e => /^[a-z]+-road-/.test(e.id) && wanted(e.id))) for (const style of ['careful', 'ordinary']) {
        const steps = [1, 3, 4].map(size => FULL.map(party => cell(id, party, size, style)));
        check(id + ' ' + style + ', four companions', () => mean(steps[2]), 70, 100);
    }
    // Reedglass and Saltwake are required. The others are here for the shape of the road.
    for (const [id, required] of [['floodbell-spur-b'], ['lanternwood-spur-b'], ['reedglass-spur-b', true], ['embervault-spur-b'],
        ['saltwake-spur-b', true], ['skyweir-spur-b'], ['sitting-1']].filter(([id]) => wanted(id))) for (const style of ['careful', 'ordinary']) {
        const cells = STARTERS.flatMap(element => FULL.map(party => cell(id, party, 4, style, { rival: fenElement(element) })));
        if (required && style === 'ordinary') check(id + ' ordinary', () => mean(cells), 60, 80);
    }

    if (!jobs.length) throw new Error('No encounter id contains ' + only + '.');
    const results = await playAll(jobs);
    const table = new Map();
    jobs.forEach((job, i) => {
        job.result = results[i];
        const label = [job.id, job.replay, job.clears && 'after ' + job.clears].filter(Boolean).join(' ');
        if (job.band) check([label, job.party, job.style, 'level ' + job.level].join(' / '), () => job.result.win, ...job.band);
        const key = [label, job.style, job.level, job.size].join('/');
        const row = table.get(key) ?? { fight: label, play: job.style, level: job.level, party: job.size, cells: [] };
        row.cells.push(job);
        table.set(key, row);
    });
    for (const { cells, ...row } of table.values()) {
        // Fen's rows hold five companions for each party.
        const parties = [...new Set(cells.map(job => job.party))];
        console.log([row.fight.padEnd(34), row.play.padEnd(8), 'L' + String(row.level).padEnd(3), row.party, 'win', mean(cells).toFixed(0).padStart(3),
            '(' + parties.map(party => party + ' ' + mean(cells.filter(job => job.party === party)).toFixed(0)).join(', ') + ')',
            'rounds', mean(cells, 'rounds').toFixed(1), 'turn limit', mean(cells, 'judged').toFixed(0) + '%'].join(' '));
    }
    for (const run of checks) run();
    if (misses.length) {
        console.log(misses.length + ' outside their range:\n' + misses.join('\n'));
        process.exitCode = 1;
    } else console.log('Every fight is inside its range at ' + fights + ' fights a cell.');
}
