import { posix, win32 } from 'node:path';
import { canonical, type Json } from './index.js';
/** Explicit lossless JSON envelope. Shell implementations should return stdout/stderr/status. */
export function encodeBinary(bytes: Uint8Array): {
  encoding: 'base64';
  data: string;
  byteLength: number;
} {
  return {
    encoding: 'base64',
    data: Buffer.from(bytes).toString('base64'),
    byteLength: bytes.byteLength,
  };
}
export function decodeBinary(value: {
  encoding: 'base64';
  data: string;
  byteLength: number;
}): Buffer {
  if (value.encoding !== 'base64' || typeof value.data !== 'string')
    throw new Error('Invalid binary envelope');
  const bytes = Buffer.from(value.data, 'base64');
  if (bytes.length !== value.byteLength || bytes.toString('base64') !== value.data)
    throw new Error('Invalid base64 or byte length');
  return bytes;
}
/** Normalize only when explicitly requested; do not reinterpret Windows paths on POSIX. */
export function boundaryPath(path: string, cwd: string, platform: 'win32' | 'posix'): string {
  const paths = platform === 'win32' ? win32 : posix;
  if (!paths.isAbsolute(cwd))
    throw new Error('Boundary cwd must be absolute for the chosen platform');
  return paths.resolve(cwd, path);
}
/** Capture completed streams as JSON with per-chunk timing. Replay does not sleep or recreate a transport. */
export async function collectLlmStream<T extends Json>(
  source: AsyncIterable<T>,
  clock: () => number = () => performance.now(),
  maxBytes = 16 * 1024 * 1024,
): Promise<{ chunks: { value: T; elapsedMs: number }[] }> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new Error('Invalid stream byte limit');
  const start = clock();
  let previous = 0,
    bytes = 0;
  const chunks: { value: T; elapsedMs: number }[] = [];
  for await (const value of source) {
    const encoded = canonical(value);
    bytes += Buffer.byteLength(encoded);
    if (bytes > maxBytes || chunks.length >= 100000)
      throw new Error('Collected stream exceeds limit');
    const elapsedMs = clock() - start;
    if (!Number.isFinite(elapsedMs) || elapsedMs < previous)
      throw new Error('Stream clock must be finite and monotonic');
    previous = elapsedMs;
    chunks.push({ value: JSON.parse(encoded), elapsedMs });
  }
  return { chunks };
}
/** MCP protocol errors can be values; opt into throwing while preserving JSON error content. */
export function requireMcpSuccess<T extends Json>(result: T): T {
  canonical(result);
  if (result && typeof result === 'object' && !Array.isArray(result) && result.isError === true) {
    const error = new Error('MCP tool reported isError');
    error.name = 'McpToolError';
    Object.assign(error, { result });
    throw error;
  }
  return result;
}
