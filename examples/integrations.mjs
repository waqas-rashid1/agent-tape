import {
  record,
  verify,
  parallelCalls,
  streamLlm,
  FileOverlay,
  openAiChat,
  anthropicMessages,
} from '@agent-tape/core';

let liveCalls = 0;
async function agent(session, fixed = false) {
  const files = new FileOverlay({ 'answer.txt': 'old' }).bind(session);
  const client = {
    chat: {
      completions: {
        create: async (request) => {
          liveCalls++;
          return { content: '42', model: request.model };
        },
      },
    },
  };
  await openAiChat(
    session,
    client,
  )({ model: 'local-fake', messages: [{ role: 'user', content: 'answer' }] });
  await anthropicMessages(session, {
    messages: {
      create: async () => {
        liveCalls++;
        return { content: [] };
      },
    },
  })({ model: 'local-fake', max_tokens: 8, messages: [] });
  const outcomes = await parallelCalls(
    session,
    'tool',
    'inspect.files',
    [1, 2].map((id) => ({
      name: 'inspect',
      input: { id },
      run: async (input) => {
        liveCalls++;
        return input.id;
      },
    })),
  );
  const chunks = [];
  for await (const chunk of streamLlm(
    session,
    'model.stream',
    { prompt: 'answer' },
    async function* () {
      liveCalls++;
      yield '4';
      yield '2';
    },
    { clock: () => 0 },
  ))
    chunks.push(chunk);
  await files.write('answer.txt', chunks.join(''));
  const value = Number((await files.read('answer.txt')).toString());
  if (!fixed) value.toUpperCase();
  return { value, outcomes };
}
const baseline = (s) => agent(s),
  candidate = (s) => agent(s, true);
const tape = await record(baseline),
  captured = liveCalls;
const verdict = await verify(tape, baseline, candidate);
if (liveCalls !== captured) throw Error('Replay performed live work');
console.log(
  JSON.stringify(
    { verdict, liveCalls: { capture: captured, replay: liveCalls - captured } },
    null,
    2,
  ),
);
