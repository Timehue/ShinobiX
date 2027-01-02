import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import test from 'node:test';

const script = readFileSync(new URL('./refresh-railway-deploy-branch.sh', import.meta.url), 'utf8');
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';

test('the lean tree and container retain the same art receipts for build verification', () => {
    const ignore = readFileSync(new URL('../.dockerignore', import.meta.url), 'utf8');
    const included = [...script.matchAll(/-e '(shinobij\.client\/art-source\/[^']+\.json)'/g)].map(m => m[1]);
    const kept = [...ignore.matchAll(/^!(shinobij\.client\/art-source\/[^\r\n]+\.json)\r?$/gm)].map(m => m[1]);
    assert.ok(kept.length);
    assert.deepEqual(included.sort(), kept.sort());
    const plates = 'shinobij.client/art-source/painted-companions/plates/*.webp';
    assert.ok(ignore.split(/\r?\n/).includes('!' + plates));
    assert.ok(script.includes(`':(exclude,glob)${plates}'`));
    // The build fails without any art record it reads, so each one must ship.
    const verify = readFileSync(new URL('./verify-dist.mjs', import.meta.url), 'utf8');
    const read = [...verify.matchAll(/paintedFigures\('([^']+\.json)'/g)].map(m => `shinobij.client/art-source/${m[1]}`);
    assert.ok(read.length);
    for (const file of read) assert.ok(kept.includes(file), `${file} is read by the build but left out of the image`);
});

test('lean deployment publishes the same source tree without fetching promised blobs', (t) => {
    publishLean(t, { mainMovedOn: false });
});

// The workflow's `decide` job reads the deployed source back after a commits-only
// history fetch; a leased push refuses to overwrite a branch that moved.
test('the deployed source reads back after a tree:0 history fetch, and a stale lease is refused', (t) => {
    publishLean(t, { mainMovedOn: true, decideAfter: true });
});

const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
const gitIn = (cwd, ...args) => execFileSync('git', args, {
    cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: gitEnv,
}).trim();
function tempRoot(t) {
    const root = mkdtempSync(join(tmpdir(), 'shinobix-lean-deploy-'));
    t.after(() => {
        assert.equal(dirname(resolve(root)), resolve(tmpdir()));
        assert.ok(root.includes('shinobix-lean-deploy-'));
        rmSync(root, { recursive: true, force: true });
    });
    const executable = join(root, 'refresh.sh');
    writeFileSync(executable, script.replace(/\r\n/g, '\n'));
    const run = (cwd, args, env = {}) => execFileSync(bash, [executable.replaceAll('\\', '/'), ...args], {
        cwd, encoding: 'utf8', windowsHide: true, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...gitEnv, ...env },
    }).trim();
    return { root, run };
}

test('--pick publishes the newest green main commit newer than the deployed one, never older or off main', (t) => {
    const { root, run } = tempRoot(t);
    const repo = join(root, 'repo');
    mkdirSync(repo);
    gitIn(repo, 'init', '--initial-branch=main');
    gitIn(repo, 'config', 'user.name', 'Pick fixture');
    gitIn(repo, 'config', 'user.email', 'fixture@example.invalid');
    const c = [];
    for (let i = 1; i <= 5; i++) {
        gitIn(repo, 'commit', '--allow-empty', '-m', `main ${i}`);
        c[i] = gitIn(repo, 'rev-parse', 'HEAD');
    }
    gitIn(repo, 'checkout', '-q', '-b', 'side', c[2]);
    gitIn(repo, 'commit', '--allow-empty', '-m', 'off main');
    const off = gitIn(repo, 'rev-parse', 'HEAD');
    const pick = (deployed, ...green) => run(repo, ['--pick', c[5], deployed, ...green]);

    // Merges outran CI: the tip (c5) is not green, but c3 and c4 are. Ship c4.
    assert.equal(pick(c[2], c[3], c[4], off), c[4]);
    assert.equal(pick(c[2], c[4], c[3]), c[4], 'order of the green list does not matter');
    assert.equal(pick(c[4], c[3], c[4]), '', 'already deployed: nothing to do');
    assert.equal(pick(c[4], c[1], c[3]), '', 'never roll back to an older green commit');
    assert.equal(pick('', c[2]), c[2], 'no deploy branch yet: publish the green commit');
    assert.equal(pick(c[1], off), '', 'a green commit that is not on main is never published');
    assert.equal(pick(c[1], 'not-a-sha', c[5].slice(0, 12)), '', 'only full SHAs are candidates');
    assert.equal(pick(c[1]), '', 'no green commits at all');
    assert.equal(pick(c[1], c[5]), c[5], "main's tip itself when it is green");
});

