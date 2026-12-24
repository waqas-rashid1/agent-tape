export async function run(session) {
  const model = session.wrapLlm('model.generate', async () => {
    throw new Error('Full replay must not call the model');
  });
  const response = await model({
    messages: [{ role: 'user', content: 'Return an answer as JSON' }],
  });
  String(JSON.parse(response).answer).toUpperCase();
}
