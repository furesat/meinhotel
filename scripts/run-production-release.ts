import { releaseProduction } from './release-production';

releaseProduction(process.env).catch(error => {
  console.error(error instanceof Error ? error.message : 'Production release failed.');
  process.exitCode = 1;
});
