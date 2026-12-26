import { describe, expect, it } from 'vitest';
import { packResults } from '../scripts/pack-result.mjs';

const packages = ['core', 'cli'].map((name) => ({
  name: `@agent-tape/${name}`,
  version: '0.2.0',
  filename: `agent-tape-${name}-0.2.0.tgz`,
  files: [{ path: 'dist/index.js' }],
}));

describe('workspace npm pack results', () => {
  it('accepts npm 10/11 arrays and npm 12 package-keyed objects', () => {
    expect(packResults(JSON.stringify(packages))).toEqual(packages);
    const keyed = Object.fromEntries(packages.map((entry) => [entry.name, entry]));
    expect(packResults(JSON.stringify(keyed))).toEqual(packages);
  });

  it.each([
    null,
    {},
    [packages[0]],
    [packages[0], packages[0]],
    [packages[0], { ...packages[1], name: '@unexpected/package' }],
    [{ ...packages[0], filename: '../outside.tgz' }, packages[1]],
    [{ ...packages[0], files: null }, packages[1]],
  ])('rejects incomplete or malformed results: %j', (result) => {
    expect(() => packResults(JSON.stringify(result))).toThrow();
  });
});