test('--deployed-source reads the trailer, falling back to the first parent for older deploy commits', (t) => {
    const { root, run } = tempRoot(t);
    const repo = join(root, 'repo');
    mkdirSync(repo);
    gitIn(repo, 'init', '--initial-branch=main');
    gitIn(repo, 'config', 'user.name', 'Source fixture');
    gitIn(repo, 'config', 'user.email', 'fixture@example.invalid');
    gitIn(repo, 'commit', '--allow-empty', '-m', 'source');
    const source = gitIn(repo, 'rev-parse', 'HEAD');
    const tree = gitIn(repo, 'rev-parse', 'HEAD^{tree}');
    const legacy = gitIn(repo, 'commit-tree', tree, '-p', source, '-m', 'Old deploy commit\n\nNo trailer here.');
    assert.equal(run(repo, ['--deployed-source', legacy]), source);
    const other = '0123456789abcdef0123456789abcdef01234567';
    const trailered = gitIn(repo, 'commit-tree', tree, '-p', source, '-m', `Deploy\n\nBody.\n\nRailway-Deploy-Source: ${other}`);
    assert.equal(run(repo, ['--deployed-source', trailered]), other, 'the trailer wins over the parent');
});

test('--on-main accepts main commits (tip, ancestor, short SHA) and refuses anything off main', (t) => {
    const { root, run } = tempRoot(t);
    const repo = join(root, 'repo');
    mkdirSync(repo);
    gitIn(repo, 'init', '--initial-branch=main');
    gitIn(repo, 'config', 'user.name', 'On-main fixture');
    gitIn(repo, 'config', 'user.email', 'fixture@example.invalid');
    const c = [];
    for (let i = 1; i <= 3; i++) {
        gitIn(repo, 'commit', '--allow-empty', '-m', `main ${i}`);
        c[i] = gitIn(repo, 'rev-parse', 'HEAD');
    }
    gitIn(repo, 'checkout', '-q', '-b', 'feature', c[2]);
    gitIn(repo, 'commit', '--allow-empty', '-m', 'unreviewed');
    const off = gitIn(repo, 'rev-parse', 'HEAD');
    assert.equal(run(repo, ['--on-main', c[3], c[3]]), c[3], "main's tip");
    assert.equal(run(repo, ['--on-main', c[3], c[1]]), c[1], 'an older main commit (a rollback)');
    assert.equal(run(repo, ['--on-main', c[3], c[2].slice(0, 12)]), c[2], 'a short SHA resolves to the full one');
    assert.throws(() => run(repo, ['--on-main', c[3], off]), /not on main/, 'a feature-branch commit is refused');
    assert.throws(() => run(repo, ['--on-main', c[3], '0123456789abcdef0123456789abcdef01234567']), /not on main/,
        'a commit missing from the fetched history is refused');
    assert.throws(() => run(repo, ['--on-main', c[2], c[3]]), /not on main/, 'newer than the given tip is refused');
});

