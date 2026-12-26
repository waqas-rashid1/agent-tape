/** npm 10/11 return an array; npm 12 keys workspace results by package name. */
export function packResults(text) {
  const result = JSON.parse(text);
  const entries = Array.isArray(result)
    ? result
    : result && typeof result === 'object'
      ? Object.values(result)
      : [];
  const expected = new Set(['@agent-tape/core', '@agent-tape/cli']);
  if (entries.length !== expected.size) throw new Error('Expected exactly two packed packages');
  for (const entry of entries) {
    if (
      !entry ||
      !expected.delete(entry.name) ||
      typeof entry.version !== 'string' ||
      typeof entry.filename !== 'string' ||
      !/^agent-tape-(?:core|cli)-[\w.-]+\.tgz$/.test(entry.filename) ||
      !Array.isArray(entry.files)
    )
      throw new Error('Invalid npm pack result');
  }
  return entries;
}
