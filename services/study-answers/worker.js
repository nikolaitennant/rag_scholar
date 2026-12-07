import { DurableObject } from 'cloudflare:workers';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { accountLimits, isStudyOwner, StudyBudget } from './allowance.js';
import { loadClass, makeLibrary, StudyError } from './library.js';
import { initialQuery, openAI, passageResults, studyAnswer } from './agent.js';
import { embed, indexPassages, queryEmbeddings } from './embeddings.js';
import sample from '../../frontend/public/examples/ingenuity-flight-note.md';

const project = 'ragscholarai';
const keys = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const origins = new Set(['https://ragscholar.nikolaitennant.com', 'https://ragscholarai.web.app',
  'https://ragscholarai.firebaseapp.com', 'http://localhost:3000', 'http://127.0.0.1:3000']);
// This public, bundled reading is identical for every visitor. Private indexes stay in Firestore.
const exampleReading = { id: 'ingenuity-flight-note', name: 'Ingenuity’s first flight', mime: 'text/markdown',
  pages: [sample.split('\n\n').slice(1, 3).join('\n\n')], saveIndex(version, bytes) { this.index = { version, bytes }; } };

export class Allowance extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.budget = new StudyBudget(ctx.storage, Boolean(env.STUDY_OWNER_UID)); }
  settle(id, cost) { return this.budget.settle(id, cost); }
  // Old in-flight worker versions can still consume a non-refundable question during a rollout.
  question(uid) { return Boolean(this.budget.beginQuestion(uid)); }
  allowance(uid, owner) { return this.budget.allowance(uid, owner); }
  attempt(uid, owner) { return this.budget.attempt(uid, new Date(), owner); }
  beginQuestion(uid, owner) { return this.budget.beginQuestion(uid, new Date(), owner); }
  finishQuestion(id, answered) { return this.budget.finishQuestion(id, answered); }
  inference(micros, owner, slot, phase) { return this.budget.inference(micros, new Date(), owner, slot, phase); }
  indexing(uid, owner) { return this.budget.indexing(uid, new Date(), owner); }
  embedding(micros, owner) { return this.budget.embedding(micros, new Date(), owner); }
}

