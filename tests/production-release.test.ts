import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { releaseProduction, validateRelease, verifyTarget } from '../scripts/release-production';

const env = {
  GITHUB_REPOSITORY: 'furesat/meinhotel', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'push',
  GITHUB_SHA: 'a'.repeat(40), GITHUB_TOKEN: 'test-github-token',
  SUPABASE_PROJECT_ID: 'a'.repeat(20), SUPABASE_ACCESS_TOKEN: 'test-supabase-token',
  SUPABASE_DB_PASSWORD: 'test-db-password', VERCEL_TOKEN: 'test-vercel-token',
  VERCEL_ORG_ID: 'team_test', VERCEL_PROJECT_ID: 'prj_test',
};
const targets = {
  project: { orgId: env.VERCEL_ORG_ID, projectId: env.VERCEL_PROJECT_ID },
  productionEnv: { NEXT_PUBLIC_SUPABASE_URL: `https://${env.SUPABASE_PROJECT_ID}.supabase.co` },
};

test('real release entry point refuses execution outside trusted configured CI', () => {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/run-production-release.ts'], {
    encoding: 'utf8', env: { NODE_ENV: 'test', PATH: process.env.PATH, GITHUB_REF: 'refs/heads/feature' },
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Production release requires a trusted main/);
});

function harness(failAt = '', staleAt = 0) {
  const calls: string[] = [];
  let checks = 0;
  return {
    calls,
    dependencies: {
      run(command: string, args: string[], childEnv: Record<string, string | undefined>) {
        const label = `${command} ${args.slice(0, 3).join(' ')}`;
        calls.push(label);
        assert.equal(childEnv.GITHUB_TOKEN, undefined);
        assert.equal(childEnv.VERCEL_TOKEN, undefined);
        if (command === 'vercel') {
          assert.equal(childEnv.SUPABASE_ACCESS_TOKEN, undefined);
          assert.equal(childEnv.SUPABASE_DB_PASSWORD, undefined);
        } else {
          assert.equal(childEnv.SUPABASE_DB_PASSWORD, env.SUPABASE_DB_PASSWORD);
        }
        if (args.includes('--include-all') || args.includes('repair') || args.includes('reset')) {
          assert.fail('Unsafe automatic history mutation');
        }
        if (label === failAt) throw new Error('simulated command failure');
      },
      async checkMain() {
        calls.push('check main');
        checks += 1;
        if (checks === staleAt) throw new Error('superseded commit');
      },
      readTargets: () => targets,
    },
  };
}

test('production configuration fails closed for missing secrets and untrusted refs/events', () => {
  for (const override of [
    { GITHUB_REF: 'refs/heads/feature' }, { GITHUB_EVENT_NAME: 'pull_request' },
    { GITHUB_EVENT_NAME: 'pull_request_target' }, { GITHUB_REPOSITORY: 'fork/meinhotel' },
    { SUPABASE_DB_PASSWORD: '' }, { VERCEL_TOKEN: '' }, { GITHUB_SHA: 'invalid' },
    { SUPABASE_PROJECT_ID: 'wrong-ref' },
  ]) assert.throws(() => validateRelease({ ...env, ...override }));
  validateRelease(env);
  validateRelease({ ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' });
});

test('wrong Vercel or Supabase target is rejected before any build/migration', async () => {
  assert.throws(() => verifyTarget(env, { ...targets.project, orgId: 'other' }, targets.productionEnv));
  const h = harness();
  await assert.rejects(releaseProduction(env, { ...h.dependencies,
    readTargets: () => ({ ...targets, productionEnv: { NEXT_PUBLIC_SUPABASE_URL: 'https://other.supabase.co' } }),
  }));
  assert.deepEqual(h.calls, ['check main', 'vercel pull --yes --environment=production']);
});

test('production release builds, migrates, then publishes with isolated credentials', async () => {
  const h = harness();
  await releaseProduction(env, h.dependencies);
  assert.deepEqual(h.calls, [
    'check main', 'vercel pull --yes --environment=production', 'vercel build --prod --token',
    'check main', `supabase link --project-ref ${env.SUPABASE_PROJECT_ID}`,
    'supabase db push --linked', 'supabase db push --linked', 'supabase migration list --linked',
    'check main', 'vercel deploy --prebuilt --prod',
  ]);
});

test('build, migration, or history failure prevents production publication', async () => {
  for (const failure of ['vercel build --prod --token', 'supabase db push --linked', 'supabase migration list --linked']) {
    const h = harness(failure);
    await assert.rejects(releaseProduction(env, h.dependencies), /simulated command failure/);
    assert.equal(h.calls.some(call => call.startsWith('vercel deploy')), false);
    if (failure.startsWith('vercel')) assert.equal(h.calls.some(call => call.startsWith('supabase')), false);
  }
});

test('an actual push failure after successful dry-run cannot deploy', async () => {
  const h = harness();
  await assert.rejects(releaseProduction(env, { ...h.dependencies,
    run(command: string, args: string[], childEnv: Record<string, string | undefined>) {
      h.dependencies.run(command, args, childEnv);
      if (command === 'supabase' && args.includes('push') && args.includes('--yes')) throw new Error('push failed');
    },
  }), /push failed/);
  assert.equal(h.calls.some(call => call.startsWith('vercel deploy')), false);
});

test('superseded commits stop before SQL and before publication', async () => {
  for (const staleAt of [1, 2, 3]) {
    const h = harness('', staleAt);
    await assert.rejects(releaseProduction(env, h.dependencies), /superseded commit/);
    assert.equal(h.calls.some(call => call.startsWith('vercel deploy')), false);
    if (staleAt < 3) assert.equal(h.calls.some(call => call.startsWith('supabase')), false);
  }
});

test('retry after deployment failure uses the same history-aware migration path', async () => {
  const h = harness('vercel deploy --prebuilt --prod');
  await assert.rejects(releaseProduction(env, h.dependencies));
  const retry = harness();
  await releaseProduction(env, retry.dependencies);
  assert.deepEqual(retry.calls, h.calls);
});

test('release wiring keeps PRs secretless and serializes production behind regression gate', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(workflow, /needs: \[required\]/);
  assert.match(workflow, /if: github.ref == 'refs\/heads\/main' && github.event_name != 'pull_request'/);
  assert.match(workflow, /group: meinhotel-production-release\n\s+cancel-in-progress: false/);
  assert.match(workflow, /cancel-in-progress: \$\{\{ github.event_name == 'pull_request' \}\}/);
  const [checks, production] = workflow.split('\n  production:');
  assert.equal(checks.includes('secrets.'), false);
  assert.ok(production.includes('node --import tsx scripts/run-production-release.ts'));
  assert.equal(JSON.parse(readFileSync('vercel.json', 'utf8')).git.deploymentEnabled.main, false);
});

test('canonical ledger migration version matches existing production history without duplicating SQL', () => {
  assert.equal(existsSync('supabase/migrations/20260905160000_pos_settlement_ledger_trusted_writer.sql'), false);
  assert.ok(existsSync('supabase/migrations/20260905191951_pos_settlement_ledger_trusted_writer.sql'));
});
