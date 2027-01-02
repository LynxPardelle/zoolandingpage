import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The release workflow verifies the protected ref and exports DEPLOY_ENV before packaging.
// Validation jobs with no explicit target exercise the more restrictive production build.
export function releaseConfiguration({ DEPLOY_ENV: stage, GITHUB_REF: ref }) {
  if (stage === 'test') {
    if (ref && ref !== 'refs/heads/test') throw new Error('A testing release requires the test branch.');
    return 'production,testing';
  }
  if (stage && stage !== 'production') throw new Error('Unsupported SSR deployment environment.');
  return 'production';
}

export function verifyPreviewBoundary(root, testing) {
  const markers = ['qa-test.zooberiahsystems.com', '/api/landing', 'app-qa-launcher', 'app-qa-pointer',
    'pinHeight', 'qa=send', '#qa-map', 'qa-map:layout', 'qa-map:connect', 'qa-map:locate'];
  for (const folder of ['browser', 'server']) {
    const required = folder === 'server' ? [...markers, "frame-ancestors 'self' "] : markers;
    const found = new Set();
    const dir = resolve(root, folder);
    for (const name of readdirSync(dir, { recursive: true })) {
      if (!/\.m?js$/.test(name)) continue;
      const source = readFileSync(resolve(dir, name), 'utf8');
      if (source.includes('127.0.0.1:4330/report')) throw new Error('Local review URL in SSR release.');
      for (const marker of required) if (source.includes(marker)) found.add(marker);
    }
    if (found.size !== (testing ? required.length : 0)) {
      throw new Error('Unexpected QA integration in ' + folder + ' bundle.');
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const configuration = releaseConfiguration(process.env);
  const child = spawnSync(process.execPath, [
    'node_modules/@angular/cli/bin/ng.js', 'build', '--configuration', configuration,
  ], { stdio: 'inherit' });
  if (child.error) throw child.error;
  if (child.status !== 0) process.exit(child.status ?? 1);
  verifyPreviewBoundary('dist/zoolandingpage', configuration === 'production,testing');
}
