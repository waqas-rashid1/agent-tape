import { pathToFileURL } from 'node:url';
import {
  Session,
  FileSession,
  recordFile,
  record,
  type Mode,
  type Profile,
  type Tape,
  type Outcome,
} from '@agent-tape/core';

interface Request {
  module: string;
  mode: Mode;
  profile: Profile;
  agentName?: string;
  tape?: Tape;
  tapePath?: string;
  outputPath?: string;
  ioOptions?: import('@agent-tape/core').TapeIOOptions;
  overrides?: Record<number, Outcome>;
}
process.once('message', async (request: Request) => {
  try {
    const module = await import(pathToFileURL(request.module).href);
    if (typeof module.run !== 'function')
      throw new Error(`${request.module} must export run(session)`);
    if (request.outputPath || request.tapePath) {
      let run;
      if (request.outputPath) {
        run = await recordFile(request.outputPath, module.run, {
          ...request.ioOptions,
          ...(request.agentName ? { agentName: request.agentName } : {}),
        });
      } else {
        if (request.mode !== 'full' && request.mode !== 'partial')
          throw new Error('Disk replay supports full or partial mode');
        const opened = await FileSession.replay(request.tapePath!, {
          ...request.ioOptions,
          mode: request.mode,
          profile: request.profile,
        });
        try {
          run = await opened.session.run(module.run);
        } finally {
          await opened.dispose();
        }
      }
      process.send!(
        {
          ok: true,
          run: {
            ...run,
            violation: run.violation
              ? {
                  name: run.violation.name,
                  message: run.violation.message,
                  callName: run.violation.callName,
                  ...(run.violation.diagnostic ? { diagnostic: run.violation.diagnostic } : {}),
                }
              : null,
          },
        },
        () => process.exit(0),
      );
      return;
    }
    if (request.mode === 'live') {
      const tape = await record(module.run, undefined, request.agentName);
      process.send!({ ok: true, tape }, () => process.exit(0));
      return;
    }
    const session = new Session({
      mode: request.mode,
      profile: request.profile,
      ...(request.tape ? { tape: request.tape } : {}),
      ...(request.overrides ? { overrides: request.overrides } : {}),
    });
    const run = await session.run(module.run);
    process.send!(
      {
        ok: true,
        run: {
          ...run,
          violation: run.violation
            ? {
                name: run.violation.name,
                message: run.violation.message,
                callName: run.violation.callName,
                ...(run.violation.diagnostic ? { diagnostic: run.violation.diagnostic } : {}),
              }
            : null,
        },
      },
      () => process.exit(0),
    );
  } catch (error) {
    process.send!(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      () => process.exit(0),
    );
  }
});