// The decide step itself, run as CI runs it: the bash from the workflow, a fake
// `gh`, and a file:// origin holding main, a feature branch and railway-deploy.
test('decide: a pinned deploy blocks automatic publishing with a warning; an unpinned manual run clears it; off-main manual runs are refused', (t) => {
    const { root, run } = tempRoot(t);
    const workflow = readFileSync(new URL('../.github/workflows/railway-deploy-branch.yml', import.meta.url), 'utf8')
        .replace(/\r\n/g, '\n');
    const decideScript = stepRun(workflow, 'Pick the commit to publish');
    assert.match(decideScript, /refresh-railway-deploy-branch\.sh --pinned/);

    const seed = join(root, 'seed');
    mkdirSync(seed);
    gitIn(seed, 'init', '--initial-branch=main');
    gitIn(seed, 'config', 'user.name', 'Decide fixture');
    gitIn(seed, 'config', 'user.email', 'fixture@example.invalid');
    for (const path of ['Dockerfile', 'railway.json', 'package.json', 'server.ts', 'api/x.ts', 'shinobij.client/src/x.ts']) {
        mkdirSync(dirname(join(seed, path)), { recursive: true });
        writeFileSync(join(seed, path), `fixture ${path}\n`);
    }
    gitIn(seed, 'add', '.');
    gitIn(seed, 'commit', '-m', 'main 1');
    const c = [null, gitIn(seed, 'rev-parse', 'HEAD')];
    for (let i = 2; i <= 3; i++) {
        gitIn(seed, 'commit', '--allow-empty', '-m', `main ${i}`);
        c[i] = gitIn(seed, 'rev-parse', 'HEAD');
    }
    gitIn(seed, 'checkout', '-q', '-b', 'feature', c[2]);
    gitIn(seed, 'commit', '--allow-empty', '-m', 'unreviewed');
    const off = gitIn(seed, 'rev-parse', 'HEAD');
    gitIn(seed, 'checkout', '-q', 'main');
    const origin = join(root, 'origin.git');
    gitIn(root, 'clone', '-q', '--bare', seed, origin);
    gitIn(origin, 'config', 'uploadpack.allowFilter', 'true');
    gitIn(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    const originUrl = `file://${origin.replaceAll('\\', '/')}`;

    // The publish job's checkout, reused for every publish below.
    const work = join(root, 'work');
    gitIn(root, 'clone', '-q', originUrl, work);
    gitIn(work, 'config', 'user.name', 'Decide fixture');
    gitIn(work, 'config', 'user.email', 'fixture@example.invalid');
    const publish = (sha, pin) => run(work, [sha, 'railway-deploy'], pin ? { RAILWAY_DEPLOY_PIN: '1' } : {});

    const fakeBin = join(root, 'bin');
    mkdirSync(fakeBin);
    writeFileSync(join(fakeBin, 'gh'), '#!/bin/sh\ncase "$*" in\n  *"--status success"*) printf \'%s\\n\' $FAKE_GREEN ;;\n  *) printf \'%s\\n\' "$FAKE_TIP_CI" ;;\nesac\n', { mode: 0o755 });
    // Without the exec bit, Linux PATH lookup skips the fake and finds the
    // runner's real gh, which exits 4 (not signed in).
    let n = 0;
    const decide = (env) => {
        // A fresh shallow checkout of main every time, as actions/checkout gives.
        const dir = join(root, `decide-${++n}`);
        mkdirSync(join(dir, 'scripts'), { recursive: true });
        gitIn(dir, 'init', '-q');
        gitIn(dir, 'remote', 'add', 'origin', originUrl);
        gitIn(dir, 'fetch', '-q', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', '+refs/heads/main:refs/remotes/origin/main');
        writeFileSync(join(dir, 'scripts', 'refresh-railway-deploy-branch.sh'), script.replace(/\r\n/g, '\n'));
        writeFileSync(join(dir, 'decide.sh'), decideScript);
        const output = join(dir, 'output.txt');
        const summary = join(dir, 'summary.txt');
        writeFileSync(output, '');
        writeFileSync(summary, '');
        let stdout = '';
        let status = 0;
        try {
            stdout = execFileSync(bash, ['decide.sh'], {
                cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'],
                env: {
                    ...gitEnv, PATH: `${fakeBin}${delimiter}${process.env.PATH}`,
                    GITHUB_OUTPUT: output.replaceAll('\\', '/'), GITHUB_STEP_SUMMARY: summary.replaceAll('\\', '/'),
                    GITHUB_REPOSITORY: 'owner/repo', CI_SHA: '', CI_CONCLUSION: '', MANUAL_SHA: '', PIN_INPUT: '',
                    FAKE_GREEN: '', FAKE_TIP_CI: 'success', ...env,
                },
            });
        } catch (error) {
            status = error.status ?? 1;
            stdout = String(error.stdout ?? '');
        }
        const outputs = Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').filter(Boolean)
            .map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
        return { status, stdout, outputs, summary: readFileSync(summary, 'utf8') };
    };
    const auto = { EVENT: 'workflow_run', CI_SHA: c[3], CI_CONCLUSION: 'success', FAKE_GREEN: `${c[2]} ${c[3]}` };

    // A manual rollback to c1, pinned by default.
    const rollback = decide({ EVENT: 'workflow_dispatch', MANUAL_SHA: c[1], PIN_INPUT: 'true' });
    assert.equal(rollback.status, 0, rollback.stdout);
    assert.equal(rollback.outputs.sha, c[1]);
    assert.equal(rollback.outputs.publish, 'true');
    assert.equal(rollback.outputs.pin, 'true', 'a manual run pins by default');
    publish(c[1], true);
    const pinnedTip = gitIn(origin, 'rev-parse', 'refs/heads/railway-deploy');
    assert.match(gitIn(origin, 'log', '-1', '--format=%B', pinnedTip), /^Railway-Deploy-Pinned: true$/m);
    assert.equal(run(origin, ['--pinned', pinnedTip]), 'true');
    assert.equal(run(origin, ['--deployed-source', pinnedTip]), c[1], 'the pin trailer leaves the source trailer readable');

    // Every automatic run while pinned: no publish, a warning and a resume line.
    for (let i = 0; i < 2; i++) {
        const paused = decide(auto);
        assert.equal(paused.status, 0, paused.stdout);
        assert.equal(paused.outputs.publish, 'false', 'a newer green commit must not undo the rollback');
        assert.equal(paused.outputs.sha, '');
        assert.equal(paused.outputs.pinned, 'true');
        assert.match(paused.stdout, /^::warning title=Railway deploys paused by a rollback pin::.*To resume: run this workflow manually.*'pin' UNCHECKED/m);
        assert.match(paused.summary, /Deploys are paused by a rollback pin/);
        assert.match(paused.summary, new RegExp(`with commit ${c[3]} \\(or another green main commit\\) and 'pin' UNCHECKED`));
    }

    // Off-main manual runs are refused before anything is published.
    for (const manual of [off, 'feature']) {
        const refused = decide({ EVENT: 'workflow_dispatch', MANUAL_SHA: manual, PIN_INPUT: 'false' });
        assert.notEqual(refused.status, 0, `${manual} must be refused`);
        assert.match(refused.stdout, /^::error title=Manual deploy refused::/m);
        assert.equal(refused.outputs.publish, undefined, 'no publish decision is written');
    }

    // Resume: a manual run with pin unchecked publishes unpinned and clears the pin.
    const resume = decide({ EVENT: 'workflow_dispatch', MANUAL_SHA: c[2], PIN_INPUT: 'false' });
    assert.equal(resume.status, 0, resume.stdout);
    assert.equal(resume.outputs.sha, c[2]);
    assert.equal(resume.outputs.pin, '');
    publish(c[2], false);
    const unpinnedTip = gitIn(origin, 'rev-parse', 'refs/heads/railway-deploy');
    assert.equal(run(origin, ['--pinned', unpinnedTip]), '', 'an unpinned publish clears the pin');
    const resumed = decide(auto);
    assert.equal(resumed.status, 0, resumed.stdout);
    assert.equal(resumed.outputs.publish, 'true', 'automatic deploys resume once the pin is cleared');
    assert.equal(resumed.outputs.sha, c[3]);
    assert.doesNotMatch(resumed.stdout, /::warning/);
});

test('the workflow wires the pin input to the publish job and refuses off-main manual runs', () => {
    const workflow = readFileSync(new URL('../.github/workflows/railway-deploy-branch.yml', import.meta.url), 'utf8')
        .replace(/\r\n/g, '\n');
    assert.match(workflow, /\n {6}pin:\n(?: {8}.*\n)*? {8}type: boolean\n {8}default: true\n/, 'manual runs pin by default');
    assert.match(workflow, /PIN_INPUT: \$\{\{ inputs\.pin \}\}/);
    assert.match(workflow, /RAILWAY_DEPLOY_PIN: \$\{\{ needs\.decide\.outputs\.pin == 'true' && '1' \|\| '' \}\}/);
    assert.match(stepRun(workflow, 'Pick the commit to publish'), /--on-main "\$tip" "\$MANUAL_SHA"/);
    // The main-tip-red job still fails a red tip, pinned or not.
    const red = workflow.slice(workflow.indexOf('  main-tip-red:'));
    assert.match(red, /exit 1/);
    assert.match(red, /github\.event_name == 'workflow_run'/);
});

/** The `run: |` body of the named step, dedented. */
function stepRun(workflow, name) {
    const lines = workflow.split('\n');
    const start = lines.findIndex(line => line.trim() === `- name: ${name}`);
    assert.ok(start >= 0, `step ${name} exists`);
    const runAt = lines.findIndex((line, i) => i > start && /^\s+run: \|$/.test(line));
    const indent = lines[runAt + 1].match(/^ */)[0].length;
    const body = [];
    for (let i = runAt + 1; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim() && line.match(/^ */)[0].length < indent) break;
        body.push(line.slice(indent));
    }
    return body.join('\n') + '\n';
}

// A manual run for an older commit: no ref the server advertises points at it,
// so without push negotiation git packs the whole tree and lazy-fetches every
// blob (the 2026-11-17 hang that timed out both workflow_dispatch runs).
test('a manual run for an older commit publishes without fetching promised blobs', (t) => {
    publishLean(t, { mainMovedOn: true });
});

function publishLean(t, { mainMovedOn, decideAfter = false }) {
    const root = mkdtempSync(join(tmpdir(), 'shinobix-lean-deploy-'));
    t.after(() => {
        assert.equal(dirname(resolve(root)), resolve(tmpdir()));
        assert.ok(root.includes('shinobix-lean-deploy-'));
        rmSync(root, { recursive: true, force: true });
    });
    const git = (cwd, ...args) => execFileSync('git', args, {
        cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
    }).trim();
    const seed = join(root, 'seed');
    const origin = join(root, 'origin.git');
    const partial = join(root, 'partial');
    mkdirSync(seed);
    git(seed, 'init', '--initial-branch=main');
    git(seed, 'config', 'user.name', 'Deployment regression fixture');
    git(seed, 'config', 'user.email', 'fixture@example.invalid');
    const kept = [
        'Dockerfile', 'railway.json', 'package.json', 'server.ts', 'api/example.ts',
        'shinobij.client/src/main.ts', '.github/workflows/ci.yml',
        'shinobij.client/art-source/pet-portrait-refresh/production.json',
        'shinobij.client/art-source/painted-companions/production.json',
        'shinobij.client/art-source/painted-companions/plates/rare-36.webp',
        'shinobij.client/art-source/painted-companions/plates/rare-36.lod.webp',
        'shinobij.client/art-source/hollow-gate-cavern-chambers.json',
        'shinobij.client/art-source/hollow-depths.json',
        'shinobij.client/art-source/relic-wardens.json',
        'shinobij.client/art-source/rift-sentries.json',
        'shinobij.client/art-source/war-orders.json',
        'shinobij.client/art-source/catacombs-tablets.json',
        'shinobij.client/art-source/coast-runs.json',
        'shinobij.client/art-source/coast-outposts.json',
        'shinobij.client/art-source/coast-reserves.json',
        'shinobij.client/art-source/coast-champions.json',
        'shinobij.client/art-source/expedition-walk.json',
        'shinobij.client/art-source/mission-events.json',
        'shinobij.client/art-source/elemental-relic-dungeons.json',
    ];
    const dropped = [
        'docs/evidence.txt', 'release-audit/evidence.txt', 'mobile/source.txt',
        'android/source.txt', 'shinobij.client/art-source/raw.txt',
        'shinobij.client/art-source/painted-companions/plates/raw.png',
        'shinobij.client/art-source/painted-companions/plates/drafts/rare-36.webp',
        'shinobij.client/art-source/painted-companions/landscapes/dusk.webp',
        'shinobij.client/art-references/raw.txt', '.ci-evidence/log.txt',
        'output/raw.txt', 'outputs/raw.txt', 'shinobij.client/dist-perf/build.txt',
        'shinobij.client/.playwright-dist-fixture/build.txt',
    ];
    for (const path of [...kept, ...dropped]) {
        mkdirSync(dirname(join(seed, path)), { recursive: true });
        writeFileSync(join(seed, path), `fixture ${path}\n`);
    }
    git(seed, 'add', '.');
    git(seed, 'commit', '-m', 'Deployment fixture source');
    const source = git(seed, 'rev-parse', 'HEAD');
    if (mainMovedOn) {
        writeFileSync(join(seed, 'api/later.ts'), 'fixture later\n');
        git(seed, 'add', '.');
        git(seed, 'commit', '-m', 'A later main commit');
    }
    git(root, 'clone', '--bare', seed, origin);
    git(origin, 'config', 'uploadpack.allowFilter', 'true');
    git(origin, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
    // The workflow's checkout: blob-less, depth 1, at the source commit (no files
    // checked out, which would hydrate them).
    mkdirSync(partial);
    git(partial, 'init');
    git(partial, 'remote', 'add', 'origin', `file://${origin.replaceAll('\\', '/')}`);
    git(partial, 'fetch', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', source);
    git(partial, 'config', 'user.name', 'Deployment regression fixture');
    git(partial, 'config', 'user.email', 'fixture@example.invalid');
    assert.equal(git(partial, 'config', '--get', 'remote.origin.promisor'), 'true');
    assert.match(git(partial, 'rev-list', '--objects', '--missing=print', source), /^\?/m,
        'the fixture must actually start with missing promised blobs');

    const executable = join(root, 'refresh.sh');
    const trace = join(root, 'trace.jsonl');
    writeFileSync(executable, script.replace(/\r\n/g, '\n'));
    // The limit only has to catch a hang (the 2026-11-17 lazy fetch stalled for
    // ~10 minutes); the trace assertion below catches any blob fetch whatever
    // the time. The script takes ~8 s on an idle Windows machine but ran past
    // 30 s under the full parallel suite, so 30 s failed a working script.
    const output = execFileSync(bash, [executable.replaceAll('\\', '/'), source, 'railway-deploy'], {
        cwd: partial, encoding: 'utf8', windowsHide: true, timeout: 120_000,
        env: { ...process.env, GIT_TRACE2_EVENT: trace.replaceAll('\\', '/'),
            GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
    });
    const published = git(origin, 'rev-parse', 'refs/heads/railway-deploy');
    assert.match(output, new RegExp(`commit=${published} source=${source}`));
    assert.equal(git(origin, 'rev-parse', `${published}^`), source);
    assert.deepEqual(git(origin, 'ls-tree', '-r', '--name-only', published).split('\n').sort(), kept.sort());
    for (const path of kept) {
        assert.equal(git(origin, 'rev-parse', `${published}:${path}`), git(origin, 'rev-parse', `${source}:${path}`),
            `${path} must retain the exact source object`);
    }
    const fetches = readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line))
        // The push's negotiation round trip downloads no objects; anything else is a blob fetch.
        .filter(event => event.event === 'child_start' && event.argv?.includes('fetch')
            && !event.argv.includes('--negotiate-only'));
    assert.equal(fetches.length, 0,
        `publishing a tree must not hydrate promised blobs: ${JSON.stringify(fetches.map(event => event.argv))}`);
    assert.match(git(partial, 'rev-list', '--objects', '--missing=print', source), /^\?/m,
        'publishing must leave the source blobs unhydrated');
    assert.match(git(origin, 'log', '-1', '--format=%B', published), new RegExp(`^Railway-Deploy-Source: ${source}$`, 'm'));
    if (!decideAfter) return;

    // The `decide` job: a depth-1 blob-less checkout, then commits-only history.
    const decide = join(root, 'decide');
    mkdirSync(decide);
    git(decide, 'init');
    git(decide, 'remote', 'add', 'origin', `file://${origin.replaceAll('\\', '/')}`);
    git(decide, 'fetch', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', '+refs/heads/main:refs/remotes/origin/main');
    git(decide, 'fetch', '--no-tags', '--unshallow', '--filter=tree:0', 'origin',
        '+refs/heads/main:refs/remotes/origin/main', '+refs/heads/railway-deploy:refs/remotes/origin/railway-deploy');
    const run = (args, env = {}) => execFileSync(bash, [executable.replaceAll('\\', '/'), ...args], {
        cwd: decide, encoding: 'utf8', windowsHide: true, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
    }).trim();
    const tip = git(decide, 'rev-parse', 'refs/remotes/origin/main');
    assert.equal(run(['--deployed-source', git(decide, 'rev-parse', 'refs/remotes/origin/railway-deploy')]), source);
    assert.equal(run(['--pick', tip, source, source]), '', 'the deployed commit is not republished');
    assert.equal(run(['--pick', tip, source, source, tip]), tip);

    // A publish decided against a branch tip that has since moved is refused.
    const stale = source;
    assert.throws(() => execFileSync(bash, [executable.replaceAll('\\', '/'), source, 'railway-deploy'], {
        cwd: partial, encoding: 'utf8', windowsHide: true, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'],
        // A fixed, different date: within the same second as the first publish,
        // commit-tree rebuilds the identical commit, the push is "up to date" and
        // git never checks the lease (seen on fast Linux CI runners).
        env: { ...process.env, EXPECT_DEPLOY_TIP: stale,
            GIT_AUTHOR_DATE: '2001-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2001-01-01T00:00:00Z',
            GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
    }), /stale info|rejected/);
    assert.equal(git(origin, 'rev-parse', 'refs/heads/railway-deploy'), published, 'a refused lease leaves the branch alone');
    // The right lease goes through.
    execFileSync(bash, [executable.replaceAll('\\', '/'), source, 'railway-deploy'], {
        cwd: partial, encoding: 'utf8', windowsHide: true, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, EXPECT_DEPLOY_TIP: published,
            GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
    });
}
