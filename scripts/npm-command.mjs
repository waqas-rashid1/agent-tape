import { spawnSync } from 'node:child_process';
export function npm(args, options = {}) {
  if (!process.env.npm_execpath)
    throw new Error('Run this script through npm run so the npm CLI path is available');
  const result = spawnSync(process.execPath, [process.env.npm_execpath, ...args], {
    encoding: 'utf8',
    timeout: 120_000,
    ...options,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`npm ${args.join(' ')} failed\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}
