import { DurableObject } from 'cloudflare:workers';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { StudyBudget } from './allowance.js';
import { loadClass, StudyError } from './library.js';
import { openAI, studyAnswer } from './agent.js';
import sample from '../../frontend/public/examples/ingenuity-flight-note.md';

const project = 'ragscholarai';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const origins = new Set(['https://ragscholar.nikolaitennant.com', 'https://ragscholarai.web.app',
  'https://ragscholarai.firebaseapp.com', 'http://localhost:3000', 'http://127.0.0.1:3000']);

export class Allowance extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.budget = new StudyBudget(ctx.storage); }
  settle(id, cost) { return this.budget.settle(id, cost); }
  question(uid) { return this.budget.question(uid); }
  inference(micros) { return this.budget.inference(micros); }
}

async function readRequest(request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json'))
    throw new StudyError(415, 'Send a JSON question.');
  const stream = request.body?.getReader();
  if (!stream) throw new StudyError(400, 'Enter a question.');
  const chunks = [], decoder = new TextDecoder();
  let bytes = 0;
  while (true) {
    const { done, value } = await stream.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 8500) { await stream.cancel(); throw new StudyError(413, 'This question is too long.'); }
    chunks.push(decoder.decode(value, { stream: true }));
  }
  let body;
  try { body = JSON.parse(chunks.join('') + decoder.decode()); } catch { throw new StudyError(400, 'Could not read this question.'); }
  if (!body || typeof body.question !== 'string' || !body.question.trim() || body.question.length > 1800)
    throw new StudyError(400, 'Enter a question of up to 1,800 characters.');
  for (const key of ['classId', 'sessionId', 'sourceId']) {
    if (body[key] != null && (typeof body[key] !== 'string' || !/^[\w-]{1,100}$/.test(body[key])))
      throw new StudyError(400, 'Reopen your study workspace and try again.');
  }
  const previous = !body.sessionId && !body.classId && typeof body.previous?.question === 'string' && typeof body.previous?.answer === 'string'
    ? [{ role: 'user', text: body.previous.question.slice(0, 600) }, { role: 'assistant', text: body.previous.answer.slice(0, 850) }] : [];
  return { previous, question: body.question.trim(), classId: body.classId ?? null, sessionId: body.sessionId ?? null, sourceId: body.sourceId ?? null };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (origins.has(origin)) Object.assign(headers, { 'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' });
    const reply = (body, status = 200) => Response.json(body, { status, headers });
    if (origin && !origins.has(origin)) return reply({ error: 'This origin cannot use study answers.' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const path = new URL(request.url).pathname;
    if (path === '/answer') return reply({ error: 'Study chat now uses OpenAI. Refresh the site or update the iPhone app to ask a question.' }, 426);
    if (path !== '/study') return reply({ error: 'Unknown route.' }, 404);
    if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
    const bearer = /^Bearer (\S{1,6000})$/.exec(request.headers.get('Authorization') || '');
    if (!bearer) return reply({ error: 'Sign in to ask a question.' }, 401);
    let uid;
    try {
      const { payload } = await jwtVerify(bearer[1], keys, { algorithms: ['RS256'],
        issuer: 'https://securetoken.google.com/' + project, audience: project, requiredClaims: ['exp', 'iat', 'sub', 'auth_time'] });
      if (!payload.sub || payload.sub.length > 128) throw Error();
      uid = payload.sub;
    } catch { return reply({ error: 'Your sign-in expired. Sign in again.' }, 401); }
    try {
      const { question, classId, sessionId, sourceId, previous } = await readRequest(request);
      if (!env.OPENAI_API_KEY) throw new StudyError(503, 'The shared OpenAI service has not been connected.');
      const budget = env.QUOTA.getByName('study-pilot');
      if (!await budget.question(uid)) throw new StudyError(429, 'You have used your five study questions for today. Your allowance renews at midnight UTC.');
      const workspace = sourceId === 'ingenuity-flight-note' && !classId && !sessionId
        ? { name: 'NASA sample', history: [], files: [{ id: sourceId, name: 'Ingenuity’s first flight',
            mime: 'text/markdown', pages: [sample.split('\n\n').slice(1, 3).join('\n\n')] }] }
        : await loadClass(uid, bearer[1], classId, sessionId, sourceId);
      if (previous.length) workspace.history = previous;
      const result = await studyAnswer(question, workspace, body => openAI(body, env, budget));
      return reply(result);
    } catch (error) {
      if (error instanceof StudyError) return reply({ error: error.message }, error.status);
      return reply({ error: 'The study service could not finish this answer. Please try again.' }, 503);
    }
  },
};
