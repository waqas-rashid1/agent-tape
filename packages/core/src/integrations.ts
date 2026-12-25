import { posix } from 'node:path';
import {
  Session,
  canonical,
  decodeBinary,
  encodeBinary,
  requireMcpSuccess,
  type Json,
  type Kind,
  type Outcome,
} from './index.js';
import type { BoundarySession } from './file-session.js';

/** Concurrent independent work is one explicit boundary, with deterministic input/result order. */
export async function parallelCalls<I extends Json, O extends Json>(
  session: BoundarySession,
  kind: Kind,
  name: string,
  tasks: { name: string; input: I; run: (input: I) => O | Promise<O> }[],
  concurrency = 8,
): Promise<Outcome[]> {
  if (
    !Number.isSafeInteger(concurrency) ||
    concurrency < 1 ||
    concurrency > 64 ||
    tasks.length > 10000
  )
    throw new Error('Parallel group limits: concurrency 1–64, at most 10000 tasks');
  // Freeze descriptors before asynchronous work; callback identity is never matching evidence.
  const descriptors = tasks.map((t) => ({
    name: t.name,
    input: JSON.parse(canonical(t.input)) as I,
    run: t.run,
  }));
  for (const task of descriptors) new Session({ mode: 'live' }).wrap(kind, task.name, task.run);
  return (await session.wrap(kind, name, async () => {
    const outcomes: Outcome[] = new Array(descriptors.length);
    let cursor = 0;
    const workers = await Promise.allSettled(
      Array.from({ length: Math.min(concurrency, descriptors.length) }, async () => {
        for (;;) {
          const i = cursor++;
          const task = descriptors[i];
          if (!task) return;
          const child = new Session({ mode: 'live' });
          const run = await child.run(async () => {
            await child.wrap(kind, task.name, task.run)(task.input);
          });
          if (run.violation) throw run.violation;
          outcomes[i] = run.tape.calls[0]!.outcome;
        }
      }),
    );
    const failed = workers.find((w) => w.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
    return outcomes as unknown as Json;
  })({
    tasks: descriptors.map(({ name, input }) => ({ name, input })),
    concurrency,
  })) as unknown as Outcome[];
}

/** Pull-based streaming: each next/end/cancel is a recorded LLM boundary; frozen replay never opens the source. */
export function streamLlm<I extends Json, T extends Json>(
  session: BoundarySession,
  name: string,
  input: I,
  source: (input: I) => AsyncIterable<T>,
  options: {
    maxChunks?: number;
    maxBytes?: number;
    clock?: () => number;
    replayTiming?: boolean;
  } = {},
) {
  const request = JSON.parse(canonical(input)) as I;
  const maxChunks = options.maxChunks ?? 10000,
    maxBytes = options.maxBytes ?? 16 * 1024 * 1024;
  if (
    !Number.isSafeInteger(maxChunks) ||
    maxChunks < 1 ||
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1
  )
    throw new Error('Invalid stream limits');
  const clock = options.clock ?? (() => performance.now());
  return (async function* () {
    let iterator: AsyncIterator<T> | undefined,
      start: number | undefined,
      previous = 0,
      index = 0,
      bytes = 0,
      ended = false;
    const next = session.wrapLlm(name + '.next', async () => {
      if (!iterator) {
        start = clock();
        iterator = source(request)[Symbol.asyncIterator]();
      }
      const chunk = await iterator.next();
      const elapsedMs = clock() - start!;
      if (!Number.isFinite(elapsedMs) || elapsedMs < previous)
        throw new Error('Non-monotonic stream clock');
      return chunk.done
        ? { done: true, value: null, elapsedMs }
        : { done: false, value: chunk.value, elapsedMs };
    });
    const cancel = session.wrapLlm(name + '.return', async () => {
      await iterator?.return?.();
      return null;
    });
    try {
      for (;;) {
        const chunk = await next({ request, index });
        if (chunk.done) {
          ended = true;
          return;
        }
        if (index++ >= maxChunks) throw new Error('Stream chunk limit exceeded');
        bytes += Buffer.byteLength(canonical(chunk.value));
        if (bytes > maxBytes) throw new Error('Stream byte limit exceeded');
        if (options.replayTiming && session.mode === 'full')
          await new Promise((r) =>
            setTimeout(r, Math.min(60000, Math.max(0, chunk.elapsedMs - previous))),
          );
        previous = chunk.elapsedMs;
        yield chunk.value as T;
      }
    } finally {
      if (!ended) await cancel({ request, index });
    }
  })();
}

/** SDK-shaped adapters accept caller-supplied clients. No provider dependency or environment lookup. */
export function openAiChat<Request, Response>(
  session: BoundarySession,
  client: { chat: { completions: { create: (request: Request) => PromiseLike<Response> } } },
  name = 'openai.chat.completions',
) {
  const wrapped = session.wrapLlm(name, async (request: Json) => {
    const value = await client.chat.completions.create(request as Request);
    return JSON.parse(canonical(value)) as Json;
  });
  return (request: Request) => wrapped(request as Json) as Promise<Response>;
}
export function anthropicMessages<Request, Response>(
  session: BoundarySession,
  client: { messages: { create: (request: Request) => PromiseLike<Response> } },
  name = 'anthropic.messages',
) {
  const wrapped = session.wrapLlm(name, async (request: Json) => {
    const value = await client.messages.create(request as Request);
    return JSON.parse(canonical(value)) as Json;
  });
  return (request: Request) => wrapped(request as Json) as Promise<Response>;
}
export function mcpTool(
  session: BoundarySession,
  server: string,
  tool: string,
  call: (request: { name: string; arguments: Json }) => Promise<Json>,
  throwOnError = true,
) {
  const wrapped = session.wrapMcp(
    `mcp.${server}.${tool}`,
    async (input: { server: string; tool: string; arguments: Json; throwOnError: boolean }) => {
      const value = await call({ name: input.tool, arguments: input.arguments });
      return input.throwOnError ? requireMcpSuccess(value) : value;
    },
  );
  return (args: Json) => wrapped({ server, tool, arguments: args, throwOnError });
}

/** Explicit virtual filesystem. No host reads/writes, symlinks, permissions or shell interception. */
export class FileOverlay {
  private files = new Map<string, Buffer>();
  constructor(initial: Record<string, Uint8Array | string> = {}) {
    for (const [path, value] of Object.entries(initial)) this.write(path, value);
  }
  private path(path: string) {
    if (
      !path ||
      path.includes('\\') ||
      path.includes('\0') ||
      path.startsWith('/') ||
      path.split('/').includes('..')
    )
      throw new Error('Overlay paths must be relative POSIX paths without traversal');
    return posix.normalize(path);
  }
  read(path: string): Buffer {
    const value = this.files.get(this.path(path));
    if (!value)
      throw Object.assign(new Error('Overlay file not found: ' + path), { code: 'ENOENT' });
    return Buffer.from(value);
  }
  write(path: string, value: Uint8Array | string) {
    this.files.set(this.path(path), Buffer.from(value));
  }
  remove(path: string) {
    if (!this.files.delete(this.path(path)))
      throw Object.assign(new Error('Overlay file not found: ' + path), { code: 'ENOENT' });
  }
  list() {
    return [...this.files.keys()].sort();
  }
  snapshot() {
    return Object.fromEntries([...this.files].map(([path, value]) => [path, encodeBinary(value)]));
  }
  /** Apply only AFTER the wrapped write matched. Changed writes leave the tape and never modify the overlay. */
  bind(session: BoundarySession, name = 'overlay') {
    const read = session.wrapFs(name + '.read', ({ path }: { path: string }) =>
      encodeBinary(this.read(path)),
    );
    const write = session.wrapFs(
      name + '.write',
      (_input: { path: string; data: ReturnType<typeof encodeBinary> }) => null,
    );
    const remove = session.wrapFs(name + '.remove', ({ path }: { path: string }) => {
      this.read(path);
      return null;
    });
    return {
      read: async (path: string) => decodeBinary(await read({ path: this.path(path) })),
      write: async (path: string, data: Uint8Array | string) => {
        path = this.path(path);
        const bytes = Buffer.from(data);
        await write({ path, data: encodeBinary(bytes) });
        this.write(path, bytes);
      },
      remove: async (path: string) => {
        path = this.path(path);
        await remove({ path });
        this.remove(path);
      },
    };
  }
}
