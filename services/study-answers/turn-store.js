// Each conversation has its own counter. A turn claims a position before inference;
// the answer and counter advance in a single Firestore commit.
import { StudyError } from './library.js';

const project = 'ragscholarai';
const database = 'projects/' + project + '/databases/(default)/documents';
const gateway = 'https://firestore.googleapis.com/v1/';
const leaseMs = 6 * 60 * 1000;
const string = stringValue => ({ stringValue });
const integer = n => ({ integerValue: String(n) });
const text = (doc, key) => doc?.fields?.[key]?.stringValue;
const number = (doc, key) => Number(doc?.fields?.[key]?.integerValue || 0);
const guard = doc => doc ? { updateTime: doc.updateTime } : { exists: false };

export function turnStore(uid, token, sessionId, request = fetch, now = () => new Date()) {
  const threadPath = database + '/studyWorkspaces/' + encodeURIComponent(uid) + '/threads/' + sessionId;
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const turnPath = key => threadPath + '/turns/' + key;
  async function get(name) {
    const r = await request(gateway + name, { headers });
    if (r.status === 404) return null;
    if (!r.ok) throw new StudyError(503, 'Could not open the saved conversation.');
    return r.json();
  }
  async function commit(writes) {
    const r = await request(gateway + database + ':commit', { method: 'POST', headers, body: JSON.stringify({ writes }) });
    if (r.ok) return true;
    if ([400, 409, 412].includes(r.status)) {
      const status = (await r.json()).error?.status;
      if (['ABORTED','ALREADY_EXISTS','FAILED_PRECONDITION','NOT_FOUND'].includes(status)) return false;
    }
    throw new StudyError(503, 'Could not save the conversation. Retry this question to check its status.');
  }
  function write(name, fields, doc) {
    return { update: { name: doc?.name || name, fields }, currentDocument: guard(doc) };
  }
  function replay(row, question, classId) {
    if (text(row, 'question') !== question || text(row, 'course') !== (classId || ''))
      throw new StudyError(409, 'This turn already belongs to a different question.');
    const status = text(row, 'status');
    if (status === 'ready') return JSON.parse(text(row, 'answer'));
    if (status === 'failed') throw new StudyError(410, text(row, 'reason'));
    if (now() - new Date(text(row, 'started')) >= leaseMs)
      throw new StudyError(410, 'This question was interrupted before its answer was saved. You can start a new turn.');
    throw new StudyError(425, 'This question is still being answered. Reopen the conversation or retry in a moment.');
  }
  async function lookup(key, question, classId, recover) {
    const row = await get(turnPath(key));
    if (!row) return null;
    if (text(row, 'status') === 'pending' && text(row, 'question') === question && text(row, 'course') === (classId || '')) {
      const result = await recover();
      if (result) return finish(key, result);
    }
    return replay(row, question, classId);
  }
  async function begin(key, question, classId, legacy, continuing = false) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const [thread, prior] = await Promise.all([get(threadPath), get(turnPath(key))]);
      if (prior) return { result: replay(prior, question, classId) };
      if ((thread && text(thread, 'course') !== (classId || '')) || (continuing && !thread && !legacy))
        throw new StudyError(409, 'Reopen this conversation in its original class.');
      if (text(thread, 'deleting') === 'yes') throw new StudyError(410, 'This conversation has been removed.');
      const stamp = now().toISOString();
      if (text(thread, 'pending') && new Date(stamp) - new Date(text(thread, 'started')) < leaseMs)
        throw new StudyError(409, 'A question is already running in this conversation. Open it again shortly.');
      const fields = { ...(thread?.fields || { name: string(legacy?.name || question.slice(0, 75)),
        course: string(classId || ''), created: string(legacy?.created_at || stamp), count: integer(0) }),
        pending: string(key), started: string(stamp), updated: string(text(thread, 'updated') || stamp) };
      const turn = { question: string(question), course: string(classId || ''), started: string(stamp), status: string('pending') };
      if (await commit([write(threadPath, fields, thread), write(turnPath(key), turn, null)])) return { key };
    }
    throw new StudyError(409, 'This conversation changed on another device. Reopen it and try again.');
  }
  async function finish(key, result, error) {
    // A commit may have succeeded even if its acknowledgement was lost.
    let problem;
    for (let i = 0; i < 4; i++) {
      try {
        const [thread, turn] = await Promise.all([get(threadPath), get(turnPath(key))]);
        if (!thread || !turn || text(thread, 'deleting') === 'yes') throw new StudyError(410, 'This conversation was removed.');
        if (text(turn, 'status') === 'ready') return JSON.parse(text(turn, 'answer'));
        if (text(thread, 'pending') !== key) throw new StudyError(409, 'This question is no longer active.');
        const stamp = now().toISOString(), ordinal = number(thread, 'count') + 1;
        const details = error ? { status: string('failed'), reason: string(error.message), httpStatus: integer(error.status || 503) }
          : { status: string('ready'), answer: string(JSON.stringify(result)), ordinal: integer(ordinal), finished: string(stamp) };
        const summary = error ? {} : { updated: string(stamp), count: integer(ordinal), preview: string(text(turn, 'question').slice(0, 100)) };
        if (await commit([write(threadPath, { ...thread.fields, ...summary, pending: string('') }, thread),
          write(turnPath(key), { ...turn.fields, ...details }, turn)])) return result;
      } catch (e) { if (e.status && e.status < 500) throw e; problem = e; }
      await new Promise(resolve => setTimeout(resolve, 80 * (i + 1)));
    }
    throw problem || new StudyError(503, 'The answer could not be saved. Retry this question to check its status.');
  }
  async function recent() {
    const response = await request(gateway + threadPath + ':runQuery', { method: 'POST', headers,
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'turns' }],
        orderBy: [{ field: { fieldPath: 'ordinal' }, direction: 'DESCENDING' }], limit: 4 } }) });
    if (!response.ok) throw new StudyError(503, 'Could not read this conversation.');
    return (await response.json()).flatMap(({document}) => document ? [document] : []).reverse().flatMap(doc => [
      { role: 'user', text: text(doc, 'question').slice(0, 1000), at: text(doc,'started') },
      { role: 'assistant', text: JSON.parse(text(doc,'answer')).content.slice(0, 1000), at: text(doc,'finished') },
    ]);
  }
  return { begin, finish, recent, lookup };
}
