import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { open, link, unlink, mkdir, lstat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import * as zlib from 'node:zlib';
import {
  canonical,
  exactKeys,
  validateCall,
  validateHeader,
  validateResult,
  MAX_CALLS,
  MAX_TAPE_BYTES,
  type Json,
  type Header,
  type Call,
  type Result,
  type Tape,
} from './index.js';

export type TapeRecord = Header | Call | Result;
export interface TapeIOOptions {
  /** Parent directory for private replay snapshots; callers own its lifecycle. */
  temporaryDirectory?: string;
  /** Decoded byte limit, including sidecar payloads. Default 512 MiB. */
  maxBytes?: number;
  /** Single JSONL record limit. Default 64 MiB. */
  maxLineBytes?: number;
  chain?: boolean;
  /** Externalize large input/outcome objects into <tape>.blobs/<sha256>.json. */
  deduplicate?: boolean;
  blobThreshold?: number;
}
const sha = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
const zero = '0'.repeat(64);
function limit(value: number | undefined, fallback: number): number {
  const n = value ?? fallback;
  if (!Number.isSafeInteger(n) || n < 1)
    throw new Error('Tape limits must be positive safe integers');
  return n;
}
/** Incremental wire validator. Records are provisional until finish() validates the trailer. */
class Decoder {
  private body = createHash('sha256');
  private previous = zero;
  header?: Header;
  count = 0;
  private result = false;
  private sealed = false;
  accept(line: string): TapeRecord | null {
    if (this.sealed) throw new Error('Data after tape seal');
    const value = JSON.parse(line);
    if (value?.type === 'seal') {
      exactKeys(value, [
        'type',
        'algorithm',
        'digest',
        ...(this.header?.integrity ? ['rootHash'] : []),
      ]);
      if (!this.result || value.algorithm !== 'sha256' || value.digest !== this.body.digest('hex'))
        throw new Error('Tape seal mismatch');
      if (this.header?.integrity && value.rootHash !== this.previous)
        throw new Error('Tape chain root mismatch');
      this.sealed = true;
      return null;
    }
    if (this.result) throw new Error('Expected tape seal after result');
    const chained = this.header?.integrity || (!this.header && value?.integrity === 'chain-sha256');
    if (chained) {
      if (value.prevHash !== this.previous) throw new Error('Tape prevHash chain mismatch');
      delete value.prevHash;
    }
    this.previous = sha(line + '\n');
    this.body.update(line + '\n');
    if (!this.header) {
      validateHeader(value);
      this.header = value;
    } else if (value.type === 'call') {
      if (this.count >= MAX_CALLS) throw new Error('Maximum recorded call count exceeded');
      // Payload references are resolved and validated by iterateTape, not trusted here.
      if (!this.header.storage) validateCall(value, this.count, this.header.structuralVersion ?? 1);
      this.count++;
    } else {
      validateResult(value);
      this.result = true;
    }
    return value;
  }
  finish() {
    if (!this.sealed) throw new Error('Truncated tape: missing seal');
  }
}
function* encode(records: Iterable<TapeRecord>, chain = false): Generator<string> {
  let previous = zero;
  const body = createHash('sha256');
  for (const record of records) {
    const line = canonical(chain ? { ...record, prevHash: previous } : record) + '\n';
    previous = sha(line);
    body.update(line);
    yield line;
  }
  yield (
    canonical({
      type: 'seal',
      algorithm: 'sha256',
      digest: body.digest('hex'),
      ...(chain ? { rootHash: previous } : {}),
    }) + '\n'
  );
}
export function sealTape(tape: Tape): string {
  exactKeys(tape, ['header', 'calls', 'result']);
  validateHeader(tape.header);
  tape.calls.forEach((call, i) => validateCall(call, i, tape.header.structuralVersion ?? 1));
  if (tape.calls.length > MAX_CALLS) throw new Error('Maximum recorded call count exceeded');
  validateResult(tape.result);
  if (tape.header.storage) throw new Error('Sidecar tapes require writeTape');
  const text = [...encode([tape.header, ...tape.calls, tape.result], !!tape.header.integrity)].join(
    '',
  );
  if (Buffer.byteLength(text) > MAX_TAPE_BYTES) throw new Error('Tape exceeds 64 MiB size limit');
  return text;
}
export function parseTape(text: string): Tape {
  if (Buffer.byteLength(text) > MAX_TAPE_BYTES) throw new Error('Tape exceeds 64 MiB size limit');
  if (!text.endsWith('\n')) throw new Error('Truncated tape: missing terminal newline');
  const decoder = new Decoder();
  const records: TapeRecord[] = [];
  for (const line of text.slice(0, -1).split('\n')) {
    let record: TapeRecord | null;
    try {
      record = decoder.accept(line);
    } catch (error) {
      throw new Error('Invalid sealed tape: ' + String(error));
    }
    if (decoder.header?.storage) throw new Error('Sidecar tapes require readTape(path)');
    if (record) records.push(record);
  }
  decoder.finish();
  return {
    header: records[0] as Header,
    calls: records.slice(1, -1) as Call[],
    result: records.at(-1) as Result,
  };
}
async function* lines(
  path: string,
  options: TapeIOOptions,
  recover = false,
): AsyncGenerator<string> {
  const maxBytes = limit(options.maxBytes, 512 * 1024 * 1024);
  const maxLine = limit(options.maxLineBytes, MAX_TAPE_BYTES);
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0),
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('Tape must be a regular file');
    if (stat.size > maxBytes)
      throw new Error(`Tape exceeds byte limit (${maxBytes / 1024 / 1024} MiB)`);
    let total = 0,
      length = 0;
    let chunks: Buffer[] = [];
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
    for (;;) {
      const buffer = Buffer.alloc(64 * 1024);
      const { bytesRead } = await handle.read(buffer);
      if (!bytesRead) break;
      total += bytesRead;
      if (total > maxBytes)
        throw new Error(`Tape exceeds byte limit (${maxBytes / 1024 / 1024} MiB)`);
      let start = 0;
      for (let end = 0; end < bytesRead; end++) {
        if (buffer[end] !== 10) continue;
        const part = buffer.subarray(start, end);
        length += part.length;
        if (length > maxLine) throw new Error('Tape line exceeds byte limit');
        chunks.push(part);
        yield decoder.decode(Buffer.concat(chunks, length));
        chunks = [];
        length = 0;
        start = end + 1;
      }
      if (start < bytesRead) {
        const part = buffer.subarray(start, bytesRead);
        length += part.length;
        if (length > maxLine) throw new Error('Tape line exceeds byte limit');
        chunks.push(part);
      }
    }
    if (length && !recover) throw new Error('Truncated tape: missing terminal newline');
  } finally {
    await handle.close();
  }
}
async function blobDirectory(path: string, create = false): Promise<string> {
  const directory = path + '.blobs';
  if (create)
    await mkdir(directory, { mode: 0o700 }).catch((e) => {
      if (e.code !== 'EEXIST') throw e;
    });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error('Blob directory must be a real directory');
  return directory;
}
async function resolveBlob(path: string, digest: unknown, maxBytes: number): Promise<unknown> {
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))
    throw new Error('Invalid blob reference');
  const directory = await blobDirectory(path);
  const handle = await open(
    join(directory, digest + '.json'),
    constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0),
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxBytes) throw new Error('Invalid or oversized blob');
    const chunks: Buffer[] = [];
    let length = 0;
    for (;;) {
      const chunk = Buffer.alloc(64 * 1024);
      const { bytesRead } = await handle.read(chunk);
      if (!bytesRead) break;
      length += bytesRead;
      if (length > maxBytes) throw new Error('Blob exceeds byte limit');
      chunks.push(chunk.subarray(0, bytesRead));
    }
    const bytes = Buffer.concat(chunks);
    if (sha(bytes) !== digest) throw new Error('Blob digest mismatch');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } finally {
    await handle.close();
  }
}
/** Bounded by largest event, not file size. Consume to completion before trusting any output. */
export async function* iterateTape(
  path: string,
  options: TapeIOOptions = {},
): AsyncGenerator<TapeRecord> {
  const decoder = new Decoder();
  let lineNumber = 0,
    expanded = 0;
  const maxBytes = limit(options.maxBytes, 512 * 1024 * 1024);
  try {
    for await (const line of lines(path, options)) {
      lineNumber++;
      const record = decoder.accept(line);
      if (record?.type === 'call' && decoder.header?.storage) {
        const wire = record as unknown as Record<string, unknown>;
        const maxLine = limit(options.maxLineBytes, MAX_TAPE_BYTES);
        let hydratedBytes = Buffer.byteLength(line);
        async function hydrate(digest: unknown): Promise<unknown> {
          const value = await resolveBlob(path, digest, maxLine - hydratedBytes);
          hydratedBytes += Buffer.byteLength(canonical(value));
          if (hydratedBytes > maxLine) throw new Error('Expanded tape line exceeds byte limit');
          return value;
        }
        for (const key of ['input', 'outcome']) {
          const ref = key + 'Ref';
          const partsKey = key + 'Parts';
          if (Object.hasOwn(wire, ref) && Object.hasOwn(wire, partsKey))
            throw new Error('Ambiguous payload references');
          if (Object.hasOwn(wire, ref)) {
            if (Object.hasOwn(wire, key))
              throw new Error('Ambiguous inline and referenced payload');
            wire[key] = await hydrate(wire[ref]);
            delete wire[ref];
          }
          if (Object.hasOwn(wire, partsKey)) {
            const parts = wire[partsKey];
            if (!Array.isArray(parts) || parts.length > MAX_CALLS)
              throw new Error('Invalid payload parts');
            const used = new Set<string>();
            for (const part of parts) {
              exactKeys(part, ['path', 'digest']);
              if (
                !Array.isArray(part.path) ||
                part.path.length > 100 ||
                !part.path.every((key: unknown) => typeof key === 'string')
              )
                throw new Error('Invalid payload path');
              const identity = canonical(part.path);
              if (used.has(identity)) throw new Error('Duplicate payload path');
              used.add(identity);
              const value = await hydrate(part.digest);
              if (typeof value !== 'string') throw new Error('Payload part must contain a string');
              if (!part.path.length) {
                if (wire[key] !== null) throw new Error('Invalid root payload placeholder');
                wire[key] = value;
              } else {
                let target = wire[key] as Record<string, unknown>;
                for (const segment of part.path.slice(0, -1)) {
                  if (!target || typeof target !== 'object' || !Object.hasOwn(target, segment))
                    throw new Error('Invalid payload path');
                  target = target[segment] as Record<string, unknown>;
                }
                const leaf = part.path.at(-1);
                if (
                  !target ||
                  typeof target !== 'object' ||
                  !Object.hasOwn(target, leaf) ||
                  target[leaf] !== null
                )
                  throw new Error('Invalid payload placeholder');
                Object.defineProperty(target, leaf, {
                  value,
                  enumerable: true,
                  writable: true,
                  configurable: true,
                });
              }
            }
            delete wire[partsKey];
          }
        }
        validateCall(record, decoder.count - 1, decoder.header.structuralVersion ?? 1);
      }
      if (record) {
        expanded += Buffer.byteLength(canonical(record)) + 1;
        if (expanded > maxBytes) throw new Error('Expanded tape exceeds byte limit');
        yield record;
      }
    }
    decoder.finish();
  } catch (e) {
    throw new Error(`${path}:${lineNumber || 1}: ${e instanceof Error ? e.message : String(e)}`);
  }
}
export async function readTape(path: string, options: TapeIOOptions = {}): Promise<Tape> {
  const calls: Call[] = [];
  let header!: Header, result!: Result;
  for await (const record of iterateTape(path, {
    ...options,
    maxBytes: options.maxBytes ?? MAX_TAPE_BYTES,
  })) {
    if (record.type === 'header') header = record;
    else if (record.type === 'call') calls.push(record);
    else result = record;
  }
  return { header, calls, result };
}
export async function verifyTapeFile(path: string, options: TapeIOOptions = {}) {
  let calls = 0,
    header!: Header;
  for await (const record of iterateTape(path, options)) {
    if (record.type === 'header') header = record;
    if (record.type === 'call') calls++;
  }
  return {
    valid: true,
    calls,
    integrity: header.integrity ?? 'sha256-seal',
    scrubbed: header.scrubbed ?? false,
    incomplete: header.incomplete ?? false,
  };
}
/** Stream records into a private temporary file; publish only after schema validation + fsync. */
export async function writeTapeRecords(
  path: string,
  records: AsyncIterable<TapeRecord> | Iterable<TapeRecord>,
  options: TapeIOOptions = {},
): Promise<void> {
  if (!path.endsWith('.tape.jsonl')) throw new Error('Tape path must end in .tape.jsonl');
  const temporary = join(dirname(path), `.agenttape-${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx', 0o600);
  let header: Header | undefined,
    count = 0,
    ended = false,
    previous = zero,
    bytes = 0,
    expanded = 0;
  const maxBytes = limit(options.maxBytes, 512 * 1024 * 1024),
    maxLine = limit(options.maxLineBytes, MAX_TAPE_BYTES);
  const threshold = limit(options.blobThreshold, 4096);
  const body = createHash('sha256');
  const writtenBlobs = new Set<string>(); // Bounded recent-payload cache, independent of tape length.
  async function write(text: string) {
    bytes += Buffer.byteLength(text);
    if (bytes > maxBytes)
      throw new Error(`Tape exceeds byte limit (${maxBytes / 1024 / 1024} MiB)`);
    // writeFile advances the file position and handles partial writes.
    await handle.writeFile(text, 'utf8');
  }
  try {
    for await (const item of records) {
      if (ended) throw new Error('Unexpected record after result');
      let record: TapeRecord = item;
      if (!header) {
        header = { ...item } as Header;
        delete header.storage;
        if (options.chain) header.integrity = 'chain-sha256';
        if (options.deduplicate) header.storage = 'sidecar-v1';
        validateHeader(header);
        record = header;
      } else if (item.type === 'call') {
        if (count >= MAX_CALLS) throw new Error('Maximum recorded call count exceeded');
        validateCall(item, count++, header.structuralVersion ?? 1);
      } else {
        validateResult(item as Result);
        ended = true;
      }
      const encoded = canonical(record);
      const size = Buffer.byteLength(encoded);
      expanded += size + 1;
      if (size > maxLine || expanded > maxBytes)
        throw new Error('Expanded tape or line exceeds byte limit');
      let wire = { ...record } as Record<string, unknown>;
      if (options.deduplicate && item.type === 'call') {
        async function store(payload: string): Promise<string> {
          const digest = sha(payload);
          if (writtenBlobs.has(digest)) return digest;
          const directory = await blobDirectory(path, true),
            destination = join(directory, digest + '.json');
          const temp = join(directory, randomUUID() + '.tmp');
          const blob = await open(temp, 'wx', 0o600);
          try {
            await blob.writeFile(payload);
            await blob.sync();
            await blob.close();
            await link(temp, destination).catch(async (e) => {
              if (e.code !== 'EEXIST') throw e;
              await resolveBlob(path, digest, maxLine);
            });
          } finally {
            await blob.close();
            await unlink(temp);
          }
          writtenBlobs.add(digest);
          if (writtenBlobs.size > 1024) writtenBlobs.delete(writtenBlobs.values().next().value!);
          return digest;
        }
        for (const key of ['input', 'outcome'] as const) {
          const parts: { path: string[]; digest: string }[] = [];
          async function externalize(value: Json, location: string[] = []): Promise<Json> {
            if (typeof value === 'string' && Buffer.byteLength(value) >= threshold) {
              parts.push({ path: location, digest: await store(canonical(value)) });
              return null;
            }
            if (Array.isArray(value)) {
              const result: Json[] = [];
              for (let i = 0; i < value.length; i++)
                result.push(await externalize(value[i]!, [...location, String(i)]));
              return result;
            }
            if (value && typeof value === 'object') {
              const entries: [string, Json][] = [];
              for (const [key, child] of Object.entries(value))
                entries.push([key, await externalize(child, [...location, key])]);
              return Object.fromEntries(entries);
            }
            return value;
          }
          const transformed = await externalize(item[key] as unknown as Json);
          if (parts.length) {
            wire[key] = transformed;
            wire[key + 'Parts'] = parts;
          } else {
            const payload = canonical(item[key]);
            if (Buffer.byteLength(payload) >= threshold) {
              delete wire[key];
              wire[key + 'Ref'] = await store(payload);
            }
          }
        }
      }
      if (header.integrity) wire = { ...wire, prevHash: previous };
      const line = canonical(wire) + '\n';
      previous = sha(line);
      body.update(line);
      await write(line);
    }
    if (!header || !ended) throw new Error('Missing header or result');
    await write(
      canonical({
        type: 'seal',
        algorithm: 'sha256',
        digest: body.digest('hex'),
        ...(header.integrity ? { rootHash: previous } : {}),
      }) + '\n',
    );
    await handle.sync();
    await handle.close();
    await link(temporary, path);
  } finally {
    await handle.close();
    await unlink(temporary);
  }
}
export async function writeTape(
  path: string,
  tape: Tape,
  options: TapeIOOptions = {},
): Promise<void> {
  exactKeys(tape, ['header', 'calls', 'result']);
  await writeTapeRecords(
    path,
    (function* () {
      yield tape.header;
      yield* tape.calls;
      yield tape.result;
    })(),
    options,
  );
}
async function transformArchive(
  source: string,
  target: string,
  decompress: boolean,
  maxBytes: number,
): Promise<void> {
  const factory = decompress ? zlib.createZstdDecompress : zlib.createZstdCompress;
  if (!factory) throw new Error('zstd requires Node.js 22.15+ or 24');
  if (!(await lstat(source)).isFile()) throw new Error('Archive input must be a regular file');
  const temp = join(dirname(target), `.agenttape-${randomUUID()}.tmp`);
  try {
    await pipeline(
      createReadStream(source),
      factory(),
      async function* (chunks) {
        let bytes = 0;
        for await (const chunk of chunks) {
          bytes += chunk.length;
          if (bytes > maxBytes) throw new Error('Archive exceeds byte limit');
          yield chunk;
        }
      },
      createWriteStream(temp, { flags: 'wx', mode: 0o600 }),
    );
    if (decompress) await verifyTapeFile(temp, { maxBytes });
    // Windows FlushFileBuffers requires a handle opened for writing.
    const file = await open(temp, 'r+');
    try {
      await file.sync();
    } finally {
      await file.close();
    }
    await link(temp, target);
  } finally {
    await unlink(temp).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
  }
}
export async function archiveTape(source: string, target: string): Promise<void> {
  await verifyTapeFile(source);
  // Sidecars must be expanded first so the archive is portable.
  const expanded = target + '.' + randomUUID() + '.tape.jsonl';
  try {
    await writeTapeRecords(expanded, iterateTape(source));
    await transformArchive(expanded, target, false, 512 * 1024 * 1024);
  } finally {
    await unlink(expanded).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
    });
  }
}
export async function restoreArchive(
  source: string,
  target: string,
  maxBytes = 512 * 1024 * 1024,
): Promise<void> {
  if (!target.endsWith('.tape.jsonl')) throw new Error('Tape path must end in .tape.jsonl');
  await transformArchive(source, target, true, limit(maxBytes, 512 * 1024 * 1024));
}
/** Compare without retaining tapes. Both iterators are drained so a bad trailing seal cannot be hidden by an early difference. */
export async function traceDiffFiles(
  leftPath: string,
  rightPath: string,
  options: TapeIOOptions = {},
): Promise<import('./index.js').Divergence | null> {
  const left = iterateTape(leftPath, options),
    right = iterateTape(rightPath, options);
  const route: string[] = [];
  let agentName: string | undefined;
  let difference: import('./index.js').Divergence | null = null,
    index = -1;
  try {
    for (;;) {
      const [a, b] = await Promise.all([left.next(), right.next()]);
      if (a.done && b.done) break;
      if (!difference) {
        if (a.value?.type === 'header') agentName = a.value.agentName;
        if (a.value?.type === 'call') {
          route.push(a.value.name);
          if (route.length > 3) route.shift();
        }
        const x = a.value,
          y = b.value;
        if (x?.type === 'call' && y?.type === 'call') {
          for (const field of ['kind', 'name', 'input', 'outcome'] as const) {
            if (canonical(x[field]) !== canonical(y[field])) {
              difference = {
                route: [...route],
                ...(agentName ? { agentName } : {}),
                step: index,
                field,
                callName: x.name,
                kind: x.kind,
                left: x[field] as import('./index.js').Json,
                right: y[field] as import('./index.js').Json,
              };
              break;
            }
          }
        } else if (canonical(x ?? null) !== canonical(y ?? null)) {
          const call = x?.type === 'call' ? x : y?.type === 'call' ? y : null;
          difference = {
            route: call && x?.type !== 'call' ? [...route, call.name].slice(-3) : [...route],
            ...(agentName ? { agentName } : {}),
            step: index,
            field: index === -1 ? 'header' : call ? 'call' : 'result',
            ...(call ? { callName: call.name, kind: call.kind } : {}),
            left: (x ?? null) as unknown as import('./index.js').Json,
            right: (y ?? null) as unknown as import('./index.js').Json,
          };
        }
      }
      index++;
    }
  } finally {
    await Promise.all([left.return(undefined), right.return(undefined)]);
  }
  return difference;
}

/** Internal bounded journal reader; recovery may discard only an unterminated final record. */
export const journalLines = lines;
