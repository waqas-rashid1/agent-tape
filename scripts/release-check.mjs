import { readFile } from 'node:fs/promises';
const root = JSON.parse(await readFile('package.json', 'utf8'));
const core = JSON.parse(await readFile('packages/core/package.json', 'utf8'));
const cli = JSON.parse(await readFile('packages/cli/package.json', 'utf8'));
for (const manifest of [core, cli]) {
  if (manifest.version !== root.version) throw new Error('All package versions must match');
  for (const field of [
    'description',
    'license',
    'repository',
    'homepage',
    'bugs',
    'engines',
    'publishConfig',
  ])
    if (!manifest[field]) throw new Error(`${manifest.name} missing ${field}`);
  if (manifest.publishConfig.access !== 'public') throw new Error('Packages must be public');
  if (manifest.repository.url !== 'https://github.com/waqas-rashid1/agent-tape.git')
    throw new Error('Repository must match trusted publisher');
}
if (cli.dependencies['@agent-tape/core'] !== core.version)
  throw new Error('CLI must pin matching core version');
if (process.env.RELEASE_VERSION && root.version !== process.env.RELEASE_VERSION)
  throw new Error(
    `Requested release ${process.env.RELEASE_VERSION} does not match package version ${root.version}`,
  );
console.log(`Release metadata consistent: v${root.version}`);
