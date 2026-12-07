// Fixed loopback targets keep the student load test off paid services and real accounts.
// Start dev/start-firebase.sh, then run node dev/test-study-capacity.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadClass, makeLibrary } from '../services/study-answers/library.js';

const project = 'demo-rag-scholar';
const database = 'projects/' + project + '/databases/(default)/documents';
const rest = 'http://127.0.0.1:18080/v1/';
const auth = 'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:';
const json = { 'Content-Type': 'application/json' };
const value = stringValue => ({ stringValue });
const elapsed = since => Math.round(performance.now() - since);

async function checked(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(response.status + ' ' + (await response.text()).slice(0, 240));
  return response.json();
}

function account(method, data) {
  return checked(auth + method + '?key=emulator-only', {
    method: 'POST', headers: json, body: JSON.stringify(data),
  });
}

function classRead(url, options) {
  const source = new URL(url);
  assert.equal(source.origin, 'https://firestore.googleapis.com');
  const localPath = source.pathname.replace('/projects/ragscholarai/', '/projects/' + project + '/');
  return fetch('http://127.0.0.1:18080' + localPath + source.search, options);
}

function reading(code, index) {
  const paragraph = 'In this exercise students compare station readings across a catchment. Record the location, sampling time and uncertainty before comparing the two measurements.';
  return Array.from({ length: 8 }, (_, n) => {
    const fact = index === 0 && n === 5 ? ' The calibration reference tile is ' + code + '.' : '';
    return 'Field notes, section ' + (n + 1) + '. ' + paragraph.repeat(6) + fact;
  }).join('\f');
}

async function student() {
  const suffix = randomUUID();
  const credentials = { email: suffix + '@capacity.example.test', password: randomUUID(), returnSecureToken: true };
  let identity;
  let names = [];
  const times = {};
  const start = performance.now();
  const phase = async (name, work) => {
    const before = performance.now();
    const result = await work();
    times[name] = elapsed(before);
    return result;
  };
  const commit = writes => checked(rest + database + ':commit', {
    method: 'POST', headers: { ...json, Authorization: 'Bearer ' + identity.idToken }, body: JSON.stringify({ writes }),
  });
  try {
    identity = await phase('register', () => account('signUp', credentials));
    const uid = identity.localId;
    const ids = [randomUUID(), randomUUID()];
    const course = { id: randomUUID(), name: 'Field Science', documents: ids };
    const session = { id: randomUUID(), class_id: course.id, messages: [] };
    const state = { classes: [course], sessions: [session] };
    const workspace = database + '/studyWorkspaces/' + uid;
    const sources = ids.map((_, i) => database + '/readerNotebooks/' + uid + '/sources/' + (i + 1));
    names = [workspace, ...sources];
    const stateWrite = () => ({ update: { name: workspace, fields: {
      version: { integerValue: '1' }, state: value(JSON.stringify(state)),
    } } });
    const code = 'REF-' + suffix;
    const texts = ids.map((_, i) => reading(code, i));
    await phase('saveClassAndReadings', () => commit([stateWrite(), ...sources.map((name, i) => ({
      update: { name, fields: { sourceKey: value(ids[i]), name: value(['Field notebook.txt', 'Field handbook.txt'][i]),
        mime: value('text/plain'), text: value(texts[i]), original: { bytesValue: Buffer.from(texts[i]).toString('base64') } } },
      updateTransforms: [{ fieldPath: 'savedAt', setToServerValue: 'REQUEST_TIME' }],
    }))]));
    const load = () => loadClass(uid, identity.idToken, course.id, session.id, null, classRead);
    const question = 'What is the calibration reference tile?';
    await phase('readAndRetrieve', async () => {
      const library = await load();
      assert.deepEqual(library.files.map(file => file.id).sort(), [...ids].sort());
      const hit = makeLibrary(library.files).search(question)[0];
      assert.equal(hit.file.id, ids[0]);
      assert.equal(hit.page, 6);
      assert.ok(hit.text.includes(code));
    });
    session.messages.push({ role: 'user', content: question }, { role: 'assistant', content: 'Retrieved passage: ' + code });
    await phase('saveChat', () => commit([stateWrite()]));
    await phase('signInAndRestore', async () => {
      identity = await account('signInWithPassword', credentials);
      const saved = await load();
      assert.equal(saved.history.at(-1).text, session.messages.at(-1).content);
      const original = await checked(rest + sources[0] + '?mask.fieldPaths=original', {
        headers: { Authorization: 'Bearer ' + identity.idToken },
      });
      assert.equal(Buffer.from(original.fields.original.bytesValue, 'base64').toString(), texts[0]);
    });
    times.journey = elapsed(start);
    return times;
  } finally {
    if (identity) {
      try { if (names.length) await commit(names.map(name => ({ delete: name }))); }
      finally { await account('delete', { idToken: identity.idToken }); }
    }
  }
}

function percentile(values, p) {
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}

let failed = 0;
for (const count of [1, 4, 12, 24]) {
  const started = performance.now();
  const results = await Promise.allSettled(Array.from({ length: count }, student));
  const durations = results.filter(r => r.status === 'fulfilled').map(r => r.value);
  const errors = results.filter(r => r.status === 'rejected');
  failed += errors.length;
  console.log(JSON.stringify({ simultaneous: count, completed: durations.length, failed: errors.length,
    batchMsIncludingCleanup: elapsed(started), milliseconds: Object.fromEntries(Object.keys(durations[0] || {}).map(key => {
      const values = durations.map(t => t[key]);
      return [key, { p50: percentile(values, 0.5), p95: percentile(values, 0.95), max: Math.max(...values) }];
    })), ...(errors.length ? { firstError: errors[0].reason.message } : {}) }));
  if (errors.length) break;
}
process.exitCode = failed ? 1 : 0;
