// Run after npm installs an official release's downloaded tarballs in an empty directory.
import { record, verify } from '@agent-tape/core';
const baseline = async (s) => {
  await s.wrapTool('read', () => 'frozen')(null);
  throw new Error('failure');
};
const candidate = (s) =>
  s.wrapTool('read', () => {
    throw new Error('unexpected live call');
  })(null);
const result = await verify(await record(baseline), baseline, candidate);
if (result.verdict !== 'fixed') throw new Error(JSON.stringify(result));
console.log('Installed release replay verified.');
