// The simulated provider exists only in this loopback integration test.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { turnStore } from '../services/study-answers/turn-store.js';

export async function emulatorRequest(url, options) {
  const target = new URL(url);
  assert.equal(target.origin, 'https://firestore.googleapis.com');
  return fetch('http://127.0.0.1:18080' + target.pathname.replace('/projects/ragscholarai/', '/projects/demo-rag-scholar/') + target.search,
    { ...options, body: options?.body?.replaceAll('projects/ragscholarai/', 'projects/demo-rag-scholar/') });
}
export async function savedFixtureTurn(uid, token, input, answer) {
  const store = turnStore(uid, token, input.sessionId, emulatorRequest);
  const claim = await store.begin(input.turnId, input.question, input.classId || null, undefined, Boolean(input.continuing));
  return claim.result || store.finish(input.turnId, answer);
}

async function exercise() {
  const auth = 'http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:';
  const req = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
  const credentials = {email: randomUUID() + '@semester.example.test', password: randomUUID(), returnSecureToken: true};
  const account = async (method, body) => (await fetch(auth + method + '?key=test', {...req, body: JSON.stringify(body)})).json();
  const {localId: uid, idToken: token} = await account('signUp', credentials);
  assert.ok(uid);
  const thread = randomUUID(), path = 'projects/demo-rag-scholar/databases/(default)/documents/studyWorkspaces/' + uid;
  const base = 'http://127.0.0.1:18080/v1/', headers = {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'};
  let failAck = false, calls = 0;
  const transport = async (url, options) => {
    const response = await emulatorRequest(url, options);
    if (failAck && url.endsWith(':commit') && response.ok) { failAck = false; throw Error('Simulated lost acknowledgement'); }
    return response;
  };
  const store = turnStore(uid, token, thread, transport);
  const answer = { content: 'The instrument used 37 milliseconds. '.repeat(255) + '[CITE:1]',
    citations: [{id:'1',document_id:'observatory', source:'Field notes', page:2,preview:'37 milliseconds'}] };
  const ask = async (key, q, drop = false) => {
    const claimed = await store.begin(key, q, null);
    if (claimed.result) return claimed.result;
    calls++; if (drop) failAck = true;
    return store.finish(key, answer);
  };
  const retry = randomUUID();
  const result = await ask(retry, 'Where is the cited exposure?', true);
  assert.deepEqual(await ask(retry, 'Where is the cited exposure?'), result); assert.equal(calls, 1);
  const keys = [randomUUID(), randomUUID()];
  const parallel = await Promise.allSettled(keys.map(key => store.begin(key,'Concurrent question',null)));
  assert.equal(parallel.filter(x=>x.status==='fulfilled').length,1);
  const active = parallel.find(x=>x.status==='fulfilled').value.key;
  await store.finish(active, answer);
  for (let i = 0; i < 60; i++) await ask(randomUUID(), 'Week ' + i);
  const relogged = await account('signInWithPassword', credentials);
  assert.equal(relogged.localId, uid);
  const read = turnStore(uid, relogged.idToken, thread, emulatorRequest);
  assert.equal((await read.recent()).length, 8);
  const records = [];
  let cursor;
  do {
    const query = { from:[{collectionId:'turns'}], orderBy:[{field:{fieldPath:'ordinal'},direction:'DESCENDING'}], limit:20,
      ...(cursor && {startAt:{values:[{integerValue:String(cursor)}],before:false}}) };
    const res = await fetch(base + path + '/threads/' + thread + ':runQuery',{...req,headers,body:JSON.stringify({structuredQuery:query})});
    assert.equal(res.status,200);
    const page = (await res.json()).map(x=>x.document).filter(Boolean);
    records.push(...page); cursor = page.length === 20 ? Number(page.at(-1).fields.ordinal.integerValue) : undefined;
  } while(cursor);
  assert.equal(records.length,62); assert.equal(new Set(records.map(d=>d.name)).size,62);
  assert.equal(JSON.parse(records.at(-1).fields.answer.stringValue).citations[0].page,2);
  const bytes = records.reduce((n,d)=>n+Buffer.byteLength(d.fields.answer.stringValue),0);
  assert.ok(bytes>480*1024);
  const commit = async writes => {
    const r = await fetch(base + 'projects/demo-rag-scholar/databases/(default)/documents:commit',{...req,headers,body:JSON.stringify({writes})});
    assert.equal(r.status,200);
  };
  await commit([{update:{name:path.replace('studyWorkspaces','readerErasures'),fields:{}},
    updateTransforms:[{fieldPath:'requestedAt',setToServerValue:'REQUEST_TIME'}]}]);
  await assert.rejects(ask(randomUUID(),'After erasure'));
  await commit([...records.map(d=>({delete:d.name})),{delete:path+'/threads/'+thread},{delete:path}]);
  const gone = await fetch(base + records[0].name,{headers});assert.equal(gone.status,404);
  await account('delete',{idToken:relogged.idToken});
  console.log(JSON.stringify({turns:records.length,answerBytes:bytes,simulatedCallsForRetriedTurn:1,
    concurrentAccepted:1,restoredCitedPage:2,erased:true}));
}
if (import.meta.url === new URL('file:' + process.argv[1]).href) await exercise();
