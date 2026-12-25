import { fork } from 'node:child_process';
import { resolve } from 'node:path';
import type { Mode, Profile, Tape, Run, Outcome } from '@agent-tape/core';

interface Request {
  module: string;
  mode: Mode;
  profile: Profile;
  agentName?: string;
  tape?: Tape;
  overrides?: Record<number, Outcome>;
}
interface Response {
  ok: boolean;
  error?: string;
  tape?: Tape;
  run?: Run;
}
/** A fresh process per orchestration. This isolates module state, not permissions or the filesystem. */
export function execute(request: Request, timeoutMs: number): Promise<Response> {
  return new Promise((resolveResult, reject) => {
    const child = fork(new URL('./worker.js', import.meta.url), [], {
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      execArgv: [],
    });
    let settled = false;
    let bytes = 0;
    let response: Response | undefined;
    const timer = setTimeout(
      () => finish(new Error(`Agent run exceeded ${timeoutMs}ms timeout`)),
      timeoutMs,
    );
    function finish(error?: Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!child.killed) child.kill('SIGKILL');
      if (error) reject(error);
      else if (response) resolveResult(response);
      else reject(new Error('Agent worker exited without a result'));
    }
    for (const stream of [child.stdout, child.stderr])
      stream!.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > 1024 * 1024) {
          finish(new Error('Agent logs exceeded 1 MiB limit'));
          return;
        }
        process.stderr.write(chunk);
      });
    child.once('error', finish);
    child.once('message', (message: Response) => {
      response = message;
    });
    child.once('exit', (code, signal) =>
      finish(code === 0 ? undefined : new Error(`Agent worker terminated (${signal ?? code})`)),
    );
    child.send({ ...request, module: resolve(request.module) }, (error) => {
      if (error) finish(error);
    });
  });
}
