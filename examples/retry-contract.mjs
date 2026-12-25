import { tagFailure } from '@agent-tape/core';
export async function retryAgent(session, fixed = false) {
  let attempts = 0;
  const request = session.wrapTool('service.read', () => {
    if (attempts++ === 0) throw Object.assign(new Error('try again'), { code: 'EAGAIN' });
    return '{"answer":42}';
  });
  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await request({ resource: 'synthetic', attempt });
      break;
    } catch (error) {
      if (error.code !== 'EAGAIN' || attempt === 1) throw error;
    }
  }
  const answer = JSON.parse(response).answer;
  return fixed ? String(answer).toUpperCase() : answer.toUpperCase();
}
export async function caughtAgent(session, fixed = false) {
  let value;
  try {
    await session.wrapFs('file.read', () => {
      throw Object.assign(new Error('missing fixture'), { code: 'ENOENT' });
    })({ path: 'synthetic.json' });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    value = 42;
  }
  return fixed ? String(value).toUpperCase() : value.toUpperCase();
}

export async function taggedAgent(session) {
  await session.wrapTool('check', () => true)(null);
  throw tagFailure(new Error('synthetic assertion'), 'answer.validate', {
    routeSuffix: '/answer',
    assertionId: 'expected-answer',
  });
}
