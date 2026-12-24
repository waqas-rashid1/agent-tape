// Boundary callbacks may use any SDK or local I/O implementation.
// Their bodies are never invoked during full replay.
export async function run(session) {
  const model = session.wrapLlm('model.generate', async () => '{"answer": 42}');
  const response = await model({
    messages: [{ role: 'user', content: 'Return an answer as JSON' }],
  });
  // Deliberate orchestration/parser bug captured in the baseline.
  JSON.parse(response).answer.toUpperCase();
}