async function readRequest(request, indexOnly) {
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
  if (!body || typeof body !== 'object') throw new StudyError(400, 'Reopen your study workspace.');
  if (!indexOnly && (typeof body.question !== 'string' || !body.question.trim() || body.question.length > 1800))
    throw new StudyError(400, 'Enter a question of up to 1,800 characters.');
  for (const key of ['classId', 'sessionId', 'sourceId']) {
    if (body[key] != null && (typeof body[key] !== 'string' || !/^[\w-]{1,100}$/.test(body[key])))
      throw new StudyError(400, 'Reopen your study workspace and try again.');
  }
  const previous = !body.sessionId && !body.classId && typeof body.previous?.question === 'string' && typeof body.previous?.answer === 'string'
    ? [{ role: 'user', text: body.previous.question.slice(0, 600) }, { role: 'assistant', text: body.previous.answer.slice(0, 850) }] : [];
  const semantic = body.semanticConsentVersion === 2;
  if (indexOnly && (!semantic || !body.sourceId || body.sessionId))
    throw new StudyError(400, 'Choose a saved reading and allow semantic search first.');
  return { previous, semantic, question: indexOnly ? '' : body.question.trim(), classId: body.classId ?? null,
    sessionId: body.sessionId ?? null, sourceId: body.sourceId ?? null };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (origins.has(origin)) Object.assign(headers, { 'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
    const reply = (body, status = 200) => Response.json(body, { status, headers });
    if (origin && !origins.has(origin)) return reply({ error: 'This origin cannot use study answers.' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const path = new URL(request.url).pathname;
    if (path === '/answer') return reply({ error: 'Study chat now uses OpenAI. Refresh the site or update the iPhone app to ask a question.' }, 426);
    const indexOnly = path === '/index';
    const allowanceOnly = path === '/allowance';
    if (path !== '/study' && !indexOnly && !allowanceOnly) return reply({ error: 'Unknown route.' }, 404);
    const method = allowanceOnly ? 'GET' : 'POST';
    if (request.method !== method) return reply({ error: 'Use ' + method + '.' }, 405);
    const bearer = /^Bearer (\S{1,6000})$/.exec(request.headers.get('Authorization') || '');
    if (!bearer) return reply({ error: 'Sign in to RAG Scholar.' }, 401);
    let uid;
    let owner;
    try {
      const { payload } = await jwtVerify(bearer[1], keys, { algorithms: ['RS256'],
        issuer: 'https://securetoken.google.com/' + project, audience: project, requiredClaims: ['exp', 'iat', 'sub', 'auth_time'] });
      if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) throw Error();
      uid = payload.sub;
      owner = isStudyOwner(payload, env.STUDY_OWNER_UID);
    } catch { return reply({ error: 'Your sign-in expired. Sign in again.' }, 401); }
    const budget = env.QUOTA.getByName('study-pilot');
    let slot;
    let answered = false;
    try {
      const burst = await env.STUDY_RATE.limit({ key: uid });
      if (!burst.success) {
        headers['Retry-After'] = '60';
        return reply({ error: 'Too many study requests. Try again in a minute.' }, 429);
      }
      if (allowanceOnly) return reply(await budget.allowance(uid, owner));
      const { question, classId, sessionId, sourceId, previous, semantic } = await readRequest(request, indexOnly);
      if (!env.OPENAI_API_KEY) throw new StudyError(503, 'The shared OpenAI service has not been connected.');
      const limits = accountLimits(owner);
      if (indexOnly) {
        if (!await budget.indexing(uid, owner)) throw new StudyError(429, 'You have used your ' + limits.indexes + ' document indexing requests for today.');
      } else if (!await budget.attempt(uid, owner)) {
        throw new StudyError(429, 'You have reached the daily limit of ' + limits.requests + ' study requests. You can still read your documents. Requests renew at midnight UTC.');
      }
      const workspace = !indexOnly && sourceId === exampleReading.id && !classId && !sessionId
        ? { name: 'NASA sample', history: [], files: [exampleReading] }
        : await loadClass(uid, bearer[1], classId, sessionId, sourceId, fetch, semantic);
      if (previous.length) workspace.history = previous;
      if (!indexOnly) {
        slot = await budget.beginQuestion(uid, owner);
        if (!slot) throw new StudyError(429, 'You have used your ' + limits.answers + ' study answers for today. Your allowance renews at midnight UTC.');
      }
      const providerBudget = {
        inference: (micros, phase) => budget.inference(micros, owner, slot, phase),
        embedding: micros => budget.embedding(micros, owner),
        settle: (id, cost) => budget.settle(id, cost),
      };
      const retrieval = {};
      let status = { mode: workspace.files.length ? 'keyword' : 'no-readings' };
      if (semantic && workspace.files.length) {
        retrieval.library = makeLibrary(workspace.files);
        const generate = input => embed(input, env, providerBudget);
        const query = initialQuery(question, workspace.history);
        try {
          const index = await indexPassages(retrieval.library, generate);
          retrieval.queries = queryEmbeddings(generate);
          status = { mode: 'hybrid', ...index };
          if (!indexOnly) {
            const [vector] = await retrieval.queries([query]);
            retrieval.initial = retrieval.library.seed(query, vector, { currentQuestion: question });
          }
        } catch (error) {
          if (indexOnly || error.code !== 'embedding_limit') throw error;
          const matches = retrieval.library.seed(query, undefined, { currentQuestion: question, keywordOnly: true });
          return reply({ ...passageResults(matches, true, question), retrieval: { mode: 'keyword', reason: 'embedding_limit' } });
        }
      }
      if (indexOnly) return reply({ retrieval: status });
      let result;
      try {
        result = await studyAnswer(question, workspace, body => openAI(body, env, providerBudget), retrieval);
        answered = true;
      } catch (error) {
        if (!['generation_limit', 'embedding_limit'].includes(error.code) || !workspace.files.length) throw error;
        if (retrieval.initial?.length) result = passageResults(retrieval.initial, false, question);
        else {
          const library = retrieval.library ?? makeLibrary(workspace.files);
          result = passageResults(library.seed(initialQuery(question, workspace.history), undefined, { currentQuestion: question, keywordOnly: true }), true, question);
          status = { mode: 'keyword', reason: error.code };
        }
      }
      return reply({ ...result, retrieval: status });
    } catch (error) {
      if (error instanceof StudyError) return reply({ error: error.message }, error.status);
      return reply({ error: 'The study service could not finish this answer. Please try again.' }, 503);
    } finally {
      if (slot) await budget.finishQuestion(slot, answered);
    }
  },
};
