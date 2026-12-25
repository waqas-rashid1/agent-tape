import { open } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { constants } from 'node:fs';
export async function loadConfig(path = 'agenttape.config.json') {
  const file = resolve(path);
  const handle = await open(
    file,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  let config;
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 16384)
      throw new Error('Config must be a regular file of at most 16 KiB');
    const buffer = Buffer.alloc(16385);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > 16384) throw new Error('Config exceeds 16 KiB');
    config = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytesRead)),
    );
  } finally {
    await handle.close();
  }
  if (
    !config ||
    Array.isArray(config) ||
    typeof config !== 'object' ||
    Object.keys(config).some((k) => !['baseline', 'candidate', 'tape', 'match', 'note'].includes(k))
  )
    throw new Error('Invalid AgentTape configuration fields');
  for (const key of ['baseline', 'candidate', 'tape'])
    if (typeof config[key] !== 'string' || !config[key]) throw new Error('Config requires ' + key);
  if (config.match !== undefined && !['strict', 'structural'].includes(config.match))
    throw new Error('Invalid config match profile');
  return {
    baseline: resolve(dirname(file), config.baseline),
    candidate: resolve(dirname(file), config.candidate),
    tape: resolve(dirname(file), config.tape),
    match: config.match ?? 'strict',
  };
}
