import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/*
 * The post-deploy probe must never be able to hold up or cancel a Railway
 * rollout. Railway waits until every check suite on a commit is complete and
 * green, and a workflow run tied to that commit adds one. On 2026-09-14 the
 * probe, started by `workflow_run` and so tied to main's newest commit, waited
 * for the deploy while Railway waited for the probe. The probe timed out and
 * failed, and Railway cancelled the rollout of 100aa4218.
 *
 * These assertions pin the shape that makes that impossible: the probe starts
 * from Railway's own `success` deployment status, which Railway posts only
 * after the cutover, and it keeps #176's checks.
 */

const workflow = readFileSync(new URL('../.github/workflows/post-deploy-health.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

/** The top-level `on:` block, up to the next top-level key. */
function triggerBlock() {
    const start = workflow.indexOf('\non:\n');
    assert.ok(start >= 0, 'the workflow declares an on: block');
    const rest = workflow.slice(start + '\non:\n'.length);
    const end = rest.search(/\n[A-Za-z_][\w-]*:/);
    return end >= 0 ? rest.slice(0, end) : rest;
}

const triggers = () => [...triggerBlock().matchAll(/^ {2}([a-z_]+):/gm)].map((match) => match[1]);

test('the probe starts only from a deployment status or a manual dispatch', () => {
    assert.deepEqual(triggers().sort(), ['deployment_status', 'workflow_dispatch']);
    // Each of these ties its run to main's newest commit, the one Railway may
    // still be waiting on, which is how the deadlock happened.
    for (const forbidden of ['workflow_run', 'schedule', 'push', 'pull_request', 'check_suite', 'check_run']) {
        assert.ok(!triggers().includes(forbidden), `${forbidden} must not start the probe`);
    }
});

test('the probe acts only once Railway reports a production deployment as live', () => {
    const probe = workflow.slice(workflow.indexOf('\n  probe:\n'), workflow.indexOf('\n  deploy-failed:\n'));
    assert.match(probe, /github\.event\.deployment_status\.state == 'success'/);
    assert.match(probe, /endsWith\(github\.event\.deployment\.environment, '\/ production'\)/);
    // The expected commit is the deployed one, never main's newest commit.
    const expected = [...probe.matchAll(/^\s+EXPECTED_COMMIT: (.+)$/gm)].map((match) => match[1]);
    assert.equal(expected.length, 2, 'both the wait loop and the deep probe name the commit');
    for (const value of expected) {
        assert.match(value, /inputs\.commit \|\| github\.event\.deployment\.sha/);
        assert.doesNotMatch(value, /workflow_run|github\.sha/);
    }
});

test('an in_progress status for the next push cannot cancel the probe of the current deploy', () => {
    assert.match(workflow, /group: post-deploy-health-\$\{\{ github\.event\.deployment_status\.state \|\| github\.event_name \}\}/);
    assert.doesNotMatch(workflow, /group: post-deploy-health\n/, 'a single shared group would let any status event cancel the probe');
});

test('the #176 hardening still holds', () => {
    for (const flag of ['REQUIRE_KNOWN_COMMIT', 'REQUIRE_EXPECTED_COMMIT', 'REQUIRE_FRESH_BACKUP']) {
        assert.match(workflow, new RegExp(`${flag}: '1'`), `${flag} stays on`);
    }
    assert.match(workflow, /\^\[0-9a-f\]\{40\}\$/, 'a full intended SHA is required');
    assert.match(workflow, /node scripts\/release-health-check\.mjs "\$PRODUCTION_URL"/);
});

/** One step of the probe job, from its `- name:` / `- uses:` line to the next. */
const step = (needle) => workflow.split(/^ {6}- /m).find((block) => block.includes(needle)) ?? '';

test('a missing HEALTH_DEEP_TOKEN still runs the public liveness probe and only warns', () => {
    const config = step('name: Check probe configuration');
    // The secret gap must not turn every run red: a broken deploy would look
    // the same as a good one.
    assert.doesNotMatch(config, /exit 1/, 'a missing secret no longer fails the run');
    assert.doesNotMatch(config, /::error::/);
    assert.match(config, /if \[ -z "\$HEALTH_DEEP_TOKEN" \]; then\n\s+echo "deep=false" >> "\$GITHUB_OUTPUT"\n\s+echo "::warning::[^\n]*HEALTH_DEEP_TOKEN[^\n]*"/,
        'the skipped deep check is a warning naming the secret that enables it');
    // PRODUCTION_URL falls back to the live domain in code, not a new variable.
    assert.match(config, /DEFAULT_PRODUCTION_URL: https:\/\/shinobijourney\.com\n/);
    assert.match(config, /url="\$\{PRODUCTION_URL:-\$DEFAULT_PRODUCTION_URL\}"/);
    const utils = readFileSync(new URL('../api/_utils.ts', import.meta.url), 'utf8');
    assert.ok(utils.includes("'https://shinobijourney.com'"), 'the default is the domain the CORS allowlist serves');

    const wait = step('name: Wait for the new revision to serve');
    assert.doesNotMatch(wait, /^\s+if:/m, 'the public probe runs with or without the token');
    assert.match(wait, /PRODUCTION_URL: \$\{\{ steps\.config\.outputs\.url \}\}/);
    assert.match(wait, /"\$base\/health"/, 'it probes the public liveness route');
    assert.match(wait, /j\.ok===true/, 'only an ok:true answer counts as serving');
    assert.match(wait, /::error::Timed out[^\n]*\n\s+exit 1/, 'a failed public probe fails the job');

    const deep = step('name: Deep health probe');
    assert.match(deep, /if: steps\.config\.outputs\.deep == 'true'/, 'the deep probe runs whenever the token is set');
    assert.match(deep, /PRODUCTION_URL: \$\{\{ steps\.config\.outputs\.url \}\}/);
    assert.match(deep, /HEALTH_DEEP_TOKEN: \$\{\{ secrets\.HEALTH_DEEP_TOKEN \}\}/);
});

test('the header no longer claims the probe cannot block the cutover', () => {
    assert.doesNotMatch(workflow, /cannot block the cutover/i);
    assert.match(workflow, /must never be able to gate the cutover/);
});
