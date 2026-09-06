import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

const required = ['SUPABASE_PROJECT_ID', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD',
  'VERCEL_ORG_ID', 'VERCEL_PROJECT_ID', 'VERCEL_TOKEN', 'GITHUB_TOKEN', 'GITHUB_SHA'] as const;

type Environment = Record<string, string | undefined>;
type ReleaseEnvironment = Environment & Record<(typeof required)[number], string>;
type Targets = { project: { orgId: string; projectId: string }; productionEnv: Environment };
type Dependencies = {
  run?: (command: string, args: string[], env: Environment) => void;
  checkMain?: (env: ReleaseEnvironment) => Promise<void>;
  readTargets?: () => Targets;
};

export function validateRelease(env: Environment): asserts env is ReleaseEnvironment {
  if (env.GITHUB_REPOSITORY !== 'furesat/meinhotel' || env.GITHUB_REF !== 'refs/heads/main'
      || !['push', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME ?? '')) {
    throw new Error('Production release requires a trusted main push or main workflow dispatch.');
  }
  const missing = required.filter(key => !env[key]?.trim());
  if (missing.length) throw new Error(`Missing production configuration: ${missing.join(', ')}`);
  if (!/^[a-z]{20}$/.test(env.SUPABASE_PROJECT_ID ?? '') || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '')) {
    throw new Error('Invalid production project reference or commit SHA.');
  }
}

export function verifyTarget(env: Environment, project: Targets["project"], productionEnv: Targets["productionEnv"]) {
  if (project.orgId !== env.VERCEL_ORG_ID || project.projectId !== env.VERCEL_PROJECT_ID
      || productionEnv.NEXT_PUBLIC_SUPABASE_URL !== `https://${env.SUPABASE_PROJECT_ID}.supabase.co`) {
    throw new Error('Vercel production target does not match the configured Supabase project.');
  }
}

async function assertCurrentMain(env: ReleaseEnvironment) {
  const response = await fetch('https://api.github.com/repos/furesat/meinhotel/git/ref/heads/main', {
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error('Could not verify current main; release stopped.');
  if ((await response.json()).object?.sha !== env.GITHUB_SHA) {
    throw new Error('A newer main commit exists; release stopped. Run CI on current main.');
  }
}

function runCommand(command: string, args: string[], env: Environment) {
  const result = spawnSync(command, args, { env: { ...env, NODE_ENV: 'production' }, stdio: 'inherit', timeout: 15 * 60 * 1000 });
  // Never include argv in errors: Vercel authenticates with a token argument.
  if (result.error || result.status !== 0) throw new Error(`${command} failed; release stopped.`);
}

export async function releaseProduction(env: Environment, {
  run = runCommand,
  checkMain = assertCurrentMain,
  readTargets = () => ({
    project: JSON.parse(readFileSync('.vercel/project.json', 'utf8')),
    productionEnv: parseEnv(readFileSync('.vercel/.env.production.local', 'utf8')),
  }),
}: Dependencies = {}) {
  validateRelease(env);
  await checkMain(env);
  const childEnv = { ...env };
  for (const key of ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD', 'VERCEL_TOKEN', 'GITHUB_TOKEN']) {
    delete childEnv[key];
  }
  const vercel = (args: string[]) => run('vercel', [...args, '--token', env.VERCEL_TOKEN], childEnv);
  vercel(['pull', '--yes', '--environment=production']);
  const { project, productionEnv } = readTargets();
  verifyTarget(env, project, productionEnv);
  // Build before changing production SQL. Database credentials never reach the build.
  vercel(['build', '--prod']);
  await checkMain(env);
  const dbEnv = { ...childEnv, SUPABASE_ACCESS_TOKEN: env.SUPABASE_ACCESS_TOKEN,
    SUPABASE_DB_PASSWORD: env.SUPABASE_DB_PASSWORD };
  run('supabase', ['link', '--project-ref', env.SUPABASE_PROJECT_ID], dbEnv);
  // Strict history reconciliation: no repair, include-all, reset, seed or ignored errors.
  run('supabase', ['db', 'push', '--linked', '--dry-run'], dbEnv);
  run('supabase', ['db', 'push', '--linked', '--yes'], dbEnv);
  run('supabase', ['migration', 'list', '--linked'], dbEnv);
  await checkMain(env);
  vercel(['deploy', '--prebuilt', '--prod', '--yes', '--archive=tgz',
    '--meta', `githubCommitSha=${env.GITHUB_SHA}`]);
}
