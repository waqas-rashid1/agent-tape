import { record, verify, sealTape, parseTape } from '@agent-tape/core';
import { run as baseline } from './agent.mjs';
import { run as candidate } from './fixed.mjs';
const tape = parseTape(sealTape(await record(baseline)));
console.log(JSON.stringify(await verify(tape, baseline, candidate), null, 2));
