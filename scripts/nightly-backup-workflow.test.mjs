import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/nightly-backup.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const step = (name) => workflow.split(/^ {6}- /m).find((block) => block.includes(name)) ?? '';

test('a failed export or upload fails the run and opens the "Nightly backup failed" issue', () => {
    // These used to carry continue-on-error, so a backup that never happened
    // still showed green. Railway deploys `railway-deploy`, which only the CI
    // workflow publishes, so a red run here cannot block a deploy.
    assert.doesNotMatch(workflow, /^\s+continue-on-error:/m,'no backup step may fail without failing the job');
    const report = step('name: Report a failed backup');
    assert.match(report, /if: always\(\) && /, 'the report still runs after a failed step');
    assert.match(report, /steps\.export\.outcome != 'success'/);
    assert.match(report, /steps\.upload\.outcome != 'success'/);
    assert.match(report, /steps\.config\.outcome == 'failure'/);
    assert.match(report, /gh issue create[^\n]*--title "Nightly backup failed"/);
    assert.match(report, /gh issue comment/, 'a repeat failure comments on the open issue');
    assert.match(step('name: Check configuration'), /exit 1/, 'a missing secret fails the run');
    assert.doesNotMatch(workflow, /^\s+on:\s*\n\s+(push|pull_request|workflow_run|deployment_status):/m, 'only schedule and manual runs');
});

test('the backup is read back with `inspect` before upload, and a failed read-back reports like any failure', () => {
    const verify = step('name: Verify the backup reads back');
    assert.match(verify, /if: steps\.export\.outcome == 'success'/);
    assert.match(verify, /FILE: \$\{\{ steps\.export\.outputs\.file \}\}/);
    assert.match(verify, /node scripts\/kv-backup\.mjs inspect --in "\$FILE"/, 'the CLI flag the script takes');
    assert.match(verify, /set -euo pipefail/, 'a failed inspect fails the step');
    assert.doesNotMatch(verify, /continue-on-error/);
    const script = readFileSync(new URL('./kv-backup.mjs', import.meta.url), 'utf8');
    assert.match(script, /mode === 'inspect'[\s\S]{0,200}args\.one\('--in'\)/, 'kv-backup.mjs inspect reads --in');
    // Order: export, then verify, then upload, and upload only after a good read-back.
    const at = (name) => workflow.indexOf(name);
    assert.ok(at('name: Export') < at('name: Verify the backup reads back'));
    assert.ok(at('name: Verify the backup reads back') < at('actions/upload-artifact'));
    assert.match(step('actions/upload-artifact'), /if: steps\.verify\.outcome == 'success'/);
    assert.match(step('name: Report a failed backup'), /steps\.verify\.outcome != 'success'/,
        'a backup that does not read back opens the failure issue');
});

test('a red nightly run cannot hold up a deploy: Railway follows a branch only CI publishes', () => {
    const deploy = readFileSync(new URL('../.github/workflows/railway-deploy-branch.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const on = deploy.slice(deploy.indexOf('\non:'), deploy.indexOf('\nconcurrency:'));
    assert.match(on, /workflow_run:\n\s+workflows: \[CI\]\n/);
    assert.doesNotMatch(on, /Nightly backup/);
});

test('it is opt-in, encrypted, and runs the runbook command on the pinned Node', () => {
    assert.match(step('name: Check configuration'), /BACKUP_DATABASE_URL and KV_BACKUP_PASSPHRASE/);
    assert.match(step('name: Export'), /node scripts\/kv-backup\.mjs export --out/);
    assert.match(step('name: Export'), /SJKVENC/, 'an unencrypted backup is never uploaded');
    assert.match(workflow, /node-version-file: \.nvmrc/);
    assert.match(workflow, /retention-days: \d+/);
    assert.ok(Buffer.from([0x53, 0x4a, 0x4b, 0x56, 0x45, 0x4e, 0x43]).toString() === 'SJKVENC'
        && readFileSync(new URL('./kv-backup.mjs', import.meta.url), 'utf8').includes('0x53, 0x4a, 0x4b, 0x56, 0x45, 0x4e, 0x43, 0x01'),
    'the workflow checks the same header the script writes');
});
